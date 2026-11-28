-- v1 — Phase 2 baseline.
--
-- One table per persisted concept. Columns that hold structured lists (audio
-- tracks, ASR candidates, metrics, logs) are stored as JSON text: they are
-- always read and written as a whole, so normalising them would add joins
-- without any query benefit.

CREATE TABLE projects (
    id              TEXT PRIMARY KEY,
    title           TEXT NOT NULL,
    original_title  TEXT NOT NULL DEFAULT '',
    -- Absolute reference to the user's file. The project never copies the video.
    video_path      TEXT NOT NULL DEFAULT '',
    duration_ms     INTEGER NOT NULL DEFAULT 0,
    status          TEXT NOT NULL DEFAULT 'in_progress',
    stage           TEXT NOT NULL DEFAULT 'import',
    progress        REAL NOT NULL DEFAULT 0,
    cue_count       INTEGER NOT NULL DEFAULT 0,
    review_count    INTEGER NOT NULL DEFAULT 0,
    thumbnail_hue   INTEGER NOT NULL DEFAULT 0,
    audio_tracks_json TEXT NOT NULL DEFAULT '[]',
    asr_models_json   TEXT NOT NULL DEFAULT '[]',
    created_at      TEXT NOT NULL,
    updated_at      TEXT NOT NULL
);

CREATE TABLE cues (
    id                  TEXT PRIMARY KEY,
    project_id          TEXT NOT NULL REFERENCES projects (id) ON DELETE CASCADE,
    sort_order          INTEGER NOT NULL,
    start_ms            INTEGER NOT NULL,
    end_ms              INTEGER NOT NULL,
    japanese            TEXT NOT NULL DEFAULT '',
    chinese             TEXT NOT NULL DEFAULT '',
    status              TEXT NOT NULL DEFAULT 'needs_review',
    speaker             TEXT,
    note                TEXT,
    issues_json         TEXT NOT NULL DEFAULT '[]',
    asr_candidates_json TEXT NOT NULL DEFAULT '[]',
    UNIQUE (project_id, sort_order)
);

CREATE INDEX idx_cues_project_order ON cues (project_id, sort_order);

CREATE TABLE settings (
    key        TEXT PRIMARY KEY,
    value_json TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE test_runs (
    id             TEXT PRIMARY KEY,
    model_id       TEXT NOT NULL,
    model_name     TEXT NOT NULL,
    variant_id     TEXT NOT NULL,
    quantization   TEXT NOT NULL,
    backend        TEXT NOT NULL,
    device_label   TEXT NOT NULL,
    audio_name     TEXT NOT NULL,
    reference_text TEXT,
    started_at     TEXT NOT NULL,
    status         TEXT NOT NULL,
    metrics_json   TEXT NOT NULL DEFAULT '{}',
    transcript     TEXT NOT NULL DEFAULT '',
    logs_json      TEXT NOT NULL DEFAULT '[]',
    error_summary  TEXT,
    -- A mock run must stay distinguishable from a measured one forever.
    data_source    TEXT NOT NULL CHECK (data_source IN ('mock', 'engine'))
);

CREATE TABLE model_files (
    id            TEXT PRIMARY KEY,
    model_id      TEXT NOT NULL,
    variant_id    TEXT NOT NULL,
    category      TEXT NOT NULL,
    -- Path relative to the model directory, never an absolute path: the folder
    -- can move between machines.
    relative_path TEXT NOT NULL,
    size_bytes    INTEGER NOT NULL,
    -- NULL until the file was actually hashed; downloads stay disabled then.
    sha256        TEXT,
    installed_at  TEXT,
    verified_at   TEXT,
    UNIQUE (model_id, variant_id, relative_path)
);
