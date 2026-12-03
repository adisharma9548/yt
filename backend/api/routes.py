import uuid
from pathlib import Path
from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.responses import FileResponse

from .schemas import (
    AnalyzeRequest,
    AnalyzeResponse,
    StartDownloadRequest,
    StartDownloadResponse,
    QueueActionRequest,
    FolderSelectRequest,
    FolderSelectResponse,
    OpenFolderRequest,
    HealthResponse,
)
from ..services.youtube_service import youtube_service
from ..services.ffmpeg_service import ffmpeg_service
from ..services.filesystem_service import (
    validate_download_directory,
    open_folder_in_explorer,
)
from ..downloader.queue_manager import queue_manager
from ..models.enums import DownloadStatus, ExistingFilePolicy
from ..config import DEFAULT_DOWNLOAD_DIR, TEMP_DIR
from ..auth.dependencies import get_current_user

router = APIRouter(prefix="/api")


@router.get("/health", response_model=HealthResponse)
def health_check():
    """Returns system status, FFmpeg installation, version, and default download directory info."""
    ff_info = ffmpeg_service.get_version_info()
    val = validate_download_directory(str(DEFAULT_DOWNLOAD_DIR))
    return HealthResponse(
        status="ok",
        ffmpeg_installed=ff_info["installed"],
        ffmpeg_version=ff_info["version"],
        version="1.0.0",
        default_download_dir=val["path"] if val["valid"] else str(DEFAULT_DOWNLOAD_DIR),
        free_space_mb=val["free_space_mb"] if val["valid"] else 0
    )


@router.post("/analyze", response_model=AnalyzeResponse, dependencies=[Depends(get_current_user)])
def analyze_url(request: AnalyzeRequest):
    """Analyzes a YouTube video or playlist URL and extracts metadata."""
    result = youtube_service.analyze_url(request.url)
    if not result.get("success", False):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "error": result.get("error", "INVALID_URL"),
                "message": result.get("message", "Failed to analyze URL")
            }
        )
    return result


@router.post("/download/start", response_model=StartDownloadResponse, dependencies=[Depends(get_current_user)])
def start_download(request: StartDownloadRequest):
    """Initializes and begins downloading the requested video queue."""
    if not request.videos:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"error": "NO_VIDEOS", "message": "No videos provided in download request."}
        )

    # Use explicit folder if provided, otherwise stage internally without touching user's Downloads
    if request.download_folder and request.download_folder.strip():
        val = validate_download_directory(request.download_folder, create_if_missing=True)
        if not val["valid"]:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail={"error": "INVALID_DIRECTORY", "message": val["error"]}
            )
        target_folder = val["path"]
    else:
        staging_dir = TEMP_DIR / "staging" / uuid.uuid4().hex[:8]
        staging_dir.mkdir(parents=True, exist_ok=True)
        target_folder = str(staging_dir.resolve())

    try:
        policy = ExistingFilePolicy(request.existing_file_policy)
    except ValueError:
        policy = ExistingFilePolicy.SKIP

    # Convert request items to dictionaries
    items_data = [v.model_dump() for v in request.videos]

    # Calculate estimated total size
    total_est = sum(v.get("estimated_size_mb", 50) for v in items_data)

    queue_id = queue_manager.start_queue(
        items=items_data,
        download_folder=target_folder,
        existing_file_policy=policy
    )

    return StartDownloadResponse(
        queue_id=queue_id,
        status="started",
        total_videos=len(items_data),
        estimated_total_size_mb=total_est
    )


@router.get("/download/status", dependencies=[Depends(get_current_user)])
def get_download_status():
    """Returns real-time queue status, current video progress, and summary."""
    return queue_manager.get_status_response()


@router.post("/download/pause", dependencies=[Depends(get_current_user)])
def pause_download(request: QueueActionRequest):
    """Pauses the download queue."""
    paused = queue_manager.pause()
    return {
        "status": "paused" if paused else queue_manager.overall_status,
        "message": "Download paused. Can be resumed."
    }


@router.post("/download/resume", dependencies=[Depends(get_current_user)])
def resume_download(request: QueueActionRequest):
    """Resumes the download queue."""
    resumed = queue_manager.resume()
    return {
        "status": "resumed" if resumed else queue_manager.overall_status,
        "message": "Download resumed."
    }


@router.post("/download/cancel", dependencies=[Depends(get_current_user)])
def cancel_current_video(request: QueueActionRequest):
    """Cancels the current video and skips to the next video."""
    res = queue_manager.cancel_current()
    return {
        "status": "cancelled",
        "cancelled_item": res["cancelled_item"],
        "next_item": res["next_item"]
    }


@router.post("/download/cancel-all", dependencies=[Depends(get_current_user)])
def cancel_entire_queue(request: QueueActionRequest):
    """Cancels all pending and in-progress downloads."""
    count = queue_manager.cancel_all()
    return {
        "status": "queue_cancelled",
        "total_cancelled": count
    }


@router.post("/download/retry-failed", dependencies=[Depends(get_current_user)])
def retry_failed_videos(request: QueueActionRequest):
    """Retries only the failed videos in the current queue."""
    new_qid = queue_manager.retry_failed()
    failed_count = sum(1 for i in queue_manager.items if i.status.value in ("waiting", "downloading"))
    return {
        "status": "retrying",
        "retry_count": failed_count,
        "new_queue_id": new_qid
    }


@router.get("/download/file/{item_id}", dependencies=[Depends(get_current_user)])
def download_completed_file(item_id: str):
    """Streams a completed queue file with Content-Disposition attachment for browser Save As."""
    target_item = next((i for i in queue_manager.items if i.id == item_id), None)
    if not target_item:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error": "ITEM_NOT_FOUND", "message": "Queue item not found."}
        )
    if target_item.status not in (DownloadStatus.COMPLETED, DownloadStatus.SKIPPED):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"error": "FILE_NOT_READY", "message": "File is not completed yet."}
        )

    base_dir = Path(target_item.download_folder).resolve()
    file_path = (base_dir / target_item.filename).resolve()
    if not file_path.is_relative_to(base_dir) or not file_path.is_file():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error": "FILE_MISSING", "message": "Downloaded file could not be found on disk."}
        )

    return FileResponse(
        path=str(file_path),
        media_type="video/mp4",
        filename=target_item.filename,
    )


@router.post("/folder-select", response_model=FolderSelectResponse, dependencies=[Depends(get_current_user)])
def select_folder(request: FolderSelectRequest):
    """Opens native OS folder picker dialog via clean subprocess."""
    import subprocess
    import sys
    from ..config import BASE_DIR
    pick_script = BASE_DIR / "utils" / "pick_folder.py"

    title = request.title or "Choose download folder"
    initial_dir = request.initial_folder if (request.initial_folder and Path(request.initial_folder).exists()) else str(DEFAULT_DOWNLOAD_DIR)
    try:
        proc = subprocess.run(
            [sys.executable, str(pick_script), title, initial_dir],
            shell=False,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=90,
        )
        rc, stdout, stderr = proc.returncode, proc.stdout, proc.stderr
    except subprocess.TimeoutExpired:
        raise HTTPException(
            status_code=status.HTTP_408_REQUEST_TIMEOUT,
            detail={
                "error": "DIALOG_TIMEOUT",
                "message": "System folder dialog timed out waiting for selection."
            }
        )

    selected_dir = stdout.strip()

    if not selected_dir:
        if rc != 0:
            raise HTTPException(
                status_code=status.HTTP_501_NOT_IMPLEMENTED,
                detail={
                    "error": "DIALOG_UNAVAILABLE",
                    "message": "Native folder picker dialog is unavailable in this environment."
                }
            )
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"error": "USER_CANCELLED", "message": "User cancelled folder selection"}
        )

    val = validate_download_directory(selected_dir, create_if_missing=False)
    if not val["valid"]:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"error": "INVALID_DIRECTORY", "message": val["error"]}
        )

    return FolderSelectResponse(
        folder=val["path"],
        exists=val.get("exists", True),
        writable=True,
        free_space_mb=val["free_space_mb"]
    )


@router.post("/folder-validate", response_model=FolderSelectResponse, dependencies=[Depends(get_current_user)])
def validate_folder(request: OpenFolderRequest):
    """Validates any typed or pasted folder path and returns free disk space without creating folders."""
    val = validate_download_directory(request.folder, create_if_missing=False)
    if not val["valid"]:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"error": "INVALID_DIRECTORY", "message": val["error"]}
        )
    return FolderSelectResponse(
        folder=val["path"],
        exists=val.get("exists", True),
        writable=True,
        free_space_mb=val["free_space_mb"]
    )


@router.post("/folder-open", dependencies=[Depends(get_current_user)])
def open_folder(request: OpenFolderRequest):
    """Opens the destination folder in Windows Explorer and brings window to front."""
    success = open_folder_in_explorer(request.folder)
    return {
        "success": success,
        "folder": request.folder,
        "message": "Windows Explorer launched successfully" if success else "Failed to launch Windows Explorer"
    }
