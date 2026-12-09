"""Perception service on the laptop (Santa's edge). Serves the elf-drone page; the letter photo stops here."""

import asyncio
import logging
import os
import time
from contextlib import asynccontextmanager

from env import load_root_env

load_root_env()
# GLiNER is cached by scripts/models.sh (which runs online); at runtime load it without contacting
# huggingface.co. Must be set before huggingface_hub is imported. The root .env can override it.
os.environ.setdefault("HF_HUB_OFFLINE", "1")

from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles

import capture
import pipeline
from perception import entities, vision

logging.basicConfig(
    level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s"
)
log = logging.getLogger("perception")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    capture.prepare_captures_dir()
    if capture._configured_code() is None:
        log.warning(
            "CAPTURE_SECRET is not set to 4-8 digits: capture is disabled (503)"
        )
    if not pipeline.intake_secret():
        log.warning(
            "INTAKE_SECRET is not set: every capture will fail with intake failed: 401"
        )
    # Qwen loads on santa-models in the background; startup does not wait for it.
    warm_qwen = asyncio.create_task(vision.warm_up())
    started = time.monotonic()
    try:
        await asyncio.to_thread(entities.load_model)
    except Exception as exc:
        log.error(
            "GLiNER failed to load (%s): is it cached? Run scripts/models.sh",
            type(exc).__name__,
        )
        warm_qwen.cancel()
        raise
    log.info("GLiNER loaded and warmed up in %.1f s", time.monotonic() - started)
    try:
        yield
    finally:
        warm_qwen.cancel()


app = FastAPI(
    title="Blinder perception",
    lifespan=lifespan,
    docs_url=None,
    redoc_url=None,
    openapi_url=None,
)
app.include_router(capture.router)
app.mount("/static", StaticFiles(directory=capture.STATIC_DIR), name="static")


@app.get("/health")
def health() -> dict[str, bool]:
    return {"ok": True}


if __name__ == "__main__":
    import uvicorn

    # Funnel connects to localhost; nothing else on the venue wifi can reach this.
    uvicorn.run(
        "main:app",
        host="127.0.0.1",
        port=int(os.environ.get("PERCEPTION_PORT", "8000")),
        reload=os.environ.get("PERCEPTION_RELOAD") == "1",
    )
