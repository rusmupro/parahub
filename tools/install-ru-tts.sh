#!/usr/bin/env bash
# Install the local Russian Piper voice used by the SMM agent.
# Run once on the server as root (or a user that can install python3-venv).
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TTS_DIR="${SMM_TTS_DIR:-$ROOT/data/tts}"
VENV="$TTS_DIR/venv"
VOICES="$TTS_DIR/voices"
MODEL="$VOICES/ru_RU-irina-medium.onnx"
CONFIG="$MODEL.json"

mkdir -p "$TTS_DIR" "$VOICES"
if [ ! -x "$VENV/bin/piper" ]; then
  if ! python3 -m venv "$VENV"; then
    echo "Install python3-venv first (Ubuntu/Debian: apt-get install -y python3-venv)" >&2
    exit 1
  fi
  "$VENV/bin/python" -m pip install --no-cache-dir piper-tts==1.9.2
fi

if [ ! -s "$MODEL" ]; then
  curl -fsSL --retry 3 -o "$MODEL" \
    "https://huggingface.co/rhasspy/piper-voices/resolve/main/ru/ru_RU/irina/medium/ru_RU-irina-medium.onnx"
fi
if [ ! -s "$CONFIG" ]; then
  curl -fsSL --retry 3 -o "$CONFIG" \
    "https://huggingface.co/rhasspy/piper-voices/resolve/main/ru/ru_RU/irina/medium/ru_RU-irina-medium.onnx.json"
fi

echo "Russian Piper voice ready: $MODEL"
