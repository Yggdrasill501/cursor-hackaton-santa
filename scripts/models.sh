#!/usr/bin/env bash
# Download the local models (~15 GB). Run once, the night before. Needs Ollama (brew install ollama) and uv.
set -euo pipefail
cd "$(dirname "$0")/.."

ollama pull qwen2.5vl:7b   # letter reading (~6 GB)
ollama pull llama3.1:8b    # anonymiser second check + local agent (~5 GB)

# Cache Whisper large-v3-turbo and GLiNER PII in the Hugging Face cache.
cd services/perception
uv sync
uv run python - <<'PY'
from faster_whisper import WhisperModel
from gliner import GLiNER

WhisperModel("large-v3-turbo", device="cpu", compute_type="int8")
GLiNER.from_pretrained("urchade/gliner_multi_pii-v1")
print("models cached")
PY
