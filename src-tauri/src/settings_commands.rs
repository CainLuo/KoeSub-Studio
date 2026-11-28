//! Tauri bridge for persisted settings.
//!
//! The row keeps the UI snapshot as JSON, so a new setting is a UI-only change.
//! A read failure or an unparsable snapshot is reported: the UI must never show
//! defaults as if the user had chosen them.

use tauri::State;

use crate::db::{settings, DatabaseState};

/// `None` means nothing was saved yet — not "settings equal to the defaults".
#[tauri::command]
pub fn load_settings(state: State<'_, DatabaseState>) -> Result<Option<serde_json::Value>, String> {
    state.inner().with(|database| {
        let stored = database
            .with_connection(|conn| settings::load(conn, settings::APP_SETTINGS_KEY))
            .map_err(|error| format!("读取设置失败：{error}"))?;
        let Some(raw) = stored else {
            tracing::info!(stored = false, "loaded settings from sqlite");
            return Ok(None);
        };
        let parsed = serde_json::from_str(&raw).map_err(|error| {
            format!("已保存的设置无法解析（{error}）。可在设置页恢复默认值后重新保存。")
        })?;
        tracing::info!(stored = true, bytes = raw.len(), "loaded settings from sqlite");
        Ok(Some(parsed))
    })
}

#[tauri::command]
pub fn save_settings(
    settings_value: serde_json::Value,
    state: State<'_, DatabaseState>,
) -> Result<(), String> {
    let raw = serde_json::to_string(&settings_value)
        .map_err(|error| format!("设置无法序列化：{error}"))?;
    state.inner().with(|database| {
        database
            .with_connection(|conn| settings::save(conn, settings::APP_SETTINGS_KEY, &raw))
            .map_err(|error| format!("保存设置失败：{error}"))
    })?;
    tracing::info!(bytes = raw.len(), "settings stored");
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use tauri::Manager;

    #[test]
    fn settings_round_trip_through_the_commands() {
        let app = crate::mock_app!();
        let saved = serde_json::json!({
            "theme": "light",
            "density": "compact",
            "modelDirectory": "~/KoeSubData/models",
            "shortcuts": { "playPause": "Space" },
        });

        save_settings(saved.clone(), app.state::<DatabaseState>()).expect("save");
        let loaded = load_settings(app.state::<DatabaseState>()).expect("load");
        assert_eq!(loaded, Some(saved));
    }

    #[test]
    fn nothing_saved_yet_reports_null_not_defaults() {
        let app = crate::mock_app!();
        let loaded = load_settings(app.state::<DatabaseState>()).expect("load");
        assert_eq!(loaded, None);
    }
}
