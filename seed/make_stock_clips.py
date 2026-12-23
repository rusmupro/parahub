#!/usr/bin/env python3
"""
Cuts real stock footage into 9:16 profile videos for the demo.

Input:  seed/stock-selection.json  (see format below)
Output: data/media/videos/<slug>.mp4 + data/media/posters/<slug>.jpg + CREDITS.md

Selection format:
{
  "alisa": { "index": 1, "x": 0.35, "start": 0.6, "duration": 6.5, "note": "..." }
}
  index     — position in data/.stock-candidates.json
  x          — horizontal crop anchor, 0 = left edge, 1 = right edge, 0.5 = center
  start      — seek offset in seconds
  duration   — clip length (max 10s; longer source is trimmed)

Source footage: Coverr (free for commercial use, no attribution required).
"""

from __future__ import annotations

import argparse
import json
import os
import shutil
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CANDIDATES = ROOT / "data" / ".stock-candidates.json"
SELECTION = ROOT / "seed" / "stock-selection.json"
CACHE = ROOT / "data" / ".tmp" / "stock"
VIDEO_DIR = ROOT / "data" / "media" / "videos"
POSTER_DIR = ROOT / "data" / "media" / "posters"
CREDITS = ROOT / "data" / "media" / "CREDITS.md"

UA = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130 Safari/537.36"}
W, H = 720, 1280
FPS = 30


def ffmpeg_bin() -> str:
    for candidate in [os.environ.get("FFMPEG_BIN"), str(ROOT / "tools" / "ffmpeg.exe"), shutil.which("ffmpeg")]:
        if candidate and Path(candidate).exists():
            return candidate
    raise SystemExit("ffmpeg not found — set FFMPEG_BIN or put ffmpeg.exe into ./tools/")


def download(url: str, target: Path) -> None:
    if target.exists() and target.stat().st_size > 100_000:
        return
    target.parent.mkdir(parents=True, exist_ok=True)
    for attempt in range(5):
        try:
            request = urllib.request.Request(url, headers=UA)
            with urllib.request.urlopen(request, timeout=60) as response:
                data = response.read()
            if len(data) < 100_000:
                raise RuntimeError(f"too small: {len(data)} bytes")
            target.write_bytes(data)
            return
        except Exception as error:  # noqa: BLE001
            if attempt == 4:
                raise SystemExit(f"download failed for {url}: {error}")
            time.sleep(1.2 * (attempt + 1))


def run(cmd: list[str]) -> None:
    result = subprocess.run(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
    if result.returncode != 0:
        raise RuntimeError(result.stderr.decode("utf-8", "replace")[-800:])


def build(slug: str, clip: dict, spec: dict, ffmpeg: str) -> None:
    source = CACHE / f"{clip['id']}.mp4"
    download(clip["video"], source)

    duration = float(spec.get("duration", 10.0))
    start = float(spec.get("start", 0.6))
    anchor = float(spec.get("x", 0.5))

    out = VIDEO_DIR / f"{slug}.mp4"
    poster = POSTER_DIR / f"{slug}.jpg"
    VIDEO_DIR.mkdir(parents=True, exist_ok=True)
    POSTER_DIR.mkdir(parents=True, exist_ok=True)

    vf = (
        f"crop=ih*9/16:ih:(iw-ih*9/16)*{anchor:.3f}:0,"
        f"scale={W}:{H}:flags=lanczos,fps={FPS}"
    )
    run([
        ffmpeg, "-y", "-loglevel", "error",
        # loop the source so short clips still fill the full intro length
        "-stream_loop", "-1", "-i", str(source),
        "-ss", f"{start:.2f}", "-t", f"{duration:.2f}",
        "-an", "-vf", vf,
        "-c:v", "libx264", "-preset", "medium", "-crf", "23",
        "-profile:v", "high", "-pix_fmt", "yuv420p",
        "-movflags", "+faststart",
        str(out),
    ])
    run([
        ffmpeg, "-y", "-loglevel", "error",
        "-ss", f"{duration * 0.5:.2f}", "-i", str(out),
        "-frames:v", "1", "-q:v", "3", str(poster),
    ])
    print(f"  ok {slug}: {clip['title'][:44]} ({out.stat().st_size // 1024} KB)")


def write_credits(used: list[tuple[str, dict]], credits: Path = CREDITS) -> None:
    lines = [
        "# Stock footage credits",
        "",
        "Demo profile videos are cut from stock footage by [Coverr](https://coverr.co).",
        "Coverr license: free to use, including commercially, no attribution required.",
        "The people in these clips are models from the stock library — they are not PARAHUB users.",
        "",
        "| Profile | Clip | Source |",
        "| --- | --- | --- |",
    ]
    for slug, clip in used:
        lines.append(f"| {slug} | {clip['title']} | https://coverr.co/videos/{clip.get('id', '')} |")
    credits.write_text("\n".join(lines) + "\n", encoding="utf-8")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--selection", default=str(SELECTION))
    parser.add_argument("--credits", default=str(CREDITS))
    args = parser.parse_args()
    clips = json.loads(CANDIDATES.read_text(encoding="utf-8"))
    selection_path = Path(args.selection)
    credits_path = Path(args.credits)
    selection = json.loads(selection_path.read_text(encoding="utf-8"))
    ffmpeg = ffmpeg_bin()

    used: list[tuple[str, dict]] = []
    print(f"building {len(selection)} clips")
    for slug, spec in selection.items():
        clip = clips[spec["index"]]
        build(slug, clip, spec, ffmpeg)
        used.append((slug, clip))

    write_credits(used, credits_path)
    print(f"done · credits → {credits_path}")


if __name__ == "__main__":
    sys.exit(main())
