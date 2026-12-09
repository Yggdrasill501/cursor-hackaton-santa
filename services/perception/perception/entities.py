"""Entity detection on the letter text: GLiNER + regex, then split / drop / propagate / resolve overlaps.

Offsets are Python str indices (code points) into the input string. Nothing here logs text.
"""

import re
from dataclasses import dataclass
from typing import Any, Protocol

from perception.contract import (
    CITY_ALIASES,
    CITY_ZONES,
    NEVER_TOKENISE,
    IntakeEntity,
    is_never_tokenised,
    normalize_value,
    strip_marks,
)

MODEL_NAME = "urchade/gliner_multi_pii-v1"
THRESHOLD = 0.5
LABEL_TYPES: dict[str, str] = {
    "person": "CHILD",
    "city": "CITY",
    "street address": "ADDRESS",
    "email": "EMAIL",
    "phone number": "PHONE",
}

# A letter or digit; lookarounds on it give "whole word" with Unicode letters.
_NOT_WORD_BEFORE = r"(?<![^\W_])"
_NOT_WORD_AFTER = r"(?![^\W_])"
_LETTERS = re.compile(r"[^\W\d_]+")
EMAIL_RE = re.compile(r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+")
PHONE_RE = re.compile(r"(?<!\d)\+?\d{3}[ ]?\d{3}[ ]?\d{3}(?:[ ]?\d{3})?(?!\d)")
STREET_RE = re.compile(
    r"\b(?:\d{1,4}\s+)?[^\W\d_]+\s+(?:st|street|ave|avenue|rd|road|blvd)\b\.?",
    re.IGNORECASE,
)
# "<words> <house number>, " directly before a known city; the words are trimmed to capitalised ones.
_NUMBERED_BEFORE_CITY = re.compile(r"((?:[^\W\d_]+\s+){1,4})(\d{1,4}[a-zA-Z]?)\s*,\s*$")
_CITY_KEYS: tuple[str, ...] = (*CITY_ZONES, *CITY_ALIASES)
_WORD = re.compile(r"[^\W_]+")
# GLiNER often widens a person span over the greeting or sign-off ("Dear Santa", "Love, Peter").
SALUTATIONS = ("Dear", "Love", "From", "Yours", "Hi", "Hello")
# Phrases trimmed from the edges of a CHILD span, as normalised word tuples, longest first.
_EDGE_PHRASES: tuple[tuple[str, ...], ...] = tuple(
    sorted(
        {
            tuple(_WORD.findall(normalize_value(p)))
            for p in (*SALUTATIONS, *NEVER_TOKENISE)
        },
        key=len,
        reverse=True,
    )
)

# Tie-break when two spans have the same length: regex ADDRESS, then EMAIL, PHONE, CITY, CHILD.
_RANK = {"ADDRESS": 1, "EMAIL": 2, "PHONE": 3, "CITY": 4, "CHILD": 5}


class Detector(Protocol):
    """What we use of GLiNER; tests pass a stub."""

    def predict_entities(
        self, text: str, labels: list[str], threshold: float = ...
    ) -> list[dict[str, Any]]: ...


@dataclass(frozen=True)
class Span:
    start: int
    end: int
    type: str
    source: str  # "model" | "regex" | "propagated"

    @property
    def rank(self) -> int:
        if self.type == "ADDRESS" and self.source == "regex":
            return 0
        return _RANK[self.type]


_model: Detector | None = None


def load_model() -> None:
    """Load GLiNER once (startup). Slow: call it off the event loop."""
    global _model
    from gliner import GLiNER

    model = GLiNER.from_pretrained(MODEL_NAME)
    # The first predict is slow (lazy init); pay for it here, not on the first capture.
    model.predict_entities(
        "Dear Santa, my name is Anna.", list(LABEL_TYPES), threshold=THRESHOLD
    )
    _model = model


def _fold(text: str) -> tuple[str, list[int]]:
    """Per-character normalize_value (minus whitespace collapsing), with a map back to text indices."""
    out: list[str] = []
    index: list[int] = []
    for i, c in enumerate(text):
        for f in strip_marks(c).lower():
            out.append(f)
            index.append(i)
    return "".join(out), index


def occurrences(text: str, value: str) -> list[tuple[int, int]]:
    """Every whole-word occurrence of `value` in `text`, compared with normalize_value on both sides."""
    needle = normalize_value(value)
    if not needle:
        return []
    folded, index = _fold(text)
    pattern = (
        _NOT_WORD_BEFORE
        + r"\s+".join(re.escape(w) for w in needle.split(" "))
        + _NOT_WORD_AFTER
    )
    found = []
    for m in re.finditer(pattern, folded):
        if m.end() > m.start():
            found.append((index[m.start()], index[m.end() - 1] + 1))
    return found


def _trim(text: str, start: int, end: int) -> tuple[int, int]:
    while start < end and not text[start].isalnum():
        start += 1
    while end > start and text[end - 1] in " \t\r\n,;:":
        end -= 1
    return start, end


def _edge_phrase(words: list[str], at_start: bool) -> int:
    """Length of the longest edge phrase at the start (or end) of `words`, or 0."""
    for phrase in _EDGE_PHRASES:
        n = len(phrase)
        if n and n <= len(words):
            edge = words[:n] if at_start else words[len(words) - n :]
            if tuple(edge) == phrase:
                return n
    return 0


def _trim_child(text: str, start: int, end: int) -> tuple[int, int] | None:
    """Cut greetings, sign-offs and NEVER_TOKENISE words off the edges of a CHILD span.

    None if nothing name-like is left: empty, a never-tokenised value, or no word with a capital.
    """
    words = [m.span() for m in _WORD.finditer(text, start, end)]  # absolute indices
    keys = [normalize_value(text[s:e]) for s, e in words]
    lo, hi = 0, len(words)
    while lo < hi:
        cut = _edge_phrase(keys[lo:hi], at_start=True)
        if not cut:
            break
        lo += cut
    while lo < hi:
        cut = _edge_phrase(keys[lo:hi], at_start=False)
        if not cut:
            break
        hi -= cut
    if lo >= hi:
        return None
    new_start, new_end = words[lo][0], words[hi - 1][1]
    if is_never_tokenised(text[new_start:new_end]):
        return None
    if not any(text[s].isupper() for s, _ in words[lo:hi]):
        return None  # "anti-christ": a name is written with a capital
    return new_start, new_end


def _model_spans(text: str, model: Detector) -> list[Span]:
    spans = []
    for e in model.predict_entities(text, list(LABEL_TYPES), threshold=THRESHOLD):
        kind = LABEL_TYPES.get(e["label"])
        if kind is None:
            continue
        start, end = _trim(text, int(e["start"]), int(e["end"]))
        if kind == "CHILD" and end > start:
            trimmed = _trim_child(text, start, end)
            if trimmed is None:
                continue
            start, end = trimmed
        if end > start:
            spans.append(Span(start, end, kind, "model"))
    return spans


def _city_spans(text: str) -> list[Span]:
    return [
        Span(s, e, "CITY", "regex")
        for key in _CITY_KEYS
        for s, e in occurrences(text, key)
    ]


def _regex_spans(text: str, cities: list[Span]) -> list[Span]:
    spans = [
        Span(m.start(), m.end(), "EMAIL", "regex") for m in EMAIL_RE.finditer(text)
    ]
    spans += [
        Span(m.start(), m.end(), "PHONE", "regex") for m in PHONE_RE.finditer(text)
    ]
    spans += [
        Span(m.start(), m.end(), "ADDRESS", "regex") for m in STREET_RE.finditer(text)
    ]
    for city in cities:
        m = _NUMBERED_BEFORE_CITY.search(text, 0, city.start)
        if not m:
            continue
        words = list(_LETTERS.finditer(m.group(1)))
        kept = []
        for w in reversed(
            words
        ):  # longest run of capitalised words ending at the number
            if not w.group()[0].isupper():
                break
            kept.append(w)
        if kept:
            spans.append(
                Span(m.start(1) + kept[-1].start(), m.end(2), "ADDRESS", "regex")
            )
    return spans


def _split_addresses(text: str, spans: list[Span], cities: list[Span]) -> list[Span]:
    """An ADDRESS that contains a known city ends before it; the city becomes its own CITY span."""
    out = []
    for s in spans:
        inside = [
            c
            for c in cities
            if s.type == "ADDRESS" and s.start <= c.start and c.end <= s.end
        ]
        if not inside:
            out.append(s)
            continue
        city = inside[0]
        out.append(Span(city.start, city.end, "CITY", "regex"))
        if city.start > s.start:
            start, end = _trim(text, s.start, city.start)
        else:
            start, end = _trim(text, city.end, s.end)
        if end > start:
            out.append(Span(start, end, "ADDRESS", s.source))
    return out


def _propagate(text: str, spans: list[Span]) -> list[Span]:
    """Tag every other whole-word occurrence of each value (and each 3+ letter part of a CHILD name)."""
    values: set[tuple[str, str]] = set()
    for s in spans:
        value = text[s.start : s.end]
        values.add((s.type, value))
        if s.type == "CHILD":
            for part in _LETTERS.findall(value):
                if len(part) >= 3 and not is_never_tokenised(part):
                    values.add(("CHILD", part))
    extra = [
        Span(start, end, kind, "propagated")
        for kind, value in values
        for start, end in occurrences(text, value)
    ]
    return spans + extra


def _resolve(spans: list[Span]) -> list[Span]:
    """Longer span wins; on a tie, the lower rank. Result sorted by start."""
    kept: list[Span] = []
    for s in sorted(spans, key=lambda s: (s.start - s.end, s.rank, s.start)):
        if all(s.end <= k.start or k.end <= s.start for k in kept):
            kept.append(s)
    return sorted(kept, key=lambda s: s.start)


def detect(text: str, model: Detector | None = None) -> list[IntakeEntity]:
    """Entities in `text`, sorted by start. Uses the loaded GLiNER unless a model is passed."""
    model = model or _model
    if model is None:
        raise RuntimeError("GLiNER is not loaded")
    cities = _city_spans(text)
    spans = _model_spans(text, model) + cities + _regex_spans(text, cities)
    spans = _split_addresses(text, spans, cities)
    spans = [s for s in spans if not is_never_tokenised(text[s.start : s.end])]
    spans = _resolve(_propagate(text, spans))
    return [
        IntakeEntity(text=text[s.start : s.end], type=s.type, start=s.start, end=s.end)  # type: ignore[arg-type]
        for s in spans
    ]
