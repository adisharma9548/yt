import asyncio
from contextlib import asynccontextmanager
import os
from pathlib import Path
import sys

# Ensure repository root is in sys.path so 'backend' is resolvable in all runtime contexts
_REPO_ROOT = Path(__file__).resolve().parent.parent
if str(_REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(_REPO_ROOT))

from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
import uvicorn

try:
    from .config import HOST, PORT, CORS_ORIGINS, TEMP_DIR
    from .api.routes import router
    from .auth import init_db, auth_router, get_websocket_user
    from .websocket.connection_manager import ws_manager
    from .downloader.queue_manager import queue_manager
    from .utils.logger import logger
except (ImportError, ValueError):
    from backend.config import HOST, PORT, CORS_ORIGINS, TEMP_DIR
    from backend.api.routes import router
    from backend.auth import init_db, auth_router, get_websocket_user
    from backend.websocket.connection_manager import ws_manager
    from backend.downloader.queue_manager import queue_manager
    from backend.utils.logger import logger


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Startup
    logger.info("Initializing YouTube Downloader backend...")
    try:
        TEMP_DIR.mkdir(parents=True, exist_ok=True)
    except (OSError, PermissionError):
        pass
    init_db()
    loop = asyncio.get_running_loop()
    ws_manager.set_event_loop(loop)
    queue_manager.broadcast_callback = ws_manager.broadcast_sync
    yield
    # Shutdown
    logger.info("Shutting down YouTube Downloader backend...")
    queue_manager.save_state()


app = FastAPI(
    title="YouTube Downloader API",
    description="Local Windows Web Application backend for downloading YouTube videos and playlists",
    version="1.0.0",
    lifespan=lifespan
)

# Configure CORS safely (avoid wildcard credentials violation)
allow_credentials = "*" not in CORS_ORIGINS
app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_credentials=allow_credentials,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Include API Routers
app.include_router(auth_router)
app.include_router(router)


@app.api_route("/", methods=["GET", "HEAD"])
def root_status():
    """Root health endpoint for cloud platform probes (e.g. Render)."""
    return {"service": "YT Ripper Pro API", "status": "ok", "health": "/api/health"}


@app.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket):
    """Real-time progress streaming WebSocket endpoint (requires logged-in session cookie)."""
    user = get_websocket_user(websocket)
    if user is None:
        logger.warning("Rejected unauthenticated WebSocket connection.")
        await websocket.close(code=1008, reason="Authentication required")
        return

    await ws_manager.connect(websocket)
    try:
        while True:
            # Keep connection alive; client can send pings or action commands
            data = await websocket.receive_text()
            if data == "ping":
                await websocket.send_text("pong")
    except WebSocketDisconnect:
        ws_manager.disconnect(websocket)
    except Exception as e:
        logger.warning(f"WebSocket client closed with exception: {e}")
        ws_manager.disconnect(websocket)


if __name__ == "__main__":
    logger.info(f"Starting server at http://{HOST}:{PORT}")
    uvicorn.run("backend.main:app", host=HOST, port=PORT, reload=False)
