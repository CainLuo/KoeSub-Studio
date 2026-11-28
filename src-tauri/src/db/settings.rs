//! Persisted settings: a handful of key/value rows whose values are JSON text.
//!
//! Rust deliberately does not mirror the UI's settings shape — the snapshot is
//! written and read wholesale under `app_settings` — so adding a setting needs
//! no migration and no Rust change.

use rusqlite::{params, Connection};

/// The single key written today. Future settings (window state, last project)
/// can be added as their own rows without touching the schema.
pub const APP_SETTINGS_KEY: &str = "app_settings";

/// The stored JSON text, or `None` when the user never saved settings.
pub fn load(conn: &Connection, key: &str) -> rusqlite::Result<Option<String>> {
    let mut statement = conn.prepare("SELECT value_json FROM settings WHERE key = ?1")?;
    let mut rows = statement.query([key])?;
    match rows.next()? {
        Some(row) => Ok(Some(row.get(0)?)),
        None => Ok(None),
    }
}

pub fn save(conn: &Connection, key: &str, value_json: &str) -> rusqlite::Result<()> {
    conn.execute(
        "INSERT INTO settings (key, value_json, updated_at)
         VALUES (?1, ?2, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
         ON CONFLICT (key) DO UPDATE SET
             value_json = excluded.value_json,
             updated_at = excluded.updated_at",
        params![key, value_json],
    )?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::Database;

    #[test]
    fn saving_twice_overwrites_the_same_row() {
        let database = Database::open_in_memory().expect("in-memory database");
        database
            .with_connection(|conn| save(conn, APP_SETTINGS_KEY, r#"{"theme":"dark"}"#))
            .expect("first save");
        database
            .with_connection(|conn| save(conn, APP_SETTINGS_KEY, r#"{"theme":"light"}"#))
            .expect("second save");

        let stored = database
            .with_connection(|conn| load(conn, APP_SETTINGS_KEY))
            .expect("load");
        assert_eq!(stored.as_deref(), Some(r#"{"theme":"light"}"#));
    }

    #[test]
    fn an_unknown_key_reports_nothing_instead_of_defaults() {
        let database = Database::open_in_memory().expect("in-memory database");
        let stored = database
            .with_connection(|conn| load(conn, "never_written"))
            .expect("load");
        assert_eq!(stored, None);
    }
}
