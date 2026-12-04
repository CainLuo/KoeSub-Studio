//! Japanese speech recognition through a locally installed `whisper-cli`.
//!
//! The app does not ship or link whisper.cpp: it runs the user's own binary with
//! an FFmpeg-extracted 16 kHz mono WAV and reads the JSON transcription it
//! writes. A missing binary is reported as missing with the command that installs
//! it — never as an installed engine that failed for another reason.
//!
//! Nothing here invents timings or text: every cue comes from a whisper.cpp
//! segment offset, and a run that produced no speech is reported as empty.

use std::collections::HashMap;
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{mpsc, Arc, Mutex};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, Runtime, State};

use crate::db::settings::APP_SETTINGS_KEY;
use crate::db::{cues, model_files, projects, settings, DatabaseState};
use crate::model_commands::resolve_directory;

pub const PROGRESS_EVENT: &str = "transcription-progress";

/// Whisper.cpp requires 16 kHz mono PCM; anything else is resampled first.
const SAMPLE_RATE: u32 = 16_000;

/// Dialogue extraction is only meaningful when the source has a centre channel
/// to extract. Mono gets the denoise half of the chain.
pub(crate) const DENOISE_CHAIN: &str =
    "highpass=f=90,lowpass=f=8000,afftdn=nr=18:nf=-30:tn=1,speechnorm=e=6.25:r=0.0001:l=1";

/// Builds the optional speech-isolation filter. `None` means the original audio
/// is used unchanged, which is also what a user who turned the switch off gets.
fn speech_filter(enhance: bool, channels: Option<u32>) -> Option<String> {
    if !enhance {
        return None;
    }
    // An unknown channel count means ffprobe could not inspect the file. Treat
    // it as stereo: most video is, and the extraction is harmless for surround.
    let has_centre = channels.map(|count| count >= 2).unwrap_or(true);
    Some(if has_centre {
        format!("dialoguenhance=original=0.2:enhance=1:voice=2,{DENOISE_CHAIN}")
    } else {
        DENOISE_CHAIN.to_string()
    })
}

/// Which transcriptions are running now, so a second start cannot begin twice
/// and cancel can reach the whisper.cpp child process.
#[derive(Default)]
pub struct TranscriptionRegistry {
    active: Mutex<HashMap<String, Arc<AtomicBool>>>,
}

impl TranscriptionRegistry {
    fn register(&self, project_id: &str) -> Result<Arc<AtomicBool>, String> {
        let mut active = self
            .active
            .lock()
            .map_err(|_| "识别状态不可用，请重启应用。".to_string())?;
        if active.contains_key(project_id) {
            return Err("这个项目正在识别中。".to_string());
        }
        let flag = Arc::new(AtomicBool::new(false));
        active.insert(project_id.to_string(), Arc::clone(&flag));
        Ok(flag)
    }

    fn finish(&self, project_id: &str) {
        if let Ok(mut active) = self.active.lock() {
            active.remove(project_id);
        }
    }

    fn cancel(&self, project_id: &str) -> bool {
        if let Ok(active) = self.active.lock() {
            if let Some(flag) = active.get(project_id) {
                flag.store(true, Ordering::Relaxed);
                return true;
            }
        }
        false
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AsrModelInfo {
    pub model_id: String,
    pub variant_id: String,
    pub file_name: String,
    pub size_bytes: i64,
}

/// What the settings page and the workbench show about the recognition chain.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AsrEngineStatus {
    pub available: bool,
    pub binary_path: Option<String>,
    /// `None` when the binary could not be asked for its version.
    pub version: Option<String>,
    pub model: Option<AsrModelInfo>,
    pub ffmpeg_path: Option<String>,
    /// The exact next step when the chain is incomplete.
    pub hint: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ProgressPayload {
    project_id: String,
    /// `extracting` | `transcribing` | `done`
    stage: &'static str,
    /// 0.0–1.0, or `None` while whisper.cpp has not reported a percentage.
    progress: Option<f64>,
    message: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TranscriptionOutcome {
    pub project_id: String,
    pub cue_count: i64,
    pub model_name: String,
    pub duration_ms: i64,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Segment {
    pub start_ms: i64,
    pub end_ms: i64,
    pub text: String,
}

/// whisper.cpp `-oj` output. Only the fields the app relies on are read, so a
/// newer build adding keys does not break parsing.
#[derive(Debug, Deserialize)]
struct WhisperJson {
    transcription: Vec<WhisperSegment>,
}

#[derive(Debug, Deserialize)]
struct WhisperSegment {
    #[serde(default)]
    offsets: WhisperOffsets,
    #[serde(default)]
    text: String,
}

#[derive(Debug, Default, Deserialize)]
struct WhisperOffsets {
    #[serde(default)]
    from: i64,
    #[serde(default)]
    to: i64,
}

/// Parses the JSON sidecar. Empty or blank segments are dropped so the exported
/// subtitle has no empty cue, and a segment ending before it starts is refused
/// rather than stored with a backwards timeline.
pub fn parse_transcription(raw: &str) -> Result<Vec<Segment>, String> {
    let parsed: WhisperJson =
        serde_json::from_str(raw).map_err(|error| format!("无法解析 whisper.cpp 输出：{error}"))?;
    let mut segments = Vec::new();
    for (index, item) in parsed.transcription.into_iter().enumerate() {
        let text = item.text.trim().to_string();
        if text.is_empty() {
            continue;
        }
        let start_ms = item.offsets.from.max(0);
        let end_ms = item.offsets.to.max(0);
        if end_ms < start_ms {
            return Err(format!(
                "whisper.cpp 第 {} 段的时间轴无效（{} → {} ms）。",
                index + 1,
                start_ms,
                end_ms
            ));
        }
        segments.push(Segment {
            start_ms,
            end_ms,
            text,
        });
    }
    Ok(segments)
}

fn candidate_dirs<R: Runtime>(app: &AppHandle<R>, runtime_id: &str) -> Vec<PathBuf> {
    let mut roots = Vec::new();
    if let Ok(data) = app.path().app_data_dir() {
        let root = data.join("runtimes").join(runtime_id);
        roots.push(root.clone());
        if let Ok(entries) = std::fs::read_dir(&root) {
            for entry in entries.flatten() {
                if entry.path().is_dir() {
                    roots.push(entry.path());
                }
            }
        }
    }
    roots.push(PathBuf::from("/opt/homebrew/bin"));
    roots.push(PathBuf::from("/usr/local/bin"));
    roots
}

/// The file name a program actually has on this platform. Callers pass the bare
/// name (`ffmpeg`, `whisper-cli`); Windows needs the `.exe` the catalogue and the
/// installer both use, otherwise every lookup misses a program that is installed.
fn executable_name(name: &str) -> String {
    format!("{name}{}", std::env::consts::EXE_SUFFIX)
}

/// Finds an executable without trusting a single fixed location. The app's own
/// runtime directory wins, then Homebrew, then PATH.
pub fn find_binary<R: Runtime>(app: &AppHandle<R>, runtime_id: &str, name: &str) -> Option<PathBuf> {
    let file = executable_name(name);
    for directory in candidate_dirs(app, runtime_id) {
        let path = directory.join(&file);
        if path.is_file() {
            return Some(path);
        }
    }
    let path = std::env::var_os("PATH")?;
    std::env::split_paths(&path)
        .map(|directory| directory.join(&file))
        .find(|candidate| candidate.is_file())
}

fn binary_version(binary: &Path) -> Option<String> {
    let output = Command::new(binary).arg("--version").output().ok()?;
    let text = format!(
        "{}{}",
        String::from_utf8_lossy(&output.stdout),
        String::from_utf8_lossy(&output.stderr)
    );
    let line = text.lines().map(str::trim).find(|line| !line.is_empty())?;
    Some(line.to_string())
}

/// The system `whisper-cli` this machine would run, with its version when it can
/// be asked. The settings page lists it beside FFmpeg so the base environment
/// shows the whole non-model chain, even though the app never installs it.
pub fn whisper_binary<R: Runtime>(app: &AppHandle<R>) -> Option<(PathBuf, Option<String>)> {
    let path = find_binary(app, "whisper-cpp", "whisper-cli")?;
    let version = binary_version(&path);
    Some((path, version))
}

fn read_settings(
    database: &DatabaseState,
) -> Result<Option<serde_json::Value>, String> {
    let raw = database.with(|db| {
        db.with_connection(|conn| settings::load(conn, APP_SETTINGS_KEY))
            .map_err(|error| format!("读取设置失败：{error}"))
    })?;
    Ok(raw.and_then(|text| serde_json::from_str(&text).ok()))
}

fn setting_string(settings: &Option<serde_json::Value>, key: &str) -> Option<String> {
    settings
        .as_ref()?
        .get(key)?
        .as_str()
        .map(str::to_string)
}

fn setting_number(settings: &Option<serde_json::Value>, key: &str) -> Option<u64> {
    settings.as_ref()?.get(key)?.as_u64()
}

fn setting_bool(settings: &Option<serde_json::Value>, key: &str) -> Option<bool> {
    settings.as_ref()?.get(key)?.as_bool()
}

/// The installed ASR file to recognize with. `model_files` rows are written
/// only after a download was hashed, so this never names an unverified file.
fn installed_asr_model(
    database: &DatabaseState,
    directory: &Path,
    preferred: Option<&str>,
) -> Result<Option<(AsrModelInfo, PathBuf)>, String> {
    let files = database.with(|db| {
        db.with_connection(|conn| model_files::list(conn))
            .map_err(|error| format!("读取模型安装记录失败：{error}"))
    })?;
    let Some(row) = select_asr_file(&files, preferred) else {
        return Ok(None);
    };
    let path = directory.join(&row.file_name);
    let info = AsrModelInfo {
        model_id: row.model_id.clone(),
        variant_id: row.variant_id.clone(),
        file_name: row.file_name.clone(),
        size_bytes: row.size_bytes,
    };
    Ok(Some((info, path)))
}

/// Picks the ASR row to run with. `preferred` is the `asrModelId` setting; a
/// model that is no longer installed falls back to the first installed one
/// instead of making recognition impossible with a stale setting.
fn select_asr_file<'a>(
    files: &'a [model_files::InstalledModelFile],
    preferred: Option<&str>,
) -> Option<&'a model_files::InstalledModelFile> {
    let asr: Vec<&model_files::InstalledModelFile> = files
        .iter()
        .filter(|file| file.category == "asr")
        .collect();
    if let Some(wanted) = preferred {
        if let Some(found) = asr.iter().copied().find(|file| file.model_id == wanted) {
            return Some(found);
        }
    }
    asr.first().copied()
}

/// The installed Demucs model, recorded only after its download was hashed.
fn installed_separation_model(
    database: &DatabaseState,
    directory: &Path,
) -> Result<Option<(model_files::InstalledModelFile, PathBuf)>, String> {
    let files = database.with(|db| {
        db.with_connection(|conn| model_files::list(conn))
            .map_err(|error| format!("读取模型安装记录失败：{error}"))
    })?;
    let Some(row) = files.into_iter().find(|file| file.category == "separation") else {
        return Ok(None);
    };
    let path = directory.join(&row.file_name);
    Ok(Some((row, path)))
}

fn model_directory<R: Runtime>(
    app: &AppHandle<R>,
    settings: &Option<serde_json::Value>,
) -> Result<PathBuf, String> {
    let raw = setting_string(settings, "modelDirectory")
        .unwrap_or_else(|| "~/KoeSubData/models".to_string());
    resolve_directory(app, &raw)
}

fn engine_status<R: Runtime>(
    app: &AppHandle<R>,
    database: &DatabaseState,
) -> Result<AsrEngineStatus, String> {
    let settings = read_settings(database)?;
    let binary = find_binary(app, "whisper-cpp", "whisper-cli");
    let ffmpeg = find_binary(app, "ffmpeg", "ffmpeg");
    let directory = model_directory(app, &settings)?;
    let preferred = setting_string(&settings, "asrModelId");
    let installed = installed_asr_model(database, &directory, preferred.as_deref())?;
    let separation_enabled = setting_bool(&settings, "mlSeparation").unwrap_or(false);
    let separation = installed_separation_model(database, &directory)?;

    let model_missing = installed
        .as_ref()
        .map(|(_, path)| !path.is_file())
        .unwrap_or(true);
    let separation_missing = separation
        .as_ref()
        .map(|(_, path)| !path.is_file())
        .unwrap_or(true);

    let mut missing: Vec<String> = Vec::new();
    if binary.is_none() {
        missing.push("whisper-cli 未安装（macOS 可运行 brew install whisper.cpp）".to_string());
    }
    if ffmpeg.is_none() {
        missing.push("FFmpeg 未安装（到设置页安装 FFmpeg）".to_string());
    }
    if model_missing {
        missing.push("没有已下载的 Whisper 模型（到模型页下载）".to_string());
    }
    if separation_enabled && separation_missing {
        missing.push("AI 人声分离已开启，但 HTDemucs 模型未下载（到模型页下载）".to_string());
    }
    // A setting that names an uninstalled model is reported as a fallback, not
    // as a ready engine using the model the user chose.
    if let (Some(wanted), Some((info, _))) = (preferred.as_deref(), installed.as_ref()) {
        if info.model_id != wanted {
            missing.push(format!(
                "设置里选择的识别模型已不在安装记录中，当前使用 {}",
                info.file_name
            ));
        }
    }

    Ok(AsrEngineStatus {
        available: missing.is_empty(),
        binary_path: binary.as_ref().map(|path| path.display().to_string()),
        version: binary.as_deref().and_then(binary_version),
        model: installed.map(|(info, _)| info),
        ffmpeg_path: ffmpeg.map(|path| path.display().to_string()),
        hint: if missing.is_empty() {
            None
        } else {
            Some(format!("还缺少：{}。", missing.join("；")))
        },
    })
}

fn tail(text: &str, lines: usize) -> String {
    let collected: Vec<&str> = text.lines().filter(|line| !line.trim().is_empty()).collect();
    collected[collected.len().saturating_sub(lines)..].join("\n")
}

fn probe_duration_ms(ffprobe: &Path, input: &Path) -> Option<i64> {
    let output = Command::new(ffprobe)
        .args([
            "-v",
            "error",
            "-show_entries",
            "format=duration",
            "-of",
            "default=noprint_wrappers=1:nokey=1",
        ])
        .arg(input)
        .output()
        .ok()?;
    if !output.status.success() {
        return None;
    }
    let seconds: f64 = String::from_utf8_lossy(&output.stdout).trim().parse().ok()?;
    Some((seconds * 1000.0).round() as i64)
}

fn probe_channels(ffprobe: &Path, input: &Path) -> Option<u32> {
    let output = Command::new(ffprobe)
        .args([
            "-v",
            "error",
            "-select_streams",
            "a:0",
            "-show_entries",
            "stream=channels",
            "-of",
            "default=noprint_wrappers=1:nokey=1",
        ])
        .arg(input)
        .output()
        .ok()?;
    if !output.status.success() {
        return None;
    }
    String::from_utf8_lossy(&output.stdout)
        .trim()
        .parse::<u32>()
        .ok()
        .filter(|channels| *channels > 0)
}

/// Extracts PCM at the requested channel count and sample rate, with an
/// optional filter chain. FFmpeg's own failure text is kept: it names the codec
/// or container that was actually wrong.
pub(crate) fn extract_audio(
    ffmpeg: &Path,
    input: &Path,
    output: &Path,
    channels: u32,
    sample_rate: u32,
    filter: Option<&str>,
    cancel: &AtomicBool,
) -> Result<(), String> {
    let mut command = Command::new(ffmpeg);
    command
        .args(["-hide_banner", "-nostdin", "-loglevel", "error", "-y", "-i"])
        .arg(input)
        .args(["-vn", "-ac", &channels.to_string(), "-ar", &sample_rate.to_string()]);
    if let Some(filter) = filter {
        command.args(["-af", filter]);
    }
    let mut child = command
        .args(["-c:a", "pcm_s16le"])
        .arg(output)
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|error| format!("无法启动 FFmpeg：{error}"))?;

    let stderr = child
        .stderr
        .take()
        .ok_or_else(|| "无法读取 FFmpeg 的错误输出。".to_string())?;
    let reader = std::thread::spawn(move || {
        let mut text = String::new();
        let mut handle = stderr;
        use std::io::Read;
        handle.read_to_string(&mut text).ok();
        text
    });

    // Cancelling during a long extraction must stop FFmpeg itself, not wait for
    // the whole file to be decoded first.
    loop {
        if cancel.load(Ordering::Relaxed) {
            let _ = child.kill();
            let _ = child.wait();
            reader.join().ok();
            return Err("识别已取消。".to_string());
        }
        match child.try_wait() {
            Ok(Some(status)) => {
                let errors = reader.join().unwrap_or_default();
                if !status.success() {
                    let reason = tail(&errors, 6);
                    return Err(format!(
                        "FFmpeg 无法从视频中提取音轨：{}",
                        if reason.is_empty() {
                            format!("退出码 {:?}", status.code())
                        } else {
                            reason
                        }
                    ));
                }
                break;
            }
            Ok(None) => std::thread::sleep(Duration::from_millis(120)),
            Err(error) => return Err(format!("等待 FFmpeg 失败：{error}")),
        }
    }
    if !output.is_file() {
        return Err("FFmpeg 报告成功，但没有生成音频文件。".to_string());
    }
    Ok(())
}

fn parse_progress(line: &str) -> Option<f64> {
    let marker = line.find("progress")?;
    let rest = &line[marker..];
    let equals = rest.find('=')?;
    let percent: f64 = rest[equals + 1..]
        .trim_start()
        .trim_end_matches('%')
        .trim()
        .parse()
        .ok()?;
    Some((percent / 100.0).clamp(0.0, 1.0))
}

/// Runs whisper.cpp on the extracted WAV. Progress is read from its own
/// `--print-progress` stderr lines; cancellation kills the child.
fn run_whisper(
    whisper: &Path,
    model: &Path,
    audio: &Path,
    output_base: &Path,
    threads: u64,
    cancel: &AtomicBool,
    report: &mut dyn FnMut(f64),
) -> Result<(), String> {
    let mut child = Command::new(whisper)
        .arg("-m")
        .arg(model)
        .arg("-f")
        .arg(audio)
        .args([
            "-l",
            "ja",
            "-oj",
            "-of",
            &output_base.to_string_lossy(),
            "-pp",
            "-t",
            &threads.to_string(),
        ])
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|error| format!("无法启动 whisper-cli：{error}"))?;

    let stderr = child
        .stderr
        .take()
        .ok_or_else(|| "无法读取 whisper-cli 的进度输出。".to_string())?;
    let (sender, receiver) = mpsc::channel::<String>();
    std::thread::spawn(move || {
        for line in BufReader::new(stderr).lines().map_while(Result::ok) {
            if sender.send(line).is_err() {
                break;
            }
        }
    });

    let mut lines: Vec<String> = Vec::new();
    loop {
        if cancel.load(Ordering::Relaxed) {
            let _ = child.kill();
            let _ = child.wait();
            return Err("识别已取消。".to_string());
        }
        match child.try_wait() {
            Ok(Some(status)) => {
                while let Ok(line) = receiver.try_recv() {
                    if let Some(value) = parse_progress(&line) {
                        report(value);
                    }
                    lines.push(line);
                }
                if !status.success() {
                    return Err(format!(
                        "whisper-cli 退出码 {:?}：{}",
                        status.code(),
                        tail(&lines.join("\n"), 6)
                    ));
                }
                return Ok(());
            }
            Ok(None) => {
                while let Ok(line) = receiver.try_recv() {
                    if let Some(value) = parse_progress(&line) {
                        report(value);
                    }
                    lines.push(line);
                    if lines.len() > 200 {
                        lines.drain(..100);
                    }
                }
                std::thread::sleep(Duration::from_millis(120));
            }
            Err(error) => return Err(format!("等待 whisper-cli 失败：{error}")),
        }
    }
}

fn emit<R: Runtime>(
    app: &AppHandle<R>,
    project_id: &str,
    stage: &'static str,
    progress: Option<f64>,
    message: impl Into<String>,
) {
    let _ = app.emit(
        PROGRESS_EVENT,
        ProgressPayload {
            project_id: project_id.to_string(),
            stage,
            progress,
            message: message.into(),
        },
    );
}

#[tauri::command]
pub fn asr_engine_status<R: Runtime>(
    app: AppHandle<R>,
    database: State<'_, DatabaseState>,
) -> Result<AsrEngineStatus, String> {
    let status = engine_status(&app, database.inner())?;
    tracing::info!(
        available = status.available,
        binary = ?status.binary_path,
        model = ?status.model.as_ref().map(|model| model.file_name.clone()),
        "asr engine inspected"
    );
    Ok(status)
}

/// Extracts the Japanese speech from one project's video and stores the cues.
///
/// The project row is moved to `running` before work starts, so an interrupted
/// app does not leave a project that looks finished. Failure writes `failed`.
#[tauri::command]
pub async fn transcribe_project<R: Runtime>(
    app: AppHandle<R>,
    database: State<'_, DatabaseState>,
    registry: State<'_, TranscriptionRegistry>,
    project_id: String,
) -> Result<TranscriptionOutcome, String> {
    let project = database
        .inner()
        .with(|db| {
            db.with_connection(|conn| projects::find(conn, &project_id))
                .map_err(|error| format!("读取项目失败：{error}"))
        })?
        .ok_or_else(|| format!("项目 {project_id} 不存在。"))?;
    if project.video_path.trim().is_empty() {
        return Err("这个项目没有视频文件路径，无法识别。".to_string());
    }
    let video = PathBuf::from(&project.video_path);
    if !video.is_file() {
        return Err(format!(
            "视频文件不存在：{}。请重新导入或把文件放回原位置。",
            video.display()
        ));
    }

    let settings = read_settings(database.inner())?;
    let whisper = find_binary(&app, "whisper-cpp", "whisper-cli").ok_or_else(|| {
        format!("找不到 whisper-cli。{}", crate::runtimes::WHISPER_INSTALL_HINT)
    })?;
    let ffmpeg = find_binary(&app, "ffmpeg", "ffmpeg")
        .ok_or_else(|| "找不到 FFmpeg。请到设置页安装 FFmpeg 后再识别。".to_string())?;
    let ffprobe = find_binary(&app, "ffmpeg", "ffprobe");
    let channels = ffprobe
        .as_deref()
        .and_then(|probe| probe_channels(probe, &video));
    let enhance = setting_bool(&settings, "vocalEnhancement").unwrap_or(true);
    let directory = model_directory(&app, &settings)?;
    let preferred = setting_string(&settings, "asrModelId");
    let (model_info, model_path) =
        installed_asr_model(database.inner(), &directory, preferred.as_deref())?.ok_or_else(|| {
            "没有已安装的 Whisper 模型。请到模型页下载 ggml 模型后再识别。".to_string()
        })?;
    if !model_path.is_file() {
        return Err(format!(
            "模型文件不在预期位置：{}。请到模型页重新下载。",
            model_path.display()
        ));
    }
    let ml_separation = setting_bool(&settings, "mlSeparation").unwrap_or(false);
    let separation = if ml_separation {
        let (model, path) = installed_separation_model(database.inner(), &directory)?.ok_or_else(|| {
            "AI 人声分离已开启，但还没有 HTDemucs 模型。请到模型页下载，或在设置里关闭 AI 分离。"
                .to_string()
        })?;
        if !path.is_file() {
            return Err(format!(
                "HTDemucs 模型文件不在预期位置：{}。请到模型页重新下载。",
                path.display()
            ));
        }
        Some((model, path))
    } else {
        None
    };
    let mirror = setting_string(&settings, "downloadSource").as_deref() == Some("mirror");

    let cancel = registry.register(&project_id)?;
    let duration_ms = ffprobe
        .as_deref()
        .and_then(|probe| probe_duration_ms(probe, &video))
        .filter(|value| *value > 0)
        .unwrap_or(project.duration_ms);

    database.inner().with(|db| {
        db.with_connection(|conn| projects::mark_running(conn, &project_id, duration_ms))
            .map_err(|error| format!("更新项目状态失败：{error}"))
    })?;
    emit(
        &app,
        &project_id,
        "extracting",
        None,
        if enhance {
            "正在提取音轨并加强人声"
        } else {
            "正在提取音轨"
        },
    );

    let work_dir = std::env::temp_dir().join(format!(
        "koesub-asr-{}-{}",
        project_id.replace(|c: char| !c.is_ascii_alphanumeric(), "-"),
        std::process::id()
    ));
    let result = std::fs::create_dir_all(&work_dir)
        .map_err(|error| format!("无法创建临时目录 {}：{error}", work_dir.display()));

    let task_app = app.clone();
    let task_project = project_id.clone();
    let task_whisper = whisper.clone();
    let task_ffmpeg = ffmpeg.clone();
    let task_video = video.clone();
    let task_model = model_path.clone();
    let task_dir = work_dir.clone();
    let task_cancel = Arc::clone(&cancel);
    let task_enhance = enhance;
    let task_channels = channels;
    let task_separation = separation;
    let task_mirror = mirror;
    let threads = setting_number(&settings, "cpuThreads").unwrap_or(4).max(1);

    let outcome = match result {
        Err(error) => Err(error),
        Ok(()) => {
            tauri::async_runtime::spawn_blocking(move || -> Result<Vec<Segment>, String> {
                let wav = task_dir.join("audio.wav");
                if let Some((model, model_path)) = task_separation {
                    let stereo = task_dir.join("stereo.wav");
                    emit(
                        &task_app,
                        &task_project,
                        "extracting",
                        None,
                        "正在提取立体声音轨",
                    );
                    extract_audio(
                        &task_ffmpeg,
                        &task_video,
                        &stereo,
                        2,
                        44_100,
                        None,
                        &task_cancel,
                    )?;
                    emit(
                        &task_app,
                        &task_project,
                        "extracting",
                        None,
                        "正在用 AI 分离人声（首次加载模型较慢）",
                    );
                    let vocals = crate::separation::separate(
                        &stereo,
                        &task_dir,
                        &model_path,
                        &model.sha256,
                        task_mirror,
                        &task_cancel,
                    )?;
                    emit(
                        &task_app,
                        &task_project,
                        "extracting",
                        None,
                        "正在准备识别音轨",
                    );
                    crate::separation::vocals_to_whisper(
                        &task_ffmpeg,
                        &vocals,
                        &wav,
                        &task_cancel,
                    )?;
                } else {
                    let filter = speech_filter(task_enhance, task_channels);
                    extract_audio(
                        &task_ffmpeg,
                        &task_video,
                        &wav,
                        1,
                        SAMPLE_RATE,
                        filter.as_deref(),
                        &task_cancel,
                    )?;
                }
                if task_cancel.load(Ordering::Relaxed) {
                    return Err("识别已取消。".to_string());
                }
                emit(&task_app, &task_project, "transcribing", Some(0.0), "正在识别日语人声");
                let output_base = task_dir.join("transcript");
                let mut report = |progress: f64| {
                    emit(
                        &task_app,
                        &task_project,
                        "transcribing",
                        Some(progress),
                        "正在识别日语人声",
                    );
                };
                run_whisper(
                    &task_whisper,
                    &task_model,
                    &wav,
                    &output_base,
                    threads,
                    &task_cancel,
                    &mut report,
                )?;
                let raw = std::fs::read_to_string(output_base.with_extension("json"))
                    .map_err(|error| format!("whisper-cli 没有写出 JSON 结果：{error}"))?;
                parse_transcription(&raw)
            })
            .await
            .map_err(|error| format!("识别任务异常终止：{error}"))
            .and_then(|inner| inner)
        }
    };
    registry.finish(&project_id);
    std::fs::remove_dir_all(&work_dir).ok();

    let segments = match outcome {
        Ok(segments) => segments,
        Err(error) => {
            let cancelled = error.contains("已取消");
            let stored_error = error.clone();
            database.inner().with(|db| {
                db.with_connection(|conn| {
                    projects::mark_failed(conn, &project_id, cancelled)
                })
                .map_err(|storage| format!("{stored_error}（项目状态写入也失败：{storage}）"))
            })?;
            emit(&app, &project_id, "done", None, error.clone());
            tracing::warn!(%project_id, cancelled, %error, "transcription failed");
            return Err(error);
        }
    };

    let model_name = if model_info.variant_id.is_empty() {
        model_info.model_id.clone()
    } else {
        format!("{} · {}", model_info.model_id, model_info.variant_id)
    };
    let cue_rows: Vec<cues::SubtitleCue> = segments
        .iter()
        .enumerate()
        .map(|(index, segment)| cues::SubtitleCue {
            id: format!("cue-{}-{}", project_id, index + 1),
            order: index as i64 + 1,
            start_ms: segment.start_ms,
            end_ms: segment.end_ms,
            japanese: segment.text.clone(),
            // Recognition only produces the Japanese text. The translation is
            // written by the user in the bilingual editor, so it starts empty
            // and the cue starts unconfirmed.
            chinese: String::new(),
            status: "needs_review".to_string(),
        })
        .collect();
    let cue_count = cue_rows.len() as i64;

    database.inner().with(|db| {
        db.with_connection(|conn| {
            let transaction = conn.transaction()?;
            cues::replace_all(&transaction, &project_id, &cue_rows)?;
            projects::finish_transcription(
                &transaction,
                &project_id,
                cue_count,
                &model_name,
            )?;
            transaction.commit()
        })
        .map_err(|error| format!("识别完成，但写入字幕失败：{error}"))
    })?;

    emit(
        &app,
        &project_id,
        "done",
        Some(1.0),
        format!("识别完成，共 {cue_count} 条字幕"),
    );
    tracing::info!(%project_id, cue_count, model = %model_name, "transcription stored");

    Ok(TranscriptionOutcome {
        project_id,
        cue_count,
        model_name,
        duration_ms,
    })
}

#[tauri::command]
pub fn cancel_transcription(
    project_id: String,
    registry: State<'_, TranscriptionRegistry>,
) -> bool {
    let cancelled = registry.cancel(&project_id);
    tracing::info!(%project_id, cancelled, "transcription cancel requested");
    cancelled
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_settings_model_wins_and_a_missing_one_falls_back() {
        use crate::db::model_files::InstalledModelFile;

        let row = |model_id: &str, file_name: &str| InstalledModelFile {
            model_id: model_id.into(),
            variant_id: "q5_0".into(),
            category: "asr".into(),
            file_name: file_name.into(),
            size_bytes: 1,
            sha256: "0".repeat(64),
            installed_at: "2026-12-04T00:00:00.000Z".into(),
        };
        let files = vec![
            row("whisper-large-v3-turbo", "ggml-large-v3-turbo-q5_0.bin"),
            row("whisper-large-v3", "ggml-large-v3-q5_0.bin"),
        ];

        assert_eq!(
            select_asr_file(&files, Some("whisper-large-v3"))
                .expect("choice")
                .file_name,
            "ggml-large-v3-q5_0.bin"
        );
        // A stale setting must not disable recognition.
        assert_eq!(
            select_asr_file(&files, Some("uninstalled"))
                .expect("fallback")
                .model_id,
            "whisper-large-v3-turbo"
        );
        assert_eq!(select_asr_file(&files, None).expect("default").model_id, "whisper-large-v3-turbo");

        let translation_only = vec![InstalledModelFile {
            category: "translation".into(),
            ..row("qwen3-4b-gguf", "Qwen3-4B-Q4_K_M.gguf")
        }];
        assert!(select_asr_file(&translation_only, None).is_none());
    }

    #[test]
    fn a_bare_name_gains_the_platform_suffix() {
        // On Windows the installed file is `ffmpeg.exe`; on macOS/Linux the
        // suffix is empty, so this is `ffmpeg`.
        assert_eq!(
            executable_name("ffmpeg"),
            format!("ffmpeg{}", std::env::consts::EXE_SUFFIX)
        );
        assert!(executable_name("whisper-cli").starts_with("whisper-cli"));
    }

    #[test]
    fn parses_offsets_in_milliseconds_and_trims_text() {
        let raw = r#"{
            "systeminfo": "test",
            "params": {"language": "ja"},
            "transcription": [
                {"timestamps": {"from": "00:00:00,000", "to": "00:00:03,000"},
                 "offsets": {"from": 0, "to": 3000}, "text": " こんにちは。"},
                {"offsets": {"from": 3000, "to": 5120}, "text": "元気ですか？"}
            ]
        }"#;
        let segments = parse_transcription(raw).expect("valid json");
        assert_eq!(
            segments,
            vec![
                Segment {
                    start_ms: 0,
                    end_ms: 3000,
                    text: "こんにちは。".into()
                },
                Segment {
                    start_ms: 3000,
                    end_ms: 5120,
                    text: "元気ですか？".into()
                },
            ]
        );
    }

    #[test]
    fn drops_blank_segments_and_keeps_the_rest_ordered() {
        let raw = r#"{"transcription": [
            {"offsets": {"from": 0, "to": 1000}, "text": "   "},
            {"offsets": {"from": 1000, "to": 2000}, "text": "はい"}
        ]}"#;
        let segments = parse_transcription(raw).expect("valid json");
        assert_eq!(segments.len(), 1);
        assert_eq!(segments[0].start_ms, 1000);
    }

    #[test]
    fn an_empty_transcription_is_an_empty_list_not_an_error() {
        let raw = r#"{"transcription": []}"#;
        assert!(parse_transcription(raw).expect("valid json").is_empty());
    }

    #[test]
    fn a_backwards_timeline_is_refused() {
        let raw = r#"{"transcription": [
            {"offsets": {"from": 5000, "to": 2000}, "text": "おかしい"}
        ]}"#;
        let error = parse_transcription(raw).expect_err("must refuse");
        assert!(error.contains("时间轴"), "{error}");
    }

    #[test]
    fn garbage_is_reported_as_unparseable() {
        let error = parse_transcription("not json").expect_err("must fail");
        assert!(error.contains("whisper.cpp"), "{error}");
    }

    #[test]
    fn reads_progress_percentages_from_whisper_output() {
        assert_eq!(
            parse_progress("whisper_print_progress_callback: progress =  25%"),
            Some(0.25)
        );
        assert_eq!(parse_progress("progress = 100%"), Some(1.0));
        assert_eq!(parse_progress("no percentage here"), None);
    }

    #[test]
    fn speech_isolation_extracts_dialogue_only_for_multichannel_audio() {
        let stereo = speech_filter(true, Some(2)).expect("enabled");
        assert!(stereo.contains("dialoguenhance"));
        assert!(stereo.contains("afftdn"));

        let mono = speech_filter(true, Some(1)).expect("enabled");
        assert!(!mono.contains("dialoguenhance"));
        assert!(mono.contains("afftdn"));

        assert!(speech_filter(false, Some(2)).is_none());
    }

    #[test]
    fn an_unreadable_channel_count_is_treated_as_stereo() {
        // ffprobe could not report the channels, so the safest default is the
        // full dialogue chain the user asked for; mono only loses the centre.
        let unknown = speech_filter(true, None).expect("enabled");
        assert!(unknown.contains("dialoguenhance"));
        assert!(unknown.contains("speechnorm"));
    }

    #[test]
    fn keeps_only_the_last_error_lines() {
        let text = (1..=10)
            .map(|index| format!("line {index}"))
            .collect::<Vec<_>>()
            .join("\n");
        let kept = tail(&text, 3);
        assert!(kept.contains("line 10"));
        assert!(!kept.contains("line 7"));
    }
}
