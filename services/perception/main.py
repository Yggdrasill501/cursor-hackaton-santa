"""Perception service on the laptop (Santa's edge). Serves the elf-drone page; the letter photo stops here."""

import logging
import os
from contextlib import asynccontextmanager

from env import load_root_env

load_root_env()

from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles

import capture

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
    yield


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
        reload=True,
    )
