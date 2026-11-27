# KoeSub Studio — Tauri backend

Phase 1 scope is the application shell plus a minimal, honest command surface.

Implemented:

- `get_build_info` — version, OS family, compiled architecture and logical CPU
  count, read from the Rust standard library.

Not implemented yet (do not fake):

- CPU model / GPU / total memory detection (Phase 2, `sysinfo` + platform APIs).
- Model registry, downloader, checksum verification (Phase 2).
- FFmpeg / VAD / ASR / alignment / translation engines (Phase 4–9).

Every unimplemented capability must remain labelled as mock in the UI rather
than returning synthetic success from Rust.
