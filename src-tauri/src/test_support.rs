//! Test-only helpers shared by the download and command suites: a loopback HTTP
//! server that can pace its body, a SHA-256 digest and a temp directory.
//!
//! Compiled only for tests (`#[cfg(test)] mod test_support;`), so nothing here
//! reaches the shipped binary.

use std::io::{BufRead, BufReader, Write};
use std::net::{TcpListener, TcpStream};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

use sha2::{Digest, Sha256};

/// A window-less Tauri app carrying the state the commands read: an in-memory
/// SQLite database and an empty download registry. Test-only.
#[macro_export]
macro_rules! mock_app {
    () => {
        tauri::test::mock_builder()
            .manage($crate::model_commands::DownloadRegistry::default())
            .manage($crate::db::DatabaseState::Ready(
                $crate::db::Database::open_in_memory().expect("in-memory database"),
            ))
            .build(tauri::test::mock_context(tauri::test::noop_assets()))
            .expect("mock app")
    };
}

pub struct Server {
    port: u16,
    /// The `Range` header of each request, in arrival order (empty when absent).
    ranges: Arc<Mutex<Vec<String>>>,
}

impl Server {
    pub fn url(&self) -> String {
        format!("http://127.0.0.1:{}/model.bin", self.port)
    }

    /// How many requests arrived; a refusal that happens before any transfer
    /// must leave this at zero.
    pub fn requests(&self) -> usize {
        self.ranges.lock().expect("request log").len()
    }

    /// The first `Range` header seen, if any.
    pub fn first_range(&self) -> Option<String> {
        self.ranges.lock().expect("request log").first().cloned()
    }
}

/// Serves `body` as fast as loopback allows. `honor_range` decides whether a
/// `Range` header yields 206 or a fresh 200, which the resume path must survive
/// either way.
pub fn serve(body: Vec<u8>, honor_range: bool) -> Server {
    serve_paced(body, honor_range, 64 * 1024, Duration::ZERO)
}

/// Same, but writes `chunk_bytes` at a time and pauses in between, so a test can
/// cancel a transfer that is genuinely still running.
pub fn serve_paced(
    body: Vec<u8>,
    honor_range: bool,
    chunk_bytes: usize,
    pause: Duration,
) -> Server {
    let listener = TcpListener::bind("127.0.0.1:0").expect("bind test server");
    let port = listener.local_addr().expect("test server address").port();
    let ranges = Arc::new(Mutex::new(Vec::new()));
    let recorded = Arc::clone(&ranges);
    thread::spawn(move || {
        // One thread per connection: a cancelled transfer keeps its socket open
        // for a moment, and the resumed request must not wait for it.
        for stream in listener.incoming().take(8) {
            let Ok(stream) = stream else { break };
            let body = body.clone();
            let recorded = Arc::clone(&recorded);
            thread::spawn(move || handle(stream, &body, honor_range, chunk_bytes, pause, &recorded));
        }
    });
    Server { port, ranges }
}

fn handle(
    mut stream: TcpStream,
    body: &[u8],
    honor_range: bool,
    chunk_bytes: usize,
    pause: Duration,
    recorded: &Mutex<Vec<String>>,
) {
    let mut reader = BufReader::new(stream.try_clone().expect("clone test stream"));
    let mut request_line = String::new();
    if reader.read_line(&mut request_line).is_err() {
        return;
    }
    let mut range = String::new();
    loop {
        let mut line = String::new();
        if reader.read_line(&mut line).unwrap_or(0) == 0 {
            break;
        }
        let trimmed = line.trim_end();
        if trimmed.is_empty() {
            break;
        }
        if let Some(value) = trimmed.to_ascii_lowercase().strip_prefix("range:") {
            range = value.trim().to_string();
        }
    }
    recorded.lock().expect("request log").push(range.clone());

    let offset = if honor_range {
        range
            .strip_prefix("bytes=")
            .and_then(|value| value.split('-').next())
            .and_then(|value| value.parse::<usize>().ok())
    } else {
        None
    };

    let (header, slice) = match offset {
        Some(start) if start < body.len() => (
            format!(
                "HTTP/1.1 206 Partial Content\r\nContent-Length: {}\r\nContent-Range: bytes {}-{}/{}\r\nConnection: close\r\n\r\n",
                body.len() - start,
                start,
                body.len() - 1,
                body.len()
            ),
            &body[start..],
        ),
        _ => (
            format!(
                "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                body.len()
            ),
            body,
        ),
    };

    if stream.write_all(header.as_bytes()).is_err() {
        return;
    }
    for chunk in slice.chunks(chunk_bytes.max(1)) {
        if stream.write_all(chunk).is_err() {
            return;
        }
        if !pause.is_zero() {
            thread::sleep(pause);
        }
    }
    stream.flush().ok();
}

pub fn digest(bytes: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    format!("{:x}", hasher.finalize())
}

pub fn temp_dir(name: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("koesub-download-{name}-{}", std::process::id()));
    std::fs::remove_dir_all(&dir).ok();
    std::fs::create_dir_all(&dir).expect("create temp dir");
    dir
}
