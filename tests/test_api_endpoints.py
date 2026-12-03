import pytest
from fastapi.testclient import TestClient
from backend.main import app

client = TestClient(app)


@pytest.fixture
def auth_client():
    """Returns a TestClient authenticated via /api/auth/signup for protected route tests."""
    with TestClient(app) as c:
        resp = c.post(
            "/api/auth/signup",
            json={"email": "tester@gmail.com", "password": "password123"},
        )
        assert resp.status_code == 201
        yield c


def test_vercel_entrypoint_import():
    from api.index import app as vercel_app
    assert vercel_app is app


def test_health_check():
    response = client.get("/api/health")
    assert response.status_code == 200
    data = response.json()
    assert data["status"] == "ok"
    assert "ffmpeg_installed" in data
    assert data["version"] == "1.0.0"


def test_analyze_invalid_url(auth_client):
    response = auth_client.post("/api/analyze", json={
        "url": "https://example.com/video"
    })
    assert response.status_code == 400
    data = response.json()
    assert "detail" in data
    assert data["detail"]["error"] == "INVALID_URL"


def test_download_start_and_status(auth_client, tmp_path):
    response = auth_client.post("/api/download/start", json={
        "videos": [
            {
                "video_id": "test_v1",
                "index": 1,
                "quality": "1080p",
                "filename": "001 - Test 1.mp4",
                "title": "Test Video 1",
                "url": "https://youtube.com/watch?v=test_v1"
            }
        ],
        "download_folder": str(tmp_path),
        "existing_file_policy": "skip"
    })
    assert response.status_code == 200
    data = response.json()
    assert "queue_id" in data
    assert data["status"] == "started"
    assert data["total_videos"] == 1

    # Check status endpoint
    status_resp = auth_client.get("/api/download/status")
    assert status_resp.status_code == 200
    status_data = status_resp.json()
    assert "queue_items" in status_data
    assert "summary" in status_data


def test_download_start_without_folder_uses_staging(auth_client, tmp_path):
    """Omitting download_folder stages internally instead of writing to user Downloads."""
    from pathlib import Path
    from backend.downloader.queue_manager import queue_manager

    resp = auth_client.post("/api/download/start", json={
        "videos": [
            {
                "video_id": "test_v2",
                "index": 1,
                "quality": "360p",
                "filename": "001 - Staged.mp4",
                "title": "Staged Video",
                "url": "https://youtube.com/watch?v=test_v2"
            }
        ],
        "existing_file_policy": "skip"
    })
    assert resp.status_code == 200
    assert Path(queue_manager.download_folder).parent.name == "staging"
    assert "Downloads" not in Path(queue_manager.download_folder).parts


def test_folder_validate(auth_client, tmp_path):
    response = auth_client.post("/api/folder-validate", json={"folder": str(tmp_path)})
    assert response.status_code == 200
    data = response.json()
    assert data["exists"] is True
    assert data["writable"] is True
    assert data["free_space_mb"] > 0


def test_folder_validate_invalid(auth_client):
    response = auth_client.post("/api/folder-validate", json={"folder": "Z:\\NonExistentDrive_XYZ_123\\Subfolder"})
    assert response.status_code == 400
    data = response.json()
    assert "detail" in data


def test_filesystem_explorer_removed():
    """In-app filesystem browsing endpoints are removed for security and simplicity."""
    assert client.get("/api/filesystem/drives").status_code == 404
    assert client.get("/api/filesystem/quick-paths").status_code == 404
    assert client.post("/api/filesystem/list", json={"path": "."}).status_code == 404
    assert client.post("/api/filesystem/create-folder", json={"parent_path": ".", "folder_name": "x"}).status_code == 404


def test_download_completed_file_endpoint(auth_client, tmp_path):
    """Completed queue items can be streamed safely via /api/download/file/{item_id}."""
    from backend.downloader.queue_manager import queue_manager
    from backend.models.queue_item import QueueItem
    from backend.models.enums import DownloadStatus

    sample = tmp_path / "sample_video.mp4"
    sample.write_bytes(b"mp4-binary-payload")

    item = QueueItem(
        id="dl_test_item",
        playlist_index=1,
        video_id="jNQXAC9IVRw",
        title="Sample Video",
        url="https://www.youtube.com/watch?v=jNQXAC9IVRw",
        status=DownloadStatus.COMPLETED,
        filename="sample_video.mp4",
        download_folder=str(tmp_path),
    )
    queue_manager.items.append(item)
    try:
        resp = auth_client.get("/api/download/file/dl_test_item")
        assert resp.status_code == 200
        assert resp.content == b"mp4-binary-payload"
        assert "attachment" in resp.headers.get("content-disposition", "").lower()

        missing = auth_client.get("/api/download/file/nonexistent_id")
        assert missing.status_code == 404
    finally:
        queue_manager.items = [i for i in queue_manager.items if i.id != "dl_test_item"]
