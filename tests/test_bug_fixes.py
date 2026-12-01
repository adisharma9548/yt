import pytest
from pathlib import Path
from fastapi.testclient import TestClient
from backend.main import app
from backend.services.youtube_service import youtube_service
from backend.services.ffmpeg_service import ffmpeg_service
from backend.services.filesystem_service import validate_download_directory
from backend.downloader.queue_manager import QueueManager
from backend.models.enums import DownloadStatus, ExistingFilePolicy
from backend.utils.url_validator import (
    extract_video_id,
    extract_playlist_id,
    parse_youtube_url,
)
from backend.utils.filename_sanitizer import sanitize_filename

client = TestClient(app)


def test_single_video_url_format():
    """Verify single video URL does not contain errant 'f' prefix before video ID."""
    raw_info = {
        "id": "dQw4w9WgXcQ",
        "title": "Never Gonna Give You Up",
        "uploader": "Rick Astley",
        "duration": 212,
        "formats": []
    }
    processed = youtube_service._process_single_video(raw_info, "https://youtube.com/watch?v=dQw4w9WgXcQ")
    video = processed["videos"][0]
    assert video["url"] == "https://www.youtube.com/watch?v=dQw4w9WgXcQ"
    assert "v=fdQw" not in video["url"]


def test_live_url_extraction():
    """Verify /live/ URLs are properly recognized and video ID extracted."""
    live_url = "https://www.youtube.com/live/dQw4w9WgXcQ"
    assert extract_video_id(live_url) == "dQw4w9WgXcQ"
    parsed = parse_youtube_url(live_url)
    assert parsed["valid"] is True
    assert parsed["type"] == "video"
    assert parsed["video_id"] == "dQw4w9WgXcQ"


def test_short_playlist_ids():
    """Verify short playlist IDs (e.g. WL, LL, RD mixes) are extracted."""
    assert extract_playlist_id("https://www.youtube.com/playlist?list=WL") == "WL"
    assert extract_playlist_id("https://www.youtube.com/playlist?list=LL") == "LL"
    assert extract_playlist_id("https://www.youtube.com/playlist?list=RDCLAK5uy_k") == "RDCLAK5uy_k"


def test_filename_sanitization_in_queue_manager():
    """Verify QueueManager.add_item sanitizes filenames with illegal Windows chars."""
    qm = QueueManager()
    qm.items = []
    item = qm.add_item({
        "title": "Video: The <Best> *Show*?",
        "video_id": "abc12345678",
        "filename": "001 - Video: The <Best> *Show*?.mp4"
    })
    assert ":" not in item.filename
    assert "<" not in item.filename
    assert ">" not in item.filename
    assert "?" not in item.filename
    assert "*" not in item.filename
    assert item.filename.endswith(".mp4")


def test_health_check_returns_default_folder():
    """Verify /api/health returns default_download_dir and free_space_mb."""
    response = client.get("/api/health")
    assert response.status_code == 200
    data = response.json()
    assert "default_download_dir" in data
    assert data["default_download_dir"] is not None
    assert "free_space_mb" in data
    assert data["free_space_mb"] is not None


def test_crash_recovery_in_load_state(tmp_path, monkeypatch):
    """Verify that a crashed state with 'downloading' recovers to 'paused' and WAITING."""
    import sys
    import backend.downloader.queue_manager
    qm_mod = sys.modules["backend.downloader.queue_manager"]
    test_state_file = tmp_path / "test_queue_state.json"
    monkeypatch.setattr(qm_mod, "QUEUE_STATE_FILE", test_state_file)

    # Simulate crashed persisted state
    import json
    crashed_data = {
        "queue_id": "q_crash_test",
        "overall_status": "downloading",
        "download_folder": str(tmp_path),
        "existing_file_policy": "skip",
        "items": [
            {
                "id": "v1",
                "playlist_index": 1,
                "video_id": "vid1",
                "title": "Video 1",
                "url": "https://youtube.com/watch?v=vid1",
                "status": "downloading",
                "quality": "1080p",
                "filename": "001 - Video 1.mp4",
                "download_folder": str(tmp_path),
                "progress": {"percentage": 45.0, "bytes_downloaded": 1000, "total_bytes": 2200}
            }
        ]
    }
    test_state_file.write_text(json.dumps(crashed_data), encoding="utf-8")

    qm = QueueManager()
    qm.load_state()

    assert qm.overall_status == "paused"
    assert qm.items[0].status == DownloadStatus.WAITING


def test_playlist_contiguous_indices_with_deleted_entries():
    """Verify playlist entries produce contiguous 1..N indices even if some entries are None."""
    raw_playlist = {
        "id": "PL12345",
        "title": "Test Playlist",
        "uploader": "Test Channel",
        "entries": [
            None,  # deleted video
            {"id": "v1", "title": "First Valid", "duration": 120},
            None,  # private video
            {"id": "v2", "title": "Second Valid", "duration": 180},
        ]
    }
    res = youtube_service._process_playlist(raw_playlist, "https://youtube.com/playlist?list=PL12345")
    assert res["video_count"] == 2
    assert res["videos"][0]["index"] == 1
    assert res["videos"][1]["index"] == 2


def test_best_available_size_mapping():
    """Verify 'Best Available' is mapped in sizes for both playlist and single video."""
    raw_info = {
        "id": "abc12345678",
        "title": "Test Single",
        "duration": 60,
        "formats": []
    }
    res_single = youtube_service._process_single_video(raw_info, "https://youtube.com/watch?v=abc12345678")
    assert "Best Available" in res_single["videos"][0]["quality_sizes"]

    raw_playlist = {
        "id": "PL12345",
        "title": "Test Playlist",
        "entries": [raw_info]
    }
    res_pl = youtube_service._process_playlist(raw_playlist, "https://youtube.com/playlist?list=PL12345")
    assert "Best Available" in res_pl["videos"][0]["quality_sizes"]


def test_save_state_is_atomic(tmp_path, monkeypatch):
    """save_state writes via a temp file + os.replace and leaves no .tmp file behind."""
    import json
    import sys
    import backend.downloader.queue_manager  # noqa: F401  (ensures module is loaded)
    qm = sys.modules["backend.downloader.queue_manager"]

    state_file = tmp_path / "queue_state.json"
    monkeypatch.setattr(qm, "QUEUE_STATE_FILE", state_file)
    qm.queue_manager.save_state()

    assert state_file.exists()
    assert not (tmp_path / "queue_state.json.tmp").exists()
    data = json.loads(state_file.read_text(encoding="utf-8"))
    assert "queue_id" in data and "items" in data


def test_native_path_separator_matches_os():
    """Folder paths use backslashes only on Windows, so Linux/macOS paths stay valid."""
    import os
    from backend.services.filesystem_service import _native

    expected = "a\\b" if os.name == "nt" else "a/b"
    assert _native("a/b") == expected


def test_schemeless_youtube_urls_accepted():
    """Schemeless youtube.com and youtu.be URLs are normalized consistently with frontend validation."""
    from backend.utils.url_validator import is_youtube_url

    assert is_youtube_url("youtube.com/watch?v=jNQXAC9IVRw") is True
    assert is_youtube_url("www.youtube.com/playlist?list=PLey1_WZ1RUqg") is True
    assert is_youtube_url("youtu.be/jNQXAC9IVRw") is True
    assert is_youtube_url("ftp://youtube.com/watch?v=jNQXAC9IVRw") is False
    parsed = parse_youtube_url("youtube.com/watch?v=jNQXAC9IVRw")
    assert parsed["valid"] is True
    assert parsed["normalized_url"] == "https://youtube.com/watch?v=jNQXAC9IVRw"


def test_empty_playlist_returns_error():
    """Playlists with only deleted/private (None) entries return VIDEO_UNAVAILABLE instead of 0 videos."""
    raw_playlist = {
        "id": "PL_EMPTY",
        "title": "Empty Playlist",
        "entries": [None, None],
    }
    res = youtube_service._process_playlist(raw_playlist, "https://www.youtube.com/playlist?list=PL_EMPTY")
    assert res["success"] is False
    assert res["error"] == "VIDEO_UNAVAILABLE"


def test_validate_folder_does_not_create_partial_dirs(tmp_path):
    """Validating a non-existent folder without create_if_missing must not create directories on disk."""
    from backend.services.filesystem_service import validate_download_directory

    candidate = tmp_path / "partial_a" / "partial_b"
    res = validate_download_directory(str(candidate), create_if_missing=False)
    assert res["valid"] is True
    assert res["exists"] is False
    assert not candidate.exists()
    assert not (tmp_path / "partial_a").exists()

    # Whitespace-only paths must be rejected
    blank = validate_download_directory("   ")
    assert blank["valid"] is False


def test_resume_after_crash_recovery_starts_worker(tmp_path, monkeypatch):
    """QueueManager.resume() spawns a worker thread when recovering a paused queue with waiting items."""
    import sys
    import time
    import backend.downloader.queue_manager  # noqa: F401
    qm_mod = sys.modules["backend.downloader.queue_manager"]
    monkeypatch.setattr(qm_mod, "QUEUE_STATE_FILE", tmp_path / "recover_state.json")

    qm = QueueManager()
    qm.items = []
    qm.overall_status = "paused"
    qm.pause_event.clear()
    qm.add_item({
        "video_id": "jNQXAC9IVRw",
        "title": "Me at the zoo",
        "filename": "Me at the zoo.mp4",
        "download_folder": str(tmp_path),
    })

    # Pre-create file so worker completes immediately via SKIP without network access
    (tmp_path / "Me at the zoo.mp4").write_bytes(b"mock mp4 data")
    qm.existing_file_policy = ExistingFilePolicy.SKIP

    assert qm.resume() is True
    assert qm.worker_thread is not None
    qm.worker_thread.join(timeout=3.0)
    assert qm.overall_status == "completed"
    assert qm.items[0].status == DownloadStatus.SKIPPED


def test_existing_file_policy_ask_uses_unique_filename(tmp_path, monkeypatch):
    """ExistingFilePolicy.ASK preserves existing file and downloads to a uniquely numbered filename."""
    from backend.downloader.download_worker import DownloadWorker
    from backend.downloader.progress_tracker import ProgressTracker
    from backend.models.queue_item import QueueItem

    existing = tmp_path / "001 - Demo.mp4"
    existing.write_bytes(b"original")

    worker = DownloadWorker(progress_tracker=ProgressTracker())

    def fake_exec(item, final_file_path, overwrite=False):
        final_file_path.write_bytes(b"new download")
        return True

    monkeypatch.setattr(worker, "_execute_yt_dlp", fake_exec)

    item = QueueItem(
        id="ask_1",
        playlist_index=1,
        video_id="abc12345678",
        title="Demo",
        url="https://www.youtube.com/watch?v=abc12345678",
        filename="001 - Demo.mp4",
        download_folder=str(tmp_path),
    )
    ok = worker.download_item(item, existing_file_policy=ExistingFilePolicy.ASK)
    assert ok is True
    assert item.filename == "001 - Demo (1).mp4"
    assert existing.read_bytes() == b"original"
    assert (tmp_path / "001 - Demo (1).mp4").read_bytes() == b"new download"


def test_progress_tracker_resets_zero_speed():
    """ProgressTracker updates speed_mbps to 0.0 when speed_bytes=0 is reported."""
    from backend.downloader.progress_tracker import ProgressTracker
    from backend.models.queue_item import QueueItem

    tracker = ProgressTracker()
    item = QueueItem(id="p1", playlist_index=1, video_id="v1", title="T", url="https://youtube.com/watch?v=v1")
    tracker.update_item_progress(item, 500, 1000, speed_bytes=2 * 1024 * 1024)
    assert item.progress.speed_mbps == 2.0
    tracker.update_item_progress(item, 500, 1000, speed_bytes=0)
    assert item.progress.speed_mbps == 0.0


def test_root_status_supports_get_and_head():
    """Root `/` responds 200 OK for both GET and HEAD health probes (e.g. Render)."""
    res_get = client.get("/")
    assert res_get.status_code == 200
    assert res_get.json()["status"] == "ok"

    res_head = client.head("/")
    assert res_head.status_code == 200


def test_classify_bot_verification_error_and_analyze_surfacing(monkeypatch):
    """yt-dlp bot-verification errors surface BOT_VERIFICATION_REQUIRED instead of private-video error."""
    from backend.services.youtube_service import _classify_ytdlp_error

    classified = _classify_ytdlp_error(
        "ERROR: [youtube] dQw4w9WgXcQ: Sign in to confirm you’re not a bot. Use --cookies-from-browser or --cookies for the authentication."
    )
    assert classified["success"] is False
    assert classified["error"] == "BOT_VERIFICATION_REQUIRED"

    class FakeYDL:
        def __init__(self, opts):
            self.opts = opts

        def __enter__(self):
            return self

        def __exit__(self, exc_type, exc, tb):
            return False

        def extract_info(self, url, download=False):
            self.opts["logger"].error(
                "ERROR: [youtube] dQw4w9WgXcQ: Sign in to confirm you're not a bot."
            )
            return None

    import yt_dlp

    monkeypatch.setattr(yt_dlp, "YoutubeDL", FakeYDL)
    result = youtube_service.analyze_url("https://www.youtube.com/watch?v=dQw4w9WgXcQ")
    assert result["success"] is False
    assert result["error"] == "BOT_VERIFICATION_REQUIRED"


def test_get_ytdlp_cookiefile_env_modes(tmp_path, monkeypatch):
    """get_ytdlp_cookiefile resolves YTDLP_COOKIES_FILE and materializes YTDLP_COOKIES_CONTENT."""
    import backend.config as cfg

    monkeypatch.delenv("YTDLP_COOKIES_FILE", raising=False)
    monkeypatch.delenv("YTDLP_COOKIES_CONTENT", raising=False)
    monkeypatch.setattr(cfg, "TEMP_DIR", tmp_path)

    assert cfg.get_ytdlp_cookiefile() is None

    cookie_path = tmp_path / "custom_cookies.txt"
    cookie_path.write_text("# Netscape HTTP Cookie File\n", encoding="utf-8")
    monkeypatch.setenv("YTDLP_COOKIES_FILE", str(cookie_path))
    assert cfg.get_ytdlp_cookiefile() == str(cookie_path)

    monkeypatch.delenv("YTDLP_COOKIES_FILE", raising=False)
    monkeypatch.setenv("YTDLP_COOKIES_CONTENT", "# Netscape HTTP Cookie File\\n.youtube.com\tTRUE\t/\tTRUE\t0\tTEST\t1\n")
    materialized = cfg.get_ytdlp_cookiefile()
    assert materialized == str(tmp_path / "yt_cookies.txt")
    content = (tmp_path / "yt_cookies.txt").read_text(encoding="utf-8")
    assert ".youtube.com" in content
    assert "\\n" not in content
