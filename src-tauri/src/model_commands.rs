//! Tauri bridge for model files: download with resume, cancel, list and remove.
//!
//! Downloads run on the blocking pool because the HTTP client is blocking; the
//! UI learns about real byte counts through `model-download-progress` events
//! rather than a timer.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, State};

use crate::db::{model_files, DatabaseState};
use crate::downloads::{self, DownloadError, DownloadPhase};

pub const PROGRESS_EVENT: &str = "model-download-progress";

/// Which downloads are running right now, so a second click cannot start the
/// same variant twice and cancel can reach the worker.
#[derive(Default)]
pub struct DownloadRegistry {
    active: Mutex<HashMap<String, Arc<AtomicBool>>>,
}

impl DownloadRegistry {
    fn key(model_id: &str, variant_id: &str) -> String {
        format!("{model_id}::{variant_id}")
    }

    fn register(&self, model_id: &str, variant_id: &str) -> Result<Arc<AtomicBool>, String> {
        let mut active = self
            .active
            .lock()
            .map_err(|_| "下载状态不可用，请重启应用。".to_string())?;
        let key = Self::key(model_id, variant_id);
        if active.contains_key(&key) {
            return Err("这个变体正在下载中。".to_string());
        }
        let flag = Arc::new(AtomicBool::new(false));
        active.insert(key, Arc::clone(&flag));
        Ok(flag)
    }

    fn finish(&self, model_id: &str, variant_id: &str) {
        if let Ok(mut active) = self.active.lock() {
            active.remove(&Self::key(model_id, variant_id));
        }
    }

    fn cancel(&self, model_id: &str, variant_id: &str) -> bool {
        if let Ok(active) = self.active.lock() {
            if let Some(flag) = active.get(&Self::key(model_id, variant_id)) {
                flag.store(true, Ordering::Relaxed);
                return true;
            }
        }
        false
    }
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadRequest {
    pub model_id: String,
    pub variant_id: String,
    pub category: String,
    /// The user's model directory from settings; may start with `~`.
    pub directory: String,
    /// Every file the variant is made of. The downloader only installs a
    /// single-file variant, so more than one is refused instead of silently
    /// fetching the first file and calling the variant installed.
    pub files: Vec<String>,
    pub url: String,
    pub size_bytes: u64,
    pub sha256: String,
}

#[derive(Debug, Clone, Copy, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum DownloadFailureKind {
    /// The user cancelled: `.part` is kept and the variant is paused, not failed.
    Cancelled,
    /// A real error: network, disk, checksum or install record.
    Failed,
}

/// Typed rejection so the UI can tell a pause from a failure. A plain string
/// would force the frontend to match on message text.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadFailure {
    pub kind: DownloadFailureKind,
    pub message: String,
}

impl DownloadFailure {
    fn failed(message: String) -> Self {
        Self {
            kind: DownloadFailureKind::Failed,
            message,
        }
    }

    fn from_error(error: &DownloadError) -> Self {
        let kind = if *error == DownloadError::Cancelled {
            DownloadFailureKind::Cancelled
        } else {
            DownloadFailureKind::Failed
        };
        Self {
            kind,
            message: error.message(),
        }
    }
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ProgressPayload {
    model_id: String,
    variant_id: String,
    downloaded: u64,
    total: u64,
    /// `downloading` | `verifying` | `completed` | `failed` | `cancelled`
    /// (`cancelled` means paused: the bytes shown are on disk and resumable).
    state: &'static str,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadOutcome {
    pub model_id: String,
    pub variant_id: String,
    pub file_name: String,
    pub size_bytes: i64,
    pub sha256: String,
}

fn validate_file_name(name: &str) -> Result<(), String> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err("缺少模型文件名。".to_string());
    }
    if trimmed.contains('/') || trimmed.contains('\\') || trimmed.contains("..") {
        return Err(format!("模型文件名不能包含路径分隔符：{name}"));
    }
    Ok(())
}

/// Returns the single file this variant is made of. A multi-file variant is
/// refused before any transfer starts: downloading only its first file and then
/// writing an install record would claim a variant is ready when it is not.
fn single_file_name(files: &[String]) -> Result<&str, DownloadFailure> {
    match files {
        [] => Err(DownloadFailure::failed("缺少模型文件名。".to_string())),
        [single] => {
            validate_file_name(single).map_err(DownloadFailure::failed)?;
            Ok(single)
        }
        rest => Err(DownloadFailure::failed(format!(
            "这个变体包含 {} 个文件，下载器目前只支持单文件变体，因此没有下载任何文件。",
            rest.len()
        ))),
    }
}

pub(crate) fn resolve_directory<R: tauri::Runtime>(
    app: &AppHandle<R>,
    raw: &str,
) -> Result<PathBuf, String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("模型目录为空，请在设置中填写模型目录。".to_string());
    }
    let expanded = match trimmed.strip_prefix('~') {
        Some(rest) => {
            let home = app
                .path()
                .home_dir()
                .map_err(|error| format!("无法定位用户主目录：{error}"))?;
            let rest = rest.trim_start_matches('/').trim_start_matches('\\');
            if rest.is_empty() {
                home
            } else {
                home.join(rest)
            }
        }
        None => PathBuf::from(trimmed),
    };
    if !expanded.is_absolute() {
        return Err(format!(
            "模型目录必须是绝对路径，当前为 {trimmed}。请在设置中改用绝对路径。"
        ));
    }
    Ok(expanded)
}

/// The first-run model directory written the way this platform writes paths.
/// Settings store an absolute path, so Windows gets `C:\Users\…\KoeSubData\models`
/// instead of a `~` that only Unix shells expand.
#[tauri::command]
pub fn default_model_directory<R: tauri::Runtime>(app: AppHandle<R>) -> Result<String, String> {
    let home = app
        .path()
        .home_dir()
        .map_err(|error| format!("无法定位用户主目录：{error}"))?;
    Ok(home
        .join("KoeSubData")
        .join("models")
        .to_string_lossy()
        .into_owned())
}

pub(crate) fn readable(bytes: u64) -> String {
    const GB: f64 = 1024.0 * 1024.0 * 1024.0;
    const MB: f64 = 1024.0 * 1024.0;
    let value = bytes as f64;
    if value >= GB {
        format!("{:.1} GB", value / GB)
    } else {
        format!("{:.0} MB", value / MB)
    }
}

/// Refuses a download that cannot fit, instead of filling the disk and leaving a
/// truncated file behind.
fn ensure_free_space(directory: &Path, needed: u64) -> Result<(), String> {
    if needed == 0 {
        return Ok(());
    }
    let disks = sysinfo::Disks::new_with_refreshed_list();
    let target = disks
        .list()
        .iter()
        .filter(|disk| directory.starts_with(disk.mount_point()))
        .max_by_key(|disk| disk.mount_point().as_os_str().len());
    let Some(disk) = target else {
        // Unknown mount point: let the write report its own error.
        return Ok(());
    };
    let reserve = 512 * 1024 * 1024;
    if disk.available_space() < needed + reserve {
        return Err(format!(
            "磁盘空间不足：需要 {}，当前可用 {}。",
            readable(needed),
            readable(disk.available_space())
        ));
    }
    Ok(())
}

fn progress_payload(
    model_id: &str,
    variant_id: &str,
    downloaded: u64,
    total: u64,
    state: &'static str,
) -> ProgressPayload {
    ProgressPayload {
        model_id: model_id.to_string(),
        variant_id: variant_id.to_string(),
        downloaded,
        total,
        state,
    }
}

#[tauri::command]
pub async fn download_model<R: tauri::Runtime>(
    app: AppHandle<R>,
    registry: State<'_, DownloadRegistry>,
    request: DownloadRequest,
) -> Result<DownloadOutcome, DownloadFailure> {
    let file_name = single_file_name(&request.files)?.to_string();
    let sha256 = request.sha256.trim().to_string();
    if sha256.is_empty() {
        return Err(DownloadFailure::failed(
            "这个变体没有可核对的 SHA-256，下载保持禁用。".to_string(),
        ));
    }
    let directory = resolve_directory(&app, &request.directory).map_err(DownloadFailure::failed)?;
    std::fs::create_dir_all(&directory).map_err(|error| {
        DownloadFailure::failed(format!("无法创建模型目录 {}：{error}", directory.display()))
    })?;
    ensure_free_space(&directory, request.size_bytes).map_err(DownloadFailure::failed)?;

    let cancel = registry
        .register(&request.model_id, &request.variant_id)
        .map_err(DownloadFailure::failed)?;
    let part = directory.join(format!("{file_name}.part"));
    let final_path = directory.join(&file_name);

    let task_app = app.clone();
    let task_request = request.clone();
    let task_sha = sha256.clone();
    let task_cancel = Arc::clone(&cancel);
    let task_part = part.clone();
    let task_final = final_path.clone();

    let result = tauri::async_runtime::spawn_blocking(move || {
        let model_id = task_request.model_id.clone();
        let variant_id = task_request.variant_id.clone();
        let mut emit = |phase: DownloadPhase, downloaded: u64, total: u64| {
            let state = match phase {
                DownloadPhase::Downloading => "downloading",
                DownloadPhase::Verifying => "verifying",
            };
            let _ = task_app.emit(
                PROGRESS_EVENT,
                progress_payload(&model_id, &variant_id, downloaded, total, state),
            );
        };
        downloads::download_to_file(
            &task_request.url,
            &task_sha,
            task_request.size_bytes,
            &task_part,
            &task_final,
            &task_cancel,
            &mut emit,
        )
    })
    .await
    .map_err(|error| DownloadFailure::failed(format!("下载任务异常终止：{error}")))?;

    registry.finish(&request.model_id, &request.variant_id);

    let actual = match result {
        Ok(actual) => actual,
        Err(error) => {
            let failure = DownloadFailure::from_error(&error);
            let paused = matches!(failure.kind, DownloadFailureKind::Cancelled);
            // What a resume keeps is what is already on disk.
            let downloaded = std::fs::metadata(&part)
                .map(|meta| meta.len())
                .unwrap_or(0);
            let _ = app.emit(
                PROGRESS_EVENT,
                progress_payload(
                    &request.model_id,
                    &request.variant_id,
                    downloaded,
                    request.size_bytes,
                    if paused { "cancelled" } else { "failed" },
                ),
            );
            if paused {
                tracing::info!(
                    model_id = %request.model_id,
                    variant_id = %request.variant_id,
                    downloaded,
                    "model download paused by user"
                );
            } else {
                tracing::warn!(
                    model_id = %request.model_id,
                    variant_id = %request.variant_id,
                    reason = %failure.message,
                    "model download failed"
                );
            }
            return Err(failure);
        }
    };

    let size_bytes = std::fs::metadata(&final_path)
        .map(|meta| meta.len())
        .unwrap_or(0) as i64;
    let record = model_files::InstalledModelFile {
        model_id: request.model_id.clone(),
        variant_id: request.variant_id.clone(),
        category: request.category.clone(),
        file_name: file_name.clone(),
        size_bytes,
        sha256: actual.clone(),
        installed_at: String::new(),
    };
    match app.state::<DatabaseState>().inner() {
        DatabaseState::Ready(database) => database
            .with_connection(|conn| model_files::upsert(conn, &record))
            .map_err(|error| {
                DownloadFailure::failed(format!(
                    "模型已下载并校验，但安装记录写入失败：{error}（文件保留在 {}）",
                    final_path.display()
                ))
            })?,
        DatabaseState::Failed(reason) => {
            return Err(DownloadFailure::failed(format!(
                "模型已下载并校验，但本地数据库不可用，安装状态未记录：{reason}（文件保留在 {}）",
                final_path.display()
            )))
        }
    }

    let _ = app.emit(
        PROGRESS_EVENT,
        progress_payload(
            &request.model_id,
            &request.variant_id,
            size_bytes as u64,
            size_bytes as u64,
            "completed",
        ),
    );
    tracing::info!(
        model_id = %request.model_id,
        variant_id = %request.variant_id,
        size_bytes,
        path = %final_path.display(),
        "model installed"
    );

    Ok(DownloadOutcome {
        model_id: request.model_id,
        variant_id: request.variant_id,
        file_name,
        size_bytes,
        sha256: actual,
    })
}

#[tauri::command]
pub fn cancel_download(
    model_id: String,
    variant_id: String,
    registry: State<'_, DownloadRegistry>,
) -> bool {
    let cancelled = registry.cancel(&model_id, &variant_id);
    tracing::info!(%model_id, %variant_id, cancelled, "model download cancel requested");
    cancelled
}

#[tauri::command]
pub fn list_model_files(
    state: State<'_, DatabaseState>,
) -> Result<Vec<model_files::InstalledModelFile>, String> {
    state.inner().with(|database| {
        let files = database
            .with_connection(|conn| model_files::list(conn))
            .map_err(|error| format!("读取模型文件记录失败：{error}"))?;
        tracing::info!(count = files.len(), "loaded model files from sqlite");
        Ok(files)
    })
}

/// Deletes the variant's files and its install records. Shared runtimes are not
/// touched: they live outside the model directory.
#[tauri::command]
pub fn remove_model_files<R: tauri::Runtime>(
    model_id: String,
    variant_id: String,
    directory: String,
    app: AppHandle<R>,
    state: State<'_, DatabaseState>,
) -> Result<usize, String> {
    let directory = resolve_directory(&app, &directory)?;
    let removed = state.inner().with(|database| {
        let files = database
            .with_connection(|conn| model_files::list_for_variant(conn, &model_id, &variant_id))
            .map_err(|error| format!("读取模型文件记录失败：{error}"))?;
        for file in &files {
            let path = directory.join(&file.file_name);
            match std::fs::remove_file(&path) {
                Ok(()) => {}
                // A file the user already deleted must not block the cleanup.
                Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
                Err(error) => return Err(format!("无法删除 {}：{error}", path.display())),
            }
        }
        database
            .with_connection(|conn| model_files::delete_for_variant(conn, &model_id, &variant_id))
            .map_err(|error| format!("删除模型文件记录失败：{error}"))
    })?;
    tracing::info!(%model_id, %variant_id, removed, "model files removed");
    Ok(removed)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_support::{digest, serve, serve_paced, temp_dir};
    use std::time::Duration;
    use tauri::Manager;

    fn installed_rows<R: tauri::Runtime>(app: &tauri::App<R>) -> usize {
        match app.state::<DatabaseState>().inner() {
            DatabaseState::Ready(database) => database
                .with_connection(|conn| model_files::list(conn))
                .expect("list model files")
                .len(),
            DatabaseState::Failed(reason) => panic!("database unavailable: {reason}"),
        }
    }

    fn request(
        directory: &std::path::Path,
        url: String,
        files: &[&str],
        size_bytes: u64,
        sha256: &str,
    ) -> DownloadRequest {
        DownloadRequest {
            model_id: "qwen3-4b-gguf".to_string(),
            variant_id: "qwen3-4b-q4km".to_string(),
            category: "llm".to_string(),
            directory: directory.to_string_lossy().into_owned(),
            files: files.iter().map(|name| name.to_string()).collect(),
            url,
            size_bytes,
            sha256: sha256.to_string(),
        }
    }

    #[test]
    fn rejects_file_names_that_escape_the_model_directory() {
        assert!(validate_file_name("Qwen3-4B-Q4_K_M.gguf").is_ok());
        for bad in ["", "   ", "../model.bin", "sub/model.bin", "sub\\model.bin"] {
            assert!(
                validate_file_name(bad).is_err(),
                "{bad:?} must not be accepted"
            );
        }
    }

    #[test]
    fn refuses_variants_made_of_several_files() {
        let single = vec!["Qwen3-4B-Q4_K_M.gguf".to_string()];
        assert_eq!(
            single_file_name(&single).expect("single file variant"),
            "Qwen3-4B-Q4_K_M.gguf"
        );
        assert!(single_file_name(&[]).is_err());

        let several = vec![
            "model.safetensors".to_string(),
            "config.json".to_string(),
            "tokenizer.json".to_string(),
        ];
        let error = single_file_name(&several).expect_err("a multi-file variant must be refused");
        assert!(matches!(error.kind, DownloadFailureKind::Failed));
        assert!(
            error.message.contains("3 个文件"),
            "the message must say how many files: {}",
            error.message
        );
    }

    #[test]
    fn the_default_model_directory_is_absolute_and_named() {
        let app = crate::mock_app!();
        let directory = default_model_directory(app.handle().clone()).expect("home directory");
        let path = std::path::Path::new(&directory);
        assert!(path.is_absolute(), "{directory} must be absolute");
        assert_eq!(
            path.file_name().and_then(|name| name.to_str()),
            Some("models")
        );
        assert_eq!(
            path.parent()
                .and_then(|parent| parent.file_name())
                .and_then(|name| name.to_str()),
            Some("KoeSubData")
        );
    }

    #[test]
    fn formats_sizes_for_the_error_message() {
        assert_eq!(readable(2_497_280_256), "2.3 GB");
        assert_eq!(readable(2_200_000), "2 MB");
    }

    /// The claim the UI depends on: a cancel stops the transfer, keeps what is
    /// already on disk, writes no install record — and a second call resumes to
    /// a real install instead of starting over.
    #[test]
    fn a_cancel_is_a_resumable_pause_not_a_failure() {
        let body: Vec<u8> = (0..600_000u32).map(|index| (index % 251) as u8).collect();
        let sha256 = digest(&body);
        // 16 KiB every 25 ms: ~940 ms of transfer, so a cancel at 120 ms lands
        // in the middle of a genuinely running download with time to spare.
        let server = serve_paced(body.clone(), true, 16 * 1024, Duration::from_millis(25));
        let dir = temp_dir("command-cancel");
        let app = crate::mock_app!();
        let request = request(&dir, server.url(), &["model.bin"], body.len() as u64, &sha256);
        let part = dir.join("model.bin.part");
        let installed = dir.join("model.bin");

        // Cancel as soon as the transfer is demonstrably running: relying on a
        // fixed sleep makes the test fail on a loaded machine, where the cancel
        // thread can be scheduled after the whole download finished.
        let cancel_part = part.clone();
        let cancel_handle = app.handle().clone();
        let cancel = std::thread::spawn(move || {
            let deadline = std::time::Instant::now() + Duration::from_secs(10);
            while std::time::Instant::now() < deadline {
                let started = std::fs::metadata(&cancel_part)
                    .map(|meta| meta.len() > 0)
                    .unwrap_or(false);
                if started {
                    break;
                }
                std::thread::sleep(Duration::from_millis(2));
            }
            let registry = cancel_handle.state::<DownloadRegistry>();
            cancel_download(
                "qwen3-4b-gguf".to_string(),
                "qwen3-4b-q4km".to_string(),
                registry,
            )
        });

        let failure = tauri::async_runtime::block_on(download_model(
            app.handle().clone(),
            app.state::<DownloadRegistry>(),
            request.clone(),
        ))
        .expect_err("a cancelled download must not report success");

        assert!(
            cancel.join().expect("cancel thread"),
            "the cancel must reach the running download, not arrive after it"
        );
        assert!(
            matches!(failure.kind, DownloadFailureKind::Cancelled),
            "cancel must not be reported as a failure: {failure:?}"
        );
        let paused = std::fs::metadata(&part)
            .expect("the partial file must be kept for a resume")
            .len();
        assert!(
            paused > 0 && paused < body.len() as u64,
            "the pause must keep the bytes already on disk, kept {paused}"
        );
        assert!(
            !installed.exists(),
            "a partial download must never land under its final name"
        );
        assert_eq!(
            installed_rows(&app),
            0,
            "a cancelled download must not write an install record"
        );

        let outcome = tauri::async_runtime::block_on(download_model(
            app.handle().clone(),
            app.state::<DownloadRegistry>(),
            request,
        ))
        .expect("the resume must finish");

        assert_eq!(outcome.sha256, sha256);
        assert_eq!(std::fs::read(&installed).expect("installed file"), body);
        assert!(!part.exists(), "the partial file must be gone after the rename");
        assert_eq!(installed_rows(&app), 1, "the resume must record one install");
        std::fs::remove_dir_all(&dir).ok();
    }

    /// A multi-file variant must be refused before any byte is requested, so it
    /// can never be half-downloaded and still look installed.
    #[test]
    fn a_multi_file_variant_is_refused_before_any_transfer() {
        let body = vec![7u8; 4096];
        let sha256 = digest(&body);
        let server = serve(body.clone(), true);
        let dir = temp_dir("command-multi-file");
        let app = crate::mock_app!();
        let request = request(
            &dir,
            server.url(),
            &["model.safetensors", "config.json", "tokenizer.json"],
            body.len() as u64,
            &sha256,
        );

        let failure = tauri::async_runtime::block_on(download_model(
            app.handle().clone(),
            app.state::<DownloadRegistry>(),
            request,
        ))
        .expect_err("a multi-file variant must be refused");

        assert!(matches!(failure.kind, DownloadFailureKind::Failed));
        assert!(failure.message.contains("3 个文件"), "{}", failure.message);
        assert_eq!(
            server.requests(),
            0,
            "the refusal must happen before any HTTP request"
        );
        assert_eq!(
            std::fs::read_dir(&dir).expect("read model dir").count(),
            0,
            "a refused variant must not create any file"
        );
        assert_eq!(installed_rows(&app), 0);
        std::fs::remove_dir_all(&dir).ok();
    }

    /// Deleting a variant must touch only the files its install record names:
    /// another variant's weights in the same directory survive, and a recorded
    /// file the user already removed does not block the cleanup.
    #[test]
    fn removing_a_variant_leaves_files_it_did_not_install() {
        let dir = temp_dir("command-remove");
        let app = crate::mock_app!();
        let weights = dir.join("model.bin");
        let other_variant = dir.join("other-variant.bin");
        std::fs::write(&weights, b"weights").expect("write weights");
        std::fs::write(&other_variant, b"other").expect("write other variant");

        let database = match app.state::<DatabaseState>().inner() {
            DatabaseState::Ready(database) => database,
            DatabaseState::Failed(reason) => panic!("database unavailable: {reason}"),
        };
        // `already-gone.bin` is recorded but no longer on disk.
        for name in ["model.bin", "already-gone.bin"] {
            database
                .with_connection(|conn| {
                    model_files::upsert(
                        conn,
                        &model_files::InstalledModelFile {
                            model_id: "qwen3-4b-gguf".to_string(),
                            variant_id: "qwen3-4b-q4km".to_string(),
                            category: "llm".to_string(),
                            file_name: name.to_string(),
                            size_bytes: 7,
                            sha256: "0".repeat(64),
                            installed_at: String::new(),
                        },
                    )
                })
                .expect("record install");
        }

        let removed = remove_model_files(
            "qwen3-4b-gguf".to_string(),
            "qwen3-4b-q4km".to_string(),
            dir.to_string_lossy().into_owned(),
            app.handle().clone(),
            app.state::<DatabaseState>(),
        )
        .expect("remove variant files");

        assert_eq!(removed, 2, "both records are gone, the missing file included");
        assert!(!weights.exists(), "the recorded file must be deleted");
        assert!(
            other_variant.exists(),
            "a file this variant did not install must survive"
        );
        assert_eq!(installed_rows(&app), 0);
        std::fs::remove_dir_all(&dir).ok();
    }

    /// The other half of the claim: a real error is a failure, never a pause,
    /// and it leaves no half-verified file behind.
    #[test]
    fn a_checksum_mismatch_is_a_failure_with_no_leftovers() {
        let body = vec![3u8; 8192];
        let server = serve(body.clone(), true);
        let dir = temp_dir("command-checksum");
        let app = crate::mock_app!();
        let request = request(
            &dir,
            server.url(),
            &["model.bin"],
            body.len() as u64,
            &"0".repeat(64),
        );
        let part = dir.join("model.bin.part");
        let installed = dir.join("model.bin");

        let failure = tauri::async_runtime::block_on(download_model(
            app.handle().clone(),
            app.state::<DownloadRegistry>(),
            request,
        ))
        .expect_err("a wrong digest must fail");

        assert!(matches!(failure.kind, DownloadFailureKind::Failed));
        assert!(failure.message.contains("SHA-256"), "{}", failure.message);
        assert!(
            !part.exists() && !installed.exists(),
            "a corrupt download must leave neither file behind"
        );
        assert_eq!(installed_rows(&app), 0);
        std::fs::remove_dir_all(&dir).ok();
    }
}
