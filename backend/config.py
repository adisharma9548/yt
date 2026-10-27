import os
import shutil
import tempfile
from pathlib import Path

# Base Paths
BASE_DIR = Path(__file__).resolve().parent
PROJECT_ROOT = BASE_DIR.parent

# Writable temporary directory handling (safely fall back to OS tempdir if root is read-only)
_default_temp = PROJECT_ROOT / ".temp"
try:
    _default_temp.mkdir(parents=True, exist_ok=True)
    TEMP_DIR = _default_temp
except (OSError, PermissionError):
    TEMP_DIR = Path(tempfile.gettempdir()) / "yt_downloader_temp"
    try:
        TEMP_DIR.mkdir(parents=True, exist_ok=True)
    except Exception:
        pass

DEFAULT_DOWNLOAD_DIR = Path.home() / "Downloads"
QUEUE_STATE_FILE = TEMP_DIR / "queue_state.json"

# Server Config
HOST = os.getenv("APP_HOST", "127.0.0.1")
PORT = int(os.getenv("APP_PORT", 8000))

# CORS Allowed Origins - supports comma-separated list via CORS_ORIGINS or ALLOWED_ORIGINS env var
DEFAULT_CORS_ORIGINS = [
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:3000",
    "http://127.0.0.1:3000",
]

_raw_origins = os.getenv("CORS_ORIGINS") or os.getenv("ALLOWED_ORIGINS")
if _raw_origins:
    _custom_origins = [o.strip() for o in _raw_origins.split(",") if o.strip()]
    CORS_ORIGINS = list(dict.fromkeys(DEFAULT_CORS_ORIGINS + _custom_origins))
else:
    CORS_ORIGINS = DEFAULT_CORS_ORIGINS

# Downloader Settings
CONCURRENT_DOWNLOADS = 1  # Sequential processing for v1.0
MAX_RETRIES = 3
RETRY_BACKOFF_SECONDS = [5, 15, 45]
PROGRESS_EMIT_INTERVAL_SECONDS = 0.5

# FFmpeg detection
FFMPEG_PATH = shutil.which("ffmpeg")
