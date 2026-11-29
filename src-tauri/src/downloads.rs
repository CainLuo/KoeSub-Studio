//! Model downloads: HTTP with Range resume, streaming SHA-256 verification and
//! an atomic move into the model directory.
//!
//! Nothing here can produce a "finished" file that was not hashed: a mismatch
//! deletes the temporary file and reports both digests. A cancelled run keeps
//! `.part` so the next attempt continues instead of restarting.

use std::fs::{self, File, OpenOptions};
use std::io::{Read, Write};
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use sha2::{Digest, Sha256};

const CHUNK_BYTES: usize = 64 * 1024;
/// Progress is reported at most every 256 KiB so a 2.3 GiB download does not
/// flood the IPC channel with per-chunk events.
const PROGRESS_STEP_BYTES: u64 = 256 * 1024;
/// Connect budget: an unreachable host must fail fast instead of leaving the
/// user watching a motionless progress bar.
const CONNECT_TIMEOUT: Duration = Duration::from_secs(30);
/// Per-read budget. Deliberately *not* an overall timeout: a 2.3 GiB transfer on
/// a slow link can legitimately take longer than any fixed total.
const READ_TIMEOUT: Duration = Duration::from_secs(60);

fn agent() -> ureq::Agent {
    ureq::AgentBuilder::new()
        .timeout_connect(CONNECT_TIMEOUT)
        .timeout_read(READ_TIMEOUT)
        .build()
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DownloadPhase {
    Downloading,
    Verifying,
}

#[derive(Debug, PartialEq, Eq)]
pub enum DownloadError {
    Http(String),
    Io(String),
    Checksum { expected: String, actual: String },
    Cancelled,
}

impl DownloadError {
    pub fn message(&self) -> String {
        match self {
            Self::Http(reason) => format!("下载失败：{reason}"),
            Self::Io(reason) => format!("写入模型文件失败：{reason}"),
            Self::Checksum { expected, actual } => format!(
                "SHA-256 校验失败：期望 {expected}，实际 {actual}。临时文件已删除，请重新下载。"
            ),
            Self::Cancelled => "下载已取消，临时文件已保留，可继续下载。".to_string(),
        }
    }
}

fn io_error(error: std::io::Error) -> DownloadError {
    DownloadError::Io(error.to_string())
}

enum Fetch {
    Response(ureq::Response),
    /// HTTP 416: the server has nothing left to send for this range.
    AlreadyComplete,
}

fn request(url: &str, offset: Option<u64>) -> Result<Fetch, DownloadError> {
    let mut handle = agent().get(url);
    if let Some(offset) = offset {
        handle = handle.set("Range", &format!("bytes={offset}-"));
    }
    match handle.call() {
        Ok(response) => Ok(Fetch::Response(response)),
        Err(ureq::Error::Status(416, _)) => Ok(Fetch::AlreadyComplete),
        Err(ureq::Error::Status(code, _)) => {
            Err(DownloadError::Http(format!("服务器返回 HTTP {code}")))
        }
        Err(error) => Err(DownloadError::Http(format!(
            "无法连接下载地址（{error}）。请检查网络、代理或防火墙设置，然后重试。"
        ))),
    }
}

fn content_length(response: &ureq::Response) -> Option<u64> {
    response
        .header("Content-Length")
        .and_then(|value| value.parse::<u64>().ok())
}

pub fn sha256_file(path: &Path) -> Result<String, DownloadError> {
    let mut file = File::open(path).map_err(io_error)?;
    let mut hasher = Sha256::new();
    let mut buffer = vec![0u8; CHUNK_BYTES];
    loop {
        let read = file.read(&mut buffer).map_err(io_error)?;
        if read == 0 {
            break;
        }
        hasher.update(&buffer[..read]);
    }
    Ok(format!("{:x}", hasher.finalize()))
}

/// Downloads `url` into `part_path`, verifies it against `expected_sha256` and
/// only then renames it to `final_path`. Returns the measured digest.
pub fn download_to_file(
    url: &str,
    expected_sha256: &str,
    expected_size: u64,
    part_path: &Path,
    final_path: &Path,
    cancel: &AtomicBool,
    on_progress: &mut dyn FnMut(DownloadPhase, u64, u64),
) -> Result<String, DownloadError> {
    if let Some(parent) = part_path.parent() {
        fs::create_dir_all(parent).map_err(io_error)?;
    }

    let existing = fs::metadata(part_path).map(|meta| meta.len()).unwrap_or(0);
    let mut total = expected_size;
    let mut downloaded = existing;
    let mut body: Option<Box<dyn Read + Send + Sync>> = None;
    let mut file;

    if existing > 0 {
        match request(url, Some(existing))? {
            Fetch::AlreadyComplete => {
                file = OpenOptions::new()
                    .append(true)
                    .open(part_path)
                    .map_err(io_error)?;
            }
            Fetch::Response(response) if response.status() == 206 => {
                if let Some(length) = content_length(&response) {
                    total = existing + length;
                }
                file = OpenOptions::new()
                    .append(true)
                    .open(part_path)
                    .map_err(io_error)?;
                body = Some(response.into_reader());
            }
            Fetch::Response(response) => {
                // The server ignored the range and sent the whole body again.
                if let Some(length) = content_length(&response) {
                    total = length;
                }
                file = File::create(part_path).map_err(io_error)?;
                downloaded = 0;
                body = Some(response.into_reader());
            }
        }
    } else {
        match request(url, None)? {
            Fetch::Response(response) => {
                if let Some(length) = content_length(&response) {
                    total = length;
                }
                file = File::create(part_path).map_err(io_error)?;
                downloaded = 0;
                body = Some(response.into_reader());
            }
            Fetch::AlreadyComplete => {
                return Err(DownloadError::Http("服务器拒绝了这个下载区间".to_string()))
            }
        }
    }

    if let Some(mut stream) = body {
        let mut buffer = vec![0u8; CHUNK_BYTES];
        let mut reported = downloaded;
        loop {
            if cancel.load(Ordering::Relaxed) {
                file.flush().map_err(io_error)?;
                return Err(DownloadError::Cancelled);
            }
            let read = stream
                .read(&mut buffer)
                .map_err(|error| DownloadError::Http(format!("读取下载数据失败：{error}")))?;
            if read == 0 {
                break;
            }
            file.write_all(&buffer[..read]).map_err(io_error)?;
            downloaded += read as u64;
            if downloaded - reported >= PROGRESS_STEP_BYTES {
                reported = downloaded;
                on_progress(DownloadPhase::Downloading, downloaded, total);
            }
        }
    }

    file.flush().map_err(io_error)?;
    // The rename below is atomic, so a crash cannot leave a half-written model
    // under its final name.
    file.sync_all().map_err(io_error)?;
    drop(file);
    on_progress(DownloadPhase::Downloading, downloaded, total);

    on_progress(DownloadPhase::Verifying, downloaded, total);
    let actual = sha256_file(part_path)?;
    let expected = expected_sha256.trim();
    if !actual.eq_ignore_ascii_case(expected) {
        fs::remove_file(part_path).ok();
        return Err(DownloadError::Checksum {
            expected: expected.to_string(),
            actual,
        });
    }

    if final_path.exists() {
        fs::remove_file(final_path).map_err(io_error)?;
    }
    fs::rename(part_path, final_path).map_err(io_error)?;
    Ok(actual)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_support::{digest, serve, temp_dir};
    use std::sync::Arc;
    use std::thread;

    #[test]
    fn downloads_verifies_and_moves_into_place() {
        let body: Vec<u8> = (0..300_000u32).map(|index| (index % 251) as u8).collect();
        let expected = digest(&body);
        let server = serve(body.clone(), true);
        let dir = temp_dir("full");
        let part = dir.join("model.bin.part");
        let final_path = dir.join("model.bin");
        let cancel = AtomicBool::new(false);
        let mut phases = Vec::new();

        let actual = download_to_file(
            &server.url(),
            &expected,
            body.len() as u64,
            &part,
            &final_path,
            &cancel,
            &mut |phase, _, _| phases.push(phase),
        )
        .expect("download should succeed");

        assert_eq!(actual, expected);
        assert_eq!(fs::read(&final_path).unwrap(), body);
        assert!(!part.exists(), "the temporary file must be gone");
        assert!(phases.contains(&DownloadPhase::Verifying));
        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn resumes_from_the_partial_file() {
        let body: Vec<u8> = (0..200_000u32).map(|index| (index % 253) as u8).collect();
        let expected = digest(&body);
        let server = serve(body.clone(), true);
        let dir = temp_dir("resume");
        let part = dir.join("model.bin.part");
        let final_path = dir.join("model.bin");
        fs::write(&part, &body[..50_000]).unwrap();

        download_to_file(
            &server.url(),
            &expected,
            body.len() as u64,
            &part,
            &final_path,
            &AtomicBool::new(false),
            &mut |_, _, _| {},
        )
        .expect("resume should succeed");

        assert_eq!(fs::read(&final_path).unwrap(), body);
        assert_eq!(server.first_range().as_deref(), Some("bytes=50000-"));
        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn restarts_when_the_server_ignores_the_range() {
        let body: Vec<u8> = (0..120_000u32).map(|index| (index % 249) as u8).collect();
        let expected = digest(&body);
        let server = serve(body.clone(), false);
        let dir = temp_dir("ignore-range");
        let part = dir.join("model.bin.part");
        let final_path = dir.join("model.bin");
        fs::write(&part, &body[..40_000]).unwrap();

        download_to_file(
            &server.url(),
            &expected,
            body.len() as u64,
            &part,
            &final_path,
            &AtomicBool::new(false),
            &mut |_, _, _| {},
        )
        .expect("a 200 response must restart the file, not append to it");

        assert_eq!(fs::read(&final_path).unwrap(), body);
        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn a_checksum_mismatch_removes_the_temporary_file() {
        let body = vec![3u8; 1024];
        let server = serve(body.clone(), true);
        let dir = temp_dir("checksum");
        let part = dir.join("model.bin.part");
        let final_path = dir.join("model.bin");

        let error = download_to_file(
            &server.url(),
            &"0".repeat(64),
            body.len() as u64,
            &part,
            &final_path,
            &AtomicBool::new(false),
            &mut |_, _, _| {},
        )
        .expect_err("a wrong digest must fail");

        assert!(matches!(error, DownloadError::Checksum { .. }));
        assert!(!part.exists());
        assert!(!final_path.exists(), "a corrupt file must never land");
        fs::remove_dir_all(&dir).ok();
    }

    /// Network check, not part of the default run:
    /// `cargo test --lib --ignored network`.
    ///
    /// It pulls a few megabytes from the real Qwen3-4B GGUF, cancels, resumes
    /// once and cleans up, so the CDN, TLS and Range path are verified without
    /// downloading 2.3 GiB.
    #[test]
    #[ignore = "requires network; fetches a few MB from Hugging Face"]
    fn network_real_source_supports_range_resume() {
        const URL: &str =
            "https://huggingface.co/Qwen/Qwen3-4B-GGUF/resolve/main/Qwen3-4B-Q4_K_M.gguf";
        const SIZE: u64 = 2_497_280_256;
        let dir = temp_dir("network");
        let part = dir.join("Qwen3-4B-Q4_K_M.gguf.part");
        let final_path = dir.join("Qwen3-4B-Q4_K_M.gguf");

        let cancel = Arc::new(AtomicBool::new(false));
        let stopper = Arc::clone(&cancel);
        let stop_after = thread::spawn(move || {
            thread::sleep(Duration::from_millis(2500));
            stopper.store(true, Ordering::Relaxed);
        });
        let error = download_to_file(URL, "00", SIZE, &part, &final_path, &cancel, &mut |_, _, _| {})
            .expect_err("a cancelled transfer must not succeed");
        stop_after.join().ok();
        assert_eq!(error, DownloadError::Cancelled);
        let first = fs::metadata(&part).expect("partial file kept for resume").len();
        assert!(first > 0, "some bytes must have arrived");

        let cancel = Arc::new(AtomicBool::new(false));
        let stopper = Arc::clone(&cancel);
        let stop_after = thread::spawn(move || {
            thread::sleep(Duration::from_millis(1500));
            stopper.store(true, Ordering::Relaxed);
        });
        let error = download_to_file(URL, "00", SIZE, &part, &final_path, &cancel, &mut |_, _, _| {})
            .expect_err("a cancelled transfer must not succeed");
        stop_after.join().ok();
        assert_eq!(error, DownloadError::Cancelled);
        let second = fs::metadata(&part).expect("partial file still there").len();
        assert!(
            second > first,
            "the second attempt must append ({first} -> {second}), not restart"
        );
        fs::remove_dir_all(&dir).ok();
    }

    /// Mirror check: the China mirror must serve the same file and honour the
    /// `Range` header across its redirect, otherwise a paused model download
    /// would silently restart from zero.
    #[test]
    #[ignore = "requires network; fetches a few MB from the Hugging Face mirror"]
    fn network_mirror_supports_range_resume() {
        const URL: &str =
            "https://hf-mirror.com/Qwen/Qwen3-4B-GGUF/resolve/main/Qwen3-4B-Q4_K_M.gguf";
        const SIZE: u64 = 2_497_280_256;
        let dir = temp_dir("network-mirror");
        let part = dir.join("model.gguf.part");
        let final_path = dir.join("model.gguf");

        let cancel = Arc::new(AtomicBool::new(false));
        let stopper = Arc::clone(&cancel);
        let stop_after = thread::spawn(move || {
            thread::sleep(Duration::from_millis(2500));
            stopper.store(true, Ordering::Relaxed);
        });
        let error = download_to_file(URL, "00", SIZE, &part, &final_path, &cancel, &mut |_, _, _| {})
            .expect_err("a cancelled transfer must not succeed");
        stop_after.join().ok();
        assert_eq!(error, DownloadError::Cancelled);
        let first = fs::metadata(&part).expect("partial file kept for resume").len();
        assert!(first > 0, "bytes must arrive through the mirror");

        let cancel = Arc::new(AtomicBool::new(false));
        let stopper = Arc::clone(&cancel);
        let stop_after = thread::spawn(move || {
            thread::sleep(Duration::from_millis(1500));
            stopper.store(true, Ordering::Relaxed);
        });
        let error = download_to_file(URL, "00", SIZE, &part, &final_path, &cancel, &mut |_, _, _| {})
            .expect_err("a cancelled transfer must not succeed");
        stop_after.join().ok();
        assert_eq!(error, DownloadError::Cancelled);
        let second = fs::metadata(&part).expect("partial file still there").len();
        assert!(
            second >= first,
            "the resume must append or hold ({first} -> {second}), never truncate"
        );
        fs::remove_dir_all(&dir).ok();
    }

    /// Full-file check, not part of the default run:
    /// `cargo test --lib -- --ignored network_downloads_the_full_qwen3_4b_from_the_mirror`.
    ///
    /// Transfers all 2.33 GiB of the Qwen3-4B GGUF through the China mirror and
    /// verifies the digest recorded in the catalogue, so the row the UI trusts is
    /// proven end to end: the mirror reports the pinned size, delivers every byte
    /// and the finished file hashes to the pinned value.
    #[test]
    #[ignore = "requires network and 2.33 GiB of disk; downloads the whole Qwen3-4B through the mirror"]
    fn network_downloads_the_full_qwen3_4b_from_the_mirror() {
        const URL: &str =
            "https://hf-mirror.com/Qwen/Qwen3-4B-GGUF/resolve/main/Qwen3-4B-Q4_K_M.gguf";
        const SIZE: u64 = 2_497_280_256;
        const SHA256: &str = "7485fe6f11af29433bc51cab58009521f205840f5b4ae3a32fa7f92e8534fdf5";
        let dir = temp_dir("network-full-model");
        let part = dir.join("Qwen3-4B-Q4_K_M.gguf.part");
        let final_path = dir.join("Qwen3-4B-Q4_K_M.gguf");

        let mut last_progress = 0u64;
        let mut reported_total = 0u64;
        // 2.33 GiB over a slow mirror: print milestones so a long run shows life.
        let mut next_milestone = 512 * 1024 * 1024u64;
        let measured = download_to_file(
            URL,
            SHA256,
            SIZE,
            &part,
            &final_path,
            &AtomicBool::new(false),
            &mut |phase, downloaded, total| {
                if phase == DownloadPhase::Downloading {
                    last_progress = downloaded;
                    reported_total = total;
                    if downloaded >= next_milestone {
                        eprintln!("downloaded {downloaded} of {total}");
                        next_milestone += 512 * 1024 * 1024;
                    }
                }
            },
        )
        .expect("the mirror must serve the whole file");

        assert_eq!(measured, SHA256, "the finished file must hash to the catalogue value");
        assert_eq!(
            reported_total, SIZE,
            "the mirror's total must match the catalogued size"
        );
        assert_eq!(
            fs::metadata(&final_path).expect("finished file").len(),
            SIZE,
            "the file on disk must be the full 2.33 GiB"
        );
        assert!(
            last_progress + 300_000 >= SIZE,
            "progress must reach the end ({last_progress} of {SIZE})"
        );
        assert!(!part.exists(), "the temporary file is gone after the rename");
        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn cancelling_keeps_the_partial_file_and_never_completes() {
        let body = vec![9u8; 4096];
        let server = serve(body.clone(), true);
        let dir = temp_dir("cancel");
        let part = dir.join("model.bin.part");
        let final_path = dir.join("model.bin");

        let error = download_to_file(
            &server.url(),
            &digest(&body),
            body.len() as u64,
            &part,
            &final_path,
            &AtomicBool::new(true),
            &mut |_, _, _| {},
        )
        .expect_err("a cancelled download must not report success");

        assert_eq!(error, DownloadError::Cancelled);
        assert!(!final_path.exists());
        fs::remove_dir_all(&dir).ok();
    }
}
