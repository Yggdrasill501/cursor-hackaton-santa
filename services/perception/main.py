"""Local perception service. Runs on the laptop (the customer's server); raw audio and images stop here."""

import os

from fastapi import FastAPI

app = FastAPI(title="Blinder perception")


@app.get("/health")
def health() -> dict[str, bool]:
    return {"ok": True}


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("main:app", host="0.0.0.0", port=int(os.environ.get("PERCEPTION_PORT", 8000)), reload=True)
