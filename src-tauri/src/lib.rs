use serde::Serialize;

/// Compile-time build facts exposed to the UI.
///
/// Deliberately limited to information the binary can report without extra
/// dependencies. CPU/GPU/memory probing belongs to the Phase 2 device-detection
/// module and will replace the mock hardware profile.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BuildInfo {
    pub app_version: &'static str,
    pub os_family: &'static str,
    pub os_name: &'static str,
    pub cpu_architecture: &'static str,
    pub logical_cores: usize,
    pub debug_build: bool,
}

#[tauri::command]
fn get_build_info() -> BuildInfo {
    BuildInfo {
        app_version: env!("CARGO_PKG_VERSION"),
        os_family: std::env::consts::FAMILY,
        os_name: std::env::consts::OS,
        cpu_architecture: std::env::consts::ARCH,
        logical_cores: std::thread::available_parallelism()
            .map(|value| value.get())
            .unwrap_or(1),
        debug_build: cfg!(debug_assertions),
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "koesub_studio=info".into()),
        )
        .init();

    tracing::info!(
        version = env!("CARGO_PKG_VERSION"),
        arch = std::env::consts::ARCH,
        "starting KoeSub Studio shell"
    );

    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![get_build_info])
        .run(tauri::generate_context!())
        .expect("error while running the KoeSub Studio shell");
}
