# Application Architecture, Execution Flows & Codebase Audit (`flaw.md`)

This document describes the complete architecture, end-to-end execution flows, resolved bugs, and remaining architectural limitations of **YT Ripper Pro** in its finalized state.

---

## 1. System Architecture

The application is a two-tier local-first desktop web application:

- **Frontend (`frontend/`)**: React 19 + TypeScript + Vite + Tailwind CSS single-page application structured as a 5-step wizard:
  1. `UrlInputPage` — Client-side URL validation and metadata extraction (`POST /api/analyze`).
  2. `VideoListPage` — Virtualized playlist/video table (`@tanstack/react-virtual`) with 1-based range/index selection (`SelectionControls` + `parseSelectionClient`).
  3. `QualitySelectPage` — Resolution selector (`QualitySelector`), file naming scheme, conflict policy, disk space estimate (`FileEstimate`), and destination picker (`FolderExplorerModal`, quick-access shortcuts, or native Windows dialog).
  4. `DownloadPage` — Two-level live progress (`ProgressBar`), chronological queue list (`QueueList`), and queue controls (pause, resume, skip current, cancel all).
  5. `CompletionPage` — Execution summary report, failed-item error inspector (`ErrorModal`), retry failed trigger, clipboard export, and OS file manager launcher.
- **Backend (`backend/`)**: FastAPI + Uvicorn ASGI server (`backend/main.py`) exposing:
  - REST endpoints under `/api/*` (`backend/api/routes.py`, Pydantic schemas in `backend/api/schemas.py`).
  - Real-time WebSocket broadcast endpoint at `/ws` (`backend/websocket/connection_manager.py`).
  - `YouTubeService` (`backend/services/youtube_service.py`) wrapping `yt-dlp` for URL extraction and format selector generation.
  - `QueueManager` (`backend/downloader/queue_manager.py`) managing a sequential background worker thread (`threading.Thread`), per-run synchronization events (`pause_event`, `cancel_current_event`, `cancel_all_event`), and atomic state persistence (`.temp/queue_state.json`).
  - `DownloadWorker` (`backend/downloader/download_worker.py`) executing `yt-dlp` downloads with exponential-backoff retries, pause/cancel hooks, and `FFmpegService` (`backend/services/ffmpeg_service.py`) fallback remuxing.
  - `ProgressTracker` (`backend/downloader/progress_tracker.py`) throttling progress broadcasts to 500 ms intervals.
  - `FilesystemService` (`backend/services/filesystem_service.py`) providing cross-platform folder validation, directory listing, traversal-safe folder creation, drive discovery, and OS file manager launch (`explorer.exe`, `open`, `xdg-open`), plus native Windows folder picker (`backend/utils/pick_folder.py` + `open_folder_dialog.ps1`).
- **Deployment Adapters**:
  - `Dockerfile` for persistent container deployment (with `ffmpeg` preinstalled).
  - `api/index.py` exposing `backend.main:app` for Vercel ASGI import compatibility.

---

## 2. Complete Execution Flows

### 2.1 Startup & Shutdown Flow
1. **Backend startup (`backend/main.py`)**:
   - Importing `backend/downloader/queue_manager.py` instantiates the global `queue_manager` singleton, which calls `load_state()` on `.temp/queue_state.json`. If a previous session crashed while `overall_status == "downloading"`, `load_state()` sets `overall_status = "paused"` and resets any `DOWNLOADING` items back to `WAITING`.
   - FastAPI's `lifespan` ensures `TEMP_DIR` exists, binds the running `asyncio` event loop to `ws_manager.set_event_loop(loop)`, and sets `queue_manager.broadcast_callback = ws_manager.broadcast_sync`.
2. **Frontend startup (`frontend/src/App.tsx` & `frontend/src/hooks/useWebSocket.ts`)**:
   - `App.tsx` requests `GET /api/health` (header FFmpeg status + default destination folder + free space) and `GET /api/download/status` (restoring Step 4 automatically if a queue is actively `downloading` or recovered in `paused` state with pending items).
   - `useWebSocket` connects to `/ws` with automatic 3-second reconnect on disconnect.
3. **Shutdown**:
   - FastAPI `lifespan` exit calls `queue_manager.save_state()`, writing `.temp/queue_state.json` atomically via `.tmp` + `os.fsync` + `os.replace`.

### 2.2 Frontend-to-Backend Communication
- **Local Development**: Vite (`http://localhost:5173`) proxies `/api/*` to `http://127.0.0.1:8000` and `/ws` to `ws://127.0.0.1:8000` (`frontend/vite.config.ts`).
- **Production Split Deployment**: Controlled by `VITE_API_URL` / `VITE_WS_URL` on the frontend and `CORS_ORIGINS` on the backend (`backend/config.py`).
- **Live Progress Channel**: `DownloadWorker` -> `ProgressTracker` (500 ms throttle) -> `QueueManager._on_progress_broadcast` -> `ConnectionManager.broadcast_sync` (`asyncio.run_coroutine_threadsafe`) -> `/ws` -> `App.tsx`, paired with a 1-second `/api/download/status` polling fallback in Step 4.

### 2.3 Download & Remux Pipeline
1. `POST /api/download/start` validates (and creates if needed) the destination folder and enqueues sanitized `DownloadVideoItem` entries in `QueueManager.start_queue()`.
2. `QueueManager._process_queue_loop()` processes `WAITING` items sequentially inside a background daemon thread bound to that run's `queue_id` and synchronization events.
3. `DownloadWorker.download_item()` enforces `ExistingFilePolicy` (`skip`, `overwrite`, or `ask`), invokes `yt-dlp` with `merge_output_format: "mp4"`, handles pause/cancel inside `progress_hook`, retries transient errors with backoff (`5s, 15s, 45s`), and falls back to `FFmpegService.remux_to_mp4()` when a non-MP4 container is produced.
4. On completion or cancellation, `QueueManager._emit_completion_event()` broadcasts `download_complete` over `/ws` and persists final state.

---

## 3. Identified & Resolved Bugs

All reproducible bugs discovered during the audit (as well as earlier local fixes) have been resolved and verified with automated tests:

### Bug 1 — Crash Recovery Resume Dead-End (`Resolved`)
- **Location**: `backend/downloader/queue_manager.py` (`load_state`, `resume`), `frontend/src/App.tsx`
- **Cause**: `load_state()` recovered interrupted `"downloading"` queues into `"paused"` with `worker_thread = None`, while `resume()` only set `pause_event` without starting a worker thread. Additionally, `App.tsx` never checked `GET /api/download/status` on startup.
- **Impact**: Resuming after a server restart silently stalled; the UI showed Step 1 and hid the recovered queue.
- **Fix**: `QueueManager.resume()` now spawns a new worker thread via `_spawn_worker()` when no worker thread is alive and `WAITING` items exist (or marks `"completed"` if none remain). `App.tsx` now fetches `api.getDownloadStatus()` on mount and restores Step 4 when a queue is `downloading` or `paused` with pending items. Verified by `test_resume_after_crash_recovery_starts_worker`.

### Bug 2 — Worker Thread Race Condition on Queue Restart (`Resolved`)
- **Location**: `backend/downloader/queue_manager.py` (`start_queue`, `retry_failed`, `_process_queue_loop`)
- **Cause**: `start_queue()` cancelled the previous run, waited at most 3 seconds on `join(timeout=3.0)`, and then reused the same `pause_event`, `cancel_current_event`, and `cancel_all_event` objects. A slow-exiting worker thread could keep running and overwrite the new queue's status in its `finally` block.
- **Impact**: Rapidly cancelling and starting a new queue could corrupt the new queue's status and `queue_state.json`.
- **Fix**: Each queue run now receives dedicated per-run `threading.Event` instances and an explicit `run_queue_id` parameter; `_process_queue_loop` checks `self.queue_id == run_qid` before updating shared state or emitting `download_complete`.

### Bug 3 — Partial Directory Creation on Every Keystroke (`Resolved`)
- **Location**: `backend/services/filesystem_service.py` (`validate_download_directory`), `backend/api/routes.py`, `frontend/src/pages/QualitySelectPage.tsx`
- **Cause**: `QualitySelectPage.tsx` called `POST /api/folder-validate` synchronously inside `onChange`, and `validate_download_directory()` unconditionally ran `resolved.mkdir(parents=True, exist_ok=True)`. Whitespace-only paths also resolved to the current working directory.
- **Impact**: Typing `C:\MyVideos` created `C:\M`, `C:\My`, ..., on disk; empty or invalid folder states still showed a green `PATH SET` badge and allowed starting downloads.
- **Fix**: Added `create_if_missing: bool = False` to `validate_download_directory()` (`/api/folder-validate` probes the nearest existing ancestor without creating folders; `/api/download/start` passes `create_if_missing=True`), rejected whitespace-only paths, debounced manual input checks (`350 ms`) in `QualitySelectPage.tsx`, updated the status badge (`REQUIRED` / `INVALID` / `PATH SET`), and disabled `START DOWNLOAD QUEUE` when the folder is empty or invalid. Verified by `test_validate_folder_does_not_create_partial_dirs`.

### Bug 4 — Frontend vs. Backend URL Validation Mismatch (`Resolved`)
- **Location**: `backend/utils/url_validator.py`, `backend/services/youtube_service.py`
- **Cause**: `UrlInputPage.tsx` accepted schemeless URLs (e.g. `youtube.com/watch?v=...`), while `is_youtube_url()` required an `http://` or `https://` scheme.
- **Impact**: Valid schemeless YouTube links passed client validation and immediately failed with HTTP 400 `INVALID_URL`.
- **Fix**: Added `normalize_youtube_url()` in `url_validator.py` to prepend `https://` for bare approved YouTube domains (while still rejecting non-HTTP schemes like `ftp://` and arbitrary strings), and passed `normalized_url` to `yt-dlp` in `YouTubeService.analyze_url()`. Verified by `test_schemeless_youtube_urls_accepted`.

### Bug 5 — Empty/Private Playlist Iterator Bug & Non-AAC Audio Selection (`Resolved`)
- **Location**: `backend/services/youtube_service.py`
- **Cause**: `bool(info["entries"])` returns `True` for empty generators or lists of `None` (all private/deleted videos), producing a 0-video success response. `get_yt_dlp_format_selector()` for explicit heights (`360p`–`2160p`) did not prioritize `bestaudio[ext=m4a]`, often muxing Opus audio into `.mp4`. Unused `self.ydl_base_opts` remained dead code.
- **Impact**: Empty/private playlists advanced to an empty Step 2 table; resolution-capped MP4s could fail playback in legacy Windows players.
- **Fix**: Materialized `entries` before branching, returned `VIDEO_UNAVAILABLE` when no valid entries exist (`test_empty_playlist_returns_error`), removed dead `ydl_base_opts`, and updated `get_yt_dlp_format_selector()` to prefer `bestaudio[ext=m4a]` first.

### Bug 6 — `ExistingFilePolicy.ASK` Unhandled & Unused `get_unique_filepath` (`Resolved`)
- **Location**: `backend/downloader/download_worker.py` (`download_item`)
- **Cause**: `ExistingFilePolicy.ASK` fell through without conflict resolution while `get_unique_filepath()` sat unused.
- **Impact**: Choosing `"ask"` policy could stall or fail instead of safely saving a uniquely numbered copy.
- **Fix**: Wired `ExistingFilePolicy.ASK` to `get_unique_filepath(final_file_path)` so existing files are preserved and new downloads save as `Title (1).mp4`, etc. Verified by `test_existing_file_policy_ask_uses_unique_filename`.

### Bug 7 — Stale Speed on Stall & `ProgressBar` Cancelled State (`Resolved`)
- **Location**: `backend/downloader/progress_tracker.py`, `frontend/src/components/ProgressBar.tsx`
- **Cause**: `if speed_bytes:` ignored `0`, leaving stale speeds visible; `ProgressBar.tsx` omitted `summary.cancelled` and `overallStatus === 'cancelled'` from completion checks and hardcoded `'All downloads finalized successfully.'`.
- **Impact**: Incorrect speed and misleading completion banners on cancelled or partially failed batches.
- **Fix**: Changed check to `if speed_bytes is not None:` (`test_progress_tracker_resets_zero_speed`), included `summary.cancelled` in `ProgressBar.tsx`, and rendered distinct messages for cancelled and partially failed batches.

### Bug 8 — WebSocket Port Hardcoding, Blocking `alert()`, and Linter Warnings (`Resolved`)
- **Location**: `frontend/src/hooks/useWebSocket.ts`, `frontend/src/App.tsx`, `frontend/src/pages/QualitySelectPage.tsx`, `frontend/src/components/SelectionControls.tsx`, `frontend/src/components/FolderExplorerModal.tsx`, `frontend/src/services/utils.ts`
- **Cause**: `useWebSocket.ts` bypassed Vite's `/ws` proxy when on port `5173`; `App.tsx` used `window.alert()` on download start failure; `SelectionControls.tsx` overwrote the input inside `useEffect` and triggered `oxlint` warnings alongside `utils.ts`, `FolderExplorerModal.tsx`, and `QualitySelectPage.tsx`.
- **Impact**: WebSockets broke on alternate Vite ports; UI state and `oxlint` cleanliness suffered.
- **Fix**: Routed dev WebSocket through `window.location.host` (`/ws` Vite proxy), replaced `alert()` with inline `startError` feedback, refactored `SelectionControls.tsx`, `FolderExplorerModal.tsx`, `useWebSocket.ts`, `utils.ts`, and `QualitySelectPage.tsx`, eliminating all fixable `oxlint` warnings (0 errors).

### Bug 9 — Launcher Scripts, Portable FFmpeg Discovery, `.gitignore`, Docs & Dead Files (`Resolved`)
- **Location**: `scripts/run_backend.ps1`, `scripts/run_frontend.ps1`, `backend/services/ffmpeg_service.py`, `.gitignore`, `INSTALL.md`, `README.md`
- **Fix**: Updated `run_backend.ps1` to prefer `.venv\Scripts\python.exe`, updated `run_frontend.ps1` to invoke `npm.cmd run dev` (avoiding PowerShell `npm.ps1` execution policy blocks), added `tools/ffmpeg/**/bin/ffmpeg(.exe)` discovery in `FFmpegService`, added `tools/` to `.gitignore`, removed personal paths in `INSTALL.md` and the unavailable sample playlist URL in `README.md`, and removed unused Vite starter boilerplate (`frontend/src/App.css`, `frontend/src/assets/*`, `frontend/public/icons.svg`, `frontend/README.md`, `scripts/test_pick.ps1`, `CHANGES_FIX.md`).
- **Previously Applied Fixes Integrated**: Atomic `.tmp` + `os.replace` state persistence (`queue_manager.py`), cross-platform OS path separator handling (`filesystem_service.py`), and `requires-python = ">=3.11"` (`pyproject.toml`).

---

## 4. Remaining Architectural Limitations (Manual / Environment Scope)

1. **Unauthenticated Local-First Filesystem Endpoints**: `/api/filesystem/*` and `/api/folder-open` intentionally browse local drives and create directories without authentication for desktop convenience. **Do not expose this backend to the public internet** without adding authentication or disabling filesystem endpoints.
2. **Vercel Serverless Incompatibility (`api/index.py`)**: While `api/index.py` satisfies Vercel ASGI entrypoint checks, full downloads, FFmpeg remuxing, background threads, `.temp/queue_state.json`, and WebSockets require a persistent host (local PC or `Dockerfile` container on Render/Railway/Fly.io).
3. **Single-Process In-Memory Queue**: `QueueManager` runs as a single-process singleton (`CONCURRENT_DOWNLOADS = 1`). Running Uvicorn/Gunicorn with `--workers > 1` will split queue state across workers.
4. **Public / Unlisted Videos Only**: Private, member-only, or age-restricted videos requiring Google cookies are not supported because credential/cookie extraction is intentionally omitted.
5. **Upstream Virtualizer Lint Notice**: `oxlint` reports 1 informational warning from `@tanstack/react-virtual`'s `useVirtualizer()` hook (`react/incompatible-library`), which is inherent to TanStack Virtual's API and harmless.
