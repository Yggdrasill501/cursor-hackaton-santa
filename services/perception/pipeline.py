"""Perception pipeline. Stub until the perception spec lands."""

import asyncio
import logging
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path

log = logging.getLogger("perception.pipeline")


@dataclass(frozen=True)
class Capture:
    id: str  # uuid4().hex
    dir: Path  # private temp folder, mode 0700
    letter_path: Path  # dir / "letter.jpg"
    received_at: datetime


async def process_capture(capture: Capture) -> None:
    """Perception spec: read the letter, detect entities, delete the photo, POST /intake."""
    await asyncio.sleep(2)
    log.info("capture %s processed (stub)", capture.id[:8])
