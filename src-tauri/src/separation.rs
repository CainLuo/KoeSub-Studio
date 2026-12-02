//! Optional ML vocal separation with HTDemucs (ONNX Runtime).
//!
//! The audio never leaves the machine: the model and the inference both run
//! locally. The app downloads the model through its normal model catalogue, then
//! this module hard-links (or copies) it into the cache directory that
//! `stem-splitter-core` expects. From there it separates the extracted stereo
//! track into four stems and returns the vocals file; only that file is passed
//! to whisper.cpp.
//!
//! `stem-splitter-core` fetches a small manifest on every run, so separation
//! needs network access even when the model is already on disk. The model file
//! itself is verified against the SHA-256 recorded by the downloader.

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};

use crate::asr::{extract_audio, DENOISE_CHAIN};
use crate::downloads::sha256_file;

const MODEL_NAME: &str = "htdemucs_ort_v1";
const MODEL_CACHE_PREFIX: &str = "HTDemucs-ORT";
const MANIFEST_OFFICIAL: &str =
    "https://huggingface.co/gentij/htdemucs-ort/resolve/main/manifest.json";
const MANIFEST_MIRROR: &str =
    "https://hf-mirror.com/gentij/htdemucs-ort/resolve/main/manifest.json";

/// The cache path `stem-splitter-core` uses (`HTDemucs-ORT-<sha8>.ort`).
fn cache_directory() -> Result<PathBuf, String> {
    let project = directories::ProjectDirs::from("dev", "StemSplitter", "stem-splitter-core")
        .ok_or_else(|| "无法定位 AI 分离模型的缓存目录。".to_string())?;
    Ok(project.cache_dir().join("models"))
}

fn cache_path(sha256: &str) -> Result<PathBuf, String> {
    if sha256.len() < 8 {
        return Err("模型记录缺少有效的 SHA-256，无法准备 AI 人声分离。".to_string());
    }
    Ok(cache_directory()?.join(format!("{MODEL_CACHE_PREFIX}-{}.ort", &sha256[..8])))
}

/// Makes the verified model available under the name the separation library
/// looks for. A hard link avoids a second 210 MB copy on the same filesystem.
pub fn prepare_model(model_path: &Path, sha256: &str) -> Result<PathBuf, String> {
    if !model_path.is_file() {
        return Err(format!(
            "AI 人声分离模型不存在：{}。请到模型页重新下载 HTDemucs。",
            model_path.display()
        ));
    }
    let actual = sha256_file(model_path)
        .map_err(|error| format!("无法读取 {}：{}", model_path.display(), error.message()))?;
    if !actual.eq_ignore_ascii_case(sha256) {
        return Err(format!(
            "HTDemucs 校验失败：期望 {sha256}，实际 {actual}。请到模型页重新下载。"
        ));
    }

    let target = cache_path(sha256)?;
    if target.is_file() && sha256_file(&target).map(|hash| hash.eq_ignore_ascii_case(sha256)).unwrap_or(false) {
        return Ok(target);
    }
    if let Some(parent) = target.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|error| format!("无法创建 AI 分离缓存目录：{error}"))?;
    }
    let _ = std::fs::remove_file(&target);
    if std::fs::hard_link(model_path, &target).is_err() {
        std::fs::copy(model_path, &target)
            .map_err(|error| format!("无法准备 HTDemucs 缓存：{error}"))?;
    }
    Ok(target)
}

fn manifest_url(mirror: bool) -> &'static str {
    if mirror {
        MANIFEST_MIRROR
    } else {
        MANIFEST_OFFICIAL
    }
}

/// Separates the stereo track and returns the vocals WAV, leaving the other
/// stems deleted. The caller converts it to 16 kHz mono for whisper.cpp.
pub fn separate(
    input: &Path,
    work_dir: &Path,
    model_path: &Path,
    sha256: &str,
    mirror: bool,
    cancel: &AtomicBool,
) -> Result<PathBuf, String> {
    if cancel.load(Ordering::Relaxed) {
        return Err("识别已取消。".to_string());
    }
    prepare_model(model_path, sha256)?;
    let output_dir = work_dir.join("separated");
    std::fs::create_dir_all(&output_dir)
        .map_err(|error| format!("无法创建人声分离目录：{error}"))?;

    let options = stem_splitter_core::SplitOptions {
        output_dir: output_dir.to_string_lossy().into_owned(),
        model_name: MODEL_NAME.to_string(),
        manifest_url_override: Some(manifest_url(mirror).to_string()),
    };
    let result = stem_splitter_core::split_file(&input.to_string_lossy(), options)
        .map_err(|error| format!("AI 人声分离失败：{error}"))?;

    let vocals = PathBuf::from(&result.vocals_path);
    if !vocals.is_file() {
        return Err("AI 人声分离没有生成 vocals 音轨。".to_string());
    }
    for stem in [&result.drums_path, &result.bass_path, &result.other_path] {
        std::fs::remove_file(stem).ok();
    }
    tracing::info!("ml vocal separation finished");
    Ok(vocals)
}

/// Converts the separated vocals to the 16 kHz mono WAV whisper.cpp needs.
/// Dialogue extraction is skipped (the ML model already isolated the voice);
/// the denoise half of the chain still applies.
pub fn vocals_to_whisper(
    ffmpeg: &Path,
    vocals: &Path,
    output: &Path,
    cancel: &AtomicBool,
) -> Result<(), String> {
    extract_audio(
        ffmpeg,
        vocals,
        output,
        1,
        16_000,
        Some(DENOISE_CHAIN),
        cancel,
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cache_file_name_matches_the_library_convention() {
        let path = cache_path("09dc165512d8ef7480bcb2cacea9dda82d571f8dbf421d8c44a2ca5568bec729")
            .expect("path");
        assert_eq!(
            path.file_name().and_then(|name| name.to_str()),
            Some("HTDemucs-ORT-09dc1655.ort")
        );
    }

    #[test]
    fn manifest_follows_the_download_source() {
        assert!(manifest_url(true).contains("hf-mirror.com"));
        assert!(manifest_url(false).contains("huggingface.co"));
    }
}
