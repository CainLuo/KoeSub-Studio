//! Persisted model test runs.
//!
//! A row is written only for a run that actually happened, and `data_source`
//! separates what produced it: `engine` for inference, `inspection` for the
//! compatibility check that reads the file on disk, `mock` for demo fixtures.

use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};

/// Mirrors `TestRun` in `src/domain/types.ts`. `metrics` and `logs` are stored as
/// JSON because the UI always reads and writes them whole.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TestRunRecord {
    pub id: String,
    pub model_id: String,
    pub model_name: String,
    pub variant_id: String,
    pub quantization: String,
    pub backend: String,
    pub device_label: String,
    pub audio_name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reference_text: Option<String>,
    pub started_at: String,
    pub status: String,
    pub metrics: serde_json::Value,
    pub transcript: String,
    pub logs: serde_json::Value,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error_summary: Option<String>,
    pub data_source: String,
}

const SELECT_COLUMNS: &str = "id, model_id, model_name, variant_id, quantization, backend,
     device_label, audio_name, reference_text, started_at, status, metrics_json,
     transcript, logs_json, error_summary, data_source";

/// The database's own UTC timestamp, so a run's time matches the clock that
/// stored it instead of a second, drifting reading.
pub fn now(conn: &Connection) -> rusqlite::Result<String> {
    conn.query_row(
        "SELECT strftime('%Y-%m-%dT%H:%M:%fZ', 'now')",
        [],
        |row| row.get(0),
    )
}

pub fn insert(conn: &Connection, run: &TestRunRecord) -> rusqlite::Result<()> {
    conn.execute(
        "INSERT OR REPLACE INTO test_runs
             (id, model_id, model_name, variant_id, quantization, backend,
              device_label, audio_name, reference_text, started_at, status,
              metrics_json, transcript, logs_json, error_summary, data_source)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16)",
        params![
            run.id,
            run.model_id,
            run.model_name,
            run.variant_id,
            run.quantization,
            run.backend,
            run.device_label,
            run.audio_name,
            run.reference_text,
            run.started_at,
            run.status,
            serde_json::to_string(&run.metrics)
                .map_err(|error| rusqlite::Error::ToSqlConversionFailure(Box::new(error)))?,
            run.transcript,
            serde_json::to_string(&run.logs)
                .map_err(|error| rusqlite::Error::ToSqlConversionFailure(Box::new(error)))?,
            run.error_summary,
            run.data_source,
        ],
    )?;
    Ok(())
}

/// Newest first. `rowid` breaks ties when two runs share a millisecond.
pub fn list(conn: &Connection, limit: usize) -> rusqlite::Result<Vec<TestRunRecord>> {
    let sql = format!(
        "SELECT {SELECT_COLUMNS} FROM test_runs ORDER BY started_at DESC, rowid DESC LIMIT ?1"
    );
    let mut statement = conn.prepare(&sql)?;
    let rows = statement.query_map([limit as i64], |row| {
        Ok(TestRunRecord {
            id: row.get(0)?,
            model_id: row.get(1)?,
            model_name: row.get(2)?,
            variant_id: row.get(3)?,
            quantization: row.get(4)?,
            backend: row.get(5)?,
            device_label: row.get(6)?,
            audio_name: row.get(7)?,
            reference_text: row.get(8)?,
            started_at: row.get(9)?,
            status: row.get(10)?,
            metrics: super::parse_json(11, row.get(11)?)?,
            transcript: row.get(12)?,
            logs: super::parse_json(13, row.get(13)?)?,
            error_summary: row.get(14)?,
            data_source: row.get(15)?,
        })
    })?;
    rows.collect()
}

pub fn clear(conn: &Connection) -> rusqlite::Result<usize> {
    conn.execute("DELETE FROM test_runs", [])
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::Database;

    fn run(id: &str, started_at: &str, data_source: &str) -> TestRunRecord {
        TestRunRecord {
            id: id.to_string(),
            model_id: "qwen3-4b-gguf".to_string(),
            model_name: "Qwen3-4B".to_string(),
            variant_id: "qwen3-4b-q4km".to_string(),
            quantization: "q4_k_m".to_string(),
            backend: "cpu".to_string(),
            device_label: "CPU · 8 线程".to_string(),
            audio_name: String::new(),
            reference_text: None,
            started_at: started_at.to_string(),
            status: "failed".to_string(),
            metrics: serde_json::json!({ "loadMs": null, "cer": null }),
            transcript: String::new(),
            logs: serde_json::json!([{ "id": "check-0", "level": "info", "message": "平台 · 通过" }]),
            error_summary: Some("Missing runtime dependency: 推理运行时尚未接入".to_string()),
            data_source: data_source.to_string(),
        }
    }

    #[test]
    fn insert_then_list_roundtrips_every_field() {
        let database = Database::open_in_memory().expect("memory database");
        let record = run("run-1", "2026-11-28T10:00:00.000Z", "inspection");
        database
            .with_connection(|conn| insert(conn, &record))
            .expect("insert");

        let stored = database
            .with_connection(|conn| list(conn, 10))
            .expect("list");
        assert_eq!(stored, vec![record]);
    }

    #[test]
    fn listing_puts_the_newest_run_first() {
        let database = Database::open_in_memory().expect("memory database");
        for (id, at) in [
            ("run-old", "2026-11-28T09:00:00.000Z"),
            ("run-new", "2026-11-28T11:00:00.000Z"),
        ] {
            database
                .with_connection(|conn| insert(conn, &run(id, at, "inspection")))
                .expect("insert");
        }
        let ids: Vec<String> = database
            .with_connection(|conn| list(conn, 10))
            .expect("list")
            .into_iter()
            .map(|record| record.id)
            .collect();
        assert_eq!(ids, vec!["run-new", "run-old"]);
    }

    #[test]
    fn listing_honours_its_limit() {
        let database = Database::open_in_memory().expect("memory database");
        for index in 0..5 {
            database
                .with_connection(|conn| {
                    insert(
                        conn,
                        &run(
                            &format!("run-{index}"),
                            "2026-11-28T09:00:00.000Z",
                            "inspection",
                        ),
                    )
                })
                .expect("insert");
        }
        let listed = database
            .with_connection(|conn| list(conn, 2))
            .expect("list");
        assert_eq!(listed.len(), 2);
    }

    #[test]
    fn clearing_removes_every_run() {
        let database = Database::open_in_memory().expect("memory database");
        database
            .with_connection(|conn| insert(conn, &run("run-1", "2026-11-28T09:00:00.000Z", "inspection")))
            .expect("insert");
        let removed = database.with_connection(|conn| clear(conn)).expect("clear");
        assert_eq!(removed, 1);
        assert!(database.with_connection(|conn| list(conn, 10)).expect("list").is_empty());
    }

    #[test]
    fn an_unknown_data_source_is_refused_by_the_schema() {
        let database = Database::open_in_memory().expect("memory database");
        let record = run("run-1", "2026-11-28T09:00:00.000Z", "pretend");
        let error = database
            .with_connection(|conn| insert(conn, &record))
            .expect_err("an unknown data source must be refused by the schema");
        assert!(error.to_string().contains("CHECK"), "{error}");
    }
}
