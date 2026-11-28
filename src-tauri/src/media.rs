//! Media path inspection. A project stores a *reference* to a file on disk, so
//! creating one must fail when that reference points at nothing — the UI cannot
//! check the filesystem from the WebView.

use std::fs;

use serde::Serialize;

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaPathInfo {
    pub exists: bool,
    pub is_file: bool,
}

/// Reads path metadata without guessing. A missing path is a normal answer
/// (`exists: false`), not an error; only an unreadable path is an error.
pub fn inspect(path: &str) -> Result<MediaPathInfo, String> {
    if path.trim().is_empty() {
        return Ok(MediaPathInfo {
            exists: false,
            is_file: false,
        });
    }

    match fs::metadata(path) {
        Ok(metadata) => Ok(MediaPathInfo {
            exists: true,
            is_file: metadata.is_file(),
        }),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(MediaPathInfo {
            exists: false,
            is_file: false,
        }),
        Err(error) => Err(format!("无法读取文件信息：{error}")),
    }
}

#[tauri::command]
pub fn inspect_media_path(path: String) -> Result<MediaPathInfo, String> {
    let info = inspect(&path)?;
    tracing::info!(
        %path,
        exists = info.exists,
        is_file = info.is_file,
        "media path inspected"
    );
    Ok(info)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn existing_file_is_reported_as_file() {
        let path = std::env::temp_dir().join("koesub-media-inspect-test.mkv");
        fs::write(&path, b"test").expect("write temp file");
        let info = inspect(path.to_str().unwrap()).expect("inspect file");
        fs::remove_file(&path).ok();
        assert_eq!(
            info,
            MediaPathInfo {
                exists: true,
                is_file: true
            }
        );
    }

    #[test]
    fn directory_is_not_a_file() {
        let info = inspect(std::env::temp_dir().to_str().unwrap()).expect("inspect directory");
        assert!(info.exists);
        assert!(!info.is_file);
    }

    #[test]
    fn missing_path_is_not_an_error() {
        let info = inspect("/koesub/definitely/missing/media.mkv").expect("inspect missing path");
        assert_eq!(
            info,
            MediaPathInfo {
                exists: false,
                is_file: false
            }
        );
    }

    #[test]
    fn empty_path_is_absent() {
        let info = inspect("   ").expect("inspect empty path");
        assert!(!info.exists);
        assert!(!info.is_file);
    }
}
