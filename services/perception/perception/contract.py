"""Python mirrors of the shared TypeScript contract. Keep in step with the sources:

- NEVER_TOKENISE, normalize_value: packages/contract/src/tokens.ts
- IntakeEntity, IntakeRequest, IntakeResponse: packages/contract/src/api.ts (+ RequestAttrs in domain.ts)
- CITY_ZONES, CITY_ALIASES: packages/db/src/seed-data.ts
"""

import re
import unicodedata
from typing import Literal

from pydantic import BaseModel

TokenType = Literal["CHILD", "CITY", "ADDRESS", "EMAIL", "PHONE"]
RequestSource = Literal["drone", "traffic"]

NEVER_TOKENISE: tuple[str, ...] = (
    "Santa",
    "Santa Claus",
    "Father Christmas",
    "Ježíšek",
    "Mrs Claus",
    "Mrs. Claus",
    "Rudolph",
    "elf",
    "elves",
    # Organisation sites, not personal data: tokenising them would break the stock and route lanes.
    "Prague",
    "Praha",
    "Rovaniemi",
)

CITY_ZONES: dict[str, str] = {
    "Brno": "CZ-South",
    "Ostrava": "CZ-North-East",
    "Plzeň": "CZ-West",
    "Olomouc": "CZ-East",
    "New York": "US-East",
}

CITY_ALIASES: dict[str, str] = {
    "Brně": "Brno",
    "Brna": "Brno",
    "Brnem": "Brno",
    "Ostravě": "Ostrava",
    "Ostravy": "Ostrava",
    "Plzni": "Plzeň",
    "Plzně": "Plzeň",
    "Olomouci": "Olomouc",
    "Olomouce": "Olomouc",
    "NY": "New York",
    "N.Y.": "New York",
    "NYC": "New York",
}

_WS = re.compile(r"\s+")


def strip_marks(s: str) -> str:
    """NFD, then drop combining marks (JS: .normalize("NFD").replace(/\\p{M}/gu, ""))."""
    return "".join(
        c
        for c in unicodedata.normalize("NFD", s)
        if not unicodedata.category(c).startswith("M")
    )


def normalize_value(s: str) -> str:
    """Matching key: NFD, strip combining marks, lowercase, collapse whitespace, trim. "TOMÁŠ " -> "tomas" """
    return _WS.sub(" ", strip_marks(s).lower()).strip()


_NEVER_KEYS = frozenset(normalize_value(v) for v in NEVER_TOKENISE)


def is_never_tokenised(value: str) -> bool:
    return normalize_value(value) in _NEVER_KEYS


class IntakeEntity(BaseModel):
    text: str
    type: TokenType
    start: int
    end: int


class RequestAttrs(BaseModel):
    age_band: str | None = None
    wish: str | None = None


class IntakeCapture(BaseModel):
    audio_seconds: int
    frames: int
    raw_deleted: bool


class IntakeRequest(BaseModel):
    source: RequestSource
    text: str
    entities: list[IntakeEntity]
    attrs: RequestAttrs | None = None
    capture: IntakeCapture | None = None


class IntakeResponse(BaseModel):
    request_id: int
    subject_token: str
    text_with_tokens: str
