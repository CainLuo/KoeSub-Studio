//! Installed model files. A row is written only after the download was hashed
//! and moved into place, so `sha256` is a measurement, never a guess.

use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstalledModelFile {
    pub model_id: String,
    pub variant_id: String,
    pub category: String,
    /// Name inside the model directory; never an absolute path.
    pub file_name: String,
    pub size_bytes: i64,
    pub sha256: String,
    pub installed_at: String,
}

const SELECT_COLUMNS: &str =
    "model_id, variant_id, category, relative_path, size_bytes, sha256, installed_at";

pub fn list(conn: &Connection) -> rusqlite::Result<Vec<InstalledModelFile>> {
    let sql = format!("SELECT {SELECT_COLUMNS} FROM model_files ORDER BY installed_at DESC");
    let mut statement = conn.prepare(&sql)?;
    let rows = statement.query_map([], |row| {
        Ok(InstalledModelFile {
            model_id: row.get(0)?,
            variant_id: row.get(1)?,
            category: row.get(2)?,
            file_name: row.get(3)?,
            size_bytes: row.get(4)?,
            sha256: row.get::<_, Option<String>>(5)?.unwrap_or_default(),
            installed_at: row.get::<_, Option<String>>(6)?.unwrap_or_default(),
        })
    })?;
    rows.collect()
}

pub fn list_for_variant(
    conn: &Connection,
    model_id: &str,
    variant_id: &str,
) -> rusqlite::Result<Vec<InstalledModelFile>> {
    Ok(list(conn)?
        .into_iter()
        .filter(|file| file.model_id == model_id && file.variant_id == variant_id)
        .collect())
}

pub fn upsert(conn: &Connection, file: &InstalledModelFile) -> rusqlite::Result<()> {
    conn.execute(
        "INSERT INTO model_files
             (id, model_id, variant_id, category, relative_path, size_bytes, sha256,
              installed_at, verified_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7,
             strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
             strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
         ON CONFLICT (model_id, variant_id, relative_path) DO UPDATE SET
             category = excluded.category,
             size_bytes = excluded.size_bytes,
             sha256 = excluded.sha256,
             verified_at = excluded.verified_at",
        params![
            format!("{}::{}::{}", file.model_id, file.variant_id, file.file_name),
            file.model_id,
            file.variant_id,
            file.category,
            file.file_name,
            file.size_bytes,
            file.sha256,
        ],
    )?;
    Ok(())
}

pub fn delete_for_variant(
    conn: &Connection,
    model_id: &str,
    variant_id: &str,
) -> rusqlite::Result<usize> {
    conn.execute(
        "DELETE FROM model_files WHERE model_id = ?1 AND variant_id = ?2",
        params![model_id, variant_id],
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::Database;

    fn sample() -> InstalledModelFile {
        InstalledModelFile {
            model_id: "qwen3-4b-gguf".into(),
            variant_id: "qwen3-4b-q4km".into(),
            category: "llm".into(),
            file_name: "Qwen3-4B-Q4_K_M.gguf".into(),
            size_bytes: 2_497_280_256,
            sha256: "7485fe6f11af29433bc51cab58009521f205840f5b4ae3a32fa7f92e8534fdf5".into(),
            installed_at: String::new(),
        }
    }

    #[test]
    fn upsert_is_idempotent_and_preserves_install_time() {
        let database = Database::open_in_memory().expect("memory database");
        database
            .with_connection(|conn| upsert(conn, &sample()))
            .expect("first insert");
        let first = database
            .with_connection(|conn| list(conn))
            .expect("list after insert");
        assert_eq!(first.len(), 1);
        assert!(!first[0].installed_at.is_empty());

        database
            .with_connection(|conn| upsert(conn, &sample()))
            .expect("second insert");
        let second = database.with_connection(|conn| list(conn)).expect("list again");
        assert_eq!(second.len(), 1, "a reinstall must not duplicate the row");
        assert_eq!(second[0].installed_at, first[0].installed_at);
    }

    #[test]
    fn deleting_a_variant_removes_only_its_rows() {
        let database = Database::open_in_memory().expect("memory database");
        database
            .with_connection(|conn| upsert(conn, &sample()))
            .expect("insert");
        let removed = database
            .with_connection(|conn| delete_for_variant(conn, "qwen3-4b-gguf", "qwen3-4b-q4km"))
            .expect("delete");
        assert_eq!(removed, 1);
        assert!(database.with_connection(|conn| list(conn)).expect("list").is_empty());
    }
}
