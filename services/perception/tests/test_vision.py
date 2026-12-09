import asyncio
import json
import logging

import httpx
import pytest

from perception import vision


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("100.64.0.7:11434", "http://100.64.0.7:11434"),
        ("http://100.64.0.7:11434/", "http://100.64.0.7:11434"),
        ("https://models.example/", "https://models.example"),
        ("", "http://localhost:11434"),
    ],
)
def test_ollama_host_is_normalised(monkeypatch, raw, expected):
    monkeypatch.setenv("OLLAMA_HOST", raw)
    assert vision.ollama_host() == expected


def run_with(handler, coro_fn):
    async def go():
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
            return await coro_fn(client)

    return asyncio.run(go())


def test_read_letter_keeps_qwen_loaded_with_a_fixed_context(monkeypatch):
    monkeypatch.setenv("OLLAMA_HOST", "models.test:11434")
    bodies = []

    def handler(request: httpx.Request) -> httpx.Response:
        assert str(request.url) == "http://models.test:11434/api/chat"
        bodies.append(json.loads(request.content))
        content = json.dumps({"letter_text": "Dear\nSanta", "wish": ""})
        return httpx.Response(200, json={"message": {"content": content}})

    reading = run_with(handler, lambda c: vision.read_letter(b"jpeg", c))
    assert reading.letter_text == "Dear Santa"
    [body] = bodies
    assert body["keep_alive"] == "1h"
    assert body["options"] == {"temperature": 0, "num_ctx": 4096}


def test_warm_up_is_text_only_and_never_raises(monkeypatch, caplog):
    monkeypatch.setenv("OLLAMA_HOST", "models.test:11434")
    bodies = []

    def ok(request: httpx.Request) -> httpx.Response:
        bodies.append(json.loads(request.content))
        return httpx.Response(200, json={"message": {"content": "Hi"}})

    run_with(ok, vision.warm_up)
    [body] = bodies
    assert body["model"] == vision.MODEL and body["keep_alive"] == "1h"
    assert all("images" not in m for m in body["messages"])

    def down(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("refused: secret detail", request=request)

    caplog.set_level(logging.WARNING)
    run_with(down, vision.warm_up)
    assert "qwen warm-up failed: ConnectError" in caplog.text
    assert "secret detail" not in caplog.text
