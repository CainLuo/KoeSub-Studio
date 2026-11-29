//! Read-only GGUF header inspection.
//!
//! A compatibility check has to say something real about the weights on disk.
//! The header carries the architecture and `general.file_type`, so the check can
//! tell a Q4_K_M file from a Q8_0 one without loading a runtime. Only the header
//! is parsed; tensor data is never read.

use std::fs::File;
use std::io::{BufReader, Read};
use std::path::Path;

/// Keys, strings and array payloads past this many bytes mean the file is not a
/// real GGUF header: the cap keeps a truncated or hostile file from exhausting
/// memory while skipping metadata we do not use.
const MAX_METADATA_BYTES: u64 = 64 * 1024 * 1024;
const MAX_STRING_LENGTH: u64 = 16 * 1024 * 1024;
const MAX_KV_COUNT: u64 = 100_000;
const MAX_ARRAY_DEPTH: u32 = 8;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct GgufHeader {
    pub version: u32,
    pub tensor_count: u64,
    pub architecture: Option<String>,
    /// llama.cpp `llama_ftype`, as written by the quantizer.
    pub file_type: Option<u32>,
}

impl GgufHeader {
    /// The catalogue id for this file type, when we have a name for it.
    pub fn quantization(&self) -> Option<&'static str> {
        self.file_type.and_then(quantization_name)
    }
}

/// Maps a GGUF `general.file_type` to the quantization id used by the catalogue.
///
/// Values we do not name stay `None`, so the check reports the raw number
/// instead of guessing at a label.
pub fn quantization_name(file_type: u32) -> Option<&'static str> {
    match file_type {
        0 => Some("fp32"),
        1 => Some("fp16"),
        7 => Some("q8_0"),
        8 => Some("q5_0"),
        9 => Some("q5_1"),
        15 => Some("q4_k_m"),
        // LLAMA_FTYPE_MOSTLY_BF16
        32 => Some("bf16"),
        _ => None,
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum ValueType {
    U8,
    I8,
    U16,
    I16,
    U32,
    I32,
    F32,
    Bool,
    String,
    Array,
    U64,
    I64,
    F64,
}

impl ValueType {
    fn from_code(code: u32) -> Option<Self> {
        Some(match code {
            0 => Self::U8,
            1 => Self::I8,
            2 => Self::U16,
            3 => Self::I16,
            4 => Self::U32,
            5 => Self::I32,
            6 => Self::F32,
            7 => Self::Bool,
            8 => Self::String,
            9 => Self::Array,
            10 => Self::U64,
            11 => Self::I64,
            12 => Self::F64,
            _ => return None,
        })
    }

    /// Byte width for scalar values; `None` for strings and arrays, which carry
    /// their own length prefix.
    fn fixed_width(self) -> Option<usize> {
        Some(match self {
            Self::U8 | Self::I8 | Self::Bool => 1,
            Self::U16 | Self::I16 => 2,
            Self::U32 | Self::I32 | Self::F32 => 4,
            Self::U64 | Self::I64 | Self::F64 => 8,
            Self::String | Self::Array => return None,
        })
    }
}

/// Byte reader that tracks how much metadata it has consumed.
struct Reader<R: Read> {
    inner: R,
    used: u64,
}

impl<R: Read> Reader<R> {
    fn new(inner: R) -> Self {
        Self { inner, used: 0 }
    }

    fn charge(&mut self, bytes: u64) -> Result<(), String> {
        self.used = self.used.saturating_add(bytes);
        if self.used > MAX_METADATA_BYTES {
            return Err(format!(
                "GGUF 元数据超过 {} MB，文件可能损坏",
                MAX_METADATA_BYTES / (1024 * 1024)
            ));
        }
        Ok(())
    }

    fn read_exact(&mut self, buffer: &mut [u8], what: &str) -> Result<(), String> {
        self.charge(buffer.len() as u64)?;
        self.inner.read_exact(buffer).map_err(|error| {
            if error.kind() == std::io::ErrorKind::UnexpectedEof {
                format!("GGUF 头部被截断：读取 {what} 时文件已结束")
            } else {
                format!("读取 {what} 失败：{error}")
            }
        })
    }

    fn u32(&mut self, what: &str) -> Result<u32, String> {
        let mut buffer = [0u8; 4];
        self.read_exact(&mut buffer, what)?;
        Ok(u32::from_le_bytes(buffer))
    }

    fn u64(&mut self, what: &str) -> Result<u64, String> {
        let mut buffer = [0u8; 8];
        self.read_exact(&mut buffer, what)?;
        Ok(u64::from_le_bytes(buffer))
    }

    fn skip(&mut self, bytes: u64, what: &str) -> Result<(), String> {
        self.charge(bytes)?;
        let mut reader = self.inner.by_ref().take(bytes);
        let copied = std::io::copy(&mut reader, &mut std::io::sink())
            .map_err(|error| format!("读取 {what} 失败：{error}"))?;
        if copied != bytes {
            return Err(format!(
                "GGUF 头部被截断：读取 {what} 时文件已结束（{copied}/{bytes} 字节）"
            ));
        }
        Ok(())
    }

    fn string(&mut self, what: &str) -> Result<String, String> {
        let length = self.u64(what)?;
        if length > MAX_STRING_LENGTH {
            return Err(format!("{what} 长度 {length} 字节超出限制，文件可能损坏"));
        }
        let mut buffer = vec![0u8; length as usize];
        self.read_exact(&mut buffer, what)?;
        String::from_utf8(buffer).map_err(|error| format!("{what} 不是有效的 UTF-8：{error}"))
    }
}

fn skip_value<R: Read>(
    reader: &mut Reader<R>,
    kind: ValueType,
    depth: u32,
) -> Result<(), String> {
    if depth > MAX_ARRAY_DEPTH {
        return Err("GGUF 元数据嵌套过深".to_string());
    }
    match kind {
        ValueType::String => {
            let length = reader.u64("字符串长度")?;
            if length > MAX_STRING_LENGTH {
                return Err(format!("GGUF 字符串长度 {length} 字节超出限制"));
            }
            reader.skip(length, "字符串内容")?;
        }
        ValueType::Array => {
            let code = reader.u32("数组元素类型")?;
            let element = ValueType::from_code(code)
                .ok_or_else(|| format!("GGUF 数组元素类型 {code} 未知"))?;
            let count = reader.u64("数组长度")?;
            match element.fixed_width() {
                Some(width) => {
                    let bytes = (width as u64).saturating_mul(count);
                    reader.skip(bytes, "数组内容")?;
                }
                // Strings and nested arrays are variable width: walk them so the
                // cursor lands on the next key.
                None => {
                    for _ in 0..count {
                        skip_value(reader, element, depth + 1)?;
                    }
                }
            }
        }
        scalar => reader.skip(
            scalar.fixed_width().expect("scalar has a fixed width") as u64,
            "元数据值",
        )?,
    }
    Ok(())
}

/// Parses the header of a GGUF file without loading tensor data.
pub fn inspect(path: &Path) -> Result<GgufHeader, String> {
    let file = File::open(path).map_err(|error| {
        format!(
            "无法打开模型文件 {}：{error}",
            path.file_name()
                .map(|name| name.to_string_lossy().into_owned())
                .unwrap_or_default()
        )
    })?;
    let mut reader = Reader::new(BufReader::new(file));

    let mut magic = [0u8; 4];
    reader.read_exact(&mut magic, "文件头")?;
    if &magic != b"GGUF" {
        return Err(format!(
            "不是 GGUF 文件（文件头为 “{}”）",
            String::from_utf8_lossy(&magic).escape_debug()
        ));
    }

    let version = reader.u32("版本号")?;
    if version < 2 {
        return Err(format!("GGUF v{version} 过旧，本应用只读取 v2 及以上的头部"));
    }
    let tensor_count = reader.u64("张量数量")?;
    let kv_count = reader.u64("元数据条目数")?;
    if kv_count > MAX_KV_COUNT {
        return Err(format!(
            "GGUF 元数据条目数 {kv_count} 超出限制，文件可能损坏"
        ));
    }

    let mut header = GgufHeader {
        version,
        tensor_count,
        architecture: None,
        file_type: None,
    };

    for _ in 0..kv_count {
        let key = reader.string("元数据键")?;
        let code = reader.u32("元数据类型")?;
        let kind = ValueType::from_code(code)
            .ok_or_else(|| format!("元数据 {key} 使用了未知类型 {code}"))?;
        match (key.as_str(), kind) {
            ("general.architecture", ValueType::String) => {
                header.architecture = Some(reader.string("general.architecture")?);
            }
            ("general.file_type", ValueType::U32) => {
                header.file_type = Some(reader.u32("general.file_type")?);
            }
            _ => skip_value(&mut reader, kind, 0)?,
        }
    }

    Ok(header)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_support::temp_dir;

    fn push_string(bytes: &mut Vec<u8>, value: &str) {
        bytes.extend_from_slice(&(value.len() as u64).to_le_bytes());
        bytes.extend_from_slice(value.as_bytes());
    }

    /// A v3 header with an architecture key, an unrelated scalar, an array of
    /// strings and the file type last — the shape a real quantizer writes.
    fn header_bytes(file_type: u32) -> Vec<u8> {
        let mut bytes = Vec::new();
        bytes.extend_from_slice(b"GGUF");
        bytes.extend_from_slice(&3u32.to_le_bytes());
        bytes.extend_from_slice(&291u64.to_le_bytes());
        bytes.extend_from_slice(&4u64.to_le_bytes());

        push_string(&mut bytes, "general.architecture");
        bytes.extend_from_slice(&8u32.to_le_bytes());
        push_string(&mut bytes, "qwen3");

        push_string(&mut bytes, "general.alignment");
        bytes.extend_from_slice(&4u32.to_le_bytes());
        bytes.extend_from_slice(&32u32.to_le_bytes());

        // array<string> with two entries
        push_string(&mut bytes, "tokenizer.ggml.tokens");
        bytes.extend_from_slice(&9u32.to_le_bytes());
        bytes.extend_from_slice(&8u32.to_le_bytes());
        bytes.extend_from_slice(&2u64.to_le_bytes());
        push_string(&mut bytes, "<unk>");
        push_string(&mut bytes, "<s>");

        push_string(&mut bytes, "general.file_type");
        bytes.extend_from_slice(&4u32.to_le_bytes());
        bytes.extend_from_slice(&file_type.to_le_bytes());
        bytes
    }

    fn write(dir: &Path, name: &str, bytes: &[u8]) -> std::path::PathBuf {
        let path = dir.join(name);
        std::fs::write(&path, bytes).expect("write gguf");
        path
    }

    #[test]
    fn reads_architecture_and_file_type_past_unrelated_metadata() {
        let dir = temp_dir("gguf-header");
        let path = write(&dir, "model.gguf", &header_bytes(15));
        let header = inspect(&path).expect("parse header");

        assert_eq!(header.version, 3);
        assert_eq!(header.tensor_count, 291);
        assert_eq!(header.architecture.as_deref(), Some("qwen3"));
        assert_eq!(header.file_type, Some(15));
        assert_eq!(header.quantization(), Some("q4_k_m"));
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn a_non_gguf_file_is_rejected_by_its_magic() {
        let dir = temp_dir("gguf-magic");
        let path = write(&dir, "model.bin", b"safetensors??");
        let error = inspect(&path).expect_err("a non-gguf file must not parse");
        assert!(error.contains("不是 GGUF 文件"), "{error}");
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn a_truncated_header_says_where_it_stopped() {
        let dir = temp_dir("gguf-truncated");
        let mut bytes = header_bytes(15);
        bytes.truncate(bytes.len() - 2);
        let path = write(&dir, "model.gguf", &bytes);
        let error = inspect(&path).expect_err("a truncated header must be reported");
        assert!(error.contains("截断"), "{error}");
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn an_unnamed_file_type_keeps_the_raw_number() {
        let dir = temp_dir("gguf-unknown-type");
        let path = write(&dir, "model.gguf", &header_bytes(2));
        let header = inspect(&path).expect("parse header");
        assert_eq!(header.file_type, Some(2));
        assert_eq!(
            header.quantization(),
            None,
            "Q4_0 has no catalogue id, so it must not be labelled as one"
        );
        std::fs::remove_dir_all(&dir).ok();
    }
}
