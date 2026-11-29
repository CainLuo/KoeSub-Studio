//! Model Test Lab backend.
//!
//! The compatibility test inspects what is actually installed: the `model_files`
//! record, the file on disk, its GGUF header, the quantization it declares and
//! the runtime the variant was published for. No engine adapter ships with this
//! build, so the run still ends with `Missing runtime dependency` — but every
//! check above that line is a real measurement, and the result is stored in
//! `test_runs` with `dataSource: "inspection"`. The engine line names the
//! concrete blocker for the model family: a Whisper model cannot be loaded by
//! llama.cpp at all, while a GGUF text model is waiting on the adapter (and,
//! when the install record says so, on the runtime download as well). Nothing
//! here is labelled as inference, and no metric is invented.

use std::path::Path;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::Deserialize;
use tauri::{AppHandle, State};

use crate::db::model_files::InstalledModelFile;
use crate::db::runtimes::InstalledRuntime;
use crate::db::{model_files, runtimes as runtime_rows, test_runs, DatabaseState};
use crate::gguf;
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

/// The engine line is the run's real blocker, so it names the specific one
/// instead of repeating "no adapter" for every family.
fn engine_detail(request: &CompatibilityRequest, runtime: Option<&InstalledRuntime>) -> String {
    match engine_plan(&request.family) {
        EnginePlan::LlamaCpp => match runtime {
            Some(row) if Path::new(&row.path).join(llama_server_binary()).is_file() => format!(
                "Missing runtime dependency: llama.cpp {} 已安装，但本版本还没有把 GGUF 交给它的推理适配器；模型文件没有被加载，也没有产生任何推理指标。",
                row.version
            ),
            Some(row) => format!(
                "Missing runtime dependency: 安装记录里有 llama.cpp {}，但 {} 不在磁盘上，需要重新安装；本版本也还没有推理适配器。模型文件没有被加载，也没有产生任何推理指标。",
                row.version,
                llama_server_binary()
            ),
            None => "Missing runtime dependency: 本版本还没有把 GGUF 交给 llama.cpp 的推理适配器，设置 → 基础运行环境里也没有 llama.cpp 的安装记录；模型文件没有被加载，也没有产生任何推理指标。".to_string(),
        },
        EnginePlan::WhisperCpp => "Missing runtime dependency: Whisper 模型需要 whisper.cpp，本版本既没有它的运行时（基础运行环境只发布 llama.cpp 与 FFmpeg），也没有推理适配器；llama.cpp 不能加载 Whisper 模型，所以模型文件没有被加载，也没有产生任何推理指标。".to_string(),
        EnginePlan::None => format!(
            "Missing runtime dependency: 本版本没有 {} 的推理运行时适配器，模型未被加载，也没有产生任何推理指标。",
            request.backend.to_uppercase()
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

    // No engine adapter is bundled, so this is the honest blocker: the files were
    // checked, but nothing was loaded and nothing was inferred. The detail names
    // the blocker for this family rather than a generic message.
    checks.push(Check::new(
        "engine",
        "推理运行时",
        CheckStatus::Fail,
        engine_detail(request, engine_runtime),
    ));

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

    /// The engine line reads the real install record: an installed llama.cpp is
    /// reported as installed, so the remaining blocker is the adapter.
    #[test]
    fn an_installed_llama_cpp_is_reported_as_installed_not_missing() {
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

        assert!(
            summary(&run).contains("llama.cpp b12843 已安装"),
            "an installed runtime must not be reported as missing: {}",
            summary(&run)
        );
        std::fs::remove_dir_all(&dir).ok();
        std::fs::remove_dir_all(&runtime_root).ok();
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
