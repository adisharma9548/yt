import os
from pathlib import Path
from typing import Dict, Any, List
from fastapi import APIRouter, HTTPException, status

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
    QuickPathItem,
    SystemDriveItem,
    DirectoryListRequest,
    DirectoryListResponse,
    CreateFolderRequest,
    CreateFolderResponse,
)
from ..services.youtube_service import youtube_service
from ..services.ffmpeg_service import ffmpeg_service
from ..services.filesystem_service import (
    validate_download_directory,
    open_folder_in_explorer,
    get_system_drives,
    get_quick_access_paths,
    list_directory_contents,
    create_directory,
)
from ..downloader.queue_manager import queue_manager
from ..models.enums import ExistingFilePolicy
from ..utils.logger import logger
from ..utils.subprocess_runner import run_command_safe
from ..config import DEFAULT_DOWNLOAD_DIR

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


@router.post("/analyze", response_model=AnalyzeResponse)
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


@router.post("/download/start", response_model=StartDownloadResponse)
def start_download(request: StartDownloadRequest):
    """Initializes and begins downloading the requested video queue."""
    if not request.videos:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"error": "NO_VIDEOS", "message": "No videos provided in download request."}
        )

    # Validate destination directory (create target folder only when download actually starts)
    val = validate_download_directory(request.download_folder, create_if_missing=True)
    if not val["valid"]:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"error": "INVALID_DIRECTORY", "message": val["error"]}
        )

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
        download_folder=val["path"],
        existing_file_policy=policy
    )

    return StartDownloadResponse(
        queue_id=queue_id,
        status="started",
        total_videos=len(items_data),
        estimated_total_size_mb=total_est
    )


@router.get("/download/status")
def get_download_status():
    """Returns real-time queue status, current video progress, and summary."""
    return queue_manager.get_status_response()


@router.post("/download/pause")
def pause_download(request: QueueActionRequest):
    """Pauses the download queue."""
    paused = queue_manager.pause()
    return {
        "status": "paused" if paused else queue_manager.overall_status,
        "message": "Download paused. Can be resumed."
    }


@router.post("/download/resume")
def resume_download(request: QueueActionRequest):
    """Resumes the download queue."""
    resumed = queue_manager.resume()
    return {
        "status": "resumed" if resumed else queue_manager.overall_status,
        "message": "Download resumed."
    }


@router.post("/download/cancel")
def cancel_current_video(request: QueueActionRequest):
    """Cancels the current video and skips to the next video."""
    res = queue_manager.cancel_current()
    return {
        "status": "cancelled",
        "cancelled_item": res["cancelled_item"],
        "next_item": res["next_item"]
    }


@router.post("/download/cancel-all")
def cancel_entire_queue(request: QueueActionRequest):
    """Cancels all pending and in-progress downloads."""
    count = queue_manager.cancel_all()
    return {
        "status": "queue_cancelled",
        "total_cancelled": count
    }


@router.post("/download/retry-failed")
def retry_failed_videos(request: QueueActionRequest):
    """Retries only the failed videos in the current queue."""
    new_qid = queue_manager.retry_failed()
    failed_count = sum(1 for i in queue_manager.items if i.status.value in ("waiting", "downloading"))
    return {
        "status": "retrying",
        "retry_count": failed_count,
        "new_queue_id": new_qid
    }


@router.get("/filesystem/drives", response_model=List[SystemDriveItem])
def list_drives():
    """Returns detected system drives with disk space metrics."""
    return get_system_drives()


@router.get("/filesystem/quick-paths", response_model=List[QuickPathItem])
def list_quick_paths():
    """Returns user's common directory shortcuts (Downloads, Videos, Desktop, etc.)."""
    return get_quick_access_paths()


@router.post("/filesystem/list", response_model=DirectoryListResponse)
def list_directory(request: DirectoryListRequest):
    """Lists subdirectories and breadcrumbs for the in-app interactive file explorer."""
    result = list_directory_contents(request.path)
    return DirectoryListResponse(**result)


@router.post("/filesystem/create-folder", response_model=CreateFolderResponse)
def make_folder(request: CreateFolderRequest):
    """Creates a new folder in the specified directory."""
    result = create_directory(request.parent_path, request.folder_name)
    return CreateFolderResponse(**result)


@router.post("/folder-select", response_model=FolderSelectResponse)
def select_folder(request: FolderSelectRequest):
    """Opens native Windows folder picker dialog via clean subprocess."""
    import sys
    from ..config import BASE_DIR
    pick_script = BASE_DIR / "utils" / "pick_folder.py"

    title = request.title or "Choose download folder"
    initial_dir = request.initial_folder if (request.initial_folder and Path(request.initial_folder).exists()) else str(DEFAULT_DOWNLOAD_DIR)
    rc, stdout, stderr = run_command_safe(
        [sys.executable, str(pick_script), title, initial_dir],
        timeout_seconds=90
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


@router.post("/folder-validate", response_model=FolderSelectResponse)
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


@router.post("/folder-open")
def open_folder(request: OpenFolderRequest):
    """Opens the destination folder in Windows Explorer and brings window to front."""
    success = open_folder_in_explorer(request.folder)
    return {
        "success": success,
        "folder": request.folder,
        "message": "Windows Explorer launched successfully" if success else "Failed to launch Windows Explorer"
    }
