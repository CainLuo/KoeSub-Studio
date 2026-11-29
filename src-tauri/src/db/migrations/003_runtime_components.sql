-- Runtimes the app installs itself (llama.cpp today). A row exists only after
-- the archive matched its pinned SHA-256 and the expected binaries were found,
-- so `path` always points at an install that can be executed.

CREATE TABLE IF NOT EXISTS runtime_components (
    id           TEXT PRIMARY KEY,
    version      TEXT NOT NULL,
    path         TEXT NOT NULL,
    bytes        INTEGER NOT NULL,
    sha256       TEXT NOT NULL,
    source_url   TEXT NOT NULL,
    installed_at TEXT NOT NULL
);
