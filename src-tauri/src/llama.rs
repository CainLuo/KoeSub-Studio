//! Minimal client for a local `llama-server`.
//!
//! The app never links llama.cpp: it starts the binary from the runtime
//! catalogue, waits for the model to load, sends one non-streaming chat
//! completion per batch of subtitle lines, and stops the process when the
//! session ends. One server is reused for the whole project, so a 2 GB model is
//! loaded once instead of once per cue.
//!
//! Every layer is offloaded to the GPU (`-ngl 99`). The macOS build the app
//! installs carries the Metal backend, so translation runs on the GPU instead of
//! competing with the user's other work for CPU cores. A runtime built without a
//! GPU backend ignores the flag and keeps its own default, so the same command
//! still works on the CPU-only Windows/Linux builds.

use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::time::{Duration, Instant};

/// Loading a 4B model takes seconds on a warm disk and much longer on a cold
/// one; three minutes distinguishes "slow" from "the server never came up".
const STARTUP_TIMEOUT: Duration = Duration::from_secs(180);

/// All transformer layers go to the GPU. The app ships a 4B Q4_K_M model, which
/// fits in unified memory, so no partial-offload tuning is needed; a CPU-only
/// runtime ignores the value.
const GPU_LAYERS: &str = "99";

pub struct Session {
    child: Child,
    port: u16,
    log_path: PathBuf,
    model_name: String,
}

fn free_port() -> Result<u16, String> {
    let listener = std::net::TcpListener::bind(("127.0.0.1", 0))
        .map_err(|error| format!("无法为 llama-server 分配本地端口：{error}"))?;
    let port = listener
        .local_addr()
        .map_err(|error| format!("无法读取分配的本地端口：{error}"))?
        .port();
    drop(listener);
    Ok(port)
}

fn log_tail(path: &Path, model_name: &str) -> String {
    let text = std::fs::read_to_string(path).unwrap_or_default();
    let kept: Vec<&str> = text
        .lines()
        .filter(|line| !line.trim().is_empty())
        .collect();
    let tail = kept[kept.len().saturating_sub(6)..].join(" / ");
    if tail.trim().is_empty() {
        format!("（{model_name}：llama-server 没有输出）")
    } else {
        tail
    }
}

/// Removes a leading thinking block. The request asks Qwen3 to disable thinking,
/// so a block here means the template ignored the flag.
pub fn strip_thinking(text: &str) -> (String, bool) {
    const CLOSE: &str = "\u{003C}/think\u{003E}";
    if let Some(end) = text.find(CLOSE) {
        let rest = text[end + CLOSE.len()..].trim_start();
        return (rest.to_string(), true);
    }
    (text.to_string(), false)
}

impl Session {
    /// Starts the server and blocks until `/health` reports the model is loaded.
    pub fn start(server: &Path, model: &Path, threads: u32, context: u32) -> Result<Self, String> {
        if !server.is_file() {
            return Err(format!(
                "找不到 {}。请到设置 → 基础运行环境安装 llama.cpp。",
                server
                    .file_name()
                    .map(|name| name.to_string_lossy().into_owned())
                    .unwrap_or_else(|| "llama-server".to_string())
            ));
        }
        if !model.is_file() {
            return Err(format!(
                "翻译模型文件不存在：{}。请到模型页重新下载。",
                model.display()
            ));
        }

        let port = free_port()?;
        let log_path = std::env::temp_dir().join(format!(
            "koesub-llama-server-{}-{port}.log",
            std::process::id()
        ));
        let log_file = std::fs::File::create(&log_path)
            .map_err(|error| format!("无法创建 llama-server 日志文件：{error}"))?;

        let mut command = Command::new(server);
        command
            .arg("-m")
            .arg(model)
            .arg("-c")
            .arg(context.to_string())
            .arg("-t")
            .arg(threads.to_string())
            .arg("-ngl")
            .arg(GPU_LAYERS)
            .arg("-np")
            .arg("1")
            .arg("--no-warmup")
            .arg("--host")
            .arg("127.0.0.1")
            .arg("--port")
            .arg(port.to_string())
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::from(log_file));
        if let Some(directory) = server.parent() {
            command.current_dir(directory);
        }
        let child = command
            .spawn()
            .map_err(|error| format!("无法启动 llama-server：{error}"))?;

        let model_name = model
            .file_name()
            .map(|name| name.to_string_lossy().into_owned())
            .unwrap_or_else(|| "模型".to_string());
        let mut session = Self {
            child,
            port,
            log_path,
            model_name,
        };
        session.wait_until_ready()?;
        Ok(session)
    }

    fn wait_until_ready(&mut self) -> Result<(), String> {
        let started = Instant::now();
        let agent = ureq::AgentBuilder::new()
            .timeout_read(Duration::from_secs(2))
            .timeout_connect(Duration::from_secs(2))
            .build();
        let health = format!("http://127.0.0.1:{}/health", self.port);
        loop {
            if let Ok(Some(status)) = self.child.try_wait() {
                return Err(format!(
                    "llama-server 在加载模型时退出（{status}）：{}",
                    log_tail(&self.log_path, &self.model_name)
                ));
            }
            if let Ok(response) = agent.get(&health).call() {
                if response.status() == 200 {
                    return Ok(());
                }
            }
            if started.elapsed() >= STARTUP_TIMEOUT {
                return Err(format!(
                    "llama-server 在 {} 秒内没有加载完成：{}",
                    STARTUP_TIMEOUT.as_secs(),
                    log_tail(&self.log_path, &self.model_name)
                ));
            }
            std::thread::sleep(Duration::from_millis(200));
        }
    }

    /// Sends one completion and returns the assistant text without a thinking
    /// block. A 503 from llama.cpp means it is still loading; it is reported,
    /// not retried forever.
    pub fn complete(
        &self,
        prompt: &str,
        temperature: f32,
        max_tokens: usize,
        timeout: Duration,
    ) -> Result<String, String> {
        if prompt.trim().is_empty() {
            return Err("翻译提示词为空，没有发送任何请求。".to_string());
        }
        let body = serde_json::json!({
            "model": "local",
            "messages": [{ "role": "user", "content": prompt }],
            "temperature": temperature,
            "max_tokens": max_tokens,
            "stream": false,
            "chat_template_kwargs": { "enable_thinking": false },
        })
        .to_string();

        let agent = ureq::AgentBuilder::new()
            .timeout_read(timeout)
            .timeout_write(Duration::from_secs(10))
            .timeout_connect(Duration::from_secs(5))
            .build();
        let url = format!("http://127.0.0.1:{}/v1/chat/completions", self.port);
        let response = agent
            .post(&url)
            .set("Content-Type", "application/json")
            .send_string(&body)
            .map_err(|error| {
                format!(
                    "llama-server 拒绝了翻译请求：{error}。{}",
                    log_tail(&self.log_path, &self.model_name)
                )
            })?;
        let text = response
            .into_string()
            .map_err(|error| format!("读取 llama-server 响应失败：{error}"))?;
        let parsed: serde_json::Value = serde_json::from_str(&text)
            .map_err(|error| format!("llama-server 返回了无法解析的 JSON：{error}"))?;
        let content = parsed["choices"][0]["message"]["content"]
            .as_str()
            .ok_or_else(|| {
                format!(
                    "llama-server 响应里没有译文：{}",
                    parsed["error"]["message"].as_str().unwrap_or("未知原因")
                )
            })?;
        let (cleaned, _) = strip_thinking(content.trim());
        let cleaned = cleaned.trim().to_string();
        if cleaned.is_empty() {
            return Err("模型只产出了空白或推理过程，没有可用的译文。".to_string());
        }
        Ok(cleaned)
    }
}

impl Drop for Session {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
        let _ = std::fs::remove_file(&self.log_path);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_thinking_block_is_removed_and_reported() {
        let open = "\u{003C}think\u{003E}";
        let close = "\u{003C}/think\u{003E}";
        let raw = format!("{open}日本語を確認する{close}こんにちは。");
        let (text, removed) = strip_thinking(&raw);
        assert_eq!(text, "こんにちは。");
        assert!(removed);
    }

    #[test]
    fn a_plain_answer_is_left_alone() {
        let (text, removed) = strip_thinking("早上好。");
        assert_eq!(text, "早上好。");
        assert!(!removed);
    }
}
