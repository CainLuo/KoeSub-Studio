//! Project rows. The Rust struct mirrors `Project` in `src/domain/types.ts`.
//!
//! Review-era columns (`review_count`, `audio_tracks_json`) remain in the
//! original schema for migration compatibility but are not part of this build's
//! contract.

use rusqlite::{params, Connection, Row};
use serde::{Deserialize, Serialize};

use super::{parse_json, to_json};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Project {
    pub id: String,
    pub title: String,
    pub original_title: String,
    pub video_path: String,
    pub duration_ms: i64,
    pub status: String,
    pub stage: String,
    pub progress: f64,
    pub cue_count: i64,
    pub updated_at: String,
    pub created_at: String,
    pub thumbnail_hue: i64,
    pub asr_models: Vec<String>,
}

const SELECT_COLUMNS: &str = "id, title, original_title, video_path, duration_ms, status, stage,
     progress, cue_count, updated_at, created_at, thumbnail_hue, asr_models_json";

fn from_row(row: &Row<'_>) -> rusqlite::Result<Project> {
    Ok(Project {
        id: row.get(0)?,
        title: row.get(1)?,
        original_title: row.get(2)?,
        video_path: row.get(3)?,
        duration_ms: row.get(4)?,
        status: row.get(5)?,
        stage: row.get(6)?,
        progress: row.get(7)?,
        cue_count: row.get(8)?,
        updated_at: row.get(9)?,
        created_at: row.get(10)?,
        thumbnail_hue: row.get(11)?,
        asr_models: parse_json(12, row.get(12)?)?,
    })
}

/// Most recently updated first. A project in the trash is not listed: it is
/// still a row, just hidden until it is restored.
pub fn list(conn: &Connection) -> rusqlite::Result<Vec<Project>> {
    let sql = format!(
        "SELECT {SELECT_COLUMNS} FROM projects
          WHERE deleted_at IS NULL
          ORDER BY datetime(updated_at) DESC, rowid DESC"
    );
    let mut statement = conn.prepare(&sql)?;
    let rows = statement.query_map([], from_row)?;
    rows.collect()
}

/// Projects in the trash, most recently deleted first.
pub fn list_deleted(conn: &Connection) -> rusqlite::Result<Vec<Project>> {
    let sql = format!(
        "SELECT {SELECT_COLUMNS} FROM projects
          WHERE deleted_at IS NOT NULL
          ORDER BY datetime(deleted_at) DESC, rowid DESC"
    );
    let mut statement = conn.prepare(&sql)?;
    let rows = statement.query_map([], from_row)?;
    rows.collect()
}

pub fn find(conn: &Connection, project_id: &str) -> rusqlite::Result<Option<Project>> {
    let sql = format!("SELECT {SELECT_COLUMNS} FROM projects WHERE id = ?1");
    let mut statement = conn.prepare(&sql)?;
    let mut rows = statement.query([project_id])?;
    match rows.next()? {
        Some(row) => Ok(Some(from_row(row)?)),
        None => Ok(None),
    }
}

pub fn insert(conn: &Connection, project: &Project) -> rusqlite::Result<()> {
    conn.execute(
        "INSERT INTO projects (
             id, title, original_title, video_path, duration_ms, status, stage, progress,
             cue_count, thumbnail_hue, asr_models_json, created_at, updated_at
         ) VALUES (
             ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13
         )",
        params![
            project.id,
            project.title,
            project.original_title,
            project.video_path,
            project.duration_ms,
            project.status,
            project.stage,
            project.progress,
            project.cue_count,
            project.thumbnail_hue,
            to_json(&project.asr_models)?,
            project.created_at,
            project.updated_at,
        ],
    )?;
    Ok(())
}

/// Moves a project to the trash. Nothing is deleted: the row, its cues, the
/// translations and the reviewed status all stay, which is what makes a restore
/// return the project exactly as it was. A row already in the trash is not
/// re-stamped, so the operation reports `false` instead of pretending.
pub fn soft_delete(conn: &Connection, project_id: &str) -> rusqlite::Result<bool> {
    let marked = conn.execute(
        "UPDATE projects
            SET deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
          WHERE id = ?1 AND deleted_at IS NULL",
        params![project_id],
    )?;
    Ok(marked > 0)
}

/// Takes a project out of the trash. Only a trashed row can be restored, so a
/// second attempt reports `false` rather than looking successful.
pub fn restore(conn: &Connection, project_id: &str) -> rusqlite::Result<bool> {
    let restored = conn.execute(
        "UPDATE projects
            SET deleted_at = NULL,
                updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
          WHERE id = ?1 AND deleted_at IS NOT NULL",
        params![project_id],
    )?;
    Ok(restored > 0)
}

/// Renames a project. The original title, the video path and every cue stay.
pub fn rename(conn: &Connection, project_id: &str, title: &str) -> rusqlite::Result<bool> {
    let updated = conn.execute(
        "UPDATE projects
            SET title = ?2,
                updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
          WHERE id = ?1",
        params![project_id, title],
    )?;
    Ok(updated > 0)
}

/// Cue totals are derived from the cue table, never guessed by the caller.
pub fn update_cue_counts(
    conn: &Connection,
    project_id: &str,
    cue_count: i64,
) -> rusqlite::Result<()> {
    conn.execute(
        "UPDATE projects
            SET cue_count = ?2,
                updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
          WHERE id = ?1",
        params![project_id, cue_count],
    )?;
    Ok(())
}

/// Marks a project as actively transcribing and stores the real media duration.
pub fn mark_running(
    conn: &Connection,
    project_id: &str,
    duration_ms: i64,
) -> rusqlite::Result<()> {
    conn.execute(
        "UPDATE projects
            SET status = 'running',
                stage = 'extract',
                progress = 0,
                duration_ms = ?2,
                updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
          WHERE id = ?1",
        params![project_id, duration_ms],
    )?;
    Ok(())
}

/// A cancelled run returns to idle; a real failure is recorded as failed.
pub fn mark_failed(
    conn: &Connection,
    project_id: &str,
    cancelled: bool,
) -> rusqlite::Result<()> {
    let (status, stage) = if cancelled {
        ("idle", "import")
    } else {
        ("failed", "transcribe")
    };
    conn.execute(
        "UPDATE projects
            SET status = ?2,
                stage = ?3,
                progress = 0,
                updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
          WHERE id = ?1",
        params![project_id, status, stage],
    )?;
    Ok(())
}

/// Marks a project finished after its cue list was written by hand (a subtitle
/// file import). No ASR model is recorded: nothing was recognized here.
pub fn mark_ready(
    conn: &Connection,
    project_id: &str,
    cue_count: i64,
) -> rusqlite::Result<()> {
    conn.execute(
        "UPDATE projects
            SET status = 'ready',
                stage = 'done',
                progress = 1,
                cue_count = ?2,
                updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
          WHERE id = ?1",
        params![project_id, cue_count],
    )?;
    Ok(())
}

/// The cues and the project's finished state are written by one transaction.
pub fn finish_transcription(
    conn: &Connection,
    project_id: &str,
    cue_count: i64,
    model_name: &str,
) -> rusqlite::Result<()> {
    conn.execute(
        "UPDATE projects
            SET status = 'ready',
                stage = 'done',
                progress = 1,
                cue_count = ?2,
                asr_models_json = ?3,
                updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
          WHERE id = ?1",
        params![project_id, cue_count, to_json(&vec![model_name.to_string()])?],
    )?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_project() -> Project {
        Project {
            id: "project-1".into(),
            title: "夜明けのオフィス".into(),
            original_title: "夜明けのオフィス 第4話".into(),
            video_path: "/media/episode.mkv".into(),
            duration_ms: 1_440_000,
            status: "idle".into(),
            stage: "import".into(),
            progress: 0.0,
            cue_count: 0,
            updated_at: "2026-11-27T10:00:00.000Z".into(),
            created_at: "2026-11-27T10:00:00.000Z".into(),
            thumbnail_hue: 210,
            asr_models: vec![],
        }
    }

    #[test]
    fn insert_then_list_roundtrips_every_field() {
        let database = super::super::Database::open_in_memory().expect("open");
        let project = sample_project();
        database
            .with_connection(|conn| {
                insert(conn, &project)?;
                assert_eq!(list(conn)?, vec![project.clone()]);
                assert_eq!(find(conn, "project-1")?, Some(project));
                assert_eq!(find(conn, "missing")?, None);
                Ok(())
            })
            .expect("roundtrip");
    }

    #[test]
    fn a_run_marks_running_then_ready_with_its_model() {
        let database = super::super::Database::open_in_memory().expect("open");
        database
            .with_connection(|conn| {
                insert(conn, &sample_project())?;
                mark_running(conn, "project-1", 1_500_000)?;
                let running = find(conn, "project-1")?.expect("row");
                assert_eq!(running.status, "running");
                assert_eq!(running.duration_ms, 1_500_000);

                finish_transcription(conn, "project-1", 12, "whisper-turbo")?;
                let done = find(conn, "project-1")?.expect("row");
                assert_eq!(done.status, "ready");
                assert_eq!(done.cue_count, 12);
                assert_eq!(done.asr_models, vec!["whisper-turbo".to_string()]);
                assert_ne!(done.updated_at, "2026-11-27T10:00:00.000Z");
                Ok(())
            })
            .expect("state changes");
    }

    fn insert_with_one_cue(conn: &Connection) -> rusqlite::Result<()> {
        insert(conn, &sample_project())?;
        super::super::cues::replace_all(
            conn,
            "project-1",
            &[super::super::cues::SubtitleCue {
                id: "c-1".into(),
                order: 1,
                start_ms: 0,
                end_ms: 1000,
                japanese: "はい".into(),
                chinese: "是".into(),
                status: "confirmed".into(),
            }],
        )
    }

    #[test]
    fn a_deleted_project_leaves_the_list_but_keeps_its_cues() {
        let database = super::super::Database::open_in_memory().expect("open");
        database
            .with_connection(|conn| {
                insert_with_one_cue(conn)?;

                assert!(soft_delete(conn, "project-1")?);
                assert!(list(conn)?.is_empty(), "the active list must not show it");
                assert_eq!(list_deleted(conn)?.len(), 1);
                // The reviewed subtitle survives: that is the whole point of the
                // trash, and a restore has to bring it back unchanged.
                assert_eq!(super::super::cues::list(conn, "project-1")?.len(), 1);

                // Deleting a row that is already gone reports it instead of
                // pretending something was removed.
                assert!(!soft_delete(conn, "project-1")?);
                Ok(())
            })
            .expect("soft delete");
    }

    #[test]
    fn a_restore_brings_the_project_and_its_reviewed_cues_back() {
        let database = super::super::Database::open_in_memory().expect("open");
        database
            .with_connection(|conn| {
                insert_with_one_cue(conn)?;
                soft_delete(conn, "project-1")?;

                assert!(restore(conn, "project-1")?);
                let listed = list(conn)?;
                assert_eq!(listed.len(), 1);
                assert_eq!(listed[0].title, "夜明けのオフィス");
                assert!(list_deleted(conn)?.is_empty());
                let cues = super::super::cues::list(conn, "project-1")?;
                assert_eq!(cues.len(), 1);
                assert_eq!(cues[0].chinese, "是");
                assert_eq!(cues[0].status, "confirmed");

                // A project that is not in the trash cannot be restored twice.
                assert!(!restore(conn, "project-1")?);
                Ok(())
            })
            .expect("restore");
    }

    #[test]
    fn a_rename_keeps_the_original_title_and_path() {
        let database = super::super::Database::open_in_memory().expect("open");
        database
            .with_connection(|conn| {
                insert(conn, &sample_project())?;
                assert!(rename(conn, "project-1", "新的名字")?);
                let stored = find(conn, "project-1")?.expect("row");
                assert_eq!(stored.title, "新的名字");
                assert_eq!(stored.original_title, "夜明けのオフィス 第4話");
                assert_eq!(stored.video_path, "/media/episode.mkv");
                assert!(!rename(conn, "missing", "名字")?);
                Ok(())
            })
            .expect("rename");
    }

    #[test]
    fn an_import_marks_the_project_ready_without_claiming_a_model() {
        let database = super::super::Database::open_in_memory().expect("open");
        database
            .with_connection(|conn| {
                insert(conn, &sample_project())?;
                mark_ready(conn, "project-1", 7)?;
                let ready = find(conn, "project-1")?.expect("row");
                assert_eq!(ready.status, "ready");
                assert_eq!(ready.stage, "done");
                assert_eq!(ready.cue_count, 7);
                // Nothing was recognized, so no model may be attributed.
                assert!(ready.asr_models.is_empty());
                Ok(())
            })
            .expect("mark ready");
    }

    #[test]
    fn a_cancel_does_not_look_like_a_failure() {
        let database = super::super::Database::open_in_memory().expect("open");
        database
            .with_connection(|conn| {
                insert(conn, &sample_project())?;
                mark_running(conn, "project-1", 0)?;
                mark_failed(conn, "project-1", true)?;
                assert_eq!(find(conn, "project-1")?.expect("row").status, "idle");
                mark_failed(conn, "project-1", false)?;
                assert_eq!(find(conn, "project-1")?.expect("row").status, "failed");
                Ok(())
            })
            .expect("state changes");
    }
}
