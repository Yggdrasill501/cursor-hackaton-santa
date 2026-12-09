"""Capture: the elf-drone page and its upload endpoints (specs/capture).

The letter photo is raw data. It is streamed straight into a private temp folder, handed to the
pipeline, and the folder is deleted when the pipeline returns or raises. Nothing here logs request
bodies, file contents or the drone code.
"""

import asyncio
import hmac
import logging
import os
import re
import shutil
import tempfile
import uuid
from datetime import UTC, datetime
from pathlib import Path

from fastapi import APIRouter, BackgroundTasks, Request
from fastapi.responses import FileResponse, JSONResponse, Response
from python_multipart.multipart import MultipartParser, parse_options_header

import pipeline
from pipeline import Capture

log = logging.getLogger("perception.capture")

STATIC_DIR = Path(__file__).resolve().parent / "static"
CAPTURES_DIR = Path(tempfile.gettempdir()) / "blinder-captures"
CODE_HEADER = "x-capture-code"
MAX_LETTER_BYTES = 10 * 1024 * 1024
MAX_FAILED_CODES = 20
WRONG_CODE_DELAY_S = 1.0
JPEG_MAGIC = b"\xff\xd8\xff"
NO_STORE = {"Cache-Control": "no-store"}


class _State:
    failed_codes = 0
    busy: str | None = None

    @property
    def locked(self) -> bool:
        return self.failed_codes >= MAX_FAILED_CODES


state = _State()
router = APIRouter()


def prepare_captures_dir() -> None:
    """Create the private parent folder and wipe anything a previous run left behind."""
    CAPTURES_DIR.mkdir(mode=0o700, parents=True, exist_ok=True)
    os.chmod(CAPTURES_DIR, 0o700)
    for child in CAPTURES_DIR.iterdir():
        shutil.rmtree(child, ignore_errors=True)


def _error(status: int, error: str) -> JSONResponse:
    return JSONResponse({"error": error}, status_code=status, headers=NO_STORE)


def _configured_code() -> str | None:
    code = os.environ.get("CAPTURE_SECRET", "").strip()
    return code if re.fullmatch(r"\d{4,8}", code) else None


async def _check_code(request: Request) -> JSONResponse | None:
    """Check order 1-3 of the spec: disabled, locked, wrong code."""
    expected = _configured_code()
    if expected is None:
        return _error(503, "capture_disabled")
    if state.locked:
        return _error(423, "locked")
    given = request.headers.get(CODE_HEADER, "")
    if not hmac.compare_digest(given.encode(), expected.encode()):
        state.failed_codes += 1
        if state.locked:
            log.warning("capture locked after %d wrong codes", MAX_FAILED_CODES)
        await asyncio.sleep(WRONG_CODE_DELAY_S)
        return _error(401, "bad_code")
    return None


class _UploadError(Exception):
    def __init__(self, status: int, error: str) -> None:
        self.status = status
        self.error = error


class _LetterSink:
    """Streaming multipart callbacks: writes the `letter` part to disk, enforcing the size limit."""

    def __init__(self, path: Path) -> None:
        self.path = path
        self.found = False
        self.size = 0
        self.head = b""
        self._in_letter = False
        self._fh = None
        self._field = b""
        self._value = b""
        self._headers: dict[bytes, bytes] = {}

    def callbacks(self) -> dict:
        return {
            "on_part_begin": self._part_begin,
            "on_header_field": self._header_field,
            "on_header_value": self._header_value,
            "on_header_end": self._header_end,
            "on_headers_finished": self._headers_finished,
            "on_part_data": self._part_data,
            "on_part_end": self._part_end,
        }

    def _part_begin(self) -> None:
        self._headers = {}
        self._field = b""
        self._value = b""

    def _header_field(self, data: bytes, start: int, end: int) -> None:
        self._field += data[start:end]

    def _header_value(self, data: bytes, start: int, end: int) -> None:
        self._value += data[start:end]

    def _header_end(self) -> None:
        self._headers[self._field.lower()] = self._value
        self._field = b""
        self._value = b""

    def _headers_finished(self) -> None:
        _, options = parse_options_header(
            self._headers.get(b"content-disposition", b"")
        )
        if options.get(b"name") == b"letter" and not self.found:
            self.found = True
            self._in_letter = True
            fd = os.open(self.path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
            self._fh = os.fdopen(fd, "wb")

    def _part_data(self, data: bytes, start: int, end: int) -> None:
        if not self._in_letter or self._fh is None:
            return
        chunk = data[start:end]
        self.size += len(chunk)
        if self.size > MAX_LETTER_BYTES:
            raise _UploadError(413, "letter_too_large")
        if len(self.head) < len(JPEG_MAGIC):
            self.head += chunk[: len(JPEG_MAGIC) - len(self.head)]
        self._fh.write(chunk)

    def _part_end(self) -> None:
        if self._in_letter and self._fh is not None:
            self._fh.close()
            self._fh = None
        self._in_letter = False

    def close(self) -> None:
        if self._fh is not None:
            self._fh.close()
            self._fh = None


async def _receive_letter(request: Request, path: Path) -> None:
    content_type, options = parse_options_header(
        request.headers.get("content-type", "")
    )
    boundary = options.get(b"boundary")
    if content_type != b"multipart/form-data" or not boundary:
        raise _UploadError(422, "letter")
    declared = request.headers.get("content-length")
    if declared and declared.isdigit() and int(declared) > MAX_LETTER_BYTES + 64 * 1024:
        raise _UploadError(413, "letter_too_large")

    sink = _LetterSink(path)
    parser = MultipartParser(boundary, sink.callbacks())
    try:
        async for chunk in request.stream():
            parser.write(chunk)
        parser.finalize()
    except _UploadError:
        raise
    except Exception as exc:  # malformed multipart; never echo the body
        raise _UploadError(422, "letter") from exc
    finally:
        sink.close()

    if not sink.found or sink.size == 0 or sink.head != JPEG_MAGIC:
        raise _UploadError(422, "letter")


def _short(capture_id: str) -> str:
    return f"{capture_id[:4]}…"


async def _run_pipeline(capture: Capture) -> None:
    try:
        await pipeline.process_capture(capture)
    except Exception as exc:  # noqa: BLE001 - message or traceback could hold letter text: type only
        log.error(
            "capture %s pipeline raised: %s", _short(capture.id), type(exc).__name__
        )
    finally:
        shutil.rmtree(capture.dir, ignore_errors=True)
        state.busy = None


@router.get("/")
def page() -> FileResponse:
    return FileResponse(STATIC_DIR / "capture.html", headers=NO_STORE)


@router.post("/capture/verify")
async def verify(request: Request) -> Response:
    if (failure := await _check_code(request)) is not None:
        return failure
    return Response(status_code=204, headers=NO_STORE)


@router.post("/capture")
async def capture(request: Request, background: BackgroundTasks) -> Response:
    if (failure := await _check_code(request)) is not None:
        return failure
    if state.busy is not None:
        return _error(409, "busy")

    capture_id = uuid.uuid4().hex
    state.busy = capture_id  # reserved while receiving, so a double tap gets 409
    folder: Path | None = None
    handed_off = False
    try:
        folder = Path(tempfile.mkdtemp(prefix="blinder-capture-", dir=CAPTURES_DIR))
        letter_path = folder / "letter.jpg"
        await _receive_letter(request, letter_path)
        item = Capture(
            id=capture_id,
            dir=folder,
            letter_path=letter_path,
            received_at=datetime.now(UTC),
        )
        background.add_task(_run_pipeline, item)
        handed_off = True
    except _UploadError as exc:
        return _error(exc.status, exc.error)
    except Exception as exc:  # noqa: BLE001 - type only: never echo the body
        log.error(
            "capture %s receiving failed: %s", _short(capture_id), type(exc).__name__
        )
        return _error(500, "upload_failed")
    finally:
        # Anything short of a hand-off (including a cancelled request) frees the slot and the folder.
        if not handed_off:
            if folder is not None:
                shutil.rmtree(folder, ignore_errors=True)
            state.busy = None

    log.info("capture %s received, handed to the pipeline", _short(capture_id))
    return JSONResponse({"capture_id": capture_id}, status_code=202, headers=NO_STORE)
