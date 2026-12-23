"""Recordings for "Nghe lại" on the progress page: only files the app created are served."""

from app.core import config
from app.services import recordings


def test_only_files_the_app_created_are_served(tmp_path, monkeypatch):
    monkeypatch.setattr(config, "ROOT_DIR", tmp_path)
    monkeypatch.setattr(config, "SAVE_AUDIO_DIR", "recordings")
    (tmp_path / "recordings").mkdir()
    good = "20261011-100000-000001.webm"
    (tmp_path / "recordings" / good).write_bytes(b"x")
    (tmp_path / "secret.txt").write_text("no")
    assert recordings.path_for(good) == tmp_path / "recordings" / good
    for bad in ["../secret.txt", r"..\secret.txt", "secret.txt", "20261011-100000-000002.webm", None]:
        assert recordings.path_for(bad) is None
    monkeypatch.setattr(config, "SAVE_AUDIO_DIR", "")
    assert recordings.path_for(good) is None
