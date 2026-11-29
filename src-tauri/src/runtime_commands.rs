//! One-click local runtimes: download the pinned archive, verify it, unpack it
//! into the app's data directory, and record what is actually on disk.
//!
//! The download itself is `downloads::download_to_file`, so a retry resumes and
//! a digest mismatch deletes the archive. Extraction goes to a hidden staging
//! directory and is renamed into place only after every expected binary exists,
//! so a failed install never leaves a runnable-looking half directory.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use flate2::read::GzDecoder;
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};

use crate::db::{runtimes as runtime_rows, DatabaseState};
use crate::downloads::{self, DownloadError, DownloadPhase};
use crate::runtimes::{
    self, ArchiveKind, DownloadSource, RuntimeAsset, RuntimeComponent, RuntimeFile,
};

pub const PROGRESS_EVENT: &str = "runtime-install-progress";

/// Which installs are running now, so a second click cannot start the same
/// component twice and cancel can reach the worker.
#[derive(Default)]
pub struct RuntimeRegistry {
    active: Mutex<HashMap<String, Arc<AtomicBool>>>,
}

impl RuntimeRegistry {
    fn register(&self, component_id: &str) -> Result<Arc<AtomicBool>, String> {
        let mut active = self
            .active
            .lock()
            .map_err(|_| "运行时安装状态不可用，请重启应用。".to_string())?;
        if active.contains_key(component_id) {
            return Err("这个运行时正在安装中。".to_string());
        }
        let flag = Arc::new(AtomicBool::new(false));
        active.insert(component_id.to_string(), Arc::clone(&flag));
        Ok(flag)
    }

    fn finish(&self, component_id: &str) {
        if let Ok(mut active) = self.active.lock() {
            active.remove(component_id);
        }
    }

    fn cancel(&self, component_id: &str) -> bool {
        if let Ok(active) = self.active.lock() {
            if let Some(flag) = active.get(component_id) {
                flag.store(true, Ordering::Relaxed);
                return true;
            }
        }
        false
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum RuntimeFailureKind {
    /// The user cancelled: the partial archive is kept and resumable.
    Cancelled,
    Failed,
}

/// Typed rejection so the UI can tell a cancel from a failure without matching
/// on message text.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RuntimeFailure {
    pub kind: RuntimeFailureKind,
    pub message: String,
}

fn failed(message: impl Into<String>) -> RuntimeFailure {
    RuntimeFailure {
        kind: RuntimeFailureKind::Failed,
        message: message.into(),
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum RuntimeStatus {
    Installed,
    /// A record exists but the binaries are gone: the app must not claim it runs.
    Missing,
    NotInstalled,
    /// This platform has no pinned archive, so the button stays disabled.
    Unsupported,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RuntimeView {
    pub id: String,
    pub name: String,
    pub version: String,
    pub license: String,
    pub summary: String,
    pub source_url: String,
    pub platform: Option<String>,
    pub download_bytes: Option<u64>,
    /// Why this platform cannot install, when it cannot.
    pub platform_note: Option<String>,
    pub status: RuntimeStatus,
    pub installed_path: Option<String>,
    pub installed_bytes: Option<u64>,
    pub installed_at: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ProgressPayload {
    component_id: String,
    version: String,
    downloaded: u64,
    total: u64,
    /// `downloading` | `verifying` | `installing`
    stage: &'static str,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum InstallStage {
    Downloading,
    Verifying,
    Installing,
}

/// Everything one install needs, borrowed from the catalogue so tests can feed
/// a local file without inventing a `'static` entry.
pub struct InstallSpec<'a> {
    pub id: &'a str,
    pub version: &'a str,
    /// Every download this component needs. All of them must verify before
    /// anything is installed, and all of them live in one version directory.
    pub files: &'a [RuntimeFile],
    pub binaries: &'a [&'a str],
    pub source: DownloadSource,
}

impl<'a> InstallSpec<'a> {
    fn from_asset(
        component: &'a RuntimeComponent,
        asset: &'a RuntimeAsset,
        source: DownloadSource,
    ) -> Self {
        Self {
            id: component.id,
            version: component.version,
            files: asset.files,
            binaries: asset.binaries,
            source,
        }
    }
}

#[derive(Debug)]
pub struct InstalledFiles {
    pub path: PathBuf,
    pub bytes: u64,
}

fn download_message(error: &DownloadError) -> String {
    match error {
        DownloadError::Io(reason) => format!("写入运行时归档失败：{reason}"),
        other => other.message(),
    }
}

/// Downloads, verifies, unpacks and renames one runtime component.
pub fn install_archive(
    spec: &InstallSpec<'_>,
    runtime_root: &Path,
    cancel: &AtomicBool,
    report: &mut dyn FnMut(InstallStage, u64, u64),
) -> Result<InstalledFiles, RuntimeFailure> {
    let component_dir = runtime_root.join(spec.id);
    std::fs::create_dir_all(&component_dir).map_err(|error| {
        failed(format!(
            "无法创建运行时目录 {}：{error}",
            component_dir.display()
        ))
    })?;
    let target = component_dir.join(spec.version);
    let staging = component_dir.join(format!(".staging-{}", spec.version));
    let total_bytes: u64 = spec.files.iter().map(|file| file.size_bytes).sum();

    std::fs::remove_dir_all(&staging).ok();
    std::fs::create_dir_all(&staging).map_err(|error| {
        failed(format!("无法创建暂存目录 {}：{error}", staging.display()))
    })?;

    let mut verified: Vec<PathBuf> = Vec::new();
    let mut already_bytes = 0u64;
    for file in spec.files {
        let part_path = component_dir.join(format!("{}.part", file.asset_name));
        let ready_path = component_dir.join(file.asset_name);
        // Progress covers the whole component, so two files do not reset the bar.
        let base = already_bytes;
        let reported_total = total_bytes.max(1);
        let downloaded = {
            let mut on_download = |phase: DownloadPhase, downloaded: u64, _total: u64| {
                let stage = match phase {
                    DownloadPhase::Downloading => InstallStage::Downloading,
                    DownloadPhase::Verifying => InstallStage::Verifying,
                };
                report(stage, base + downloaded.min(file.size_bytes), reported_total);
            };
            downloads::download_to_file(
                runtimes::url_for(file, spec.source),
                file.sha256,
                file.size_bytes,
                &part_path,
                &ready_path,
                cancel,
                &mut on_download,
            )
        };
        downloaded.map_err(|error| match error {
            DownloadError::Cancelled => RuntimeFailure {
                kind: RuntimeFailureKind::Cancelled,
                message: "安装已取消，已下载的部分保留，可以稍后继续。".to_string(),
            },
            other => failed(download_message(&other)),
        })?;
        already_bytes += file.size_bytes;
        verified.push(ready_path);
    }

    report(InstallStage::Installing, total_bytes, total_bytes);
    for (file, ready_path) in spec.files.iter().zip(&verified) {
        match file.archive {
            // A raw asset is already the binary upstream publishes.
            ArchiveKind::Raw => {
                let out = staging.join(file.name);
                if let Err(error) = std::fs::rename(ready_path, &out) {
                    discard(&staging, &verified);
                    return Err(failed(format!("无法放入 {}：{error}", file.name)));
                }
                if let Err(error) = make_executable(&out) {
                    discard(&staging, &verified);
                    return Err(failed(error));
                }
            }
            kind => {
                if let Err(error) = extract_archive(ready_path, kind, &staging) {
                    discard(&staging, &verified);
                    return Err(failed(error));
                }
                std::fs::remove_file(ready_path).ok();
            }
        }
    }

    for binary in spec.binaries {
        let path = staging.join(binary);
        if !path.is_file() {
            discard(&staging, &verified);
            return Err(failed(format!(
                "归档里没有 {binary}，这次安装没有完成，也没有留下半套运行时。"
            )));
        }
        if let Err(error) = make_executable(&path) {
            discard(&staging, &verified);
            return Err(failed(error));
        }
    }

    if target.exists() {
        std::fs::remove_dir_all(&target).map_err(|error| {
            failed(format!("无法替换旧的运行时 {}：{error}", target.display()))
        })?;
    }
    std::fs::rename(&staging, &target).map_err(|error| {
        failed(format!(
            "无法把运行时移动到 {}：{error}",
            target.display()
        ))
    })?;
    for ready_path in &verified {
        std::fs::remove_file(ready_path).ok();
    }

    let bytes = directory_bytes(&target);
    tracing::info!(component = spec.id, version = spec.version, bytes, "runtime installed");
    Ok(InstalledFiles {
        path: target,
        bytes,
    })
}

/// Removes a half-finished staging directory and every downloaded file, so a
/// refused install leaves nothing a later run could mistake for progress.
fn discard(staging: &Path, verified: &[PathBuf]) {
    std::fs::remove_dir_all(staging).ok();
    for path in verified {
        std::fs::remove_file(path).ok();
    }
}

fn extract_archive(archive: &Path, kind: ArchiveKind, destination: &Path) -> Result<(), String> {
    std::fs::create_dir_all(destination)
        .map_err(|error| format!("无法创建解压目录：{error}"))?;
    match kind {
        ArchiveKind::TarGz => extract_tar_gz(archive, destination)?,
        ArchiveKind::Zip => extract_zip(archive, destination)?,
        // Raw assets never reach here: the install moves them into place.
        ArchiveKind::Raw => return Err("原始可执行文件不是归档，无需解压。".to_string()),
    }
    flatten_single_directory(destination)
}

fn extract_tar_gz(archive: &Path, destination: &Path) -> Result<(), String> {
    let file = std::fs::File::open(archive)
        .map_err(|error| format!("无法读取归档 {}：{error}", archive.display()))?;
    let decoder = GzDecoder::new(file);
    let mut bundle = tar::Archive::new(decoder);
    for entry in bundle.entries().map_err(|error| format!("归档损坏：{error}"))? {
        let mut entry = entry.map_err(|error| format!("归档损坏：{error}"))?;
        let name = entry
            .path()
            .map(|path| path.display().to_string())
            .unwrap_or_else(|_| "<无法读取的条目>".to_string());
        // `unpack_in` refuses absolute paths, `..` and links pointing outside,
        // so an archive can never write outside the staging directory. A refusal
        // fails the install instead of silently skipping an entry.
        let unpacked = entry
            .unpack_in(destination)
            .map_err(|error| format!("解压 {} 失败：{error}", archive.display()))?;
        if !unpacked {
            return Err(format!(
                "归档里的 {name} 指向解压目录之外，已拒绝安装。"
            ));
        }
    }
    Ok(())
}

fn extract_zip(archive: &Path, destination: &Path) -> Result<(), String> {
    let file = std::fs::File::open(archive)
        .map_err(|error| format!("无法读取归档 {}：{error}", archive.display()))?;
    let mut bundle = zip::ZipArchive::new(file).map_err(|error| format!("归档损坏：{error}"))?;
    for index in 0..bundle.len() {
        let mut entry = bundle
            .by_index(index)
            .map_err(|error| format!("归档损坏：{error}"))?;
        let Some(relative) = entry.enclosed_name().map(|path| path.to_path_buf()) else {
            return Err(format!(
                "归档里的 {name} 指向目录之外，已拒绝解压。",
                name = entry.name()
            ));
        };
        let out = destination.join(relative);
        if entry.is_dir() {
            std::fs::create_dir_all(&out).map_err(|error| format!("无法创建目录：{error}"))?;
            continue;
        }
        if let Some(parent) = out.parent() {
            std::fs::create_dir_all(parent).map_err(|error| format!("无法创建目录：{error}"))?;
        }
        let mut writer =
            std::fs::File::create(&out).map_err(|error| format!("无法写入 {}：{error}", out.display()))?;
        std::io::copy(&mut entry, &mut writer)
            .map_err(|error| format!("解压 {} 失败：{error}", out.display()))?;
    }
    Ok(())
}

/// Upstream archives wrap everything in one version directory. Installing keeps
/// a flat `llama-server` at the root so the app can call it by name.
fn flatten_single_directory(root: &Path) -> Result<(), String> {
    let entries: Vec<PathBuf> = std::fs::read_dir(root)
        .map_err(|error| format!("无法读取解压目录：{error}"))?
        .flatten()
        .map(|entry| entry.path())
        .collect();
    if entries.len() != 1 || !entries[0].is_dir() {
        return Ok(());
    }
    let wrapper = &entries[0];
    let children: Vec<PathBuf> = std::fs::read_dir(wrapper)
        .map_err(|error| format!("无法读取解压目录：{error}"))?
        .flatten()
        .map(|entry| entry.path())
        .collect();
    for child in children {
        let Some(name) = child.file_name() else { continue };
        let to = root.join(name);
        if to.exists() {
            return Err(format!("解压结果里有重名条目：{}", to.display()));
        }
        std::fs::rename(&child, &to)
            .map_err(|error| format!("无法整理解压结果：{error}"))?;
    }
    std::fs::remove_dir(wrapper).map_err(|error| format!("无法整理解压结果：{error}"))?;
    Ok(())
}

#[cfg(unix)]
fn make_executable(path: &Path) -> Result<(), String> {
    use std::os::unix::fs::PermissionsExt;
    let mut permissions = std::fs::metadata(path)
        .map_err(|error| format!("无法读取 {}：{error}", path.display()))?
        .permissions();
    permissions.set_mode(0o755);
    std::fs::set_permissions(path, permissions)
        .map_err(|error| format!("无法给 {} 添加执行权限：{error}", path.display()))
}

/// Windows ignores the mode bits; the `.exe` extension is what runs.
#[cfg(not(unix))]
fn make_executable(_path: &Path) -> Result<(), String> {
    Ok(())
}

fn directory_bytes(root: &Path) -> u64 {
    let Ok(entries) = std::fs::read_dir(root) else {
        return 0;
    };
    let mut total = 0;
    for entry in entries.flatten() {
        let path = entry.path();
        match entry.metadata() {
            Ok(meta) if meta.is_dir() => total += directory_bytes(&path),
            Ok(meta) => total += meta.len(),
            Err(_) => {}
        }
    }
    total
}

fn runtime_root<R: tauri::Runtime>(app: &AppHandle<R>) -> Result<PathBuf, String> {
    let data = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("无法定位应用数据目录：{error}"))?;
    Ok(data.join("runtimes"))
}

fn view_for(
    component: &'static RuntimeComponent,
    row: Option<&runtime_rows::InstalledRuntime>,
    asset: Result<&'static RuntimeAsset, String>,
) -> RuntimeView {
    let (platform, download_bytes, platform_note) = match &asset {
        Ok(found) => (
            Some(found.platform.to_string()),
            Some(found.download_bytes()),
            None,
        ),
        Err(note) => (None, None, Some(note.clone())),
    };
    let pinned = asset.ok();
    let mut status = if pinned.is_some() {
        RuntimeStatus::NotInstalled
    } else {
        RuntimeStatus::Unsupported
    };
    let mut installed_path = None;
    let mut installed_bytes = None;
    let mut installed_at = None;

    if let Some(row) = row {
        let path = PathBuf::from(&row.path);
        let binaries_present = match pinned {
            Some(found) => found.binaries.iter().all(|name| path.join(name).is_file()),
            None => path.is_dir(),
        };
        status = if binaries_present {
            RuntimeStatus::Installed
        } else {
            RuntimeStatus::Missing
        };
        installed_path = Some(row.path.clone());
        installed_bytes = Some(row.bytes.max(0) as u64);
        installed_at = Some(row.installed_at.clone());
    }

    RuntimeView {
        id: component.id.to_string(),
        name: component.name.to_string(),
        version: component.version.to_string(),
        license: component.license.to_string(),
        summary: component.summary.to_string(),
        source_url: component.source_url.to_string(),
        platform,
        download_bytes,
        platform_note,
        status,
        installed_path,
        installed_bytes,
        installed_at,
    }
}

fn read_rows(database: &DatabaseState) -> Result<Vec<runtime_rows::InstalledRuntime>, String> {
    database.with(|db| {
        db.with_connection(|conn| runtime_rows::list(conn))
            .map_err(|error| format!("读取运行时安装记录失败：{error}"))
    })
}

#[tauri::command]
pub fn list_runtimes(database: State<'_, DatabaseState>) -> Result<Vec<RuntimeView>, String> {
    let rows = read_rows(database.inner())?;
    Ok(runtimes::COMPONENTS
        .iter()
        .map(|component| {
            let row = rows.iter().find(|row| row.id == component.id);
            let asset = runtimes::asset_for(
                component,
                std::env::consts::OS,
                std::env::consts::ARCH,
            );
            view_for(component, row, asset)
        })
        .collect())
}

/// Installs one runtime component. `source` is `official` or `mirror`; an
/// unknown value is refused instead of falling back quietly.
#[tauri::command]
pub async fn install_runtime<R: tauri::Runtime>(
    app: AppHandle<R>,
    registry: State<'_, RuntimeRegistry>,
    component_id: String,
    source: String,
) -> Result<RuntimeView, RuntimeFailure> {
    let source = DownloadSource::parse(&source).map_err(failed)?;
    let (component, asset) = runtimes::host_asset(&component_id).map_err(failed)?;
    let root = runtime_root(&app).map_err(failed)?;
    let cancel = registry.register(component.id).map_err(failed)?;

    let spec = InstallSpec::from_asset(component, asset, source);
    let task_app = app.clone();
    let task_cancel = Arc::clone(&cancel);
    let task_id = component.id.to_string();
    let task_version = component.version.to_string();

    let result = tauri::async_runtime::spawn_blocking(move || {
        let mut report = |stage: InstallStage, downloaded: u64, total: u64| {
            let payload = ProgressPayload {
                component_id: task_id.clone(),
                version: task_version.clone(),
                downloaded,
                total,
                stage: match stage {
                    InstallStage::Downloading => "downloading",
                    InstallStage::Verifying => "verifying",
                    InstallStage::Installing => "installing",
                },
            };
            let _ = task_app.emit(PROGRESS_EVENT, payload);
        };
        install_archive(&spec, &root, &task_cancel, &mut report)
    })
    .await
    .map_err(|error| failed(format!("安装任务异常终止：{error}")));

    registry.finish(component.id);
    let files = result??;

    let record = runtime_rows::InstalledRuntime {
        id: component.id.to_string(),
        version: component.version.to_string(),
        path: files.path.to_string_lossy().into_owned(),
        bytes: files.bytes as i64,
        sha256: asset.digests(),
        source_url: component.source_url.to_string(),
        installed_at: String::new(),
    };
    app.state::<DatabaseState>().with(|db| {
        db.with_connection(|conn| runtime_rows::upsert(conn, &record))
            .map_err(|error| {
                format!(
                    "运行时已解压到 {}，但安装记录写入失败：{error}",
                    files.path.display()
                )
            })
    })
    .map_err(failed)?;

    let stored = app
        .state::<DatabaseState>()
        .with(|db| {
            db.with_connection(|conn| runtime_rows::find(conn, component.id))
                .map_err(|error| format!("读取运行时安装记录失败：{error}"))
        })
        .map_err(failed)?
        .ok_or_else(|| failed("安装记录写入后无法读回，请重新打开设置页确认状态。"))?;

    let asset_for_platform =
        runtimes::asset_for(component, std::env::consts::OS, std::env::consts::ARCH);
    Ok(view_for(component, Some(&stored), asset_for_platform))
}

#[tauri::command]
pub fn cancel_runtime_install(
    component_id: String,
    registry: State<'_, RuntimeRegistry>,
) -> bool {
    let cancelled = registry.cancel(&component_id);
    tracing::info!(%component_id, cancelled, "runtime install cancel requested");
    cancelled
}

/// Removes one installed runtime and its row. Only a directory inside the
/// app's own runtime root is ever deleted.
#[tauri::command]
pub fn remove_runtime<R: tauri::Runtime>(
    app: AppHandle<R>,
    database: State<'_, DatabaseState>,
    component_id: String,
) -> Result<(), String> {
    let row = database
        .inner()
        .with(|db| {
            db.with_connection(|conn| runtime_rows::find(conn, &component_id))
                .map_err(|error| format!("读取运行时安装记录失败：{error}"))
        })?
        .ok_or_else(|| "这个运行时没有安装记录，没有删除任何文件。".to_string())?;

    let root = runtime_root(&app)?;
    let path = PathBuf::from(&row.path);
    if !path.starts_with(&root) {
        return Err(format!(
            "安装记录里的路径不在运行时目录内：{}，因此没有删除任何文件。",
            path.display()
        ));
    }
    if path.exists() {
        std::fs::remove_dir_all(&path)
            .map_err(|error| format!("删除 {} 失败：{error}", path.display()))?;
    }
    if let Some(parent) = path.parent() {
        std::fs::remove_dir(parent).ok();
    }
    database.inner().with(|db| {
        db.with_connection(|conn| runtime_rows::delete(conn, &component_id))
            .map_err(|error| format!("删除安装记录失败：{error}"))
            .map(|_| ())
    })?;
    tracing::info!(%component_id, path = %path.display(), "runtime removed");
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_support::{digest, serve, temp_dir};
    use std::io::Write;

    fn tarball(files: &[(&str, &[u8])]) -> Vec<u8> {
        let encoder = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::default());
        let mut builder = tar::Builder::new(encoder);
        for (name, body) in files {
            let mut header = tar::Header::new_gnu();
            header.set_size(body.len() as u64);
            header.set_mode(0o644);
            header.set_cksum();
            builder
                .append_data(&mut header, name, &mut &body[..])
                .expect("append tar entry");
        }
        builder
            .into_inner()
            .expect("finish tar")
            .finish()
            .expect("finish gzip")
    }

    fn zipball(files: &[(&str, &[u8])]) -> Vec<u8> {
        let mut writer = zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
        let options = zip::write::SimpleFileOptions::default()
            .compression_method(zip::CompressionMethod::Deflated);
        for (name, body) in files {
            writer.start_file(*name, options).expect("start zip entry");
            writer.write_all(body).expect("write zip entry");
        }
        writer.finish().expect("finish zip").into_inner()
    }

    /// `tar::Builder::append_data` refuses `..`, so the hostile entry is written
    /// through the raw header — the same bytes an attacker could publish.
    fn hostile_tarball(name: &[u8], body: &[u8]) -> Vec<u8> {
        let encoder = flate2::write::GzEncoder::new(Vec::new(), flate2::Compression::default());
        let mut builder = tar::Builder::new(encoder);
        let mut header = tar::Header::new_gnu();
        header.set_size(body.len() as u64);
        header.set_mode(0o644);
        let raw = &mut header.as_old_mut().name;
        raw[..name.len()].copy_from_slice(name);
        header.set_cksum();
        builder
            .append(&header, body)
            .expect("append hostile entry");
        builder
            .into_inner()
            .expect("finish tar")
            .finish()
            .expect("finish gzip")
    }

    /// The catalogue stores `'static` strings; tests build them from mock server
    /// URLs, which only live for the test. One leak per test is the price of
    /// reusing the real catalogue type instead of a lookalike.
    fn leaked(value: &str) -> &'static str {
        Box::leak(value.to_string().into_boxed_str())
    }

    fn file(url: &str, sha256: &str, size: u64, archive: ArchiveKind) -> RuntimeFile {
        RuntimeFile {
            asset_name: "llama.tar",
            name: "llama.tar",
            url: leaked(url),
            mirror_url: leaked(url),
            sha256: leaked(sha256),
            size_bytes: size,
            archive,
        }
    }

    fn spec<'a>(files: &'a [RuntimeFile], binaries: &'a [&'a str]) -> InstallSpec<'a> {
        InstallSpec {
            id: "llama-cpp",
            version: "b12843",
            files,
            binaries,
            source: DownloadSource::Official,
        }
    }

    #[test]
    fn a_tarball_installs_flat_with_an_executable_binary() {
        let body = tarball(&[
            ("llama-b12843/llama-server", b"#!/bin/sh\necho server\n"),
            ("llama-b12843/llama-cli", b"#!/bin/sh\necho cli\n"),
            ("llama-b12843/LICENSE", b"MIT"),
        ]);
        let server = serve(body.clone(), true);
        let root = temp_dir("runtime-tar");
        let cancel = AtomicBool::new(false);
        let mut stages = Vec::new();

        let files = [file(
            &server.url(),
            &digest(&body),
            body.len() as u64,
            ArchiveKind::TarGz,
        )];
        let installed = install_archive(
            &spec(&files, &["llama-server", "llama-cli"]),
            &root,
            &cancel,
            &mut |stage, _, _| stages.push(stage),
        )
        .expect("install from tarball");

        assert_eq!(
            installed.path,
            root.join("llama-cpp").join("b12843"),
            "the install lives under the component and version"
        );
        assert!(installed.path.join("llama-server").is_file());
        assert!(installed.path.join("LICENSE").is_file());
        assert!(
            !installed.path.join("llama-b12843").exists(),
            "the upstream wrapper directory must be flattened away"
        );
        assert!(installed.bytes > 0, "installed size is measured from disk");
        assert!(
            !installed.path.parent().expect("parent").join("llama.tar").exists(),
            "the archive is removed after a successful install"
        );
        assert!(stages.contains(&InstallStage::Installing));
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = std::fs::metadata(installed.path.join("llama-server"))
                .expect("metadata")
                .permissions()
                .mode();
            assert_eq!(mode & 0o777, 0o755, "the binary must be executable");
        }
        std::fs::remove_dir_all(&root).ok();
    }

    #[test]
    fn a_zip_installs_without_a_wrapper_directory() {
        let body = zipball(&[
            ("llama-server.exe", b"MZ fake"),
            ("llama-cli.exe", b"MZ fake"),
            ("ggml-base.dll", b"dll"),
        ]);
        let server = serve(body.clone(), true);
        let root = temp_dir("runtime-zip");
        let cancel = AtomicBool::new(false);

        let files = [file(
            &server.url(),
            &digest(&body),
            body.len() as u64,
            ArchiveKind::Zip,
        )];
        let installed = install_archive(
            &spec(&files, &["llama-server.exe", "llama-cli.exe"]),
            &root,
            &cancel,
            &mut |_, _, _| {},
        )
        .expect("install from zip");

        assert!(installed.path.join("llama-server.exe").is_file());
        assert!(installed.path.join("ggml-base.dll").is_file());
        std::fs::remove_dir_all(&root).ok();
    }

    #[test]
    fn an_archive_without_the_expected_binary_is_refused() {
        let body = tarball(&[("llama-b12843/readme.txt", b"no binaries here")]);
        let server = serve(body.clone(), true);
        let root = temp_dir("runtime-missing-binary");
        let cancel = AtomicBool::new(false);

        let files = [file(
            &server.url(),
            &digest(&body),
            body.len() as u64,
            ArchiveKind::TarGz,
        )];
        let error = install_archive(
            &spec(&files, &["llama-server"]),
            &root,
            &cancel,
            &mut |_, _, _| {},
        )
        .expect_err("a missing binary must fail the install");

        assert_eq!(error.kind, RuntimeFailureKind::Failed);
        assert!(error.message.contains("llama-server"), "{}", error.message);
        assert!(
            !root.join("llama-cpp").join("b12843").exists(),
            "no half install may be left behind"
        );
        assert!(
            !root
                .join("llama-cpp")
                .join(".staging-b12843")
                .exists(),
            "staging is cleaned up"
        );
        std::fs::remove_dir_all(&root).ok();
    }

    #[test]
    fn an_entry_pointing_outside_the_staging_directory_is_refused() {
        let body = hostile_tarball(b"../escaped", b"nope");
        let server = serve(body.clone(), true);
        let root = temp_dir("runtime-escape");
        let cancel = AtomicBool::new(false);

        let files = [file(
            &server.url(),
            &digest(&body),
            body.len() as u64,
            ArchiveKind::TarGz,
        )];
        let error = install_archive(
            &spec(&files, &["llama-server"]),
            &root,
            &cancel,
            &mut |_, _, _| {},
        )
        .expect_err("a traversal entry must be refused");

        assert_eq!(error.kind, RuntimeFailureKind::Failed);
        assert!(!root.join("escaped").exists());
        assert!(!root.join("llama-cpp").join("escaped").exists());
        std::fs::remove_dir_all(&root).ok();
    }

    #[test]
    fn a_checksum_mismatch_leaves_no_install_and_no_archive() {
        let body = tarball(&[("llama-server", b"#!/bin/sh\n")]);
        let server = serve(body.clone(), true);
        let root = temp_dir("runtime-checksum");
        let cancel = AtomicBool::new(false);

        let files = [file(
            &server.url(),
            &"0".repeat(64),
            body.len() as u64,
            ArchiveKind::TarGz,
        )];
        let error = install_archive(
            &spec(&files, &["llama-server"]),
            &root,
            &cancel,
            &mut |_, _, _| {},
        )
        .expect_err("a wrong digest must fail");

        assert!(error.message.contains("SHA-256"), "{}", error.message);
        assert!(!root.join("llama-cpp").join("b12843").exists());
        assert!(!root.join("llama-cpp").join("llama.tar").exists());
        std::fs::remove_dir_all(&root).ok();
    }

    #[test]
    fn a_cancel_is_reported_as_a_cancel_and_keeps_the_partial_archive() {
        let body = tarball(&[("llama-server", b"#!/bin/sh\n")]);
        let server = serve(body.clone(), true);
        let root = temp_dir("runtime-cancel");
        let cancel = AtomicBool::new(true);

        let files = [file(
            &server.url(),
            &digest(&body),
            body.len() as u64,
            ArchiveKind::TarGz,
        )];
        let error = install_archive(
            &spec(&files, &["llama-server"]),
            &root,
            &cancel,
            &mut |_, _, _| {},
        )
        .expect_err("a cancelled install must not report success");

        assert_eq!(error.kind, RuntimeFailureKind::Cancelled);
        assert!(!root.join("llama-cpp").join("b12843").exists());
        std::fs::remove_dir_all(&root).ok();
    }

    /// Network check, not part of the default run:
    /// `cargo test --lib --ignored network`.
    ///
    /// Installs the pinned GitHub archive and executes the extracted binary, so
    /// the catalogued digest, TLS, unpacking and the executable bit are all
    /// verified against the real release rather than a fixture.
    #[test]
    #[ignore = "requires network; installs the real llama.cpp build"]
    fn network_installs_the_pinned_llama_cpp_archive() {
        let (component, asset) = runtimes::host_asset("llama-cpp").expect("host build is pinned");
        let root = temp_dir("runtime-network");
        let spec = InstallSpec::from_asset(component, asset, DownloadSource::Official);

        let installed = install_archive(&spec, &root, &AtomicBool::new(false), &mut |_, _, _| {})
            .expect("the pinned archive installs");

        let binary = installed.path.join(asset.binaries[0]);
        assert!(binary.is_file(), "{} must exist", binary.display());
        let output = std::process::Command::new(&binary)
            .arg("--version")
            .output()
            .expect("the installed binary must be executable");
        let combined = format!(
            "{}{}",
            String::from_utf8_lossy(&output.stdout),
            String::from_utf8_lossy(&output.stderr)
        );
        assert!(
            combined.to_lowercase().contains("version"),
            "unexpected --version output: {combined}"
        );
        std::fs::remove_dir_all(&root).ok();
    }

    /// FFmpeg through the China mirror: two raw executables, both digests
    /// checked, both runnable afterwards.
    #[test]
    #[ignore = "requires network; installs the real FFmpeg build through the mirror"]
    fn network_installs_ffmpeg_through_the_mirror() {
        let (component, asset) = runtimes::host_asset("ffmpeg").expect("host build is pinned");
        let root = temp_dir("runtime-network-ffmpeg");
        let spec = InstallSpec::from_asset(component, asset, DownloadSource::Mirror);

        let installed = install_archive(&spec, &root, &AtomicBool::new(false), &mut |_, _, _| {})
            .expect("both mirrored files install and match their pinned digests");

        for binary in asset.binaries {
            let path = installed.path.join(binary);
            assert!(path.is_file(), "{} must exist", path.display());
            let output = std::process::Command::new(&path)
                .arg("-version")
                .output()
                .expect("the installed binary must be executable");
            let combined = format!(
                "{}{}",
                String::from_utf8_lossy(&output.stdout),
                String::from_utf8_lossy(&output.stderr)
            );
            assert!(
                combined.to_lowercase().contains("version"),
                "unexpected -version output: {combined}"
            );
        }
        std::fs::remove_dir_all(&root).ok();
    }

    #[test]
    fn the_spec_follows_the_chosen_source() {
        let component = runtimes::component("llama-cpp").expect("catalogued");
        let asset = runtimes::asset_for(component, "macos", "aarch64").expect("pinned");

        let official = InstallSpec::from_asset(component, asset, DownloadSource::Official);
        let mirror = InstallSpec::from_asset(component, asset, DownloadSource::Mirror);

        assert_eq!(official.source, DownloadSource::Official);
        assert_eq!(mirror.source, DownloadSource::Mirror);
        let file = &asset.files[0];
        assert_eq!(
            runtimes::url_for(file, official.source),
            file.url,
            "the official source uses the upstream URL"
        );
        assert_eq!(
            runtimes::url_for(file, mirror.source),
            file.mirror_url,
            "a mirror only changes the transport; the digest is the same file"
        );
    }

    /// Same install, but through the China mirror: passing proves the mirror
    /// serves the exact bytes the pinned digest describes.
    #[test]
    #[ignore = "requires network; installs the real llama.cpp build through the mirror"]
    fn network_installs_the_same_archive_through_the_mirror() {
        let (component, asset) = runtimes::host_asset("llama-cpp").expect("host build is pinned");
        let root = temp_dir("runtime-network-mirror");
        let spec = InstallSpec::from_asset(component, asset, DownloadSource::Mirror);
        assert_eq!(
            runtimes::url_for(&asset.files[0], spec.source),
            asset.files[0].mirror_url
        );

        let installed = install_archive(&spec, &root, &AtomicBool::new(false), &mut |_, _, _| {})
            .expect("the mirrored archive installs and matches the pinned digest");

        assert!(installed.path.join(asset.binaries[0]).is_file());
        std::fs::remove_dir_all(&root).ok();
    }

    /// FFmpeg publishes two executables per platform instead of one archive, so
    /// the install has to place both, and refuse the component if one is left out.
    #[test]
    fn a_raw_component_places_every_file_it_promises() {
        let first_body = b"#!/bin/sh\necho ffmpeg\n".to_vec();
        let second_body = b"#!/bin/sh\necho ffprobe\n".to_vec();
        let first_server = serve(first_body.clone(), true);
        let second_server = serve(second_body.clone(), true);
        let root = temp_dir("runtime-raw");
        let cancel = AtomicBool::new(false);

        let files = [
            RuntimeFile {
                asset_name: "ffmpeg-raw",
                name: "ffmpeg",
                url: leaked(&first_server.url()),
                mirror_url: leaked(&first_server.url()),
                sha256: leaked(&digest(&first_body)),
                size_bytes: first_body.len() as u64,
                archive: ArchiveKind::Raw,
            },
            RuntimeFile {
                asset_name: "ffprobe-raw",
                name: "ffprobe",
                url: leaked(&second_server.url()),
                mirror_url: leaked(&second_server.url()),
                sha256: leaked(&digest(&second_body)),
                size_bytes: second_body.len() as u64,
                archive: ArchiveKind::Raw,
            },
        ];
        let mut last_total = 0u64;
        let installed = install_archive(
            &InstallSpec {
                id: "ffmpeg",
                version: "n8.1.2-2",
                files: &files,
                binaries: &["ffmpeg", "ffprobe"],
                source: DownloadSource::Official,
            },
            &root,
            &cancel,
            &mut |_, _, total| last_total = total,
        )
        .expect("both raw assets install");

        assert!(installed.path.join("ffmpeg").is_file());
        assert!(installed.path.join("ffprobe").is_file());
        assert_eq!(
            last_total,
            first_body.len() as u64 + second_body.len() as u64,
            "progress covers both downloads, not one"
        );
        assert!(
            !root.join("ffmpeg").join("n8.1.2-2").join("ffmpeg-raw").exists(),
            "the upstream asset name is not kept after the rename"
        );
        std::fs::remove_dir_all(&root).ok();
    }

    #[test]
    fn a_view_reports_installed_only_while_the_binaries_exist() {
        let root = temp_dir("runtime-view");
        let install = root.join("llama-cpp").join("b12843");
        std::fs::create_dir_all(&install).expect("install dir");
        std::fs::write(install.join("llama-server"), b"#!/bin/sh\n").expect("binary");

        let row = runtime_rows::InstalledRuntime {
            id: "llama-cpp".into(),
            version: "b12843".into(),
            path: install.to_string_lossy().into_owned(),
            bytes: 12,
            sha256: "a".repeat(64),
            source_url: "https://example.invalid".into(),
            installed_at: "2026-11-29T09:00:00.000Z".into(),
        };
        let component = runtimes::component("llama-cpp").expect("catalogued");
        let asset = runtimes::asset_for(component, "macos", "aarch64");

        let view = view_for(component, Some(&row), asset);
        assert_eq!(view.status, RuntimeStatus::Missing, "llama-cli is not there yet");

        std::fs::write(install.join("llama-cli"), b"#!/bin/sh\n").expect("second binary");
        let view = view_for(component, Some(&row), runtimes::asset_for(component, "macos", "aarch64"));
        assert_eq!(view.status, RuntimeStatus::Installed);
        assert_eq!(view.installed_bytes, Some(12));

        let empty = view_for(component, None, runtimes::asset_for(component, "macos", "aarch64"));
        assert_eq!(empty.status, RuntimeStatus::NotInstalled);
        assert_eq!(empty.download_bytes, Some(16_960_908));

        let ffmpeg = runtimes::component("ffmpeg").expect("catalogued");
        let ffmpeg_view = view_for(
            ffmpeg,
            None,
            runtimes::asset_for(ffmpeg, "macos", "aarch64"),
        );
        assert_eq!(
            ffmpeg_view.download_bytes,
            Some(34_833_592 + 34_641_944),
            "the panel shows the whole component, both files"
        );

        let unsupported = view_for(component, None, runtimes::asset_for(component, "freebsd", "x86_64"));
        assert_eq!(unsupported.status, RuntimeStatus::Unsupported);
        assert!(unsupported
            .platform_note
            .expect("note")
            .contains("freebsd-x86_64"));
        std::fs::remove_dir_all(&root).ok();
    }
}
