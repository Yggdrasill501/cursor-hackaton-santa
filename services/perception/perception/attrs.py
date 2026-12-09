"""Attributes for HQ: the age band (regex) and the wish (Qwen's, kept only if it names nobody)."""

import re
from collections.abc import Callable, Iterable

from perception.entities import occurrences

# (?!\d), not \b: the prop letter says "I am 7years old".
AGE_RE = re.compile(r"\b(?:I am|I'm|I’m|age)\s+(\d{1,2})(?!\d)", re.IGNORECASE)
MAX_WISH = 40


def age_band(text: str) -> str | None:
    m = AGE_RE.search(text)
    if not m:
        return None
    age = int(m.group(1))
    if age <= 5:
        return "0-5"
    if age <= 8:
        return "6-8"
    if age <= 12:
        return "9-12"
    return "13+"


def clean_wish(
    wish: str,
    detect: Callable[[str], list],
    letter_values: Iterable[str] = (),
) -> str | None:
    """Trimmed wish, or None if it is empty or holds an entity (found in it, or found in the letter)."""
    wish = " ".join(wish.split())[:MAX_WISH].strip()
    if not wish:
        return None
    if detect(wish):
        return None
    for value in letter_values:
        parts = [value, *(p for p in re.findall(r"[^\W\d_]+", value) if len(p) >= 3)]
        if any(occurrences(wish, p) for p in parts):
            return None
    return wish
