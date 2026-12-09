#!/usr/bin/env bash
# Cache the laptop's model: GLiNER PII (~1 GB) in the Hugging Face cache. Run once, the night before. Needs uv.
# qwen2.5vl:7b and llama3.1:8b are pulled on santa-models (`ollama pull ...` there), not here.
# Fallback only (santa-models down): `ollama pull qwen2.5vl:7b` on the laptop and point OLLAMA_HOST at it.
set -euo pipefail
cd "$(dirname "$0")/../services/perception"

uv sync
uv run python - <<'PY'
from gliner import GLiNER

GLiNER.from_pretrained("urchade/gliner_multi_pii-v1")
print("GLiNER cached")
PY
