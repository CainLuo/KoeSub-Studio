//! SQLite persistence for projects, cues, settings, model files and runtimes.
//!
//! Connections apply `MIGRATIONS` exactly once and record what they applied in
//! `schema_migrations`; a newer build therefore adds a step instead of
//! rewriting an existing database.

pub mod cues;
pub mod model_files;
pub mod projects;
pub mod runtimes;
pub mod settings;

use std::path::Path;
use std::sync::Mutex;

use rusqlite::Connection;

/// Version of the schema this build expects. A database with a newer version
/// than this is reported, never silently downgraded.
pub const SCHEMA_VERSION: i32 = 4;

struct Migration {
    version: i32,
    sql: &'static str,
}

const MIGRATIONS: &[Migration] = &[
    Migration {
        version: 1,
        sql: include_str!("migrations/001_initial.sql"),
    },
    Migration {
        version: 2,
        sql: include_str!("migrations/002_test_run_provenance.sql"),
    },
    Migration {
        version: 3,
        sql: include_str!("migrations/003_runtime_components.sql"),
    },
    Migration {
        version: 4,
        sql: include_str!("migrations/004_project_trash.sql"),
    },
];

/// Tauri-managed handle. `Failed` keeps the app usable: project commands then
/// report the real reason instead of pretending a write succeeded.
pub enum DatabaseState {
    Ready(Database),
    Failed(String),
}

impl DatabaseState {
    /// Runs `action` against the live database, or reports the real reason it is
    /// missing. Commands share this so none of them can pretend a write landed.
    pub fn with<T>(&self, action: impl FnOnce(&Database) -> Result<T, String>) -> Result<T, String> {
        match self {
            Self::Ready(database) => action(database),
            Self::Failed(reason) => Err(format!("本地数据库不可用：{reason}")),
        }
    }
}

pub struct Database {
    conn: Mutex<Connection>,
}

impl Database {
    pub fn open(path: &Path) -> Result<Self, String> {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).map_err(|error| {
                format!("无法创建数据目录 {}：{error}", parent.display())
            })?;
        }
        let mut conn = Connection::open(path)
            .map_err(|error| format!("无法打开本地数据库 {}：{error}", path.display()))?;
        // WAL keeps a reader (the UI) from blocking the writer (a save) and
        // survives an unclean shutdown better than a rollback journal.
        conn.query_row("PRAGMA journal_mode = WAL", [], |_| Ok(()))
            .map_err(|error| format!("无法启用 WAL：{error}"))?;
        conn.pragma_update(None, "synchronous", "NORMAL")
            .map_err(|error| format!("无法设置同步模式：{error}"))?;
        migrate(&mut conn).map_err(|error| format!("数据库迁移失败：{error}"))?;
        // A database written by a newer build is left untouched: writing an
        // older schema into it would corrupt data the user already has.
        let applied: i32 = conn
            .query_row(
                "SELECT COALESCE(MAX(version), 0) FROM schema_migrations",
                [],
                |row| row.get(0),
            )
            .map_err(|error| format!("无法读取 schema 版本：{error}"))?;
        if applied > SCHEMA_VERSION {
            return Err(format!(
                "数据库 schema 版本 {applied} 高于本程序支持的 {SCHEMA_VERSION}，请升级应用"
            ));
        }
        Ok(Self {
            conn: Mutex::new(conn),
        })
    }

    #[cfg(test)]
    pub fn open_in_memory() -> rusqlite::Result<Self> {
        let mut conn = Connection::open_in_memory()?;
        migrate(&mut conn)?;
        Ok(Self {
            conn: Mutex::new(conn),
        })
    }

    /// A panic while the guard is held leaves SQLite consistent (the open
    /// transaction rolls back), so recovering a poisoned lock is safe.
    pub fn with_connection<T>(
        &self,
        action: impl FnOnce(&mut Connection) -> rusqlite::Result<T>,
    ) -> rusqlite::Result<T> {
        let mut guard = self
            .conn
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        guard.pragma_update(None, "foreign_keys", true)?;
        action(&mut guard)
    }
}

/// Applies every migration this database has not recorded yet, in order.
pub fn migrate(conn: &mut Connection) -> rusqlite::Result<()> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS schema_migrations (
             version    INTEGER PRIMARY KEY,
             applied_at TEXT NOT NULL
         );",
    )?;

    let applied: Vec<i32> = {
        let mut statement = conn.prepare("SELECT version FROM schema_migrations")?;
        let rows = statement.query_map([], |row| row.get(0))?;
        rows.collect::<rusqlite::Result<Vec<i32>>>()?
    };

    for migration in MIGRATIONS {
        if applied.contains(&migration.version) {
            continue;
        }
        let transaction = conn.transaction()?;
        transaction.execute_batch(migration.sql)?;
        transaction.execute(
            "INSERT INTO schema_migrations (version, applied_at)
             VALUES (?1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))",
            [migration.version],
        )?;
        transaction.commit()?;
    }

    Ok(())
}

/// Turns a JSON column back into a typed value, surfacing corrupt data as an
/// error instead of silently substituting an empty list.
pub(crate) fn parse_json<T: serde::de::DeserializeOwned>(
    index: usize,
    raw: String,
) -> rusqlite::Result<T> {
    serde_json::from_str(&raw).map_err(|error| {
        rusqlite::Error::FromSqlConversionFailure(
            index,
            rusqlite::types::Type::Text,
            Box::new(error),
        )
    })
}

pub(crate) fn to_json<T: serde::Serialize>(value: &T) -> rusqlite::Result<String> {
    serde_json::to_string(value)
        .map_err(|error| rusqlite::Error::ToSqlConversionFailure(Box::new(error)))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn applied_versions(conn: &Connection) -> Vec<i32> {
        let mut statement = conn
            .prepare("SELECT version FROM schema_migrations ORDER BY version")
            .expect("prepare");
        statement
            .query_map([], |row| row.get(0))
            .expect("query")
            .collect::<rusqlite::Result<Vec<i32>>>()
            .expect("collect")
    }

    #[test]
    fn schema_version_matches_last_migration() {
        assert_eq!(
            SCHEMA_VERSION,
            MIGRATIONS.last().expect("at least one migration").version
        );
    }

    #[test]
    fn migrate_records_each_version_once() {
        let mut conn = Connection::open_in_memory().expect("open");
        migrate(&mut conn).expect("first migrate");
        migrate(&mut conn).expect("second migrate");
        assert_eq!(
            applied_versions(&conn),
            MIGRATIONS.iter().map(|step| step.version).collect::<Vec<_>>()
        );
    }

    /// The v2 rebuild must carry existing runs over: an upgrade may never drop
    /// the history a user already has.
    #[test]
    fn the_provenance_migration_keeps_existing_runs() {
        let mut conn = Connection::open_in_memory().expect("open");
        let first = &MIGRATIONS[0];
        conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS schema_migrations (
                 version    INTEGER PRIMARY KEY,
                 applied_at TEXT NOT NULL
             );",
        )
        .expect("create migrations table");
        conn.execute_batch(first.sql).expect("apply v1");
        conn.execute(
            "INSERT INTO schema_migrations (version, applied_at) VALUES (?1, '2026-11-28T00:00:00.000Z')",
            [first.version],
        )
        .expect("record v1");
        conn.execute(
            "INSERT INTO test_runs
                 (id, model_id, model_name, variant_id, quantization, backend,
                  device_label, audio_name, started_at, status, data_source)
             VALUES ('run-legacy', 'm', 'Model', 'v', 'q4_k_m', 'cpu', 'CPU', '',
                     '2026-11-28T09:00:00.000Z', 'failed', 'engine')",
            [],
        )
        .expect("insert legacy run");

        migrate(&mut conn).expect("upgrade to v2");

        let (source, status): (String, String) = conn
            .query_row(
                "SELECT data_source, status FROM test_runs WHERE id = 'run-legacy'",
                [],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .expect("legacy run survives the rebuild");
        assert_eq!(source, "engine");
        assert_eq!(status, "failed");

        // And the widened constraint is live.
        conn.execute(
            "INSERT INTO test_runs
                 (id, model_id, model_name, variant_id, quantization, backend,
                  device_label, audio_name, started_at, status, data_source)
             VALUES ('run-inspection', 'm', 'Model', 'v', 'q4_k_m', 'cpu', 'CPU', '',
                     '2026-11-28T10:00:00.000Z', 'failed', 'inspection')",
            [],
        )
        .expect("inspection provenance is accepted after the migration");
    }

    #[test]
    fn deleting_a_project_removes_its_cues() {
        let database = Database::open_in_memory().expect("open");
        database
            .with_connection(|conn| {
                conn.execute_batch(
                    "INSERT INTO projects (id, title, created_at, updated_at)
                         VALUES ('p-1', 'demo', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z');
                     INSERT INTO cues (id, project_id, sort_order, start_ms, end_ms)
                         VALUES ('c-1', 'p-1', 1, 0, 1000);",
                )?;
                conn.execute("DELETE FROM projects WHERE id = 'p-1'", [])?;
                let remaining: i64 =
                    conn.query_row("SELECT COUNT(*) FROM cues", [], |row| row.get(0))?;
                assert_eq!(remaining, 0);
                Ok(())
            })
            .expect("cascade delete");
    }
}
