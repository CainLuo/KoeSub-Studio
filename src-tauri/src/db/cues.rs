//! Cue rows. A cue list is always replaced as a whole for a project: a
//! transcription writes one ordered list, and the editor saves the whole list
//! back. `chinese` and `status` are the bilingual/review columns the editor
//! writes; the remaining legacy columns stay untouched for migration safety.

use rusqlite::{params, Connection, Row};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SubtitleCue {
    pub id: String,
    pub order: i64,
    pub start_ms: i64,
    pub end_ms: i64,
    pub japanese: String,
    /// Human translation. Empty until the bilingual editor fills it in.
    pub chinese: String,
    /// `needs_review` | `confirmed` | `unintelligible` | `rejected`.
    pub status: String,
}

fn from_row(row: &Row<'_>) -> rusqlite::Result<SubtitleCue> {
    Ok(SubtitleCue {
        id: row.get(0)?,
        order: row.get(1)?,
        start_ms: row.get(2)?,
        end_ms: row.get(3)?,
        japanese: row.get(4)?,
        chinese: row.get(5)?,
        status: row.get(6)?,
    })
}

pub fn list(conn: &Connection, project_id: &str) -> rusqlite::Result<Vec<SubtitleCue>> {
    let mut statement = conn.prepare(
        "SELECT id, sort_order, start_ms, end_ms, japanese, chinese, status
           FROM cues
          WHERE project_id = ?1
          ORDER BY sort_order",
    )?;
    let rows = statement.query_map([project_id], from_row)?;
    rows.collect()
}

pub fn replace_all(
    conn: &Connection,
    project_id: &str,
    cues: &[SubtitleCue],
) -> rusqlite::Result<()> {
    conn.execute("DELETE FROM cues WHERE project_id = ?1", [project_id])?;
    let mut statement = conn.prepare(
        "INSERT INTO cues (
             id, project_id, sort_order, start_ms, end_ms, japanese, chinese, status
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
    )?;
    for cue in cues {
        statement.execute(params![
            cue.id,
            project_id,
            cue.order,
            cue.start_ms,
            cue.end_ms,
            cue.japanese,
            cue.chinese,
            cue.status,
        ])?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn project_row(conn: &Connection) {
        conn.execute(
            "INSERT INTO projects (id, title, created_at, updated_at)
             VALUES ('p-1', 'demo', '2026-01-01T00:00:00.000Z', '2026-01-01T00:00:00.000Z')",
            [],
        )
        .expect("insert project");
    }

    fn cue(id: &str, order: i64) -> SubtitleCue {
        SubtitleCue {
            id: id.into(),
            order,
            start_ms: order * 1_000,
            end_ms: order * 1_000 + 900,
            japanese: "そんなこと言わないでよ。".into(),
            chinese: String::new(),
            status: "needs_review".into(),
        }
    }

    #[test]
    fn replace_all_roundtrips_the_timeline() {
        let database = super::super::Database::open_in_memory().expect("open");
        database
            .with_connection(|conn| {
                project_row(conn);
                let mut translated = cue("c-2", 2);
                translated.chinese = "别说这种话。".into();
                translated.status = "confirmed".into();
                replace_all(conn, "p-1", &[cue("c-1", 1), translated.clone()])?;
                assert_eq!(list(conn, "p-1")?, vec![cue("c-1", 1), translated]);
                Ok(())
            })
            .expect("roundtrip");
    }

    #[test]
    fn replace_all_removes_cues_from_a_previous_run() {
        let database = super::super::Database::open_in_memory().expect("open");
        database
            .with_connection(|conn| {
                project_row(conn);
                replace_all(conn, "p-1", &[cue("c-1", 1), cue("c-2", 2)])?;
                replace_all(conn, "p-1", &[cue("c-2", 1)])?;
                let stored = list(conn, "p-1")?;
                assert_eq!(stored.len(), 1);
                assert_eq!(stored[0].id, "c-2");
                assert_eq!(stored[0].order, 1);
                Ok(())
            })
            .expect("replace");
    }
}
