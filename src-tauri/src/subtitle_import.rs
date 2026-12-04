//! Bringing a subtitle file back into a project.
//!
//! Parsing lives in the frontend (`src/domain/importSubtitles.ts`): the SRT and
//! ASS formats are text, and the rules for reading them are plain functions the
//! tests can drive without a database. This module only moves bytes in and rows
//! out: it reads the file the user picked, and writes the parsed cue list into a
//! project in one transaction, marking the project ready without attributing a
//! recognition model (nothing was recognized here).

use std::path::PathBuf;

use serde::Serialize;
use tauri::State;

use crate::db::{cues as cue_rows, projects, DatabaseState};

/// A subtitle is text. A file this large is either not a subtitle or not one
/// this build should try to hold in memory.
const MAX_BYTES: u64 = 8 * 1024 * 1024;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SubtitleFile {
    pub path: String,
    /// Raw UTF-8 text, BOM included: the parser decides what to strip so the
    /// bytes on disk are what the user actually has.
    pub contents: String,
    pub bytes: u64,
}

/// Reads one subtitle file. An unsupported encoding is reported with the fix
/// (save as UTF-8) instead of being guessed at or silently mangled.
#[tauri::command]
pub fn read_subtitle_file(path: String) -> Result<SubtitleFile, String> {
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return Err("没有选择字幕文件。".to_string());
    }
    let target = PathBuf::from(trimmed);
    // One metadata read decides existence, kind and size: checking `exists()`
    // first would race the file and read the same information twice.
    let metadata = match std::fs::metadata(&target) {
        Ok(metadata) => metadata,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {
            return Err(format!(
                "字幕文件不存在：{trimmed}。可能已被移动或删除，请重新选择。"
            ));
        }
        Err(error) => return Err(format!("无法读取字幕文件信息：{error}")),
    };
    if metadata.is_dir() {
        return Err(format!("这是一个目录，不是字幕文件：{trimmed}。"));
    }
    if metadata.len() > MAX_BYTES {
        return Err(format!(
            "字幕文件超过 {} MiB，无法导入。请确认选中的是字幕文件。",
            MAX_BYTES / 1024 / 1024
        ));
    }

    let bytes = std::fs::read(&target).map_err(|error| format!("读取字幕文件失败：{error}"))?;
    // UTF-16 starts with a BOM in practice; guessing the rest would invent text.
    if bytes.starts_with(&[0xFF, 0xFE]) || bytes.starts_with(&[0xFE, 0xFF]) {
        return Err("这个字幕是 UTF-16 编码，暂不支持；请另存为 UTF-8 后重新导入。".to_string());
    }
    let contents = String::from_utf8(bytes)
        .map_err(|_| "这个字幕不是 UTF-8 文本，无法解析；请另存为 UTF-8 后重新导入。".to_string())?;

    tracing::info!(
        path = %target.display(),
        bytes = metadata.len(),
        "subtitle file read"
    );
    Ok(SubtitleFile {
        path: trimmed.to_string(),
        contents,
        bytes: metadata.len(),
    })
}

/// Replaces a project's cue list with the imported one and marks it ready.
///
/// The project is checked first: a cue list for a missing project is refused
/// instead of failing on a foreign key after the delete. An empty import is
/// refused too, because it would otherwise look like "the subtitles are gone".
#[tauri::command]
pub fn import_project_cues(
    project_id: String,
    cues: Vec<cue_rows::SubtitleCue>,
    state: State<'_, DatabaseState>,
) -> Result<usize, String> {
    if cues.is_empty() {
        return Err("没有解析出任何字幕，项目没有被改动。".to_string());
    }
    let count = cues.len();
    state.inner().with(|database| {
        database
            .with_connection(|conn| {
                let transaction = conn.transaction()?;
                // A cue list for a missing project is refused before the delete,
                // instead of failing on the foreign key afterwards.
                projects::find(&transaction, &project_id)?
                    .ok_or(rusqlite::Error::QueryReturnedNoRows)?;
                cue_rows::replace_all(&transaction, &project_id, &cues)?;
                projects::mark_ready(&transaction, &project_id, count as i64)?;
                transaction.commit()
            })
            .map_err(|error| match error {
                rusqlite::Error::QueryReturnedNoRows => {
                    format!("项目 {project_id} 不存在，字幕没有导入。")
                }
                other => format!("写入导入的字幕失败：{other}"),
            })?;
        tracing::info!(%project_id, cues = count, "subtitle file imported");
        Ok(count)
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_support::temp_dir;
    use tauri::Manager;

    fn sample_project() -> projects::Project {
        projects::Project {
            id: "project-1".into(),
            title: "夜明けのオフィス".into(),
            original_title: "夜明けのオフィス".into(),
            video_path: "/tmp/ep04.mkv".into(),
            duration_ms: 1_440_000,
            status: "idle".into(),
            stage: "import".into(),
            progress: 0.0,
            cue_count: 0,
            updated_at: "2026-12-04T00:00:00.000Z".into(),
            created_at: "2026-12-04T00:00:00.000Z".into(),
            thumbnail_hue: 12,
            asr_models: vec![],
        }
    }

    fn cue(id: &str, order: i64) -> cue_rows::SubtitleCue {
        cue_rows::SubtitleCue {
            id: id.into(),
            order,
            start_ms: order * 2_000,
            end_ms: order * 2_000 + 1_800,
            japanese: format!("こんにちは {order}"),
            chinese: "你好。".into(),
            status: "needs_review".into(),
        }
    }

    #[test]
    fn reads_the_exact_utf8_text_and_reports_its_real_size() {
        let dir = temp_dir("import-read");
        let target = dir.join("ep04.ja.srt");
        let body = "1\n00:00:01,000 --> 00:00:02,000\nこんにちは\n";
        std::fs::write(&target, body).expect("seed subtitle");

        let file = read_subtitle_file(target.to_string_lossy().into_owned()).expect("read");

        assert_eq!(file.contents, body);
        assert_eq!(file.bytes, body.len() as u64);
        // A BOM is not stripped here: the parser owns that decision.
        let with_bom = dir.join("bom.srt");
        std::fs::write(&with_bom, format!("\u{feff}{body}")).expect("seed bom subtitle");
        let read = read_subtitle_file(with_bom.to_string_lossy().into_owned()).expect("read bom");
        assert!(read.contents.starts_with('\u{feff}'));
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn a_missing_file_and_a_directory_are_reported_with_a_next_step() {
        let dir = temp_dir("import-missing");
        let missing = dir.join("not-here.srt");
        let error = read_subtitle_file(missing.to_string_lossy().into_owned())
            .expect_err("a missing file must be an error");
        assert!(error.contains("不存在"), "{error}");

        let error = read_subtitle_file(dir.to_string_lossy().into_owned())
            .expect_err("a directory is not a subtitle");
        assert!(error.contains("目录"), "{error}");

        let error = read_subtitle_file("   ".to_string()).expect_err("an empty path is refused");
        assert!(error.contains("没有选择"), "{error}");
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn an_unsupported_encoding_names_utf8_instead_of_guessing() {
        let dir = temp_dir("import-encoding");
        let utf16 = dir.join("utf16.srt");
        let mut bytes = vec![0xFF, 0xFE];
        for unit in "1\n00:00:01,000 --> 00:00:02,000\nx\n".encode_utf16() {
            bytes.extend_from_slice(&unit.to_le_bytes());
        }
        std::fs::write(&utf16, bytes).expect("seed utf16");

        let error = read_subtitle_file(utf16.to_string_lossy().into_owned())
            .expect_err("utf16 must be refused");
        assert!(error.contains("UTF-8"), "{error}");
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn an_empty_import_is_refused_before_the_database_is_touched() {
        let app = crate::mock_app!();
        let error = import_project_cues("project-1".into(), Vec::new(), app.state::<DatabaseState>())
            .expect_err("an empty import must be refused");
        assert!(error.contains("没有解析出任何字幕"), "{error}");
    }

    #[test]
    fn importing_into_a_missing_project_reports_it_and_writes_nothing() {
        let app = crate::mock_app!();
        let error = import_project_cues(
            "ghost".into(),
            vec![cue("a", 1)],
            app.state::<DatabaseState>(),
        )
        .expect_err("a missing project must be refused");
        assert!(error.contains("不存在"), "{error}");
    }

    #[test]
    fn the_command_replaces_the_cues_and_the_new_count() {
        let app = crate::mock_app!();
        let state = app.state::<DatabaseState>();
        {
            let database = match &*state {
                DatabaseState::Ready(database) => database,
                DatabaseState::Failed(reason) => panic!("database unavailable: {reason}"),
            };
            database
                .with_connection(|conn| {
                    projects::insert(conn, &sample_project())?;
                    // A previous cue list must be replaced, not appended to.
                    cue_rows::replace_all(conn, "project-1", &[cue("old", 1)])
                })
                .expect("seed project");
        }

        let count = import_project_cues(
            "project-1".into(),
            vec![cue("a", 1), cue("b", 2), cue("c", 3)],
            app.state::<DatabaseState>(),
        )
        .expect("import");
        assert_eq!(count, 3);

        let database = match &*state {
            DatabaseState::Ready(database) => database,
            DatabaseState::Failed(reason) => panic!("database unavailable: {reason}"),
        };
        let listed = database
            .with_connection(|conn| projects::list(conn))
            .expect("list");
        assert_eq!(listed[0].cue_count, 3);
        // Reading the cues back proves the replace, and the project facts the
        // import must not invent stay as they were.
        let stored = database
            .with_connection(|conn| cue_rows::list(conn, "project-1"))
            .expect("cues");
        assert_eq!(
            stored.iter().map(|row| row.id.as_str()).collect::<Vec<_>>(),
            vec!["a", "b", "c"]
        );
        assert!(listed[0].asr_models.is_empty());
        assert_eq!(listed[0].duration_ms, 1_440_000);
    }

    #[test]
    fn a_file_over_the_size_limit_is_refused_without_being_read() {
        let dir = temp_dir("import-size");
        let target = dir.join("huge.srt");
        std::fs::File::create(&target)
            .expect("create")
            .set_len(MAX_BYTES + 1)
            .expect("grow");

        let error = read_subtitle_file(target.to_string_lossy().into_owned())
            .expect_err("a file over the limit must be refused");
        assert!(error.contains("MiB"), "{error}");
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn a_non_utf8_file_is_refused_with_the_utf8_fix() {
        let dir = temp_dir("import-gbk");
        let target = dir.join("gbk.srt");
        // GBK bytes: valid in some encodings, never valid UTF-8.
        std::fs::write(&target, [0xC4, 0xE3, 0xBA, 0xC3]).expect("seed gbk");

        let error = read_subtitle_file(target.to_string_lossy().into_owned())
            .expect_err("gbk must be refused");
        assert!(error.contains("UTF-8"), "{error}");
        std::fs::remove_dir_all(&dir).ok();
    }
}
