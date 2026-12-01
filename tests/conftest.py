import sys
import pytest
import backend.config
import backend.downloader.queue_manager  # noqa: F401


@pytest.fixture(autouse=True)
def isolate_queue_state_file(tmp_path, monkeypatch):
    """Redirect QUEUE_STATE_FILE to tmp_path so tests never pollute .temp/queue_state.json."""
    qm_mod = sys.modules["backend.downloader.queue_manager"]
    isolated_state = tmp_path / "queue_state.json"
    monkeypatch.setattr(backend.config, "QUEUE_STATE_FILE", isolated_state)
    monkeypatch.setattr(qm_mod, "QUEUE_STATE_FILE", isolated_state)

    # Reset singleton queue_manager before & after each test
    qm = qm_mod.queue_manager
    qm.items = []
    qm.overall_status = "idle"
    qm.download_folder = ""
    yield
    if qm.worker_thread and qm.worker_thread.is_alive():
        qm.cancel_all()
        qm.worker_thread.join(timeout=2.0)
    qm.items = []
    qm.overall_status = "idle"
    qm.download_folder = ""
