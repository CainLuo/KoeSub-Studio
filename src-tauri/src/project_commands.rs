//! Tauri bridge for project persistence. Every command reports the real error:
//! nothing is cached or replayed when the database is unavailable.

use tauri::State;

use crate::db::{cues, projects, Database, DatabaseState};

fn with_database<T>(
    state: &State<'_, DatabaseState>,
    action: impl FnOnce(&Database) -> Result<T, String>,
) -> Result<T, String> {
    match state.inner() {
        DatabaseState::Ready(database) => action(database),
        DatabaseState::Failed(reason) => Err(format!("本地数据库不可用：{reason}")),
    }
}

fn read_error(error: rusqlite::Error) -> String {
    format!("读取项目数据失败：{error}")
}

fn write_error(error: rusqlite::Error) -> String {
    format!("写入项目数据失败：{error}")
}

#[tauri::command]
pub fn list_projects(state: State<'_, DatabaseState>) -> Result<Vec<projects::Project>, String> {
    with_database(&state, |database| {
        let stored = database
            .with_connection(|conn| projects::list(conn))
            .map_err(read_error)?;
        tracing::info!(count = stored.len(), "loaded projects from sqlite");
        Ok(stored)
    })
}

#[tauri::command]
pub fn create_project(
    project: projects::Project,
    state: State<'_, DatabaseState>,
) -> Result<(), String> {
    with_database(&state, |database| {
        database
            .with_connection(|conn| projects::insert(conn, &project))
            .map_err(write_error)?;
        tracing::info!(project_id = %project.id, "project stored");
        Ok(())
    })
}

#[tauri::command]
pub fn load_project_cues(
    project_id: String,
    state: State<'_, DatabaseState>,
) -> Result<Vec<cues::SubtitleCue>, String> {
    with_database(&state, |database| {
        let stored = database
            .with_connection(|conn| cues::list(conn, &project_id))
            .map_err(read_error)?;
        tracing::info!(%project_id, cues = stored.len(), "loaded cues from sqlite");
        Ok(stored)
    })
}

/// Replaces the project's cue list and refreshes its derived counts in one
/// transaction, so the list and its totals can never disagree.
#[tauri::command]
pub fn save_project_cues(
    project_id: String,
    cues: Vec<cues::SubtitleCue>,
    state: State<'_, DatabaseState>,
) -> Result<(), String> {
    with_database(&state, |database| {
        database
            .with_connection(|conn| {
                let transaction = conn.transaction()?;
                cues::replace_all(&transaction, &project_id, &cues)?;
                let review_count = cues
                    .iter()
                    .filter(|cue| cue.status == "needs_review")
                    .count() as i64;
                projects::update_cue_counts(
                    &transaction,
                    &project_id,
                    cues.len() as i64,
                    review_count,
                )?;
                transaction.commit()
            })
            .map_err(write_error)?;
        tracing::info!(
            project_id = %project_id,
            cues = cues.len(),
            "cues stored"
        );
        Ok(())
    })
}
