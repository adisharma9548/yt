<div align="center">

# YT RIPPER PRO

### Local Windows & Cross-Platform YouTube Video & Playlist Downloader

[![FastAPI](https://img.shields.io/badge/FastAPI-0.110+-009688.svg?style=for-the-badge&logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com)
[![React](https://img.shields.io/badge/React-19.2-61DAFB.svg?style=for-the-badge&logo=react&logoColor=black)](https://react.dev)
[![TypeScript](https://img.shields.io/badge/TypeScript-6.0-3178C6.svg?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![Vite](https://img.shields.io/badge/Vite-8.3-646CFF.svg?style=for-the-badge&logo=vite&logoColor=white)](https://vitejs.dev)
[![yt-dlp](https://img.shields.io/badge/Engine-yt--dlp-FF0000.svg?style=for-the-badge&logo=youtube&logoColor=white)](https://github.com/yt-dlp/yt-dlp)
[![FFmpeg](https://img.shields.io/badge/Remuxer-FFmpeg-007808.svg?style=for-the-badge&logo=ffmpeg&logoColor=white)](https://ffmpeg.org)
[![Tests](https://img.shields.io/badge/Tests-57%20Passed-00FF66.svg?style=for-the-badge&logo=pytest&logoColor=black)](tests/)

**A local desktop web application for analyzing and batch-downloading public YouTube videos and playlists with real-time WebSocket progress, automatic quality fallbacks, lossless FFmpeg stream remuxing, and a Neo-Brutalist UI.**

[Features](#-main-features) • [Tech Stack](#-technologies-used) • [Installation](#-step-by-step-installation-guide) • [Running the App](#-starting-the-application) • [Production Build](#-development--production-builds) • [Troubleshooting](#-common-errors--troubleshooting)

</div>

---

## 1. Project Overview

**YT Ripper Pro** pairs a Python **FastAPI** backend (`yt-dlp` + **FFmpeg**) with a **React + TypeScript** 5-step wizard interface:

```text
[ 1. Input URL ] ──> [ 2. Select Videos ] ──> [ 3. Quality & Folder ] ──> [ 4. Live Queue ] ──> [ 5. Report ]
```

```mermaid
flowchart TD
    subgraph FE[Frontend: React + TypeScript + Vite]
        UI[5-Step Wizard UI]
        WSC[Live Progress Client]
    end

    subgraph BE[Backend: FastAPI + Python]
        API[REST API]
        QM[Sequential Queue Engine]
        WS[WebSocket Progress Stream]
    end

    subgraph DL[Media & Storage Pipeline]
        YTDL[yt-dlp Engine]
        FFMPEG[FFmpeg Remuxer]
        STORAGE[(Local Storage)]
    end

    UI -->|1. Analyze & Enqueue| API
    API -->|2. Queue Items| QM
    QM -->|3. Download Streams| YTDL
    YTDL -->|4. Remux to MP4| FFMPEG
    FFMPEG -->|5. Save Output| STORAGE

    QM -.->|Status Updates| WS
    WS -.->|Live Events| WSC
    WSC -.->|Update UI| UI
```

---

## 2. Main Features

- **Single Videos, Shorts, Live VODs & Playlists**: Supports `youtube.com/watch?v=...`, `youtu.be/...`, `youtube.com/shorts/...`, `youtube.com/live/...`, `music.youtube.com`, and public playlists (with or without `https://`).
- **Virtualized Playlist Table & Range Syntax**: Renders large playlists smoothly via `@tanstack/react-virtual` and supports flexible selection expressions (`1, 4, 8-12`, `1-10`, `all`).
- **Quality Fallback & AAC/MP4 Remuxing**: Requests up to 4K (`2160p`), `1440p`, `1080p`, `720p`, `480p`, or `360p` preferring `m4a`/AAC audio, and automatically falls back to the highest available stream or remuxes with FFmpeg.
- **Cross-Platform Filename Sanitizer**: Strips invalid Windows characters (`\ / : * ? " < > |`), escapes Windows reserved names (`CON`, `PRN`, `AUX`, `NUL`), and preserves Unicode/emoji titles.
- **Conflict Policies**: Supports `Skip Existing`, `Overwrite`, and `Ask` (auto-numbered unique filenames).
- **User-Controlled Native File Dialogs (Zero Auto-Downloads)**:
  - **Import URLs (`showOpenFilePicker` + `<input type="file">` + Drag & Drop)**: Import `.txt`, `.csv`, or `.json` link lists using your browser's native Open File dialog or drag-and-drop.
  - **Save As & Destination Control (`showSaveFilePicker` / `showDirectoryPicker`)**: Prompts you to choose your exact drive, folder, filename, and extension before/when saving MP4 videos or exporting execution reports (`.txt`, `.json`, `.csv`). Files are never silently dropped into your default `Downloads` folder; unsupported browsers (Firefox/Safari) display explicit instructions to enable *"Always ask you where to save files"*.
- **Live Two-Level Progress & Queue Controls**: Real-time WebSocket + polling fallback showing per-video MB/s speed, ETA, and overall batch progress with **Pause**, **Resume**, **Skip Current**, **Cancel All**, and **Retry Failed**.
- **Automatic Retries & Crash Recovery**: Retries failed items up to 3 times (`5s`, `15s`, `45s` backoff) and saves local queue state so interrupted downloads load safely paused and can be resumed on restart.
- **Dark & Light Neo-Brutalist Themes**: Toggleable high-contrast theme persisted in `localStorage`.

---

## 3. Technologies Used

| Layer | Technologies |
|---|---|
| **Backend** | Python 3.11+, FastAPI, Uvicorn, Pydantic v2, `yt-dlp`, WebSockets, `httpx` |
| **Media Processing** | FFmpeg & FFprobe |
| **Frontend** | React 19, TypeScript 6, Vite 8, Tailwind CSS 3, Axios, Lucide React, `@tanstack/react-virtual` |
| **Testing & Linting** | `pytest`, `oxlint`, `tsc` |
| **Deployment** | Docker (`Dockerfile`), Vite production build (`dist/`) |

---

## 4. Prerequisites & Required Software

Before installing, make sure you have:

1. **Python 3.11 or newer** — [python.org/downloads](https://www.python.org/downloads/) (check **"Add python.exe to PATH"** on Windows).
2. **Node.js 18+ and npm** — [nodejs.org](https://nodejs.org/).
3. **Git** — [git-scm.com](https://git-scm.com/).
4. **FFmpeg** — Either installed globally (`winget install Gyan.FFmpeg` on Windows, `brew install ffmpeg` on macOS, `sudo apt install ffmpeg` on Ubuntu/Debian) **or** downloaded automatically using the included `scripts/setup_ffmpeg.py` helper.

Verify prerequisites in a terminal:

```powershell
python --version
node --version
git --version
ffmpeg -version
```

---

## 5. Step-by-Step Installation Guide

### Step 1: Clone the Repository

Open PowerShell (Windows) or Terminal (macOS/Linux) and run:

```powershell
git clone https://github.com/adisharma9548/yt.git
cd yt
```

### Step 2: Set Up Python Virtual Environment & Backend Dependencies

Create an isolated virtual environment in the **project root** (`yt/`) and install all Python packages:

```powershell
python -m venv .venv
```

**On Windows PowerShell:**
```powershell
.\.venv\Scripts\python.exe -m pip install --upgrade pip
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
```

**On macOS / Linux:**
```bash
./.venv/bin/python -m pip install --upgrade pip
./.venv/bin/python -m pip install -r requirements.txt
```

### Step 3: Verify or Install FFmpeg (Windows Helper)

If `ffmpeg -version` did not work earlier, run the automated helper from the project root:

```powershell
.\.venv\Scripts\python.exe scripts/setup_ffmpeg.py
```

This downloads portable FFmpeg into `tools/ffmpeg/`, which the backend automatically detects even without modifying your system `PATH`.

### Step 4: Install Frontend Dependencies

Navigate into the `frontend/` directory and install Node packages:

```powershell
cd frontend
npm.cmd install
cd ..
```

*(On macOS/Linux or Command Prompt, use `npm install`. On Windows PowerShell, `npm.cmd` avoids script execution policy errors on `npm.ps1`.)*

---

## 6. Environment Variable & Database Configuration

### Environment Variables

For **local development**, no `.env` file is required—defaults work out of the box (`127.0.0.1:8000` backend, `localhost:5173` frontend proxy).

If you want to customize host/port, CORS origins, or production API URLs:

1. Copy the root template to `.env` (for backend settings):
   ```powershell
   Copy-Item .env.example .env
   ```
2. Copy the frontend template if building for a remote backend:
   ```powershell
   Copy-Item frontend\.env.example frontend\.env
   ```

Available variables (see [.env.example](.env.example) and [frontend/.env.example](frontend/.env.example)):

| Variable | Side | Default / Example | Purpose |
|---|---|---|---|
| `APP_HOST` | Backend | `127.0.0.1` (`0.0.0.0` in Docker) | Bind interface for Uvicorn |
| `APP_PORT` | Backend | `8000` | Port for FastAPI server |
| `CORS_ORIGINS` | Backend | `http://localhost:5173,...` | Comma-separated allowed frontend origins |
| `VITE_API_URL` | Frontend | *(unset locally)* / `https://your-backend.example.com` | Backend REST base URL for production builds |
| `VITE_WS_URL` | Frontend | *(auto-derived from `VITE_API_URL`)* | Optional explicit `ws://` or `wss://` endpoint |

Never commit `.env` files or real credentials to Git.

### Database Setup

**No database server or migration is required.** Queue metadata and crash-recovery state are stored locally in `.temp/queue_state.json` using atomic file replacement (`os.replace`).

---

## 7. Starting the Application

You need **two terminals** running simultaneously (one for the backend, one for the frontend).

### Option A: PowerShell Launchers (Windows)

- **Terminal 1 (from project root `yt/`):**
  ```powershell
  .\scripts\run_backend.ps1
  ```
- **Terminal 2 (from project root `yt/`):**
  ```powershell
  .\scripts\run_frontend.ps1
  ```

### Option B: Manual Commands (All Platforms)

- **Terminal 1 — Backend (run from project root `yt/`):**
  ```powershell
  .\.venv\Scripts\python.exe -m uvicorn backend.main:app --host 127.0.0.1 --port 8000 --reload
  ```
  *(macOS/Linux: `./.venv/bin/python -m uvicorn backend.main:app --host 127.0.0.1 --port 8000 --reload`)*

- **Terminal 2 — Frontend (run from `yt/frontend/`):**
  ```powershell
  cd frontend
  npm.cmd run dev
  ```

### Open the Web App

- **Web UI**: [http://localhost:5173](http://localhost:5173)
- **Backend Swagger Docs**: [http://127.0.0.1:8000/docs](http://127.0.0.1:8000/docs)

---

## 8. Development & Production Builds

### Frontend Production Build & Checks

Run from `frontend/`:

```powershell
npm.cmd run lint
npm.cmd run build
```

This runs TypeScript type-checking (`tsc -b`) and outputs optimized static assets to `frontend/dist/`. You can preview the production bundle locally with `npm.cmd run preview`.

### Backend Docker Container (Production)

A production `Dockerfile` (with Python 3.11 and FFmpeg included) is provided in the project root:

```bash
docker build -t yt-ripper-pro .
docker run -p 8000:8000 -e CORS_ORIGINS="https://your-frontend.example.com" yt-ripper-pro
```

> [!NOTE]
> `api/index.py` exposes `backend.main:app` for ASGI entrypoint compatibility, but full video downloading, FFmpeg remuxing, background worker threads, and WebSockets require a persistent host (local machine or Docker container), not stateless serverless functions.

---

## 9. Running Tests

Run the full Python test suite from the project root:

```powershell
.\.venv\Scripts\python.exe -m pytest -v
```

All 57 tests cover URL normalization/validation, selection syntax parsing, Windows filename sanitization, queue persistence & crash-recovery resume, download worker retry/conflict policies, FFmpeg format selection, safe `FileResponse` streaming, and FastAPI endpoints.

---

## 10. Project Directory Structure

Repository layout pushed to GitHub:

```text
yt/
├── api/                  # ASGI entrypoint wrapper
├── backend/              # FastAPI backend, downloader queue, media services & WebSockets
├── frontend/             # React + TypeScript + Vite web interface
├── scripts/              # Local startup and FFmpeg setup helpers
├── tests/                # Automated pytest test suite
├── .dockerignore         # Docker build exclusions
├── .env.example          # Environment variable template (placeholder values only)
├── .gitignore            # Excludes .venv, node_modules, dist, .env, .temp, keys & logs
├── Dockerfile            # Production container image with FFmpeg
├── INSTALL.md            # Quick installation guide
├── pyproject.toml        # Python packaging & pytest configuration
├── README.md             # Project documentation & setup guide
└── requirements.txt      # Python dependencies
```

---

## 11. Common Errors & Troubleshooting

| Error / Symptom | Cause | Solution |
|---|---|---|
| `npm.ps1 cannot be loaded because running scripts is disabled` | Windows PowerShell execution policy blocks `.ps1` shims | Run `npm.cmd install` / `npm.cmd run dev` instead of `npm` (already updated in `scripts/run_frontend.ps1`). |
| `FFMPEG MISSING` badge in navbar | `ffmpeg` binary not on `PATH` or local `tools/ffmpeg/` | Run `.\.venv\Scripts\python.exe scripts/setup_ffmpeg.py` or `winget install Gyan.FFmpeg`, then restart the backend. |
| `No module named uvicorn` or `pytest` | Dependencies installed inside `.venv` but global `python` was invoked | Use `.\.venv\Scripts\python.exe -m ...` or `.\scripts\run_backend.ps1`. |
| `VIDEO_UNAVAILABLE` on a video or playlist | Video/playlist is private, deleted, age-restricted, or region-locked | Verify the link opens in an incognito browser window without signing in. |
| `BOT_VERIFICATION_REQUIRED` (`Sign in to confirm you're not a bot`) on Render/cloud | YouTube challenges shared cloud/datacenter IPs more strictly than residential IPs | Run the backend locally on your PC, **or** upload a Netscape `cookies.txt` Secret File on Render (`/etc/secrets/cookies.txt`) with `YTDLP_COOKIES_FILE=/etc/secrets/cookies.txt` (or `YTDLP_COOKIES_CONTENT`). Never commit cookies to Git. |
| WebSocket disconnected / live progress not updating | Backend is not running on port `8000` or `CORS_ORIGINS` / `VITE_WS_URL` mismatch | Confirm `http://127.0.0.1:8000/api/health` returns `200 OK`; if using a custom backend URL, verify `CORS_ORIGINS` includes your frontend origin. |
| Interrupted download after restart | Backend restarted mid-queue | Reopen the app—the UI restores the saved paused queue at Step 4 so you can click **Resume Queue**. |

---

## 12. Selection Syntax Quick Reference

| Expression | Meaning | Example Result |
|---|---|---|
| `1, 4, 7` | Individual 1-based indices | Items 1, 4, and 7 |
| `1-10` | Continuous range | Items 1 through 10 |
| `1-5, 10-15` | Multiple ranges | Items 1–5 and 10–15 |
| `all` | Entire playlist | All extracted videos |

---

## 13. Security & Usage Notice

- **Trusted Local Execution**: This application is built to run locally on your own computer (`127.0.0.1:8000` / `localhost:5173`). Because it provides local folder browsing and downloads to your disk without user authentication, do not expose the backend directly to untrusted public networks.
- **Keep Secrets Out of Git**: Never commit `.env` files, API keys, tokens, certificates, or local download artifacts. Always use `.env.example` with placeholder values for templates.
- **Public Content Only**: Designed for public and unlisted YouTube videos without requiring Google account cookies or credentials.

See [INSTALL.md](INSTALL.md) for a step-by-step Windows setup checklist.
