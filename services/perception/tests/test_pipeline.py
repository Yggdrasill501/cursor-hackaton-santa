import asyncio
import json
import logging
import shutil
from datetime import UTC, datetime
from pathlib import Path

import httpx
import pytest

import pipeline
from pipeline import Capture
from tests.stubs import StubGliner

FIXTURES = Path(__file__).parents[1] / "fixtures"
QWEN_TEXT = (
    "Dear Santa\nMy name is Peter Theil\nI am 7 years old\nI was nice this year\n"
    "(I did talk about anti-christ\na little)\nPlease can I get\nRobotic toy army?\n"
    "I live on the west st. NY\nLove, Peter"
)
PETER = StubGliner(("Peter Theil", "person"))


@pytest.fixture(autouse=True)
def env(monkeypatch):
    monkeypatch.setenv("OLLAMA_HOST", "http://models.test:11434")
    monkeypatch.setenv("API_URL", "http://api.test")
    monkeypatch.setenv("INTAKE_SECRET", "s3cret")

    async def no_sleep(_s):
        return None

    monkeypatch.setattr(pipeline.asyncio, "sleep", no_sleep)


@pytest.fixture
def capture(tmp_path) -> Capture:
    letter = tmp_path / "letter.jpg"
    shutil.copy(FIXTURES / "prop-letter.jpg", letter)
    return Capture(
        id="3f2a" + "0" * 28,
        dir=tmp_path,
        letter_path=letter,
        received_at=datetime.now(UTC),
    )


class Fake:
    """Stands in for Ollama and apps/api."""

    def __init__(
        self,
        capture: Capture,
        *,
        qwen=None,
        intake_status=200,
        ollama_down=False,
        intake_error=None,
    ):
        self.capture = capture
        self.qwen = (
            qwen
            if qwen is not None
            else {"letter_text": QWEN_TEXT, "wish": "Robotic toy army"}
        )
        self.intake_status = (
            list(intake_status) if isinstance(intake_status, list) else [intake_status]
        )
        self.ollama_down = ollama_down
        self.intake_error = intake_error
        self.intakes: list[dict] = []
        self.photo_existed_at_intake: list[bool] = []
        self.images_sent = 0

    def handler(self, request: httpx.Request) -> httpx.Response:
        if request.url.host == "models.test":
            if self.ollama_down:
                raise httpx.ConnectError("connection refused", request=request)
            body = json.loads(request.content)
            self.images_sent += len(body["messages"][0]["images"])
            return httpx.Response(
                200, json={"message": {"content": json.dumps(self.qwen)}}
            )
        assert request.url == "http://api.test/intake"
        assert request.headers["x-intake-key"] == "s3cret"
        self.photo_existed_at_intake.append(self.capture.letter_path.exists())
        self.intakes.append(json.loads(request.content))
        if self.intake_error is not None:
            raise self.intake_error("intake down", request=request)
        status = (
            self.intake_status.pop(0)
            if len(self.intake_status) > 1
            else self.intake_status[0]
        )
        if status != 200:
            return httpx.Response(status, json={"error": "nope"})
        return httpx.Response(
            200,
            json={
                "request_id": 1,
                "subject_token": "[[CHILD_7]]",
                "text_with_tokens": "…",
            },
        )

    def run(self, detector=PETER):
        async def go():
            async with httpx.AsyncClient(
                transport=httpx.MockTransport(self.handler)
            ) as client:
                await pipeline.process_capture(
                    self.capture, client=client, detector=detector
                )

        asyncio.run(go())


def test_happy_path_posts_tokens_ready_intake_after_deleting_the_photo(capture, caplog):
    caplog.set_level(logging.INFO)
    fake = Fake(capture)
    fake.run()

    assert fake.images_sent == 1
    assert fake.photo_existed_at_intake == [False]
    [body] = fake.intakes
    text = body["text"]
    assert text == " ".join(QWEN_TEXT.split())
    assert [(e["text"], e["type"]) for e in body["entities"]] == [
        ("Peter Theil", "CHILD"),
        ("west st.", "ADDRESS"),
        ("NY", "CITY"),
        ("Peter", "CHILD"),
    ]
    assert all(text[e["start"] : e["end"]] == e["text"] for e in body["entities"])
    assert body["source"] == "drone"
    assert body["attrs"] == {"age_band": "6-8", "wish": "Robotic toy army"}
    assert body["capture"] == {"audio_seconds": 0, "frames": 1, "raw_deleted": True}
    assert "request 1, subject [[CHILD_7]], 4 entities" in caplog.text


def test_logs_hold_no_letter_text(capture, caplog):
    caplog.set_level(logging.DEBUG)
    Fake(capture).run()
    for secret in ("Peter", "Theil", "west", "Robotic", "Santa"):
        assert secret not in caplog.text


def test_ollama_down_deletes_the_photo_and_sends_nothing(capture, caplog):
    fake = Fake(capture, ollama_down=True)
    fake.run()
    assert "capture 3f2a… failed: vision unavailable, rescan" in caplog.text
    assert not capture.letter_path.exists()
    assert fake.intakes == []


def test_bad_image(capture, caplog):
    capture.letter_path.write_bytes(b"\xff\xd8\xff not really a jpeg")
    fake = Fake(capture)
    fake.run()
    assert "failed: bad image" in caplog.text
    assert not capture.letter_path.exists()
    assert fake.images_sent == 0 and fake.intakes == []


def test_empty_reading(capture, caplog):
    fake = Fake(capture, qwen={"letter_text": "  \n ", "wish": ""})
    fake.run()
    assert "failed: vision returned no letter" in caplog.text
    assert fake.intakes == []


def test_no_child_never_reaches_intake(capture, caplog):
    fake = Fake(capture)
    fake.run(detector=StubGliner())
    assert "failed: no child found" in caplog.text
    assert fake.intakes == []


def test_wish_naming_the_child_is_left_out(capture):
    fake = Fake(capture, qwen={"letter_text": QWEN_TEXT, "wish": "robots like Peter's"})
    fake.run()
    assert fake.intakes[0]["attrs"] == {"age_band": "6-8"}


def test_intake_4xx_is_not_retried(capture, caplog):
    fake = Fake(capture, intake_status=401)
    fake.run()
    assert len(fake.intakes) == 1
    assert "failed: intake failed: 401" in caplog.text


def test_intake_5xx_is_retried_twice(capture, caplog):
    fake = Fake(capture, intake_status=[503, 503, 200])
    fake.run()
    assert len(fake.intakes) == 3
    assert "failed" not in caplog.text

    fake = Fake(capture, intake_status=503)
    capture.letter_path.write_bytes((FIXTURES / "prop-letter.jpg").read_bytes())
    fake.run()
    assert len(fake.intakes) == 3
    assert "failed: intake failed: 503" in caplog.text


def test_intake_connect_error_is_retried(capture, caplog):
    fake = Fake(capture, intake_error=httpx.ConnectError)
    fake.run()
    assert len(fake.intakes) == 3
    assert "capture 3f2a… failed: intake failed: network error, rescan" in caplog.text


def test_intake_read_timeout_is_not_retried(capture, caplog):
    """The request may already have landed; a retry could create a second letter."""
    fake = Fake(capture, intake_error=httpx.ReadTimeout)
    fake.run()
    assert len(fake.intakes) == 1
    assert "failed: intake failed: timeout after 10 s" in caplog.text
