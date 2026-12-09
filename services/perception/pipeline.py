"""Perception pipeline (specs/perception): read the letter, delete the photo, detect entities, POST /intake.

Logs carry the capture ID, timings and counts only: never letter text, entity text, the wish or image data.
"""

import asyncio
import logging
import os
import time
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path

import httpx

from perception import attrs, entities, vision
from perception.contract import (
    IntakeCapture,
    IntakeRequest,
    IntakeResponse,
    RequestAttrs,
)

log = logging.getLogger("perception.pipeline")

INTAKE_KEY_HEADER = "x-intake-key"
INTAKE_TIMEOUT_S = 10.0
INTAKE_RETRIES = 2


@dataclass(frozen=True)
class Capture:
    id: str  # uuid4().hex
    dir: Path  # private temp folder, mode 0700
    letter_path: Path  # dir / "letter.jpg"
    received_at: datetime


class CaptureFailed(Exception):
    """`reason` is safe to log."""

    def __init__(self, reason: str) -> None:
        super().__init__(reason)
        self.reason = reason


def api_url() -> str:
    # On Vercel the perception service binding injects API_URL. Do not set it
    # in the project environment. Local runs fall back to the laptop's API.
    return os.environ.get("API_URL", "http://localhost:4000").rstrip("/")


def intake_secret() -> str:
    return os.environ.get("INTAKE_SECRET", "").strip()


async def _read_and_drop_photo(
    capture: Capture, client: httpx.AsyncClient
) -> vision.Reading:
    """Steps 1-3. The photo is deleted whether the read succeeded or not."""
    jpeg: bytes | None = None
    try:
        jpeg = await asyncio.to_thread(vision.prepare_image, capture.letter_path)
        return await vision.read_letter(jpeg, client)
    except vision.VisionError as exc:
        raise CaptureFailed(exc.reason) from None
    finally:
        capture.letter_path.unlink(missing_ok=True)
        jpeg = None


async def _post_intake(
    body: IntakeRequest, client: httpx.AsyncClient
) -> IntakeResponse:
    headers = {INTAKE_KEY_HEADER: intake_secret()}
    payload = body.model_dump(mode="json", exclude_none=True)
    status: str = "network error"
    for attempt in range(INTAKE_RETRIES + 1):
        if attempt:
            await asyncio.sleep(1)
        try:
            res = await client.post(
                f"{api_url()}/intake",
                json=payload,
                headers=headers,
                timeout=INTAKE_TIMEOUT_S,
            )
        except (httpx.ConnectError, httpx.ConnectTimeout):
            # Never reached apps/api, so a retry cannot create a second request.
            status = "network error"
            continue
        except httpx.TimeoutException:
            # The request may have landed; retrying could create a duplicate letter.
            raise CaptureFailed(
                f"intake failed: timeout after {INTAKE_TIMEOUT_S:.0f} s"
            ) from None
        except httpx.HTTPError:
            raise CaptureFailed("intake failed: network error") from None
        if res.status_code >= 500:
            status = str(res.status_code)
            continue
        if res.status_code >= 400:
            raise CaptureFailed(f"intake failed: {res.status_code}")
        try:
            return IntakeResponse.model_validate(res.json())
        except ValueError:  # bad JSON or a ValidationError
            raise CaptureFailed(
                f"intake failed: bad response ({res.status_code})"
            ) from None
    raise CaptureFailed(f"intake failed: {status}")


async def _process(
    capture: Capture, client: httpx.AsyncClient, detector: entities.Detector | None
) -> None:
    started = time.monotonic()
    reading = await _read_and_drop_photo(capture, client)
    vision_s = time.monotonic() - started

    found = await asyncio.to_thread(entities.detect, reading.letter_text, detector)
    if not any(e.type == "CHILD" for e in found):
        raise CaptureFailed("no child found")

    def detect_wish(text: str) -> list:
        return entities.detect(text, detector)

    wish = await asyncio.to_thread(
        attrs.clean_wish, reading.wish, detect_wish, [e.text for e in found]
    )
    body = IntakeRequest(
        source="drone",
        text=reading.letter_text,
        entities=found,
        attrs=RequestAttrs(age_band=attrs.age_band(reading.letter_text), wish=wish),
        capture=IntakeCapture(audio_seconds=0, frames=1, raw_deleted=True),
    )
    result = await _post_intake(body, client)
    log.info(
        "capture %s… → request %d, subject %s, %d entities, vision %.1f s, total %.1f s",
        capture.id[:4],
        result.request_id,
        result.subject_token,
        len(found),
        vision_s,
        time.monotonic() - started,
    )


async def process_capture(
    capture: Capture,
    *,
    client: httpx.AsyncClient | None = None,
    detector: entities.Detector | None = None,
) -> None:
    """Read the letter, delete the photo, detect entities, POST /intake. Never raises."""
    try:
        if client is not None:
            await _process(capture, client, detector)
        else:
            async with httpx.AsyncClient() as own:
                await _process(capture, own, detector)
    except CaptureFailed as exc:
        log.warning("capture %s… failed: %s, rescan", capture.id[:4], exc.reason)
    except Exception as exc:  # noqa: BLE001 - never raise; the message could hold letter text, so log the type only
        log.error("capture %s… failed: %s, rescan", capture.id[:4], type(exc).__name__)
    finally:
        capture.letter_path.unlink(missing_ok=True)
