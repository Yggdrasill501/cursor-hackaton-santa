"""Reads the letter photo with Qwen2.5-VL on Ollama (santa-models, inside Santa's walls).

The photo goes to OLLAMA_HOST and nowhere else. Errors carry a fixed reason, never model output.
"""

import base64
import io
import json
import logging
import os
import time
from dataclasses import dataclass
from pathlib import Path

import httpx
from PIL import Image, ImageOps

log = logging.getLogger("perception.vision")

MODEL = "qwen2.5vl:7b"
TIMEOUT_S = 90.0
WARM_UP_TIMEOUT_S = 120.0
KEEP_ALIVE = "1h"  # keep Qwen in memory between captures
OPTIONS = {"temperature": 0, "num_ctx": 4096}
MAX_EDGE = 1280
JPEG_QUALITY = 85

PROMPT = (
    "This is a photo of a child's handwritten letter to Santa. "
    "Transcribe the letter exactly as written, keeping the original spelling, punctuation and capitalisation. "
    "Turn line breaks into single spaces. Leave out any word that is crossed out or scribbled over. "
    "Also give `wish`: the gift the child asks for, in at most 4 words, or an empty string if there is none. "
    "Answer only with JSON."
)
SCHEMA = {
    "type": "object",
    "properties": {"letter_text": {"type": "string"}, "wish": {"type": "string"}},
    "required": ["letter_text", "wish"],
}


class VisionError(Exception):
    """`reason` is safe to log: it never holds letter text."""

    def __init__(self, reason: str) -> None:
        super().__init__(reason)
        self.reason = reason


@dataclass(frozen=True)
class Reading:
    letter_text: str
    wish: str


def ollama_host() -> str:
    """OLLAMA_HOST as a base URL. Ollama's own CLI accepts "host:port", so add http:// if it is missing."""
    host = os.environ.get("OLLAMA_HOST", "").strip() or "http://localhost:11434"
    if "://" not in host:
        host = f"http://{host}"
    return host.rstrip("/")


def prepare_image(path: Path) -> bytes:
    """EXIF-rotate, shrink to a 1280 px long edge, re-encode as JPEG 85. All in memory."""
    try:
        with Image.open(path) as img:
            img = ImageOps.exif_transpose(img).convert("RGB")
            img.thumbnail((MAX_EDGE, MAX_EDGE))
            buf = io.BytesIO()
            img.save(buf, format="JPEG", quality=JPEG_QUALITY)
            return buf.getvalue()
    except Exception as exc:
        raise VisionError("bad image") from exc


async def read_letter(jpeg: bytes, client: httpx.AsyncClient) -> Reading:
    body = {
        "model": MODEL,
        "stream": False,
        "format": SCHEMA,
        "keep_alive": KEEP_ALIVE,
        "options": dict(OPTIONS),
        "messages": [
            {
                "role": "user",
                "content": PROMPT,
                "images": [base64.b64encode(jpeg).decode("ascii")],
            }
        ],
    }
    try:
        res = await client.post(
            f"{ollama_host()}/api/chat", json=body, timeout=TIMEOUT_S
        )
    except httpx.TimeoutException as exc:
        raise VisionError(f"vision timeout after {TIMEOUT_S:.0f} s") from exc
    except httpx.HTTPError as exc:
        raise VisionError("vision unavailable") from exc
    finally:
        body.clear()
    if res.status_code != 200:
        raise VisionError("vision unavailable")
    try:
        content = json.loads(res.json()["message"]["content"])
        letter_text = content["letter_text"]
        wish = content.get("wish", "")
        if not isinstance(letter_text, str) or not isinstance(wish, str):
            raise TypeError
    except Exception as exc:
        raise VisionError("vision returned no letter") from exc
    # Qwen keeps the line breaks despite the prompt; collapse them here.
    letter_text = " ".join(letter_text.split())
    if not letter_text:
        raise VisionError("vision returned no letter")
    return Reading(letter_text=letter_text, wish=" ".join(wish.split()))


async def warm_up(client: httpx.AsyncClient | None = None) -> None:
    """Load Qwen on Ollama with a tiny text-only chat, so the first capture doesn't pay for it. Never raises."""
    body = {
        "model": MODEL,
        "stream": False,
        "keep_alive": KEEP_ALIVE,
        "options": {**OPTIONS, "num_predict": 1},
        "messages": [{"role": "user", "content": "Hi"}],
    }
    started = time.monotonic()
    try:
        if client is not None:
            res = await client.post(
                f"{ollama_host()}/api/chat", json=body, timeout=WARM_UP_TIMEOUT_S
            )
        else:
            async with httpx.AsyncClient() as own:
                res = await own.post(
                    f"{ollama_host()}/api/chat", json=body, timeout=WARM_UP_TIMEOUT_S
                )
    except Exception as exc:  # noqa: BLE001 - a warm-up failure must not stop startup
        log.warning("qwen warm-up failed: %s", type(exc).__name__)
        return
    if res.status_code != 200:
        log.warning("qwen warm-up failed: HTTP %d", res.status_code)
        return
    log.info("qwen warmed up in %.1f s", time.monotonic() - started)
