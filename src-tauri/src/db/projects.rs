//! Project rows. The Rust struct mirrors `Project` in `src/domain/types.ts`;
//! nullable-free fields stay required so a partial row cannot be invented.

use rusqlite::{params, Connection, Row};
use serde::{Deserialize, Serialize};

use super::{parse_json, to_json};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioTrackInfo {
    pub index: i64,
    pub language: String,
    pub codec: String,
    pub channels: String,
    pub sample_rate: i64,
    pub offset_ms: i64,
    pub duration_ms: i64,
    #[serde(default)]
    pub selected: Option<bool>,
}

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
    pub review_count: i64,
    pub updated_at: String,
    pub created_at: String,
    pub audio_tracks: Vec<AudioTrackInfo>,
    pub thumbnail_hue: i64,
    pub asr_models: Vec<String>,
}

const SELECT_COLUMNS: &str = "id, title, original_title, video_path, duration_ms, status, stage,
     progress, cue_count, review_count, updated_at, created_at, audio_tracks_json,
     thumbnail_hue, asr_models_json";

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
        review_count: row.get(9)?,
        updated_at: row.get(10)?,
        created_at: row.get(11)?,
        audio_tracks: parse_json(12, row.get(12)?)?,
        thumbnail_hue: row.get(13)?,
        asr_models: parse_json(14, row.get(14)?)?,
    })
}

/// Most recently updated first, matching the Projects page default sort.
pub fn list(conn: &Connection) -> rusqlite::Result<Vec<Project>> {
    let sql = format!(
        "SELECT {SELECT_COLUMNS} FROM projects ORDER BY datetime(updated_at) DESC, rowid DESC"
    );
    let mut statement = conn.prepare(&sql)?;
    let rows = statement.query_map([], from_row)?;
    rows.collect()
}

pub fn insert(conn: &Connection, project: &Project) -> rusqlite::Result<()> {
    conn.execute(
        "INSERT INTO projects (
             id, title, original_title, video_path, duration_ms, status, stage, progress,
             cue_count, review_count, thumbnail_hue, audio_tracks_json, asr_models_json,
             created_at, updated_at
         ) VALUES (
             ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15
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
            project.review_count,
            project.thumbnail_hue,
            to_json(&project.audio_tracks)?,
            to_json(&project.asr_models)?,
            project.created_at,
            project.updated_at,
        ],
    )?;
    Ok(())
}

/// Cue totals are derived from the cue table, never guessed by the caller.
pub fn update_cue_counts(
    conn: &Connection,
    project_id: &str,
    cue_count: i64,
    review_count: i64,
) -> rusqlite::Result<()> {
    conn.execute(
        "UPDATE projects
            SET cue_count = ?2,
                review_count = ?3,
                updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
          WHERE id = ?1",
        params![project_id, cue_count, review_count],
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
            status: "in_progress".into(),
            stage: "import".into(),
            progress: 0.0,
            cue_count: 0,
            review_count: 0,
            updated_at: "2026-11-27T10:00:00.000Z".into(),
            created_at: "2026-11-27T10:00:00.000Z".into(),
            audio_tracks: vec![AudioTrackInfo {
                index: 1,
                language: "ja".into(),
                codec: "aac".into(),
                channels: "2".into(),
                sample_rate: 48_000,
                offset_ms: 0,
                duration_ms: 1_440_000,
                selected: Some(true),
            }],
            thumbnail_hue: 210,
            asr_models: vec!["whisper-large-v3".into()],
        }
    }

    #[test]
    fn insert_then_list_roundtrips_every_field() {
        let database = super::super::Database::open_in_memory().expect("open");
        let project = sample_project();
        database
            .with_connection(|conn| {
                insert(conn, &project)?;
                let stored = list(conn)?;
                assert_eq!(stored, vec![project.clone()]);
                Ok(())
            })
            .expect("roundtrip");
    }

    #[test]
    fn cue_counts_are_written_with_a_fresh_timestamp() {
        let database = super::super::Database::open_in_memory().expect("open");
        database
            .with_connection(|conn| {
                insert(conn, &sample_project())?;
                update_cue_counts(conn, "project-1", 12, 3)?;
                let stored = &list(conn)?[0];
                assert_eq!(stored.cue_count, 12);
                assert_eq!(stored.review_count, 3);
                assert_ne!(stored.updated_at, "2026-11-27T10:00:00.000Z");
                Ok(())
            })
            .expect("update counts");
    }
}
