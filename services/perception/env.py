"""Loads the repository's root .env into os.environ (existing variables win). No dependency."""

import os
from pathlib import Path

ROOT_ENV = Path(__file__).resolve().parents[2] / ".env"


def load_root_env(path: Path = ROOT_ENV) -> None:
    if not path.is_file():
        return
    for raw in path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, _, value = line.partition("=")
        key = key.strip()
        value = value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in "\"'":
            value = value[1:-1]
        os.environ.setdefault(key, value)
