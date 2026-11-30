//! Local llama.cpp adapter.
//!
//! The app does not link llama.cpp; it starts the `llama-server` binary the user
//! installed from the runtime catalogue, waits for the model to finish loading,
//! streams one chat completion over loopback HTTP and then stops the process
//! again. Every number this module returns is measured here: the load time is
//! the wait for `/health`, the first-token time is the first streamed content
//! chunk, the total time is the whole request, and the peak memory is sampled
//! from the child process while it runs. Nothing is estimated.
//!
//! Only the CPU path is wired: the command passes `-ngl 0` so a machine with a
//! Metal build still runs the layers on the CPU, which is what the test record
//! claims. A different backend would need its own measured timing.

use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use std::thread;
use std::time::{Duration, Instant};

use sysinfo::{Pid, ProcessesToUpdate, System};

/// A 4B Q4_K_M model needs a few seconds on a warm disk and much longer on a
/// cold one; 3 minutes distinguishes "slow" from "the server never came up".
const STARTUP_TIMEOUT: Duration = Duration::from_secs(180);
const MEMORY_SAMPLE_INTERVAL: Duration = Duration::from_millis(100);

pub struct GenerationRequest<'a> {
    /// `llama-server` (or `llama-server.exe`).
    pub server: &'a Path,
    pub model: &'a Path,
    pub prompt: &'a str,
    pub threads: u32,
    pub context_length: u32,
    pub temperature: f32,
    pub max_tokens: usize,
    pub timeout: Duration,
}

#[derive(Debug, Clone)]
pub struct Generation {
    pub text: String,
    pub load_ms: u64,
    pub first_token_ms: u64,
    pub total_ms: u64,
    pub completion_tokens: Option<u64>,
    pub peak_memory_mb: u64,
    /// True when the model emitted a ` think` block that was removed from `text`.
    pub thinking_removed: bool,
}

fn elapsed_ms(started: Instant) -> u64 {
    started.elapsed().as_millis().min(u128::from(u64::MAX)) as u64
}

/// The server must not pick a port itself: the app has to know where to send the
/// completion request. Binding port 0 and closing the socket gives a free port;
/// the window before llama-server binds it is the only race, and a lost race
/// fails loudly at startup instead of silently talking to another process.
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

/// Owns the child process so every error path stops it again.
struct Server {
    child: Child,
    log_path: PathBuf,
}

impl Server {
    fn stop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }

    /// The last lines llama.cpp wrote, with the model directory removed: a
    /// stored test record must not carry absolute local paths.
    fn log_tail(&self, model: &Path) -> String {
        let text = std::fs::read_to_string(&self.log_path).unwrap_or_default();
        let model_name = model
            .file_name()
            .map(|name| name.to_string_lossy().into_owned())
            .unwrap_or_default();
        let directory = model.parent().map(|path| path.to_string_lossy().into_owned());
        let lines: Vec<String> = text
            .lines()
            .rev()
            .take(6)
            .map(|line| {
                let mut cleaned = line.to_string();
                if let Some(directory) = directory.as_deref() {
                    cleaned = cleaned.replace(directory, "");
                }
                cleaned.trim_start_matches(['/', '\\']).to_string()
            })
            .collect();
        let cleaned = lines.into_iter().rev().collect::<Vec<_>>().join(" / ");
        if cleaned.trim().is_empty() {
            if model_name.is_empty() {
                "（llama-server 没有输出）".to_string()
            } else {
                format!("（{model_name}：llama-server 没有输出）")
            }
        } else {
            cleaned
        }
    }
}

impl Drop for Server {
    fn drop(&mut self) {
        self.stop();
        let _ = std::fs::remove_file(&self.log_path);
    }
}

/// Samples the child's resident memory until generation ends. Returns the peak
/// in MiB; `0` means sysinfo never saw the process, not that it used no memory.
fn watch_peak_memory(pid: u32, stop: Arc<AtomicBool>, peak_mb: Arc<AtomicU64>) {
    let pid = Pid::from_u32(pid);
    let mut system = System::new();
    while !stop.load(Ordering::Relaxed) {
        system.refresh_processes(ProcessesToUpdate::Some(&[pid]), true);
        if let Some(process) = system.process(pid) {
            let used = process.memory() / (1024 * 1024);
            peak_mb.fetch_max(used, Ordering::Relaxed);
        }
        thread::sleep(MEMORY_SAMPLE_INTERVAL);
    }
}

/// Removes a leading ` think` block. Qwen3 writes it when thinking is on; the
/// request asks for it off, so a block here means the template ignored the flag
/// and the record says so instead of hiding it.
fn strip_thinking(text: &str) -> (String, bool) {
    // Written as escapes so the source stays unambiguous whatever renders it.
    const CLOSE: &str = "\u{003C}/think\u{003E}";
    if let Some(end) = text.find(CLOSE) {
        let rest = text[end + CLOSE.len()..].trim_start();
        return (rest.to_string(), true);
    }
    (text.to_string(), false)
}

fn wait_until_ready(
    port: u16,
    server: &mut Server,
    model: &Path,
    started: Instant,
    timeout: Duration,
) -> Result<u64, String> {
    let agent = ureq::AgentBuilder::new()
        .timeout_read(Duration::from_secs(2))
        .timeout_connect(Duration::from_secs(2))
        .build();
    let health = format!("http://127.0.0.1:{port}/health");
    loop {
        if let Ok(Some(status)) = server.child.try_wait() {
            return Err(format!(
                "llama-server 在加载模型时退出（{status}）：{}",
                server.log_tail(model)
            ));
        }
        match agent.get(&health).call() {
            Ok(response) if response.status() == 200 => return Ok(elapsed_ms(started)),
            // 503 is llama.cpp's own "still loading" answer.
            _ => {}
        }
        if started.elapsed() >= timeout {
            return Err(format!(
                "llama-server 在 {} 秒内没有加载完成：{}",
                timeout.as_secs(),
                server.log_tail(model)
            ));
        }
        thread::sleep(Duration::from_millis(200));
    }
}

/// Runs one prompt through the local runtime and reports what was measured.
pub fn generate(request: &GenerationRequest<'_>) -> Result<Generation, String> {
    let server_binary = request.server;
    if request.prompt.trim().is_empty() {
        return Err("推理提示词为空，没有发送任何请求。".to_string());
    }
    if !server_binary.is_file() {
        return Err(format!(
            "Missing runtime dependency: 找不到 {}，请在设置 → 基础运行环境中重新安装 llama.cpp。",
            server_binary
                .file_name()
                .map(|name| name.to_string_lossy().into_owned())
                .unwrap_or_else(|| "llama-server".to_string())
        ));
    }
    if !request.model.is_file() {
        return Err(format!(
            "Missing model file: 磁盘上找不到 {}。",
            request
                .model
                .file_name()
                .map(|name| name.to_string_lossy().into_owned())
                .unwrap_or_else(|| "模型文件".to_string())
        ));
    }

    let port = free_port()?;
    let log_path = std::env::temp_dir().join(format!(
        "koesub-llama-server-{}-{port}.log",
        std::process::id()
    ));
    let log_file = std::fs::File::create(&log_path)
        .map_err(|error| format!("无法创建 llama-server 日志文件：{error}"))?;

    let spawn_started = Instant::now();
    let mut command = Command::new(server_binary);
    command
        .arg("-m")
        .arg(request.model)
        .arg("-c")
        .arg(request.context_length.to_string())
        .arg("-t")
        .arg(request.threads.to_string())
        // CPU-only adapter: never offload layers, whatever the build supports.
        .arg("-ngl")
        .arg("0")
        .arg("-np")
        .arg("1")
        // Warmup would run an inference the record could not attribute.
        .arg("--no-warmup")
        .arg("--host")
        .arg("127.0.0.1")
        .arg("--port")
        .arg(port.to_string())
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::from(log_file));
    if let Some(directory) = server_binary.parent() {
        command.current_dir(directory);
    }
    let child = command.spawn().map_err(|error| {
        format!(
            "无法启动 llama-server：{error}。请在设置 → 基础运行环境中重新安装 llama.cpp。"
        )
    })?;
    let mut server = Server {
        child,
        log_path: log_path.clone(),
    };

    let stop = Arc::new(AtomicBool::new(false));
    let peak_mb = Arc::new(AtomicU64::new(0));
    let watcher = {
        let stop = Arc::clone(&stop);
        let peak_mb = Arc::clone(&peak_mb);
        let pid = server.child.id();
        thread::spawn(move || watch_peak_memory(pid, stop, peak_mb))
    };

    let result = run_generation(&mut server, request, port, spawn_started);

    stop.store(true, Ordering::Relaxed);
    let _ = watcher.join();
    server.stop();

    let mut generation = result?;
    generation.peak_memory_mb = peak_mb.load(Ordering::Relaxed);
    Ok(generation)
}

fn run_generation(
    server: &mut Server,
    request: &GenerationRequest<'_>,
    port: u16,
    spawn_started: Instant,
) -> Result<Generation, String> {
    let load_ms = wait_until_ready(
        port,
        server,
        request.model,
        spawn_started,
        STARTUP_TIMEOUT.min(request.timeout.max(STARTUP_TIMEOUT)),
    )?;

    let body = serde_json::json!({
        "model": "local",
        "messages": [{ "role": "user", "content": request.prompt }],
        "temperature": request.temperature,
        "max_tokens": request.max_tokens,
        "stream": true,
        // Qwen3's template understands this; without it the model spends the
        // budget on a reasoning block a subtitle translation does not show.
        "chat_template_kwargs": { "enable_thinking": false },
    })
    .to_string();

    let agent = ureq::AgentBuilder::new()
        .timeout_read(Duration::from_secs(60))
        .timeout_connect(Duration::from_secs(5))
        .build();
    let url = format!("http://127.0.0.1:{port}/v1/chat/completions");
    let generation_started = Instant::now();
    let response = agent
        .post(&url)
        .set("Content-Type", "application/json")
        .send_string(&body)
        .map_err(|error| format!("llama-server 拒绝了推理请求：{error}"))?;

    let mut text = String::new();
    let mut first_token_ms = None;
    let mut completion_tokens = None;
    let reader = BufReader::new(response.into_reader());
    for line in reader.lines() {
        let line = line.map_err(|error| format!("读取 llama-server 输出流失败：{error}"))?;
        if generation_started.elapsed() >= request.timeout {
            return Err(format!(
                "推理超过 {} 秒仍未结束，已停止 llama-server。",
                request.timeout.as_secs()
            ));
        }
        let Some(payload) = line.strip_prefix("data: ") else {
            continue;
        };
        let payload = payload.trim();
        if payload == "[DONE]" {
            break;
        }
        if payload.is_empty() {
            continue;
        }
        let chunk: serde_json::Value = serde_json::from_str(payload)
            .map_err(|error| format!("llama-server 返回了无法解析的分块：{error}"))?;
        if let Some(tokens) = chunk["usage"]["completion_tokens"].as_u64() {
            completion_tokens = Some(tokens);
        }
        let choice = &chunk["choices"][0];
        if let Some(content) = choice["delta"]["content"].as_str() {
            if !content.is_empty() {
                if first_token_ms.is_none() {
                    first_token_ms = Some(elapsed_ms(generation_started));
                }
                text.push_str(content);
            }
        }
        if choice["finish_reason"].is_string() {
            break;
        }
    }

    let total_ms = elapsed_ms(generation_started);
    let Some(first_token_ms) = first_token_ms else {
        return Err(
            "llama-server 没有产出任何内容：模型加载成功，但这次请求没有返回 token。".to_string(),
        );
    };
    let (text, thinking_removed) = strip_thinking(text.trim());
    if text.trim().is_empty() {
        return Err(
            "模型只产出了推理过程或空白，没有可用的译文；本次结果未记录为通过。".to_string(),
        );
    }

    Ok(Generation {
        text,
        load_ms,
        first_token_ms,
        total_ms,
        completion_tokens,
        thinking_removed,
        peak_memory_mb: 0,
    })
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

    #[test]
    fn an_unreadable_log_tail_still_returns_a_message() {
        let server = Server {
            child: Command::new("true").spawn().expect("spawn true"),
            log_path: std::env::temp_dir().join("koesub-missing-log-for-test.log"),
        };
        let tail = server.log_tail(Path::new("/tmp/models/Qwen3-4B-Q4_K_M.gguf"));
        assert!(tail.contains("Qwen3-4B-Q4_K_M.gguf"), "{tail}");
        let mut server = server;
        server.stop();
    }
}
