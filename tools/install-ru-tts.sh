#!/usr/bin/env bash
# Install the local Russian Silero neural voice used by the SMM agent.
# No API key is required; synthesis runs on CPU. Run once as root.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TTS_DIR="${SMM_TTS_DIR:-$ROOT/data/tts}"
VENV="$TTS_DIR/venv"
mkdir -p "$TTS_DIR"
if [ ! -x "$VENV/bin/python" ]; then
  if ! python3 -m venv "$VENV"; then
    echo "Install python3-venv first (Ubuntu/Debian: apt-get install -y python3-venv)" >&2
    exit 1
  fi
fi
"$VENV/bin/python" -m pip install --no-cache-dir torch --index-url https://download.pytorch.org/whl/cpu
"$VENV/bin/python" -m pip install --no-cache-dir silero==0.5.5 soundfile==0.14.0 scipy

echo "Russian Silero neural voice ready: $VENV/bin/python tools/ru_voice.py"
