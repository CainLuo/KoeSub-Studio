//! Writing an exported subtitle file to the path the user picked.
//!
//! The OS save dialog lives in the frontend (`tauri-plugin-dialog`); this
//! command only takes the chosen path and writes the exact UTF-8 bytes it was
//! given. Encoding decisions (BOM) are already part of `contents`, so what the
//! preview showed is what lands on disk.

use std::path::PathBuf;

use serde::{Deserialize, Serialize};

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WrittenFile {
    pub bytes: u64,
    /// The path the caller chose, so a toast can name the file.
    pub path: String,
}

/// One file of a batch export. The name is a bare file name: the directory is
/// chosen once, so a name can never point somewhere else.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportFile {
    pub file_name: String,
    pub contents: String,
}

/// What a batch export would replace, so the UI can ask before overwriting.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportPlan {
    pub directory: String,
    pub existing: Vec<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportedBatch {
    pub directory: String,
    pub written: Vec<WrittenFile>,
}

fn target_directory(directory: &str) -> Result<(PathBuf, String), String> {
    let trimmed = directory.trim();
    if trimmed.is_empty() {
        return Err("没有选择导出目录。".to_string());
    }
    let dir = PathBuf::from(trimmed);
    if !dir.is_dir() {
        return Err(format!(
            "导出目录不存在：{}。请重新选择目录。",
            dir.display()
        ));
    }
    Ok((dir, trimmed.to_string()))
}

/// Validates the directory and every file name before anything is written, and
/// resolves each name to a path inside that one directory.
fn resolve_targets(
    directory: &str,
    files: &[ExportFile],
) -> Result<(PathBuf, String, Vec<(String, PathBuf)>), String> {
    let (dir, label) = target_directory(directory)?;
    if files.is_empty() {
        return Err("没有要导出的文件。".to_string());
    }
    let mut seen = std::collections::HashSet::new();
    let mut targets = Vec::with_capacity(files.len());
    for file in files {
        let name = file.file_name.trim();
        if name.is_empty() {
            return Err("导出文件名为空。".to_string());
        }
        if name.contains('/')
            || name.contains('\\')
            || name == "."
            || name.starts_with("..")
        {
            return Err(format!("文件名不能包含路径：{name}。"));
        }
        if !seen.insert(name.to_lowercase()) {
            return Err(format!("导出文件名重复：{name}。"));
        }
        targets.push((name.to_string(), dir.join(name)));
    }
    Ok((dir, label, targets))
}

/// Lists the names a batch export would replace. Nothing is written.
#[tauri::command]
pub fn plan_subtitle_export(
    directory: String,
    files: Vec<ExportFile>,
) -> Result<ExportPlan, String> {
    let (_dir, label, targets) = resolve_targets(&directory, &files)?;
    let existing = targets
        .iter()
        .filter(|(_, path)| path.exists())
        .map(|(name, _)| name.clone())
        .collect();
    Ok(ExportPlan {
        directory: label,
        existing,
    })
}

/// Writes every file into one directory.
///
/// Each file is staged as a hidden sibling and renamed into place, so a failure
/// halfway through leaves no truncated subtitle behind. Without `overwrite` a
/// single existing target refuses the whole batch instead of replacing it.
#[tauri::command]
pub fn export_subtitles(
    directory: String,
    files: Vec<ExportFile>,
    overwrite: bool,
) -> Result<ExportedBatch, String> {
    let (dir, label, targets) = resolve_targets(&directory, &files)?;

    let conflicts: Vec<&str> = targets
        .iter()
        .filter(|(_, path)| path.exists())
        .map(|(name, _)| name.as_str())
        .collect();
    if !conflicts.is_empty() && !overwrite {
        return Err(format!(
            "这些文件已存在：{}。确认覆盖后才会写入。",
            conflicts.join("、")
        ));
    }

    let mut staged: Vec<(PathBuf, PathBuf, u64)> = Vec::with_capacity(targets.len());
    for ((name, target), file) in targets.iter().zip(files.iter()) {
        let temp = dir.join(format!(".{name}.koesub-part"));
        if let Err(error) = std::fs::write(&temp, file.contents.as_bytes()) {
            for (temp, _, _) in &staged {
                std::fs::remove_file(temp).ok();
            }
            std::fs::remove_file(&temp).ok();
            return Err(format!("写入 {name} 失败：{error}"));
        }
        staged.push((temp, target.clone(), file.contents.len() as u64));
    }

    let mut written = Vec::with_capacity(staged.len());
    for (temp, target, bytes) in staged {
        std::fs::rename(&temp, &target)
            .map_err(|error| format!("替换 {} 失败：{error}", target.display()))?;
        written.push(WrittenFile {
            bytes,
            path: target.to_string_lossy().into_owned(),
        });
    }

    tracing::info!(
        directory = %dir.display(),
        files = written.len(),
        "subtitle batch exported"
    );
    Ok(ExportedBatch {
        directory: label,
        written,
    })
}

/// Writes `contents` to `path`, replacing the file if it exists.
///
/// A missing parent directory is an error: creating folders the user did not
/// choose would put the subtitle somewhere they cannot find it.
#[tauri::command]
pub fn write_subtitle_file(path: String, contents: String) -> Result<WrittenFile, String> {
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return Err("没有选择保存位置。".to_string());
    }
    let target = PathBuf::from(trimmed);
    let Some(parent) = target.parent() else {
        return Err(format!("无法解析保存目录：{trimmed}"));
    };
    if !parent.is_dir() {
        return Err(format!(
            "保存目录不存在：{}。请重新选择位置。",
            parent.display()
        ));
    }
    if target.is_dir() {
        return Err(format!(
            "这是一个目录，不是文件：{}。请指定文件名。",
            target.display()
        ));
    }

    std::fs::write(&target, contents.as_bytes())
        .map_err(|error| format!("写入 {} 失败：{error}", target.display()))?;

    let bytes = contents.len() as u64;
    tracing::info!(path = %target.display(), bytes, "subtitle file written");
    Ok(WrittenFile {
        bytes,
        path: trimmed.to_string(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_support::temp_dir;

    #[test]
    fn writes_the_exact_bytes_it_was_given() {
        let dir = temp_dir("export-write");
        let target = dir.join("japanese.srt");
        let contents = "1\n00:00:01,000 --> 00:00:02,000\nこんにちは\n".to_string();

        let written = write_subtitle_file(
            target.to_string_lossy().into_owned(),
            contents.clone(),
        )
        .expect("write subtitle");

        assert_eq!(written.bytes, contents.len() as u64);
        assert_eq!(
            std::fs::read_to_string(&target).expect("read back"),
            contents
        );
        std::fs::remove_dir_all(&dir).ok();
    }

    /// A BOM is only present when the caller put it there: the writer must not
    /// add or strip anything.
    #[test]
    fn a_bom_is_written_only_when_it_is_in_the_contents() {
        let dir = temp_dir("export-bom");
        let with_bom = dir.join("bom.srt");
        write_subtitle_file(
            with_bom.to_string_lossy().into_owned(),
            "\u{feff}1\n00:00:01,000 --> 00:00:02,000\nx\n".to_string(),
        )
        .expect("write with bom");
        let plain = dir.join("plain.srt");
        write_subtitle_file(
            plain.to_string_lossy().into_owned(),
            "1\n00:00:01,000 --> 00:00:02,000\nx\n".to_string(),
        )
        .expect("write without bom");

        assert_eq!(
            std::fs::read(&with_bom).expect("read bom")[..3],
            [0xEF, 0xBB, 0xBF],
            "the first three bytes must be the UTF-8 BOM"
        );
        assert_ne!(
            std::fs::read(&plain).expect("read plain")[..3],
            [0xEF, 0xBB, 0xBF]
        );
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn a_missing_directory_is_reported_instead_of_created() {
        let dir = temp_dir("export-missing-dir");
        let target = dir.join("does-not-exist").join("out.srt");

        let error = write_subtitle_file(target.to_string_lossy().into_owned(), "x".to_string())
            .expect_err("a missing parent directory must be an error");

        assert!(error.contains("保存目录不存在"), "{error}");
        assert!(
            !dir.join("does-not-exist").exists(),
            "the writer must not create directories the user did not pick"
        );
        std::fs::remove_dir_all(&dir).ok();
    }

    fn export_file(name: &str, body: &str) -> ExportFile {
        ExportFile {
            file_name: name.to_string(),
            contents: body.to_string(),
        }
    }

    #[test]
    fn a_batch_writes_every_file_into_the_chosen_directory() {
        let dir = temp_dir("export-batch");
        let files = vec![
            export_file("ep01.japanese.srt", "japanese"),
            export_file("ep01.chinese.srt", "chinese"),
        ];

        let batch = export_subtitles(dir.to_string_lossy().into_owned(), files, false)
            .expect("export batch");

        assert_eq!(batch.written.len(), 2);
        assert_eq!(
            std::fs::read_to_string(dir.join("ep01.japanese.srt")).expect("read japanese"),
            "japanese"
        );
        assert_eq!(
            std::fs::read_to_string(dir.join("ep01.chinese.srt")).expect("read chinese"),
            "chinese"
        );
        assert!(
            !dir.join(".ep01.japanese.srt.koesub-part").exists(),
            "the staged file must be renamed, not left behind"
        );
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn an_existing_file_is_left_alone_until_overwrite_is_confirmed() {
        let dir = temp_dir("export-overwrite");
        let target = dir.join("ep01.japanese.srt");
        std::fs::write(&target, "old").expect("seed existing file");
        let directory = dir.to_string_lossy().into_owned();
        let new = vec![export_file("ep01.japanese.srt", "new")];

        let plan = plan_subtitle_export(directory.clone(), new.clone()).expect("plan");
        assert_eq!(plan.existing, vec!["ep01.japanese.srt".to_string()]);

        let error = export_subtitles(directory.clone(), new.clone(), false)
            .expect_err("an existing file needs confirmation");
        assert!(error.contains("已存在"), "{error}");
        assert_eq!(std::fs::read_to_string(&target).expect("read untouched"), "old");

        export_subtitles(directory, new, true).expect("overwrite");
        assert_eq!(std::fs::read_to_string(&target).expect("read replaced"), "new");
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn a_name_that_tries_to_escape_the_directory_is_refused() {
        let dir = temp_dir("export-escape");
        let error = export_subtitles(
            dir.to_string_lossy().into_owned(),
            vec![export_file("../escaped.srt", "x")],
            true,
        )
        .expect_err("a path in the name must be refused");

        assert!(error.contains("文件名不能包含路径"), "{error}");
        assert!(!dir.parent().expect("parent").join("escaped.srt").exists());
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn duplicate_names_and_a_missing_directory_write_nothing() {
        let dir = temp_dir("export-refuse-batch");
        let directory = dir.to_string_lossy().into_owned();

        let error = export_subtitles(
            directory.clone(),
            vec![export_file("a.srt", "1"), export_file("A.srt", "2")],
            true,
        )
        .expect_err("duplicate names must be refused");
        assert!(error.contains("文件名重复"), "{error}");
        assert_eq!(std::fs::read_dir(&dir).expect("read dir").count(), 0);

        let missing = dir.join("not-here");
        let error = export_subtitles(
            missing.to_string_lossy().into_owned(),
            vec![export_file("a.srt", "1")],
            true,
        )
        .expect_err("a missing directory must be refused");
        assert!(error.contains("导出目录不存在"), "{error}");
        assert!(!missing.exists(), "the exporter must not create the folder");
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn an_empty_batch_and_an_empty_directory_are_refused() {
        let dir = temp_dir("export-empty");
        let directory = dir.to_string_lossy().into_owned();

        let error = export_subtitles(directory.clone(), Vec::new(), true)
            .expect_err("an empty batch is not an export");
        assert!(error.contains("没有要导出的文件"), "{error}");

        let error = export_subtitles("   ".to_string(), vec![export_file("a.srt", "1")], true)
            .expect_err("an empty directory must be refused");
        assert!(error.contains("没有选择导出目录"), "{error}");
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn a_directory_target_and_an_empty_path_are_refused() {
        let dir = temp_dir("export-refuse");
        let error = write_subtitle_file(dir.to_string_lossy().into_owned(), "x".to_string())
            .expect_err("a directory is not a file target");
        assert!(error.contains("不是文件"), "{error}");

        let error = write_subtitle_file("   ".to_string(), "x".to_string())
            .expect_err("an empty path must be refused");
        assert!(error.contains("没有选择保存位置"), "{error}");
        std::fs::remove_dir_all(&dir).ok();
    }
}
