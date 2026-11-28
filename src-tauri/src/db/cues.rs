//! Cue rows. A cue list is always replaced as a whole for a project: edits,
//! splits, merges and undo all rewrite the ordered set, and a 15–500 row list
//! is far below the size where a diff would help.

use rusqlite::{params, Connection, Row};
use serde::{Deserialize, Serialize};

use super::{parse_json, to_json};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AsrCandidate {
    pub model_id: String,
    pub model_name: String,
    pub text: String,
    /// `None` means the engine did not report a confidence; never filled in.
    pub confidence: Option<f64>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SubtitleCue {
    pub id: String,
    pub order: i64,
    pub start_ms: i64,
    pub end_ms: i64,
    pub japanese: String,
    pub chinese: String,
    pub status: String,
    #[serde(default)]
    pub issues: Vec<String>,
    #[serde(default)]
    pub asr_candidates: Vec<AsrCandidate>,
    #[serde(default)]
    pub speaker: Option<String>,
    #[serde(default)]
    pub note: Option<String>,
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
        issues: parse_json(7, row.get(7)?)?,
        asr_candidates: parse_json(8, row.get(8)?)?,
        speaker: row.get(9)?,
        note: row.get(10)?,
    })
}

pub fn list(conn: &Connection, project_id: &str) -> rusqlite::Result<Vec<SubtitleCue>> {
    let mut statement = conn.prepare(
        "SELECT id, sort_order, start_ms, end_ms, japanese, chinese, status, issues_json,
                asr_candidates_json, speaker, note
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
             id, project_id, sort_order, start_ms, end_ms, japanese, chinese, status,
             issues_json, asr_candidates_json, speaker, note
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)",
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
            to_json(&cue.issues)?,
            to_json(&cue.asr_candidates)?,
            cue.speaker,
            cue.note,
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
            chinese: "别这么说嘛。".into(),
            status: "needs_review".into(),
            issues: vec!["timing".into()],
            asr_candidates: vec![AsrCandidate {
                model_id: "whisper-large-v3".into(),
                model_name: "Whisper large-v3".into(),
                text: "そんなこと言わないでよ".into(),
                confidence: None,
            }],
            speaker: None,
            note: None,
        }
    }

    #[test]
    fn replace_all_roundtrips_order_and_json_fields() {
        let database = super::super::Database::open_in_memory().expect("open");
        database
            .with_connection(|conn| {
                project_row(conn);
                replace_all(conn, "p-1", &[cue("c-1", 1), cue("c-2", 2)])?;
                assert_eq!(list(conn, "p-1")?, vec![cue("c-1", 1), cue("c-2", 2)]);
                Ok(())
            })
            .expect("roundtrip");
    }

    #[test]
    fn replace_all_removes_cues_the_editor_deleted() {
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
