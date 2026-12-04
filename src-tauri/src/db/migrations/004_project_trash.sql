-- v4 — deleting a project keeps its row and every cue. Only `deleted_at` is
-- set; restoring clears it, so a project removed by mistake still has the
-- subtitles and translations the user already reviewed. The video file was
-- never touched by any version of this schema.

ALTER TABLE projects ADD COLUMN deleted_at TEXT;

CREATE INDEX idx_projects_deleted ON projects (deleted_at);
