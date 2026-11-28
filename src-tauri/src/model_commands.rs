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
    /// The request was refused before any byte was transferred.
    Rejected,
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
    fn rejected(message: String) -> Self {
        Self {
            kind: DownloadFailureKind::Rejected,
            message,
        }
    }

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

#[derive(Serialize)]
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
        [] => Err(DownloadFailure::rejected(
            "缺少模型文件名。".to_string(),
        )),
        [single] => {
            validate_file_name(single).map_err(DownloadFailure::rejected)?;
            Ok(single)
        }
        rest => Err(DownloadFailure::rejected(format!(
            "这个变体包含 {} 个文件，下载器目前只支持单文件变体，因此没有下载任何文件。",
            rest.len()
        ))),
    }
}

fn resolve_directory(app: &AppHandle, raw: &str) -> Result<PathBuf, String> {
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

fn readable(bytes: u64) -> String {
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
pub async fn download_model(
    app: AppHandle,
    registry: State<'_, DownloadRegistry>,
    request: DownloadRequest,
) -> Result<DownloadOutcome, DownloadFailure> {
    let file_name = single_file_name(&request.files)?.to_string();
    let sha256 = request.sha256.trim().to_string();
    if sha256.is_empty() {
        return Err(DownloadFailure::rejected(
            "这个变体没有可核对的 SHA-256，下载保持禁用。".to_string(),
        ));
    }
    let directory =
        resolve_directory(&app, &request.directory).map_err(DownloadFailure::rejected)?;
    std::fs::create_dir_all(&directory).map_err(|error| {
        DownloadFailure::failed(format!("无法创建模型目录 {}：{error}", directory.display()))
    })?;
    ensure_free_space(&directory, request.size_bytes).map_err(DownloadFailure::failed)?;

    let cancel = registry
        .register(&request.model_id, &request.variant_id)
        .map_err(DownloadFailure::rejected)?;
    let part = directory.join(format!("{file_name}.part"));
    let final_path = directory.join(&file_name);

    let task_app = app.clone();
    let task_request = request.clone();
    let task_sha = sha256.clone();
    let task_cancel = Arc::clone(&cancel);
    let task_part = part.clone();
    let task_final = final_path.clone();

    // The last reported byte counts survive a pause, so cancelling does not
    // reset the progress bar to zero.
    let (result, last_downloaded, last_total) = tauri::async_runtime::spawn_blocking(move || {
        let model_id = task_request.model_id.clone();
        let variant_id = task_request.variant_id.clone();
        let mut last = (0u64, task_request.size_bytes);
        let outcome = {
            let mut emit = |phase: DownloadPhase, downloaded: u64, total: u64| {
                last = (downloaded, total);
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
        };
        (outcome, last.0, last.1)
    })
    .await
    .map_err(|error| DownloadFailure::failed(format!("下载任务异常终止：{error}")))?;

    registry.finish(&request.model_id, &request.variant_id);

    let actual = match result {
        Ok(actual) => actual,
        Err(error) => {
            let failure = DownloadFailure::from_error(&error);
            let state = match failure.kind {
                DownloadFailureKind::Cancelled => "cancelled",
                _ => "failed",
            };
            let _ = app.emit(
                PROGRESS_EVENT,
                progress_payload(
                    &request.model_id,
                    &request.variant_id,
                    last_downloaded,
                    last_total,
                    state,
                ),
            );
            match failure.kind {
                DownloadFailureKind::Cancelled => tracing::info!(
                    model_id = %request.model_id,
                    variant_id = %request.variant_id,
                    downloaded = last_downloaded,
                    total = last_total,
                    "model download paused by user"
                ),
                _ => tracing::warn!(
                    model_id = %request.model_id,
                    variant_id = %request.variant_id,
                    reason = %failure.message,
                    "model download failed"
                ),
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
    match state.inner() {
        DatabaseState::Ready(database) => {
            let files = database
                .with_connection(|conn| model_files::list(conn))
                .map_err(|error| format!("读取模型文件记录失败：{error}"))?;
            tracing::info!(count = files.len(), "loaded model files from sqlite");
            Ok(files)
        }
        DatabaseState::Failed(reason) => Err(format!("本地数据库不可用：{reason}")),
    }
}

/// Deletes the variant's files and its install records. Shared runtimes are not
/// touched: they live outside the model directory.
#[tauri::command]
pub fn remove_model_files(
    model_id: String,
    variant_id: String,
    directory: String,
    app: AppHandle,
    state: State<'_, DatabaseState>,
) -> Result<usize, String> {
    let directory = resolve_directory(&app, &directory)?;
    let database = match state.inner() {
        DatabaseState::Ready(database) => database,
        DatabaseState::Failed(reason) => return Err(format!("本地数据库不可用：{reason}")),
    };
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
    let removed = database
        .with_connection(|conn| model_files::delete_for_variant(conn, &model_id, &variant_id))
        .map_err(|error| format!("删除模型文件记录失败：{error}"))?;
    tracing::info!(%model_id, %variant_id, removed, "model files removed");
    Ok(removed)
}

#[cfg(test)]
mod tests {
    use super::*;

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
        assert!(matches!(error.kind, DownloadFailureKind::Rejected));
        assert!(
            error.message.contains("3 个文件"),
            "the message must say how many files: {}",
            error.message
        );
    }

    #[test]
    fn formats_sizes_for_the_error_message() {
        assert_eq!(readable(2_497_280_256), "2.3 GB");
        assert_eq!(readable(2_200_000), "2 MB");
    }
}
