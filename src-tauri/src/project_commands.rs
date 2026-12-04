//! Tauri bridge for project persistence. Every command reports the real error:
//! nothing is cached or replayed when the database is unavailable.

use tauri::State;

use crate::db::{cues, projects, DatabaseState};

fn read_error(error: rusqlite::Error) -> String {
    format!("读取项目数据失败：{error}")
}

fn write_error(error: rusqlite::Error) -> String {
    format!("写入项目数据失败：{error}")
}

#[tauri::command]
pub fn list_projects(state: State<'_, DatabaseState>) -> Result<Vec<projects::Project>, String> {
    state.inner().with(|database| {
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
    state.inner().with(|database| {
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
    state.inner().with(|database| {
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
    state.inner().with(|database| {
        database
            .with_connection(|conn| {
                let transaction = conn.transaction()?;
                cues::replace_all(&transaction, &project_id, &cues)?;
                projects::update_cue_counts(&transaction, &project_id, cues.len() as i64)?;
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

/// Projects in the trash, most recently deleted first.
#[tauri::command]
pub fn list_deleted_projects(
    state: State<'_, DatabaseState>,
) -> Result<Vec<projects::Project>, String> {
    state.inner().with(|database| {
        let stored = database
            .with_connection(|conn| projects::list_deleted(conn))
            .map_err(read_error)?;
        tracing::info!(count = stored.len(), "loaded trashed projects from sqlite");
        Ok(stored)
    })
}

/// Moves a project to the trash. The video file on disk is not touched, and the
/// cues, translations and review status stay in the database so a restore brings
/// the project back exactly as it was.
#[tauri::command]
pub fn delete_project(
    project_id: String,
    state: State<'_, DatabaseState>,
) -> Result<(), String> {
    let removed = state
        .inner()
        .with(|database| {
            database
                .with_connection(|conn| projects::soft_delete(conn, &project_id))
                .map_err(write_error)
        })?;
    if !removed {
        return Err(format!("项目 {project_id} 不存在或已在回收站，没有删除。"));
    }
    tracing::info!(%project_id, "project moved to trash");
    Ok(())
}

/// Takes a project out of the trash. Only a trashed row can be restored.
#[tauri::command]
pub fn restore_project(
    project_id: String,
    state: State<'_, DatabaseState>,
) -> Result<(), String> {
    let restored = state
        .inner()
        .with(|database| {
            database
                .with_connection(|conn| projects::restore(conn, &project_id))
                .map_err(write_error)
        })?;
    if !restored {
        return Err(format!("项目 {project_id} 不在回收站，没有恢复。"));
    }
    tracing::info!(%project_id, "project restored from trash");
    Ok(())
}

/// Renames a project. An empty or over-long name is refused before writing.
#[tauri::command]
pub fn rename_project(
    project_id: String,
    title: String,
    state: State<'_, DatabaseState>,
) -> Result<(), String> {
    let trimmed = title.trim();
    if trimmed.is_empty() {
        return Err("项目名称不能为空。".to_string());
    }
    if trimmed.chars().count() > 120 {
        return Err("项目名称最多 120 个字符。".to_string());
    }
    let updated = state
        .inner()
        .with(|database| {
            database
                .with_connection(|conn| projects::rename(conn, &project_id, trimmed))
                .map_err(write_error)
        })?;
    if !updated {
        return Err(format!("项目 {project_id} 不存在，没有重命名。"));
    }
    tracing::info!(%project_id, title = trimmed, "project renamed");
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::cues;
    use tauri::Manager;

    fn project() -> projects::Project {
        projects::Project {
            id: "project-1".into(),
            title: "夜明けのオフィス 第4話".into(),
            original_title: "夜明けのオフィス 第4話".into(),
            video_path: "/tmp/ep04.mkv".into(),
            duration_ms: 1_440_000,
            status: "idle".into(),
            stage: "import".into(),
            progress: 0.0,
            cue_count: 0,
            updated_at: "2026-12-03T00:00:00.000Z".into(),
            created_at: "2026-12-03T00:00:00.000Z".into(),
            thumbnail_hue: 12,
            asr_models: vec![],
        }
    }

    fn cue(id: &str, order: i64, japanese: &str) -> cues::SubtitleCue {
        cues::SubtitleCue {
            id: id.into(),
            order,
            start_ms: order * 2_000,
            end_ms: order * 2_000 + 1_800,
            japanese: japanese.into(),
            chinese: String::new(),
            status: "needs_review".into(),
        }
    }

    #[test]
    fn a_created_project_is_listed_with_its_real_fields() {
        let app = crate::mock_app!();
        create_project(project(), app.state::<DatabaseState>()).expect("create");

        let listed = list_projects(app.state::<DatabaseState>()).expect("list");
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0].title, "夜明けのオフィス 第4話");
        assert_eq!(listed[0].video_path, "/tmp/ep04.mkv");
        assert_eq!(listed[0].duration_ms, 1_440_000);
        assert_eq!(listed[0].cue_count, 0);
    }

    #[test]
    fn saving_cues_writes_them_and_refreshes_the_count() {
        let app = crate::mock_app!();
        create_project(project(), app.state::<DatabaseState>()).expect("create");

        save_project_cues(
            "project-1".into(),
            vec![cue("c-1", 1, "こんにちは。"), cue("c-2", 2, "元気ですか？")],
            app.state::<DatabaseState>(),
        )
        .expect("save");

        let stored = load_project_cues("project-1".into(), app.state::<DatabaseState>())
            .expect("load");
        assert_eq!(stored.len(), 2);
        assert_eq!(stored[1].japanese, "元気ですか？");

        // The list and its derived totals must never disagree.
        let listed = list_projects(app.state::<DatabaseState>()).expect("list");
        assert_eq!(listed[0].cue_count, 2);
    }

    #[test]
    fn saving_a_shorter_list_removes_the_dropped_cues() {
        let app = crate::mock_app!();
        create_project(project(), app.state::<DatabaseState>()).expect("create");
        save_project_cues(
            "project-1".into(),
            vec![cue("c-1", 1, "はい"), cue("c-2", 2, "いいえ")],
            app.state::<DatabaseState>(),
        )
        .expect("first save");

        save_project_cues(
            "project-1".into(),
            vec![cue("c-2", 1, "いいえ")],
            app.state::<DatabaseState>(),
        )
        .expect("second save");

        let stored = load_project_cues("project-1".into(), app.state::<DatabaseState>())
            .expect("load");
        assert_eq!(stored.len(), 1);
        assert_eq!(stored[0].id, "c-2");
        let listed = list_projects(app.state::<DatabaseState>()).expect("list");
        assert_eq!(listed[0].cue_count, 1);
    }

    #[test]
    fn deleting_a_project_moves_it_to_the_trash_with_its_cues() {
        let app = crate::mock_app!();
        create_project(project(), app.state::<DatabaseState>()).expect("create");
        save_project_cues(
            "project-1".into(),
            vec![cue("c-1", 1, "はい")],
            app.state::<DatabaseState>(),
        )
        .expect("save");

        delete_project("project-1".into(), app.state::<DatabaseState>()).expect("delete");
        assert!(list_projects(app.state::<DatabaseState>())
            .expect("list")
            .is_empty());
        let trashed = list_deleted_projects(app.state::<DatabaseState>()).expect("trash");
        assert_eq!(trashed.len(), 1);
        // The cues are still there; only the visible list changed.
        assert_eq!(
            load_project_cues("project-1".into(), app.state::<DatabaseState>())
                .expect("cues")
                .len(),
            1
        );

        // The second delete must not report success for a row that is gone.
        let error = delete_project("project-1".into(), app.state::<DatabaseState>())
            .expect_err("missing project");
        assert!(error.contains("不存在"), "{error}");
    }

    #[test]
    fn a_restore_returns_the_project_with_its_cues() {
        let app = crate::mock_app!();
        create_project(project(), app.state::<DatabaseState>()).expect("create");
        save_project_cues(
            "project-1".into(),
            vec![cue("c-1", 1, "はい")],
            app.state::<DatabaseState>(),
        )
        .expect("save");
        delete_project("project-1".into(), app.state::<DatabaseState>()).expect("delete");

        restore_project("project-1".into(), app.state::<DatabaseState>()).expect("restore");

        let listed = list_projects(app.state::<DatabaseState>()).expect("list");
        assert_eq!(listed.len(), 1);
        assert_eq!(listed[0].cue_count, 1);
        assert!(list_deleted_projects(app.state::<DatabaseState>())
            .expect("trash")
            .is_empty());
        assert_eq!(
            load_project_cues("project-1".into(), app.state::<DatabaseState>())
                .expect("cues")
                .len(),
            1
        );

        // Restoring twice cannot report success for a project already back.
        let error = restore_project("project-1".into(), app.state::<DatabaseState>())
            .expect_err("already restored");
        assert!(error.contains("不在回收站"), "{error}");
    }

    #[test]
    fn renaming_a_project_keeps_its_cues_and_original_title() {
        let app = crate::mock_app!();
        create_project(project(), app.state::<DatabaseState>()).expect("create");
        save_project_cues(
            "project-1".into(),
            vec![cue("c-1", 1, "はい")],
            app.state::<DatabaseState>(),
        )
        .expect("save");

        rename_project(
            "project-1".into(),
            "  第4話（修订）  ".into(),
            app.state::<DatabaseState>(),
        )
        .expect("rename");

        let listed = list_projects(app.state::<DatabaseState>()).expect("list");
        assert_eq!(listed[0].title, "第4話（修订）");
        assert_eq!(listed[0].original_title, "夜明けのオフィス 第4話");
        assert_eq!(listed[0].cue_count, 1);
    }

    #[test]
    fn an_empty_name_is_refused_before_the_database_is_touched() {
        let app = crate::mock_app!();
        create_project(project(), app.state::<DatabaseState>()).expect("create");

        let error = rename_project(
            "project-1".into(),
            "   ".into(),
            app.state::<DatabaseState>(),
        )
        .expect_err("empty name");
        assert!(error.contains("不能为空"), "{error}");
        assert_eq!(
            list_projects(app.state::<DatabaseState>()).expect("list")[0].title,
            "夜明けのオフィス 第4話"
        );
    }

    #[test]
    fn a_project_without_recognition_yet_reports_an_empty_list_not_an_error() {
        let app = crate::mock_app!();
        create_project(project(), app.state::<DatabaseState>()).expect("create");

        let stored = load_project_cues("project-1".into(), app.state::<DatabaseState>())
            .expect("load");
        assert!(stored.is_empty());
    }
}
