//! Model Test Lab backend.
//!
//! Two real operations live here. The compatibility test inspects what is
//! actually installed — the `model_files` record, the file on disk, its GGUF
//! header, the quantization it declares and the runtime the variant was
//! published for — and stores the result with `dataSource: "inspection"`; it
//! never loads a model. The inference test does load one: for a GGUF text model
//! it starts the installed `llama-server`, streams one real completion and
//! stores the measured load/first-token/total time and peak memory with
//! `dataSource: "engine"`. A record is written only when the engine really ran;
//! a missing model or runtime is an error the UI shows, not a stored run.

use std::path::Path;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::Deserialize;
use tauri::{AppHandle, State};

use crate::db::model_files::InstalledModelFile;
use crate::db::runtimes::InstalledRuntime;
use crate::db::{model_files, runtimes as runtime_rows, test_runs, DatabaseState};
use crate::gguf;
use crate::llama;
use crate::model_commands::readable;

const HISTORY_LIMIT: usize = 40;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CompatibilityRequest {
    pub model_id: String,
    pub model_name: String,
    pub variant_id: String,
    /// Catalogue family, e.g. `Qwen3` or `Whisper`; it decides which engine
    /// could load the model at all.
    pub family: String,
    /// Catalogue quantization id, e.g. `q4_k_m`.
    pub quantization: String,
    pub backend: String,
    /// Runtimes the variant is published for.
    pub variant_runtimes: Vec<String>,
    /// The file the catalogue says this variant consists of.
    pub file_name: String,
    /// Whether the catalogue lets this variant be downloaded at all (a checked
    /// SHA-256). Without it the install cannot happen, so "download it" would be
    /// advice the user cannot follow.
    pub downloadable: bool,
    /// The user's model directory; may start with `~`.
    pub directory: String,
    pub device_label: String,
}

/// One inference attempt against the installed runtime. The prompt is the
/// Japanese line to translate; the backend wraps it in the same instruction
/// every time so two runs are comparable.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InferenceRequest {
    pub model_id: String,
    pub model_name: String,
    pub variant_id: String,
    pub family: String,
    pub quantization: String,
    pub backend: String,
    pub file_name: String,
    pub directory: String,
    pub device_label: String,
    pub threads: u32,
    pub temperature: f32,
    pub context_length: u32,
    pub prompt: String,
    pub language: String,
    pub timeout_seconds: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum CheckStatus {
    Pass,
    Warn,
    Fail,
    Skipped,
}

impl CheckStatus {
    fn label(self) -> &'static str {
        match self {
            Self::Pass => "通过",
            Self::Warn => "注意",
            Self::Fail => "失败",
            Self::Skipped => "跳过",
        }
    }

    fn log_level(self) -> &'static str {
        match self {
            Self::Pass | Self::Skipped => "info",
            Self::Warn => "warn",
            Self::Fail => "error",
        }
    }
}

#[derive(Debug, Clone)]
struct Check {
    id: &'static str,
    label: &'static str,
    status: CheckStatus,
    detail: String,
}

impl Check {
    fn new(id: &'static str, label: &'static str, status: CheckStatus, detail: impl Into<String>) -> Self {
        Self {
            id,
            label,
            status,
            detail: detail.into(),
        }
    }
}

/// Which local engine a model family needs. The two local engines are not
/// interchangeable: llama.cpp loads GGUF text models, whisper.cpp loads Whisper
/// ggml models.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum EnginePlan {
    /// GGUF text model: llama.cpp is published in the app, its adapter is not
    /// written yet.
    LlamaCpp,
    /// Whisper ggml model: this build publishes no whisper.cpp runtime and has
    /// no adapter for it, and llama.cpp cannot load these files.
    WhisperCpp,
    /// No engine for this family in this build.
    None,
}

fn engine_plan(family: &str) -> EnginePlan {
    match family.trim().to_ascii_lowercase().as_str() {
        // The `Qwen3` family entry is the GGUF text model; `Qwen3-ASR` needs a
        // different runtime and must not be folded into llama.cpp.
        "qwen3" => EnginePlan::LlamaCpp,
        "whisper" => EnginePlan::WhisperCpp,
        _ => EnginePlan::None,
    }
}

fn llama_server_binary() -> &'static str {
    if cfg!(windows) {
        "llama-server.exe"
    } else {
        "llama-server"
    }
}

/// The engine line reports what this build can actually do for the family. A
/// GGUF text model has a CPU adapter now, so an installed runtime passes; the
/// compatibility test still reads only files, and the detail says so instead of
/// implying that a model was loaded.
fn engine_check(request: &CompatibilityRequest, runtime: Option<&InstalledRuntime>) -> Check {
    match engine_plan(&request.family) {
        EnginePlan::LlamaCpp => match runtime {
            Some(row) if Path::new(&row.path).join(llama_server_binary()).is_file() => Check::new(
                "engine",
                "推理运行时",
                CheckStatus::Pass,
                format!(
                    "llama.cpp {} 已安装，{} 在磁盘上；本版本提供 CPU 推理适配器，推理测试会真实加载模型（兼容性体检只读取文件，不产生推理指标）",
                    row.version,
                    llama_server_binary()
                ),
            ),
            Some(row) => Check::new(
                "engine",
                "推理运行时",
                CheckStatus::Fail,
                format!(
                    "Missing runtime dependency: 安装记录里有 llama.cpp {}，但 {} 不在磁盘上，推理测试无法启动，需要重新安装。",
                    row.version,
                    llama_server_binary()
                ),
            ),
            None => Check::new(
                "engine",
                "推理运行时",
                CheckStatus::Fail,
                "Missing runtime dependency: 设置 → 基础运行环境里没有 llama.cpp 的安装记录，推理测试无法启动；请先安装 llama.cpp。"
                    .to_string(),
            ),
        },
        EnginePlan::WhisperCpp => Check::new(
            "engine",
            "推理运行时",
            CheckStatus::Fail,
            "Missing runtime dependency: Whisper 模型需要 whisper.cpp，本版本既没有它的运行时（基础运行环境只发布 llama.cpp 与 FFmpeg），也没有推理适配器；llama.cpp 不能加载 Whisper 模型，所以模型文件没有被加载，也没有产生任何推理指标。"
                .to_string(),
        ),
        EnginePlan::None => Check::new(
            "engine",
            "推理运行时",
            CheckStatus::Fail,
            format!(
                "Missing runtime dependency: 本版本没有 {} 的推理运行时适配器，模型未被加载，也没有产生任何推理指标。",
                request.backend.to_uppercase()
            ),
        ),
    }
}

fn file_suffix(name: &str) -> String {
    name.rsplit('.').next().unwrap_or_default().to_ascii_lowercase()
}

/// The checks run in order and each one only reports what it saw. A failed file
/// check does not stop later checks that are still meaningful.
fn run_checks(
    request: &CompatibilityRequest,
    directory: &Path,
    installed: &[InstalledModelFile],
    engine_runtime: Option<&InstalledRuntime>,
) -> Vec<Check> {
    let mut checks = Vec::new();

    checks.push(Check::new(
        "platform",
        "平台",
        CheckStatus::Pass,
        format!(
            "{} · {} · {}",
            std::env::consts::OS,
            std::env::consts::ARCH,
            std::env::consts::FAMILY
        ),
    ));

    if installed.is_empty() {
        checks.push(Check::new(
            "install_record",
            "安装记录",
            CheckStatus::Fail,
            if request.downloadable {
                format!(
                    "model_files 中没有 {} 的记录：这个变体没有下载完成过。请在模型中心下载后再测试。",
                    request.variant_id
                )
            } else {
                format!(
                    "model_files 中没有 {} 的记录，而且这个变体的文件清单与 SHA-256 尚未核对，应用内下载保持禁用：本机无法安装，也无法测试。",
                    request.variant_id
                )
            },
        ));
        for (id, label) in [
            ("file", "模型文件"),
            ("gguf_header", "GGUF 头部"),
            ("quantization", "量化核对"),
        ] {
            checks.push(Check::new(
                id,
                label,
                CheckStatus::Skipped,
                "没有安装记录，未检查磁盘上的文件",
            ));
        }
    } else {
        checks.push(Check::new(
            "install_record",
            "安装记录",
            CheckStatus::Pass,
            format!("{} 个文件已记录为安装", installed.len()),
        ));

        // Existence and recorded size, per file.
        let mut missing = Vec::new();
        let mut changed = Vec::new();
        for file in installed {
            let path = directory.join(&file.file_name);
            match std::fs::metadata(&path) {
                Ok(metadata) => {
                    if metadata.len() as i64 != file.size_bytes {
                        changed.push(format!(
                            "{} 记录 {} 字节，磁盘上 {} 字节",
                            file.file_name,
                            file.size_bytes,
                            metadata.len()
                        ));
                    }
                }
                Err(error) => missing.push(format!("{}（{error}）", file.file_name)),
            }
        }
        if !missing.is_empty() {
            checks.push(Check::new(
                "file",
                "模型文件",
                CheckStatus::Fail,
                format!(
                    "模型目录里找不到这些文件：{}。文件被移动或删除过，请重新下载。",
                    missing.join("、")
                ),
            ));
        } else if !changed.is_empty() {
            checks.push(Check::new(
                "file",
                "模型文件",
                CheckStatus::Fail,
                format!(
                    "文件大小与安装记录不一致：{}。请重新下载并校验。",
                    changed.join("；")
                ),
            ));
        } else {
            checks.push(Check::new(
                "file",
                "模型文件",
                CheckStatus::Pass,
                format!(
                    "{} 个文件都在磁盘上，大小与安装记录一致（共 {}）",
                    installed.len(),
                    readable(installed.iter().map(|file| file.size_bytes.max(0) as u64).sum())
                ),
            ));
        }

        // GGUF header: the format that carries an architecture and a file type.
        let gguf_file = installed
            .iter()
            .find(|file| file.file_name == request.file_name)
            .or_else(|| installed.iter().find(|file| file_suffix(&file.file_name) == "gguf"));
        let header = match gguf_file {
            Some(file) => match gguf::inspect(&directory.join(&file.file_name)) {
                Ok(header) => {
                    checks.push(Check::new(
                        "gguf_header",
                        "GGUF 头部",
                        CheckStatus::Pass,
                        format!(
                            "{} · GGUF v{} · {} 个张量 · 架构 {}",
                            file.file_name,
                            header.version,
                            header.tensor_count,
                            header.architecture.as_deref().unwrap_or("未声明")
                        ),
                    ));
                    Some(header)
                }
                Err(error) => {
                    checks.push(Check::new(
                        "gguf_header",
                        "GGUF 头部",
                        CheckStatus::Fail,
                        format!("{}：{}", file.file_name, error),
                    ));
                    None
                }
            },
            None => {
                checks.push(Check::new(
                    "gguf_header",
                    "GGUF 头部",
                    CheckStatus::Skipped,
                    "这个变体不是 GGUF 文件，头部检查不适用",
                ));
                None
            }
        };

        // The declared quantization must match the catalogue: a file swapped for
        // another quantization would otherwise run under a false name.
        match header.as_ref().map(|header| (header.file_type, header.quantization())) {
            Some((Some(file_type), declared)) => {
                let requested = request.quantization.to_ascii_lowercase();
                match declared {
                    Some(name) if name == requested => checks.push(Check::new(
                        "quantization",
                        "量化核对",
                        CheckStatus::Pass,
                        format!("头部声明 file_type={file_type}（{name}），与目录一致"),
                    )),
                    Some(name) => checks.push(Check::new(
                        "quantization",
                        "量化核对",
                        CheckStatus::Fail,
                        format!(
                            "头部声明 file_type={file_type}（{name}），目录写的是 {requested}：文件与条目不对应"
                        ),
                    )),
                    None => checks.push(Check::new(
                        "quantization",
                        "量化核对",
                        CheckStatus::Warn,
                        format!("头部声明 file_type={file_type}，目录没有这个量化的名字，无法自动核对"),
                    )),
                }
            }
            Some((None, _)) => checks.push(Check::new(
                "quantization",
                "量化核对",
                CheckStatus::Warn,
                "头部没有 general.file_type，无法核对量化方式",
            )),
            None => checks.push(Check::new(
                "quantization",
                "量化核对",
                CheckStatus::Skipped,
                "没有可用的 GGUF 头部，未核对量化方式",
            )),
        }

        // Memory: a model larger than most of RAM will fail at load time.
        let needed: u64 = installed.iter().map(|file| file.size_bytes.max(0) as u64).sum();
        let mut system = sysinfo::System::new();
        system.refresh_memory();
        let total = system.total_memory();
        if total == 0 {
            checks.push(Check::new(
                "memory",
                "内存预算",
                CheckStatus::Warn,
                format!("无法读取本机内存；模型文件 {}，加载前请确认可用内存。", readable(needed)),
            ));
        } else if needed.saturating_mul(10) > total.saturating_mul(7) {
            checks.push(Check::new(
                "memory",
                "内存预算",
                CheckStatus::Warn,
                format!(
                    "模型文件 {}，本机内存 {}：加载时可能不足，建议改用更小的量化版本。",
                    readable(needed),
                    readable(total)
                ),
            ));
        } else {
            checks.push(Check::new(
                "memory",
                "内存预算",
                CheckStatus::Pass,
                format!("模型文件 {} · 本机内存 {}", readable(needed), readable(total)),
            ));
        }
    }

    // Runtime: the backend has to be one the variant was published for.
    let supported = request
        .variant_runtimes
        .iter()
        .any(|runtime| runtime.eq_ignore_ascii_case(&request.backend));
    if supported {
        checks.push(Check::new(
            "runtime",
            "运行时",
            CheckStatus::Pass,
            format!("变体发布时支持 {} 后端", request.backend.to_uppercase()),
        ));
    } else {
        checks.push(Check::new(
            "runtime",
            "运行时",
            CheckStatus::Fail,
            format!(
                "Runtime mismatch: 变体只发布了 {}，本次请求 {}。请改用变体支持的运行时。",
                if request.variant_runtimes.is_empty() {
                    "（未声明）".to_string()
                } else {
                    request
                        .variant_runtimes
                        .iter()
                        .map(|runtime| runtime.to_uppercase())
                        .collect::<Vec<_>>()
                        .join(" / ")
                },
                request.backend.to_uppercase()
            ),
        ));
    }

    // What the installed runtime can do for this family, and what still blocks
    // it. The compatibility check itself never loads a model.
    checks.push(engine_check(request, engine_runtime));

    checks
}

fn run_id() -> String {
    static SEQUENCE: AtomicU64 = AtomicU64::new(0);
    let millis = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|elapsed| elapsed.as_millis())
        .unwrap_or(0);
    format!(
        "run-{millis}-{}",
        SEQUENCE.fetch_add(1, Ordering::Relaxed)
    )
}

fn empty_metrics() -> serde_json::Value {
    serde_json::json!({
        "loadMs": null,
        "firstTokenMs": null,
        "totalMs": null,
        "audioDurationMs": null,
        "realTimeFactor": null,
        "peakMemoryMb": null,
        "deviceLabel": null,
        "cer": null,
        "wer": null,
        "missingLineRate": null,
        "duplicateRate": null,
    })
}

fn build_record(
    request: &CompatibilityRequest,
    checks: &[Check],
    started_at: &str,
) -> test_runs::TestRunRecord {
    let failures: Vec<&Check> = checks
        .iter()
        .filter(|check| check.status == CheckStatus::Fail)
        .collect();
    let logs = checks
        .iter()
        .enumerate()
        .map(|(index, check)| {
            serde_json::json!({
                "id": format!("{}-{index}", check.id),
                "at": started_at,
                "level": check.status.log_level(),
                "message": format!("{} · {}：{}", check.label, check.status.label(), check.detail),
            })
        })
        .collect::<Vec<_>>();

    test_runs::TestRunRecord {
        id: run_id(),
        model_id: request.model_id.clone(),
        model_name: request.model_name.clone(),
        variant_id: request.variant_id.clone(),
        quantization: request.quantization.clone(),
        backend: request.backend.clone(),
        device_label: request.device_label.clone(),
        audio_name: String::new(),
        reference_text: None,
        started_at: started_at.to_string(),
        status: if failures.is_empty() { "passed" } else { "failed" }.to_string(),
        metrics: empty_metrics(),
        transcript: String::new(),
        logs: serde_json::Value::Array(logs),
        error_summary: if failures.is_empty() {
            None
        } else {
            Some(
                failures
                    .iter()
                    .map(|check| check.detail.as_str())
                    .collect::<Vec<_>>()
                    .join("；"),
            )
        },
        data_source: "inspection".to_string(),
    }
}

/// Runs the compatibility checks and stores the result. The command never
/// resolves with a `passed` run today: no inference runtime is bundled, and the
/// engine check is a real failure rather than a silent success.
#[tauri::command]
pub fn run_compatibility_test<R: tauri::Runtime>(
    app: AppHandle<R>,
    state: State<'_, DatabaseState>,
    request: CompatibilityRequest,
) -> Result<test_runs::TestRunRecord, String> {
    let directory = crate::model_commands::resolve_directory(&app, &request.directory)?;

    let (installed, engine_runtime, started_at) = state.inner().with(|database| {
        database
            .with_connection(|conn| {
                let installed = model_files::list_for_variant(
                    conn,
                    &request.model_id,
                    &request.variant_id,
                )?;
                let engine_runtime = runtime_rows::find(conn, "llama-cpp")?;
                let started_at = test_runs::now(conn)?;
                Ok((installed, engine_runtime, started_at))
            })
            .map_err(|error| format!("读取模型文件记录失败：{error}"))
    })?;

    let checks = run_checks(&request, &directory, &installed, engine_runtime.as_ref());
    let record = build_record(&request, &checks, &started_at);

    state.inner().with(|database| {
        database
            .with_connection(|conn| test_runs::insert(conn, &record))
            .map_err(|error| format!("测试结果写入本地数据库失败：{error}"))
    })?;

    tracing::info!(
        model_id = %request.model_id,
        variant_id = %request.variant_id,
        status = %record.status,
        checks = checks.len(),
        "compatibility test stored"
    );
    Ok(record)
}

/// The instruction is fixed here, not in the UI, so two runs of the same line
/// ask the model the same thing and their timings stay comparable.
fn translation_prompt(language: &str, source: &str) -> String {
    format!(
        "你是专业的日语影视字幕译者。把下面的{language}台词翻译成简体中文。只输出译文，不要解释，不要加引号，不要保留原文。\n\n{source}"
    )
}

fn engine_metrics(generation: &llama::Generation, device_label: &str) -> serde_json::Value {
    serde_json::json!({
        "loadMs": generation.load_ms,
        "firstTokenMs": generation.first_token_ms,
        "totalMs": generation.total_ms,
        "audioDurationMs": null,
        "realTimeFactor": null,
        "peakMemoryMb": generation.peak_memory_mb,
        "deviceLabel": device_label,
        "cer": null,
        "wer": null,
        "missingLineRate": null,
        "duplicateRate": null,
    })
}

fn engine_logs(
    generation: &llama::Generation,
    runtime_version: &str,
    started_at: &str,
    threads: u32,
    context_length: u32,
) -> serde_json::Value {
    let mut lines = vec![
        format!(
            "推理运行时 · 通过：llama.cpp {runtime_version} 启动，CPU · {threads} 线程，上下文 {context_length}"
        ),
        format!(
            "模型加载 · 通过：{} ms 内完成加载并响应 /health",
            generation.load_ms
        ),
        format!(
            "首次输出 · 通过：首个 token 用时 {} ms",
            generation.first_token_ms
        ),
        format!(
            "生成完成 · 通过：{} ms，峰值内存 {} MB",
            generation.total_ms, generation.peak_memory_mb
        ),
    ];
    if let Some(tokens) = generation.completion_tokens {
        lines.push(format!("输出统计 · 信息：{tokens} 个 completion token"));
    }
    if generation.thinking_removed {
        lines.push(
            "提示 · 注意：模型输出了 think 推理块，已从译文里移除（请求要求关闭思考）".to_string(),
        );
    }
    serde_json::Value::Array(
        lines
            .into_iter()
            .enumerate()
            .map(|(index, message)| {
                serde_json::json!({
                    "id": format!("engine-{index}"),
                    "at": started_at,
                    "level": "info",
                    "message": message,
                })
            })
            .collect(),
    )
}

/// Loads the installed GGUF through the installed llama-server and stores the
/// measured result. Every precondition is checked against the database and the
/// disk first: a request that cannot run returns its reason and writes no run,
/// so no record can claim inference that did not happen.
#[tauri::command]
pub async fn run_inference_test<R: tauri::Runtime>(
    app: AppHandle<R>,
    state: State<'_, DatabaseState>,
    request: InferenceRequest,
) -> Result<test_runs::TestRunRecord, String> {
    let directory = crate::model_commands::resolve_directory(&app, &request.directory)?;
    if engine_plan(&request.family) != EnginePlan::LlamaCpp {
        return Err(format!(
            "Missing runtime dependency: 本版本没有 {} 的推理适配器；可以在模型实验室里运行兼容性体检，但不会产生推理指标。",
            request.family
        ));
    }
    if !request.backend.eq_ignore_ascii_case("cpu") {
        return Err(format!(
            "Runtime mismatch: 本版本只接入了 CPU 推理适配器，本次请求 {}。请改用 CPU。",
            request.backend.to_uppercase()
        ));
    }
    let source = request.prompt.trim();
    if source.is_empty() {
        return Err("推理测试需要待翻译的文本，本次没有发送任何请求。".to_string());
    }

    let (installed, runtime, started_at) = state.inner().with(|database| {
        database
            .with_connection(|conn| {
                let installed = model_files::list_for_variant(
                    conn,
                    &request.model_id,
                    &request.variant_id,
                )?;
                let runtime = runtime_rows::find(conn, "llama-cpp")?;
                let started_at = test_runs::now(conn)?;
                Ok((installed, runtime, started_at))
            })
            .map_err(|error| format!("读取模型文件记录失败：{error}"))
    })?;

    let file = installed
        .iter()
        .find(|file| file.file_name == request.file_name)
        .ok_or_else(|| {
            format!(
                "Missing model file: model_files 中没有 {} 的记录，这个变体没有安装完成。请先在模型中心下载。",
                request.file_name
            )
        })?;
    let file_name = file.file_name.clone();
    let expected_bytes = file.size_bytes;
    let model_path = directory.join(&file_name);
    let metadata = std::fs::metadata(&model_path).map_err(|error| {
        format!("Missing model file: 磁盘上找不到 {file_name}（{error}）。请重新下载。")
    })?;
    if metadata.len() as i64 != expected_bytes {
        return Err(format!(
            "模型文件大小与安装记录不一致：{file_name} 记录 {expected_bytes} 字节，磁盘上 {} 字节。请重新下载并校验。",
            metadata.len()
        ));
    }

    let runtime = runtime.ok_or_else(|| {
        "Missing runtime dependency: 设置 → 基础运行环境里没有 llama.cpp 的安装记录，推理测试无法启动；请先安装 llama.cpp。"
            .to_string()
    })?;
    let server_binary = Path::new(&runtime.path).join(llama_server_binary());
    if !server_binary.is_file() {
        return Err(format!(
            "Missing runtime dependency: 安装记录里有 llama.cpp {}，但 {} 不在磁盘上，需要重新安装。",
            runtime.version,
            llama_server_binary()
        ));
    }

    let prompt = translation_prompt(&request.language, source);
    let threads = request.threads.clamp(1, 64);
    let context_length = request.context_length.clamp(512, 131_072);
    let temperature = request.temperature.clamp(0.0, 2.0);
    let timeout = Duration::from_secs(request.timeout_seconds.clamp(10, 600));
    let generation = tauri::async_runtime::spawn_blocking(move || {
        llama::generate(&llama::GenerationRequest {
            server: &server_binary,
            model: &model_path,
            prompt: &prompt,
            threads,
            context_length,
            temperature,
            max_tokens: 256,
            timeout,
        })
    })
    .await
    .map_err(|error| format!("推理任务没有启动：{error}"))??;

    let device_label = request.device_label.clone();
    let record = test_runs::TestRunRecord {
        id: run_id(),
        model_id: request.model_id.clone(),
        model_name: request.model_name.clone(),
        variant_id: request.variant_id.clone(),
        quantization: request.quantization.clone(),
        backend: "cpu".to_string(),
        device_label: device_label.clone(),
        audio_name: String::new(),
        reference_text: Some(source.to_string()),
        started_at: started_at.clone(),
        status: "passed".to_string(),
        metrics: engine_metrics(&generation, &device_label),
        transcript: generation.text.clone(),
        logs: engine_logs(
            &generation,
            &runtime.version,
            &started_at,
            threads,
            context_length,
        ),
        error_summary: None,
        data_source: "engine".to_string(),
    };

    state.inner().with(|database| {
        database
            .with_connection(|conn| test_runs::insert(conn, &record))
            .map_err(|error| format!("测试结果写入本地数据库失败：{error}"))
    })?;

    tracing::info!(
        model_id = %request.model_id,
        variant_id = %request.variant_id,
        load_ms = generation.load_ms,
        total_ms = generation.total_ms,
        "local inference stored"
    );
    Ok(record)
}

#[tauri::command]
pub fn list_test_runs(state: State<'_, DatabaseState>) -> Result<Vec<test_runs::TestRunRecord>, String> {
    state.inner().with(|database| {
        let runs = database
            .with_connection(|conn| test_runs::list(conn, HISTORY_LIMIT))
            .map_err(|error| format!("读取测试记录失败：{error}"))?;
        tracing::info!(count = runs.len(), "loaded test runs from sqlite");
        Ok(runs)
    })
}

#[tauri::command]
pub fn clear_test_runs(state: State<'_, DatabaseState>) -> Result<usize, String> {
    let removed = state.inner().with(|database| {
        database
            .with_connection(|conn| test_runs::clear(conn))
            .map_err(|error| format!("清空测试记录失败：{error}"))
    })?;
    tracing::info!(removed, "test runs cleared");
    Ok(removed)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_support::temp_dir;
    use tauri::Manager;

    fn push_string(bytes: &mut Vec<u8>, value: &str) {
        bytes.extend_from_slice(&(value.len() as u64).to_le_bytes());
        bytes.extend_from_slice(value.as_bytes());
    }

    /// A minimal v3 GGUF header that declares `file_type` the way a quantizer
    /// does, with an unrelated string array in between.
    fn write_gguf(dir: &Path, name: &str, file_type: u32) -> i64 {
        let mut bytes = Vec::new();
        bytes.extend_from_slice(b"GGUF");
        bytes.extend_from_slice(&3u32.to_le_bytes());
        bytes.extend_from_slice(&0u64.to_le_bytes());
        bytes.extend_from_slice(&3u64.to_le_bytes());

        push_string(&mut bytes, "general.architecture");
        bytes.extend_from_slice(&8u32.to_le_bytes());
        push_string(&mut bytes, "qwen3");

        push_string(&mut bytes, "tokenizer.ggml.tokens");
        bytes.extend_from_slice(&9u32.to_le_bytes());
        bytes.extend_from_slice(&8u32.to_le_bytes());
        bytes.extend_from_slice(&1u64.to_le_bytes());
        push_string(&mut bytes, "<s>");

        push_string(&mut bytes, "general.file_type");
        bytes.extend_from_slice(&4u32.to_le_bytes());
        bytes.extend_from_slice(&file_type.to_le_bytes());

        std::fs::write(dir.join(name), &bytes).expect("write gguf");
        bytes.len() as i64
    }

    fn request(dir: &Path) -> CompatibilityRequest {
        CompatibilityRequest {
            model_id: "qwen3-4b-gguf".to_string(),
            model_name: "Qwen3-4B".to_string(),
            variant_id: "qwen3-4b-q4km".to_string(),
            family: "Qwen3".to_string(),
            quantization: "q4_k_m".to_string(),
            backend: "cpu".to_string(),
            variant_runtimes: vec!["cpu".to_string()],
            file_name: "Qwen3-4B-Q4_K_M.gguf".to_string(),
            downloadable: true,
            directory: dir.to_string_lossy().into_owned(),
            device_label: "CPU · 8 线程".to_string(),
        }
    }

    fn record_install<R: tauri::Runtime>(app: &tauri::App<R>, name: &str, size_bytes: i64) {
        let installed = InstalledModelFile {
            model_id: "qwen3-4b-gguf".to_string(),
            variant_id: "qwen3-4b-q4km".to_string(),
            category: "llm".to_string(),
            file_name: name.to_string(),
            size_bytes,
            sha256: "7485fe6f11af29433bc51cab58009521f205840f5b4ae3a32fa7f92e8534fdf5".to_string(),
            installed_at: String::new(),
        };
        match app.state::<DatabaseState>().inner() {
            DatabaseState::Ready(database) => database
                .with_connection(|conn| model_files::upsert(conn, &installed))
                .expect("record install"),
            DatabaseState::Failed(reason) => panic!("database unavailable: {reason}"),
        }
    }

    fn stored_runs<R: tauri::Runtime>(app: &tauri::App<R>) -> Vec<test_runs::TestRunRecord> {
        match app.state::<DatabaseState>().inner() {
            DatabaseState::Ready(database) => database
                .with_connection(|conn| test_runs::list(conn, HISTORY_LIMIT))
                .expect("list runs"),
            DatabaseState::Failed(reason) => panic!("database unavailable: {reason}"),
        }
    }

    fn log_messages(run: &test_runs::TestRunRecord) -> Vec<String> {
        run.logs
            .as_array()
            .expect("logs array")
            .iter()
            .map(|line| line["message"].as_str().unwrap_or_default().to_string())
            .collect()
    }

    fn summary(run: &test_runs::TestRunRecord) -> String {
        run.error_summary.clone().unwrap_or_default()
    }

    /// The claim this command makes: an installed, correctly quantized file
    /// passes every file check, the missing engine is the only failure, and the
    /// result is stored once with its own provenance.
    #[test]
    fn an_installed_quantized_file_passes_its_checks_and_reports_the_missing_engine() {
        let dir = temp_dir("lab-inspect");
        let app = crate::mock_app!();
        let size = write_gguf(&dir, "Qwen3-4B-Q4_K_M.gguf", 15);
        record_install(&app, "Qwen3-4B-Q4_K_M.gguf", size);

        let run = run_compatibility_test(
            app.handle().clone(),
            app.state::<DatabaseState>(),
            request(&dir),
        )
        .expect("compatibility run");

        assert_eq!(run.data_source, "inspection");
        assert_eq!(run.status, "failed", "no engine ran, so the test cannot pass");
        assert!(
            summary(&run).contains("Missing runtime dependency"),
            "the missing engine must be the reported failure: {}",
            summary(&run)
        );
        assert!(
            !summary(&run).contains("找不到这些文件"),
            "the installed file must not be reported as missing: {}",
            summary(&run)
        );

        let messages = log_messages(&run);
        assert!(
            messages.iter().any(|line| line.contains("与目录一致")),
            "the header quantization must be checked: {messages:?}"
        );
        let directory_text = dir.to_string_lossy().into_owned();
        assert!(
            messages.iter().all(|line| !line.contains(&directory_text)),
            "a stored run must not carry an absolute path: {messages:?}"
        );
        assert_eq!(stored_runs(&app).len(), 1, "the run must be stored exactly once");
        assert_eq!(stored_runs(&app)[0].id, run.id);
        std::fs::remove_dir_all(&dir).ok();
    }

    /// A file replaced by another quantization would otherwise run under a false
    /// catalogue entry, so the header decides.
    #[test]
    fn a_header_quantization_that_differs_from_the_catalogue_fails() {
        let dir = temp_dir("lab-quant-mismatch");
        let app = crate::mock_app!();
        let size = write_gguf(&dir, "Qwen3-4B-Q4_K_M.gguf", 7); // Q8_0
        record_install(&app, "Qwen3-4B-Q4_K_M.gguf", size);

        let run = run_compatibility_test(
            app.handle().clone(),
            app.state::<DatabaseState>(),
            request(&dir),
        )
        .expect("compatibility run");

        assert_eq!(run.status, "failed");
        assert!(
            summary(&run).contains("文件与条目不对应"),
            "the mismatch must be reported: {}",
            summary(&run)
        );
        assert!(summary(&run).contains("q8_0"), "{}", summary(&run));
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn a_deleted_file_is_reported_instead_of_assumed_present() {
        let dir = temp_dir("lab-missing-file");
        let app = crate::mock_app!();
        record_install(&app, "Qwen3-4B-Q4_K_M.gguf", 4096);

        let run = run_compatibility_test(
            app.handle().clone(),
            app.state::<DatabaseState>(),
            request(&dir),
        )
        .expect("compatibility run");

        assert_eq!(run.status, "failed");
        assert!(
            summary(&run).contains("找不到这些文件"),
            "a missing file must be named: {}",
            summary(&run)
        );
        assert!(
            summary(&run).contains("Qwen3-4B-Q4_K_M.gguf"),
            "the file name (not a path) must be reported: {}",
            summary(&run)
        );
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn a_changed_file_size_is_reported_as_corruption() {
        let dir = temp_dir("lab-size-mismatch");
        let app = crate::mock_app!();
        let size = write_gguf(&dir, "Qwen3-4B-Q4_K_M.gguf", 15);
        record_install(&app, "Qwen3-4B-Q4_K_M.gguf", size + 1);

        let run = run_compatibility_test(
            app.handle().clone(),
            app.state::<DatabaseState>(),
            request(&dir),
        )
        .expect("compatibility run");

        assert_eq!(run.status, "failed");
        assert!(
            summary(&run).contains("文件大小与安装记录不一致"),
            "{}",
            summary(&run)
        );
        std::fs::remove_dir_all(&dir).ok();
    }

    /// Nothing installed: the command must still answer with what it knows and
    /// store that answer, without touching the disk.
    #[test]
    fn an_uninstalled_variant_explains_the_download_and_stores_the_failure() {
        let dir = temp_dir("lab-uninstalled");
        let app = crate::mock_app!();

        let run = run_compatibility_test(
            app.handle().clone(),
            app.state::<DatabaseState>(),
            request(&dir),
        )
        .expect("compatibility run");

        assert_eq!(run.status, "failed");
        assert!(
            summary(&run).contains("请在模型中心下载"),
            "the next step must be stated: {}",
            summary(&run)
        );
        assert_eq!(stored_runs(&app).len(), 1);
        std::fs::remove_dir_all(&dir).ok();
    }

    /// A variant whose source was never checked cannot be downloaded, so the
    /// failure must not send the user to a disabled button.
    #[test]
    fn an_unverified_variant_does_not_tell_the_user_to_download_it() {
        let dir = temp_dir("lab-unverified");
        let app = crate::mock_app!();
        let mut request = request(&dir);
        request.downloadable = false;

        let run = run_compatibility_test(
            app.handle().clone(),
            app.state::<DatabaseState>(),
            request,
        )
        .expect("compatibility run");

        assert!(
            summary(&run).contains("下载保持禁用"),
            "the real blocker must be stated: {}",
            summary(&run)
        );
        assert!(
            !summary(&run).contains("请在模型中心下载"),
            "the user cannot download a variant the catalogue disabled: {}",
            summary(&run)
        );
        std::fs::remove_dir_all(&dir).ok();
    }

    /// Whisper is not a llama.cpp model: loading it would fail, so the engine
    /// check must not blame a missing llama.cpp adapter alone.
    #[test]
    fn a_whisper_model_names_whisper_cpp_as_its_missing_runtime() {
        let dir = temp_dir("lab-whisper");
        let app = crate::mock_app!();
        let mut request = request(&dir);
        request.model_id = "kotoba-whisper-v2.2".to_string();
        request.model_name = "Kotoba Whisper v2.2".to_string();
        request.variant_id = "kotoba-q5_1".to_string();
        request.family = "Whisper".to_string();
        request.quantization = "q5_1".to_string();
        request.file_name = "ggml-model-q5_1.bin".to_string();
        request.downloadable = false;

        let run = run_compatibility_test(
            app.handle().clone(),
            app.state::<DatabaseState>(),
            request,
        )
        .expect("compatibility run");

        assert!(
            summary(&run).contains("whisper.cpp"),
            "the engine must name the runtime Whisper needs: {}",
            summary(&run)
        );
        assert!(
            summary(&run).contains("Missing runtime dependency"),
            "{}",
            summary(&run)
        );
        std::fs::remove_dir_all(&dir).ok();
    }

    /// With both the model and the runtime installed, every check passes. The
    /// engine line still says no model was loaded: the compatibility test reads
    /// files, and inference has its own command.
    #[test]
    fn an_installed_model_and_runtime_pass_the_compatibility_check() {
        let dir = temp_dir("lab-engine-installed");
        let runtime_root = temp_dir("lab-engine-runtime");
        let app = crate::mock_app!();
        let size = write_gguf(&dir, "Qwen3-4B-Q4_K_M.gguf", 15);
        record_install(&app, "Qwen3-4B-Q4_K_M.gguf", size);
        std::fs::write(runtime_root.join(llama_server_binary()), b"#!/bin/sh\n")
            .expect("fake llama-server");
        let row = InstalledRuntime {
            id: "llama-cpp".into(),
            version: "b12843".into(),
            path: runtime_root.to_string_lossy().into_owned(),
            bytes: 12,
            sha256: "a".repeat(64),
            source_url: "https://example.invalid".into(),
            installed_at: String::new(),
        };
        match app.state::<DatabaseState>().inner() {
            DatabaseState::Ready(database) => database
                .with_connection(|conn| runtime_rows::upsert(conn, &row))
                .expect("record runtime"),
            DatabaseState::Failed(reason) => panic!("database unavailable: {reason}"),
        }

        let run = run_compatibility_test(
            app.handle().clone(),
            app.state::<DatabaseState>(),
            request(&dir),
        )
        .expect("compatibility run");

        assert_eq!(run.status, "passed", "{:?}", summary(&run));
        assert_eq!(run.data_source, "inspection");
        assert!(
            run.metrics["loadMs"].is_null(),
            "a file check must not invent a load time"
        );
        let messages = log_messages(&run);
        assert!(
            messages.iter().any(|line| line.contains("llama.cpp b12843 已安装")),
            "an installed runtime must not be reported as missing: {messages:?}"
        );
        assert!(
            messages.iter().any(|line| line.contains("不产生推理指标")),
            "the check must not imply that a model was loaded: {messages:?}"
        );
        std::fs::remove_dir_all(&dir).ok();
        std::fs::remove_dir_all(&runtime_root).ok();
    }

    fn inference_request(dir: &Path) -> InferenceRequest {
        InferenceRequest {
            model_id: "qwen3-4b-gguf".to_string(),
            model_name: "Qwen3-4B".to_string(),
            variant_id: "qwen3-4b-q4km".to_string(),
            family: "Qwen3".to_string(),
            quantization: "q4_k_m".to_string(),
            backend: "cpu".to_string(),
            file_name: "Qwen3-4B-Q4_K_M.gguf".to_string(),
            directory: dir.to_string_lossy().into_owned(),
            device_label: "CPU · 8 线程".to_string(),
            threads: 8,
            temperature: 0.3,
            context_length: 4096,
            prompt: "おはよう。今日も早いね。".to_string(),
            language: "日语".to_string(),
            timeout_seconds: 120,
        }
    }

    fn run_inference<R: tauri::Runtime>(
        app: &tauri::App<R>,
        request: InferenceRequest,
    ) -> Result<test_runs::TestRunRecord, String> {
        tauri::async_runtime::block_on(run_inference_test(
            app.handle().clone(),
            app.state::<DatabaseState>(),
            request,
        ))
    }

    /// An inference that cannot start must not leave a record that looks like a
    /// real generation.
    #[test]
    fn inference_without_an_installed_model_is_refused_and_stores_nothing() {
        let dir = temp_dir("lab-infer-no-model");
        let app = crate::mock_app!();

        let error = run_inference(&app, inference_request(&dir)).expect_err("no file, no run");

        assert!(error.contains("Missing model file"), "{error}");
        assert!(stored_runs(&app).is_empty(), "a refused run must not be stored");
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn inference_without_llama_cpp_names_the_runtime_and_stores_nothing() {
        let dir = temp_dir("lab-infer-no-runtime");
        let app = crate::mock_app!();
        let size = write_gguf(&dir, "Qwen3-4B-Q4_K_M.gguf", 15);
        record_install(&app, "Qwen3-4B-Q4_K_M.gguf", size);

        let error = run_inference(&app, inference_request(&dir)).expect_err("no runtime, no run");

        assert!(error.contains("没有 llama.cpp 的安装记录"), "{error}");
        assert!(
            error.contains("基础运行环境"),
            "the next step must name where to install it: {error}"
        );
        assert!(stored_runs(&app).is_empty());
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn inference_for_a_family_without_an_adapter_is_refused() {
        let dir = temp_dir("lab-infer-whisper");
        let app = crate::mock_app!();
        let mut request = inference_request(&dir);
        request.family = "Whisper".to_string();

        let error = run_inference(&app, request).expect_err("no adapter, no run");

        assert!(error.contains("推理适配器"), "{error}");
        assert!(error.contains("兼容性体检"), "{error}");
        assert!(stored_runs(&app).is_empty());
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn inference_on_a_backend_without_an_adapter_is_a_runtime_mismatch() {
        let dir = temp_dir("lab-infer-metal");
        let app = crate::mock_app!();
        let mut request = inference_request(&dir);
        request.backend = "metal".to_string();

        let error = run_inference(&app, request).expect_err("cpu adapter only");

        assert!(error.contains("Runtime mismatch"), "{error}");
        assert!(error.contains("CPU"), "{error}");
        std::fs::remove_dir_all(&dir).ok();
    }

    /// The real slice: the downloaded Qwen3-4B GGUF goes through the installed
    /// llama.cpp and the stored run carries measured numbers. Both directories
    /// come from the environment because they are machine state, not fixtures.
    #[test]
    #[ignore = "requires the real 2.33 GiB GGUF and an installed llama.cpp"]
    fn network_generates_a_translation_with_the_real_qwen3_4b() {
        let model_dir = std::path::PathBuf::from(
            std::env::var("KOESUB_TEST_MODEL_DIR").expect("KOESUB_TEST_MODEL_DIR"),
        );
        let llama_dir = std::path::PathBuf::from(
            std::env::var("KOESUB_TEST_LLAMA_DIR").expect("KOESUB_TEST_LLAMA_DIR"),
        );
        let size = std::fs::metadata(model_dir.join("Qwen3-4B-Q4_K_M.gguf"))
            .expect("the full GGUF is downloaded")
            .len() as i64;
        assert_eq!(size, 2_497_280_256, "the file must be the verified object");

        let app = crate::mock_app!();
        record_install(&app, "Qwen3-4B-Q4_K_M.gguf", size);
        let row = InstalledRuntime {
            id: "llama-cpp".into(),
            version: "b12843".into(),
            path: llama_dir.to_string_lossy().into_owned(),
            bytes: 0,
            sha256: "a".repeat(64),
            source_url: "https://example.invalid".into(),
            installed_at: String::new(),
        };
        match app.state::<DatabaseState>().inner() {
            DatabaseState::Ready(database) => database
                .with_connection(|conn| runtime_rows::upsert(conn, &row))
                .expect("record runtime"),
            DatabaseState::Failed(reason) => panic!("database unavailable: {reason}"),
        }

        // The test reads the model from its real directory, not the mock app's.
        let mut request = inference_request(&model_dir);
        request.directory = model_dir.to_string_lossy().into_owned();
        let run = run_inference(&app, request).expect("real inference");

        println!("transcript: {}", run.transcript);
        println!("metrics: {}", run.metrics);
        assert_eq!(run.data_source, "engine");
        assert_eq!(run.status, "passed");
        assert!(!run.transcript.trim().is_empty());
        assert!(run.metrics["loadMs"].as_u64().unwrap_or(0) > 0);
        assert!(run.metrics["firstTokenMs"].as_u64().unwrap_or(0) > 0);
        assert!(run.metrics["peakMemoryMb"].as_u64().unwrap_or(0) > 0);
        assert_eq!(stored_runs(&app).len(), 1);
    }

    #[test]
    fn a_backend_the_variant_does_not_publish_is_a_runtime_mismatch() {
        let dir = temp_dir("lab-runtime");
        let app = crate::mock_app!();
        let size = write_gguf(&dir, "Qwen3-4B-Q4_K_M.gguf", 15);
        record_install(&app, "Qwen3-4B-Q4_K_M.gguf", size);

        let mut incompatible = request(&dir);
        incompatible.backend = "metal".to_string();
        let run = run_compatibility_test(
            app.handle().clone(),
            app.state::<DatabaseState>(),
            incompatible,
        )
        .expect("compatibility run");

        assert_eq!(run.status, "failed");
        assert!(
            summary(&run).contains("Runtime mismatch"),
            "{}",
            summary(&run)
        );
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn history_is_readable_newest_first_and_clearable() {
        let dir = temp_dir("lab-history");
        let app = crate::mock_app!();
        let size = write_gguf(&dir, "Qwen3-4B-Q4_K_M.gguf", 15);
        record_install(&app, "Qwen3-4B-Q4_K_M.gguf", size);

        for _ in 0..2 {
            run_compatibility_test(
                app.handle().clone(),
                app.state::<DatabaseState>(),
                request(&dir),
            )
            .expect("compatibility run");
        }

        let listed = list_test_runs(app.state::<DatabaseState>()).expect("list");
        assert_eq!(listed.len(), 2);
        assert!(listed[0].started_at >= listed[1].started_at);

        let removed = clear_test_runs(app.state::<DatabaseState>()).expect("clear");
        assert_eq!(removed, 2);
        assert!(list_test_runs(app.state::<DatabaseState>()).expect("list").is_empty());
        std::fs::remove_dir_all(&dir).ok();
    }
}
