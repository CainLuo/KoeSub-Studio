//! Installed runtimes (one row per component). A row is written only after the
//! archive matched its pinned digest and the expected binaries were extracted,
//! so `path` never points at a half-unpacked directory.

use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstalledRuntime {
    pub id: String,
    pub version: String,
    /// Absolute install directory the app created and can remove again.
    pub path: String,
    pub bytes: i64,
    pub sha256: String,
    pub source_url: String,
    pub installed_at: String,
}

const SELECT_COLUMNS: &str = "id, version, path, bytes, sha256, source_url, installed_at";

pub fn list(conn: &Connection) -> rusqlite::Result<Vec<InstalledRuntime>> {
    let sql = format!("SELECT {SELECT_COLUMNS} FROM runtime_components ORDER BY id");
    let mut statement = conn.prepare(&sql)?;
    let rows = statement.query_map([], |row| {
        Ok(InstalledRuntime {
            id: row.get(0)?,
            version: row.get(1)?,
            path: row.get(2)?,
            bytes: row.get(3)?,
            sha256: row.get(4)?,
            source_url: row.get(5)?,
            installed_at: row.get(6)?,
        })
    })?;
    rows.collect()
}

pub fn find(conn: &Connection, id: &str) -> rusqlite::Result<Option<InstalledRuntime>> {
    Ok(list(conn)?.into_iter().find(|row| row.id == id))
}

/// Inserting the same component again replaces the row: an upgrade of the same
/// runtime is one install, not a second one. The timestamp is written by SQLite
/// so it is the moment the row landed, not a value the caller guessed.
pub fn upsert(conn: &Connection, runtime: &InstalledRuntime) -> rusqlite::Result<()> {
    conn.execute(
        "INSERT INTO runtime_components (id, version, path, bytes, sha256, source_url, installed_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6,
             strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
         ON CONFLICT (id) DO UPDATE SET
             version = excluded.version,
             path = excluded.path,
             bytes = excluded.bytes,
             sha256 = excluded.sha256,
             source_url = excluded.source_url,
             installed_at = excluded.installed_at",
        params![
            runtime.id,
            runtime.version,
            runtime.path,
            runtime.bytes,
            runtime.sha256,
            runtime.source_url,
        ],
    )?;
    Ok(())
}

pub fn delete(conn: &Connection, id: &str) -> rusqlite::Result<usize> {
    conn.execute("DELETE FROM runtime_components WHERE id = ?1", params![id])
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::Database;

    fn sample() -> InstalledRuntime {
        InstalledRuntime {
            id: "llama-cpp".into(),
            version: "b12843".into(),
            path: "/tmp/runtimes/llama-cpp/b12843".into(),
            bytes: 91_000_000,
            sha256: "4804463fe30a0800df83cca3d96f0d5227ef1be6319a7544b70220bfc15c48e4".into(),
            source_url: "https://github.com/ggml-org/llama.cpp/releases/tag/b12843".into(),
            installed_at: "2026-11-29T09:00:00.000Z".into(),
        }
    }

    #[test]
    fn upsert_replaces_the_row_instead_of_duplicating_it() {
        let database = Database::open_in_memory().expect("memory database");
        database
            .with_connection(|conn| upsert(conn, &sample()))
            .expect("first insert");

        let mut upgraded = sample();
        upgraded.version = "b12844".into();
        upgraded.bytes = 92_000_000;
        database
            .with_connection(|conn| upsert(conn, &upgraded))
            .expect("second insert");

        let rows = database.with_connection(|conn| list(conn)).expect("list");
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].version, "b12844");
        assert_eq!(rows[0].bytes, 92_000_000);
        assert!(!rows[0].installed_at.is_empty(), "SQLite writes the timestamp");
    }

    #[test]
    fn find_and_delete_work_on_one_component() {
        let database = Database::open_in_memory().expect("memory database");
        database
            .with_connection(|conn| upsert(conn, &sample()))
            .expect("insert");

        let found = database
            .with_connection(|conn| find(conn, "llama-cpp"))
            .expect("find")
            .expect("row exists");
        assert_eq!(found.path, sample().path);

        let missing = database
            .with_connection(|conn| find(conn, "whisper-cpp"))
            .expect("find");
        assert!(missing.is_none());

        let removed = database
            .with_connection(|conn| delete(conn, "llama-cpp"))
            .expect("delete");
        assert_eq!(removed, 1);
        assert!(database.with_connection(|conn| list(conn)).expect("list").is_empty());
    }
}
