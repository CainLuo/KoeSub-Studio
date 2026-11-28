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
    use std::io::{BufRead, BufReader};
    use std::net::TcpListener;
    use std::path::PathBuf;
    use std::sync::{Arc, Mutex};
    use std::thread;

    struct Server {
        port: u16,
        ranges: Arc<Mutex<Vec<String>>>,
    }

    impl Server {
        fn url(&self) -> String {
            format!("http://127.0.0.1:{}/model.bin", self.port)
        }
    }

    /// Minimal single-file server. `honor_range` decides whether a `Range`
    /// header produces 206 or a fresh 200, which is the behaviour the resume
    /// path has to survive.
    fn serve(body: Vec<u8>, honor_range: bool) -> Server {
        let listener = TcpListener::bind("127.0.0.1:0").expect("bind test server");
        let port = listener.local_addr().unwrap().port();
        let ranges = Arc::new(Mutex::new(Vec::new()));
        let recorded = Arc::clone(&ranges);
        thread::spawn(move || {
            for stream in listener.incoming().take(4) {
                let mut stream = match stream {
                    Ok(stream) => stream,
                    Err(_) => break,
                };
                let mut reader = BufReader::new(stream.try_clone().unwrap());
                let mut request_line = String::new();
                if reader.read_line(&mut request_line).is_err() {
                    continue;
                }
                let mut range = None;
                loop {
                    let mut line = String::new();
                    if reader.read_line(&mut line).unwrap_or(0) == 0 {
                        break;
                    }
                    let trimmed = line.trim_end();
                    if trimmed.is_empty() {
                        break;
                    }
                    if let Some(value) = trimmed.to_ascii_lowercase().strip_prefix("range:") {
                        range = Some(value.trim().to_string());
                    }
                }
                recorded.lock().unwrap().push(range.clone().unwrap_or_default());

                let offset = if honor_range {
                    range
                        .as_deref()
                        .and_then(|value| value.strip_prefix("bytes="))
                        .and_then(|value| value.split('-').next())
                        .and_then(|value| value.parse::<usize>().ok())
                } else {
                    None
                };

                let _ = match offset {
                    Some(start) if start < body.len() => {
                        let slice = &body[start..];
                        let header = format!(
                            "HTTP/1.1 206 Partial Content\r\nContent-Length: {}\r\nContent-Range: bytes {}-{}/{}\r\nConnection: close\r\n\r\n",
                            slice.len(),
                            start,
                            body.len() - 1,
                            body.len()
                        );
                        stream.write_all(header.as_bytes()).and_then(|_| stream.write_all(slice))
                    }
                    _ => {
                        let header = format!(
                            "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                            body.len()
                        );
                        stream.write_all(header.as_bytes()).and_then(|_| stream.write_all(&body))
                    }
                };
                stream.flush().ok();
            }
        });
        Server { port, ranges }
    }

    fn digest(bytes: &[u8]) -> String {
        let mut hasher = Sha256::new();
        hasher.update(bytes);
        format!("{:x}", hasher.finalize())
    }

    fn temp_dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("koesub-download-{name}-{}", std::process::id()));
        fs::remove_dir_all(&dir).ok();
        fs::create_dir_all(&dir).expect("create temp dir");
        dir
    }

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
        let ranges = server.ranges.lock().unwrap();
        assert_eq!(ranges.first().map(String::as_str), Some("bytes=50000-"));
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
