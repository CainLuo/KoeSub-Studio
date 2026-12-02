//! Japanese → Simplified Chinese subtitle translation with a local llama.cpp
//! model.
//!
//! One `llama-server` is started for the project, the recognized lines are sent
//! in small JSON batches, and every returned array must match the batch length
//! before anything is written. A failed or mismatched batch writes no subtitle,
//! so a half-translated project never looks finished.
//!
//! The translation never rewrites the Japanese text or the review status: it
//! only fills `chinese`, which the editor can still correct by hand.

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, Emitter, Runtime, State};

use crate::asr::find_binary;
use crate::db::settings::APP_SETTINGS_KEY;
use crate::db::{cues, model_files, settings, DatabaseState};
use crate::llama::Session;
use crate::model_commands::resolve_directory;

pub const PROGRESS_EVENT: &str = "translation-progress";

/// Enough lines to amortize the prompt, small enough that a 4B CPU model still
/// returns a short, parseable array.
const BATCH_SIZE: usize = 8;
const CONTEXT_LENGTH: u32 = 4_096;
const MAX_TOKENS: usize = 1_024;
const REQUEST_TIMEOUT: Duration = Duration::from_secs(180);

const INSTRUCTIONS: &str = "你是日语字幕翻译器。把 JSON 数组里的每条日语字幕翻译成简体中文。\n要求：\n1. 输出与输入等长的 JSON 字符串数组，顺序不变；\n2. 每条译文只对应一条原文，不合并、不拆分、不添加解释；\n3. 只输出 JSON 数组本身，不要代码块或其它文字。\n\n";

/// Which translations are running now, so one project cannot be translated
/// twice at the same time and cancel can reach the worker between batches.
#[derive(Default)]
pub struct TranslationRegistry {
    active: Mutex<HashMap<String, Arc<AtomicBool>>>,
}

impl TranslationRegistry {
    fn register(&self, project_id: &str) -> Result<Arc<AtomicBool>, String> {
        let mut active = self
            .active
            .lock()
            .map_err(|_| "翻译状态不可用，请重启应用。".to_string())?;
        if active.contains_key(project_id) {
            return Err("这个项目正在翻译中。".to_string());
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
pub struct TranslationModelInfo {
    pub model_id: String,
    pub variant_id: String,
    pub file_name: String,
    pub size_bytes: i64,
}

/// What the project page and settings show about the translation chain.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TranslationEngineStatus {
    pub available: bool,
    pub server_path: Option<String>,
    pub model: Option<TranslationModelInfo>,
    /// The exact next step when the chain is incomplete.
    pub hint: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ProgressPayload {
    project_id: String,
    /// `starting` | `translating` | `done`
    stage: &'static str,
    done: i64,
    total: i64,
    message: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TranslationOutcome {
    pub project_id: String,
    pub translated: i64,
    pub skipped: i64,
    pub model_name: String,
}

fn read_settings(database: &DatabaseState) -> Result<Option<serde_json::Value>, String> {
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

fn model_directory<R: Runtime>(
    app: &AppHandle<R>,
    settings: &Option<serde_json::Value>,
) -> Result<PathBuf, String> {
    let raw = setting_string(settings, "modelDirectory")
        .unwrap_or_else(|| "~/KoeSubData/models".to_string());
    resolve_directory(app, &raw)
}

/// The newest installed translation model. Rows exist only after a download was
/// hashed, so this never names a file the app did not verify.
fn installed_translation_model(
    database: &DatabaseState,
    directory: &PathBuf,
) -> Result<Option<(TranslationModelInfo, PathBuf)>, String> {
    let files = database.with(|db| {
        db.with_connection(|conn| model_files::list(conn))
            .map_err(|error| format!("读取模型安装记录失败：{error}"))
    })?;
    let Some(row) = files.into_iter().find(|file| file.category == "translation") else {
        return Ok(None);
    };
    let info = TranslationModelInfo {
        model_id: row.model_id,
        variant_id: row.variant_id,
        file_name: row.file_name.clone(),
        size_bytes: row.size_bytes,
    };
    Ok(Some((info, directory.join(&row.file_name))))
}

fn engine_status<R: Runtime>(
    app: &AppHandle<R>,
    database: &DatabaseState,
) -> Result<TranslationEngineStatus, String> {
    let settings = read_settings(database)?;
    let server = find_binary(app, "llama-cpp", "llama-server");
    let directory = model_directory(app, &settings)?;
    let installed = installed_translation_model(database, &directory)?;

    let model_missing = installed
        .as_ref()
        .map(|(_, path)| !path.is_file())
        .unwrap_or(true);

    let mut missing = Vec::new();
    if server.is_none() {
        missing.push("llama.cpp 未安装（到设置 → 基础运行环境一键安装）");
    }
    if model_missing {
        missing.push("没有已下载的翻译模型（到模型页下载 Qwen3-4B）");
    }

    Ok(TranslationEngineStatus {
        available: missing.is_empty(),
        server_path: server.map(|path| path.display().to_string()),
        model: installed.map(|(info, _)| info),
        hint: if missing.is_empty() {
            None
        } else {
            Some(format!("还缺少：{}。", missing.join("；")))
        },
    })
}

/// The prompt for one batch: instructions plus a JSON array of Japanese lines.
fn batch_prompt(lines: &[String]) -> String {
    let payload = serde_json::to_string(lines).unwrap_or_else(|_| "[]".to_string());
    format!("{INSTRUCTIONS}{payload}")
}

/// Reads the JSON array the model was asked to produce. Code fences and a short
/// preamble are tolerated; a different number of translations is not.
pub fn parse_translations(raw: &str, expected: usize) -> Result<Vec<String>, String> {
    let trimmed = raw.trim();
    let slice = match (trimmed.find('['), trimmed.rfind(']')) {
        (Some(start), Some(end)) if end > start => &trimmed[start..=end],
        _ => trimmed,
    };
    let values: Vec<String> = serde_json::from_str(slice)
        .map_err(|error| format!("模型没有返回 JSON 译文数组：{error}"))?;
    if values.len() != expected {
        return Err(format!(
            "模型返回了 {} 条译文，这一批有 {} 条原文；为避免错位，本次没有写入任何字幕。",
            values.len(),
            expected
        ));
    }
    Ok(values)
}

fn emit<R: Runtime>(
    app: &AppHandle<R>,
    project_id: &str,
    stage: &'static str,
    done: i64,
    total: i64,
    message: impl Into<String>,
) {
    let _ = app.emit(
        PROGRESS_EVENT,
        ProgressPayload {
            project_id: project_id.to_string(),
            stage,
            done,
            total,
            message: message.into(),
        },
    );
}

#[tauri::command]
pub fn translation_engine_status<R: Runtime>(
    app: AppHandle<R>,
    database: State<'_, DatabaseState>,
) -> Result<TranslationEngineStatus, String> {
    let status = engine_status(&app, database.inner())?;
    tracing::info!(
        available = status.available,
        server = ?status.server_path,
        model = ?status.model.as_ref().map(|model| model.file_name.clone()),
        "translation engine inspected"
    );
    Ok(status)
}

#[tauri::command]
pub fn cancel_translation(
    project_id: String,
    registry: State<'_, TranslationRegistry>,
) -> bool {
    let cancelled = registry.cancel(&project_id);
    tracing::info!(%project_id, cancelled, "translation cancel requested");
    cancelled
}

/// Translates every non-empty Japanese cue and stores the result in `chinese`.
/// Nothing is written unless every batch returned the expected number of
/// translations.
#[tauri::command]
pub async fn translate_project<R: Runtime>(
    app: AppHandle<R>,
    database: State<'_, DatabaseState>,
    registry: State<'_, TranslationRegistry>,
    project_id: String,
) -> Result<TranslationOutcome, String> {
    let stored = database
        .inner()
        .with(|db| {
            db.with_connection(|conn| cues::list(conn, &project_id))
                .map_err(|error| format!("读取字幕失败：{error}"))
        })?;
    if stored.is_empty() {
        return Err("这个项目还没有字幕，请先完成识别。".to_string());
    }

    let settings = read_settings(database.inner())?;
    let server = find_binary(&app, "llama-cpp", "llama-server").ok_or_else(|| {
        "找不到 llama-server。请到设置 → 基础运行环境安装 llama.cpp。".to_string()
    })?;
    let directory = model_directory(&app, &settings)?;
    let (model_info, model_path) = installed_translation_model(database.inner(), &directory)?
        .ok_or_else(|| "没有已安装的翻译模型。请到模型页下载 Qwen3-4B。".to_string())?;
    if !model_path.is_file() {
        return Err(format!(
            "翻译模型文件不在预期位置：{}。请到模型页重新下载。",
            model_path.display()
        ));
    }
    let threads = setting_number(&settings, "cpuThreads").unwrap_or(4).max(1) as u32;

    let indices: Vec<usize> = stored
        .iter()
        .enumerate()
        .filter(|(_, cue)| !cue.japanese.trim().is_empty())
        .map(|(index, _)| index)
        .collect();
    if indices.is_empty() {
        return Err("这个项目没有可翻译的日语字幕。".to_string());
    }
    let total = indices.len() as i64;
    let skipped = stored.len() as i64 - total;

    let cancel = registry.register(&project_id)?;
    let model_name = if model_info.variant_id.is_empty() {
        model_info.model_id.clone()
    } else {
        format!("{} · {}", model_info.model_id, model_info.variant_id)
    };

    emit(&app, &project_id, "starting", 0, total, "正在加载翻译模型");

    let task_app = app.clone();
    let task_project = project_id.clone();
    let task_server = server.clone();
    let task_model = model_path.clone();
    let task_cancel = Arc::clone(&cancel);
    let source = stored.clone();

    let outcome = tauri::async_runtime::spawn_blocking(move || -> Result<Vec<(usize, String)>, String> {
        let session = Session::start(&task_server, &task_model, threads, CONTEXT_LENGTH)?;
        let mut translated = Vec::with_capacity(indices.len());
        let mut done = 0i64;
        for batch in indices.chunks(BATCH_SIZE) {
            if task_cancel.load(Ordering::Relaxed) {
                return Err("翻译已取消。".to_string());
            }
            let lines: Vec<String> = batch
                .iter()
                .map(|&index| source[index].japanese.clone())
                .collect();
            let raw = session.complete(
                &batch_prompt(&lines),
                0.2,
                MAX_TOKENS,
                REQUEST_TIMEOUT,
            )?;
            let texts = parse_translations(&raw, batch.len())?;
            for (index, text) in batch.iter().zip(texts) {
                translated.push((*index, text.trim().to_string()));
            }
            done += batch.len() as i64;
            emit(
                &task_app,
                &task_project,
                "translating",
                done,
                total,
                format!("已翻译 {done}/{total} 条"),
            );
        }
        Ok(translated)
    })
    .await
    .map_err(|error| format!("翻译任务异常终止：{error}"))
    .and_then(|inner| inner);

    registry.finish(&project_id);

    let pairs = match outcome {
        Ok(pairs) => pairs,
        Err(error) => {
            emit(&app, &project_id, "done", 0, total, error.clone());
            tracing::warn!(%project_id, %error, "translation failed");
            return Err(error);
        }
    };

    let mut updated = stored;
    for (index, text) in pairs {
        updated[index].chinese = text;
    }
    database.inner().with(|db| {
        db.with_connection(|conn| {
            let transaction = conn.transaction()?;
            cues::replace_all(&transaction, &project_id, &updated)?;
            transaction.commit()
        })
        .map_err(|error| format!("翻译完成，但写入字幕失败：{error}"))
    })?;

    emit(
        &app,
        &project_id,
        "done",
        total,
        total,
        format!("翻译完成，共 {total} 条"),
    );
    tracing::info!(%project_id, translated = total, skipped, model = %model_name, "translation stored");

    Ok(TranslationOutcome {
        project_id,
        translated: total,
        skipped,
        model_name,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_a_plain_json_array() {
        let values = parse_translations(r#"["你好。","再见。"]"#, 2).expect("valid");
        assert_eq!(values, vec!["你好。", "再见。"]);
    }

    #[test]
    fn tolerates_code_fences_and_preamble() {
        let raw = "结果如下：\n```json\n[\"早上好。\",\"谢谢。\"]\n```";
        let values = parse_translations(raw, 2).expect("valid");
        assert_eq!(values, vec!["早上好。", "谢谢。"]);
    }

    #[test]
    fn refuses_a_different_number_of_translations() {
        let error = parse_translations(r#"["只有一条"]"#, 2).expect_err("must refuse");
        assert!(error.contains("1 条译文"), "{error}");
        assert!(error.contains("2 条原文"), "{error}");
    }

    #[test]
    fn reports_a_non_json_answer() {
        let error = parse_translations("好的，我来翻译。", 1).expect_err("must refuse");
        assert!(error.contains("JSON"), "{error}");
    }

    #[test]
    fn the_prompt_carries_every_line_once() {
        let lines = vec!["おはよう。".to_string(), "ありがとう。".to_string()];
        let prompt = batch_prompt(&lines);
        assert!(prompt.contains("おはよう。"));
        assert!(prompt.contains("ありがとう。"));
        assert!(prompt.contains("JSON"));
    }
}
