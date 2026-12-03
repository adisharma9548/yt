import sys
import pytest
import backend.config
import backend.api.routes as routes_mod
import backend.downloader.queue_manager  # noqa: F401
from backend.auth.db import init_db
from backend.auth.security import login_rate_limiter


@pytest.fixture(autouse=True)
def isolate_queue_state_file(tmp_path, monkeypatch):
    """Redirect QUEUE_STATE_FILE, TEMP_DIR, and AUTH_DB_PATH to tmp_path so tests stay isolated."""
    qm_mod = sys.modules["backend.downloader.queue_manager"]
    isolated_state = tmp_path / "queue_state.json"
    isolated_temp = tmp_path / "temp"
    isolated_db = tmp_path / "app.db"
    isolated_temp.mkdir(parents=True, exist_ok=True)
    monkeypatch.setattr(backend.config, "QUEUE_STATE_FILE", isolated_state)
    monkeypatch.setattr(backend.config, "TEMP_DIR", isolated_temp)
    monkeypatch.setattr(backend.config, "AUTH_DB_PATH", isolated_db)
    monkeypatch.setattr(routes_mod, "TEMP_DIR", isolated_temp)
    monkeypatch.setattr(qm_mod, "QUEUE_STATE_FILE", isolated_state)

    login_rate_limiter.clear_all()
    init_db()

    # Reset singleton queue_manager before & after each test
    qm = qm_mod.queue_manager
    qm.items = []
    qm.overall_status = "idle"
    qm.download_folder = ""
    yield
    login_rate_limiter.clear_all()
    if qm.worker_thread and qm.worker_thread.is_alive():
        qm.cancel_all()
        qm.worker_thread.join(timeout=2.0)
    qm.items = []
    qm.overall_status = "idle"
    qm.download_folder = ""
