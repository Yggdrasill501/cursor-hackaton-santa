import logging

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

import capture

CODE = "1234"
JPEG = b"\xff\xd8\xff\xe0" + b"\x00" * 64


@pytest.fixture
def captures_dir(tmp_path, monkeypatch):
    folder = tmp_path / "captures"
    folder.mkdir()
    monkeypatch.setattr(capture, "CAPTURES_DIR", folder)
    return folder


@pytest.fixture
def client(captures_dir, monkeypatch):
    monkeypatch.setenv("CAPTURE_SECRET", CODE)
    monkeypatch.setattr(capture, "WRONG_CODE_DELAY_S", 0)
    monkeypatch.setattr(capture, "state", capture._State())
    app = FastAPI()
    app.include_router(capture.router)
    with TestClient(app) as c:
        yield c


def send(client, files=None, headers=None):
    return client.post(
        "/capture",
        files=files
        if files is not None
        else {"letter": ("letter.jpg", JPEG, "image/jpeg")},
        headers={"x-capture-code": CODE, **(headers or {})},
    )


def test_hand_off_runs_the_pipeline_then_clears_busy_and_the_folder(
    client, captures_dir, monkeypatch
):
    seen = []

    async def fake_pipeline(item):
        seen.append((item.letter_path.read_bytes(), capture.state.busy == item.id))

    monkeypatch.setattr(capture.pipeline, "process_capture", fake_pipeline)
    res = send(client)
    assert res.status_code == 202
    assert seen == [(JPEG, True)]
    assert capture.state.busy is None
    assert list(captures_dir.iterdir()) == []


def test_pipeline_raising_still_clears_busy_and_the_folder(
    client, captures_dir, monkeypatch, caplog
):
    async def boom(_item):
        raise RuntimeError("Peter Theil, west st.")

    monkeypatch.setattr(capture.pipeline, "process_capture", boom)
    res = send(client)
    assert res.status_code == 202
    assert capture.state.busy is None
    assert list(captures_dir.iterdir()) == []
    assert "pipeline raised: RuntimeError" in caplog.text
    assert "Peter" not in caplog.text and "Traceback" not in caplog.text


def test_mkdtemp_failing_clears_busy(client, monkeypatch):
    def no_space(*_a, **_k):
        raise OSError("disk full")

    monkeypatch.setattr(capture.tempfile, "mkdtemp", no_space)
    res = send(client)
    assert res.status_code == 500
    assert capture.state.busy is None


def test_busy_gets_409(client):
    capture.state.busy = "someone-else"
    res = send(client)
    assert res.status_code == 409
    assert res.json() == {"error": "busy"}
    assert capture.state.busy == "someone-else"


def test_missing_letter_gets_422(client, captures_dir):
    res = send(client, files={"other": ("x.jpg", JPEG, "image/jpeg")})
    assert res.status_code == 422
    assert res.json() == {"error": "letter"}
    assert capture.state.busy is None
    assert list(captures_dir.iterdir()) == []


def test_not_a_jpeg_gets_422(client, captures_dir):
    res = send(client, files={"letter": ("letter.jpg", b"GIF89a....", "image/jpeg")})
    assert res.status_code == 422
    assert list(captures_dir.iterdir()) == []


def test_declared_oversize_gets_413(client, captures_dir):
    res = send(client, headers={"content-length": str(capture.MAX_LETTER_BYTES * 2)})
    assert res.status_code == 413
    assert res.json() == {"error": "letter_too_large"}
    assert capture.state.busy is None
    assert list(captures_dir.iterdir()) == []


def test_streamed_oversize_gets_413(client, captures_dir, monkeypatch):
    monkeypatch.setattr(capture, "MAX_LETTER_BYTES", 1024)
    big = JPEG + b"\x00" * 4096
    res = send(client, files={"letter": ("letter.jpg", big, "image/jpeg")})
    assert res.status_code == 413
    assert capture.state.busy is None
    assert list(captures_dir.iterdir()) == []


def test_wrong_code_gets_401(client):
    res = client.post("/capture/verify", headers={"x-capture-code": "0000"})
    assert res.status_code == 401
    assert (
        client.post("/capture/verify", headers={"x-capture-code": CODE}).status_code
        == 204
    )


def test_locks_after_20_wrong_codes(client, caplog):
    caplog.set_level(logging.WARNING)
    for _ in range(capture.MAX_FAILED_CODES):
        res = client.post("/capture/verify", headers={"x-capture-code": "0000"})
        assert res.status_code == 401
    assert (
        client.post("/capture/verify", headers={"x-capture-code": CODE}).status_code
        == 423
    )
    assert send(client).status_code == 423
    assert "capture locked after 20 wrong codes" in caplog.text
    assert CODE not in caplog.text
