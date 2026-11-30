use serde::Serialize;
use tauri::Manager;

mod db;
mod downloads;
mod export_commands;
mod gguf;
mod hardware;
mod lab_commands;
mod llama;
mod media;
mod model_commands;
mod project_commands;
mod runtime_commands;
mod runtimes;
mod settings_commands;

/// Loopback HTTP server and fixtures used only by the test suites.
#[cfg(test)]
mod test_support;

/// Compile-time build facts exposed to the UI.
///
/// Deliberately limited to information the binary can report without extra
/// dependencies. CPU/GPU/memory probing lives in `hardware`.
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

/// Real device probing: OS, CPU, memory and GPU are read from this machine.
/// Nothing is inferred — unsupported fields stay `null` for the UI to render
/// as 「未检测」.
#[tauri::command]
fn get_hardware_profile() -> hardware::HardwareProfile {
    let profile = hardware::detect();
    tracing::info!(
        os = ?profile.os_name,
        os_version = ?profile.os_version,
        cpu = ?profile.cpu_model,
        cores = profile.cpu_cores,
        memory_gb = profile.memory_gb,
        gpu = ?profile.gpu_model,
        acceleration = ?profile.acceleration,
        "hardware profile detected"
    );
    profile
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "koesub_studio=info,koesub_studio_lib=info".into()),
        )
        .init();

    tracing::info!(
        version = env!("CARGO_PKG_VERSION"),
        arch = std::env::consts::ARCH,
        "starting KoeSub Studio shell"
    );

    tauri::Builder::default()
        // Native file picker. The UI may only *open* a dialog: the capability
        // file grants `dialog:allow-open` and nothing wider (ADR-012).
        .plugin(tauri_plugin_dialog::init())
        // Tracks in-flight model downloads so cancel reaches the worker.
        .manage(model_commands::DownloadRegistry::default())
        // Same for runtime installs: one click, and a cancel that actually
        // stops the running download.
        .manage(runtime_commands::RuntimeRegistry::default())
        .setup(|app| {
            // The database is opened once per launch. A failure is recorded and
            // surfaced to the UI instead of blocking startup or faking writes.
            let state = match app.path().app_data_dir() {
                Ok(directory) => {
                    let path = directory.join("koesub.sqlite3");
                    match db::Database::open(&path) {
                        Ok(database) => {
                            tracing::info!(path = %path.display(), "local database ready");
                            db::DatabaseState::Ready(database)
                        }
                        Err(reason) => {
                            tracing::error!(%reason, "local database unavailable");
                            db::DatabaseState::Failed(reason)
                        }
                    }
                }
                Err(error) => {
                    let reason = format!("无法定位应用数据目录：{error}");
                    tracing::error!(%reason, "local database unavailable");
                    db::DatabaseState::Failed(reason)
                }
            };
            app.manage(state);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_build_info,
            get_hardware_profile,
            project_commands::list_projects,
            project_commands::create_project,
            project_commands::load_project_cues,
            project_commands::save_project_cues,
            settings_commands::load_settings,
            settings_commands::save_settings,
            media::inspect_media_path,
            model_commands::download_model,
            model_commands::cancel_download,
            model_commands::list_model_files,
            model_commands::remove_model_files,
            lab_commands::run_compatibility_test,
            lab_commands::run_inference_test,
            lab_commands::list_test_runs,
            lab_commands::clear_test_runs,
            export_commands::write_subtitle_file,
            export_commands::plan_subtitle_export,
            export_commands::export_subtitles,
            runtime_commands::list_runtimes,
            runtime_commands::install_runtime,
            runtime_commands::cancel_runtime_install,
            runtime_commands::remove_runtime
        ])
        .run(tauri::generate_context!())
        .expect("error while running the KoeSub Studio shell");
}
