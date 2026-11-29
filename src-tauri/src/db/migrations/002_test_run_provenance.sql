-- v2 — a compatibility check is a real measurement, but it is not inference.
--
-- `data_source` used to allow only 'mock' (demo fixtures) and 'engine'
-- (inference). A check that reads the installed file, its GGUF header and the
-- platform needs its own provenance, otherwise it would have to claim either
-- that an engine ran or that the data was made up.
--
-- SQLite cannot alter a CHECK constraint in place, so the table is rebuilt and
-- the rows are copied over unchanged.

CREATE TABLE test_runs_v2 (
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
    data_source    TEXT NOT NULL CHECK (data_source IN ('mock', 'engine', 'inspection'))
);

INSERT INTO test_runs_v2
    (id, model_id, model_name, variant_id, quantization, backend, device_label,
     audio_name, reference_text, started_at, status, metrics_json, transcript,
     logs_json, error_summary, data_source)
SELECT
    id, model_id, model_name, variant_id, quantization, backend, device_label,
    audio_name, reference_text, started_at, status, metrics_json, transcript,
    logs_json, error_summary, data_source
FROM test_runs;

DROP TABLE test_runs;

ALTER TABLE test_runs_v2 RENAME TO test_runs;

CREATE INDEX idx_test_runs_started ON test_runs (started_at DESC);
