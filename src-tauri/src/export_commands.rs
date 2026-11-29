//! Writing an exported subtitle file to the path the user picked.
//!
//! The OS save dialog lives in the frontend (`tauri-plugin-dialog`); this
//! command only takes the chosen path and writes the exact UTF-8 bytes it was
//! given. Encoding decisions (BOM) are already part of `contents`, so what the
//! preview showed is what lands on disk.

use std::path::PathBuf;

use serde::Serialize;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WrittenFile {
    pub bytes: u64,
    /// The path the caller chose, so a toast can name the file.
    pub path: String,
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
