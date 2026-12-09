from typing import Any


class StubGliner:
    """Finds only the first occurrence of each (substring, label) it is given, like a GLiNER that misses things."""

    def __init__(self, *finds: tuple[str, str]) -> None:
        self.finds = finds

    def predict_entities(
        self, text: str, labels: list[str], threshold: float = 0.5
    ) -> list[dict[str, Any]]:
        out = []
        for needle, label in self.finds:
            start = text.find(needle)
            if start >= 0:
                end = start + len(needle)
                out.append(
                    {
                        "start": start,
                        "end": end,
                        "text": needle,
                        "label": label,
                        "score": 0.9,
                    }
                )
        return out
