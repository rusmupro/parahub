#!/usr/bin/env python3
"""
Builds contact sheets of Coverr candidate clips so a human (or an agent) can
pick the best ones without downloading gigabytes of video.

    python seed/stock_sheets.py --limit 60
"""

from __future__ import annotations

import argparse
import io
import json
import time
import urllib.request
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
CANDIDATES = ROOT / "data" / ".stock-candidates.json"
CACHE = ROOT / "data" / ".tmp" / "stock-posters"
OUT = ROOT / "shots" / "stock"
FONT = Path(r"C:\Windows\Fonts\segoeui.ttf")

CELL_W, CELL_H = 240, 300
LABEL_H = 34
COLS, ROWS = 4, 3
PER_SHEET = COLS * ROWS

UA = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130 Safari/537.36"}


def fetch_poster(clip: dict, index: int) -> Path:
    target = CACHE / f"{index:03d}-{clip['id']}.jpg"
    if target.exists() and target.stat().st_size > 1000:
        return target
    url = f"https://cdn.coverr.co/videos/{clip['base']}/thumbnail?width=480"
    for attempt in range(4):
        try:
            request = urllib.request.Request(url, headers=UA)
            with urllib.request.urlopen(request, timeout=20) as response:
                data = response.read()
            target.write_bytes(data)
            return target
        except Exception as error:  # noqa: BLE001 - network demo script
            if attempt == 3:
                print(f"    poster failed for {clip['id']}: {error}")
            time.sleep(0.6 * (attempt + 1))
    return target


def make_sheet(items: list[tuple[int, dict]], path: Path, sheet_no: int) -> None:
    width = COLS * CELL_W
    height = ROWS * (CELL_H + LABEL_H)
    sheet = Image.new("RGB", (width, height), (16, 12, 24))
    draw = ImageDraw.Draw(sheet)
    title_font = ImageFont.truetype(str(FONT), 14)
    index_font = ImageFont.truetype(str(FONT), 18)
    small_font = ImageFont.truetype(str(FONT), 12)

    for cell, (index, clip) in enumerate(items):
        col, row = cell % COLS, cell // COLS
        x = col * CELL_W
        y = row * (CELL_H + LABEL_H)
        poster = fetch_poster(clip, index)
        try:
            image = Image.open(poster).convert("RGB")
            # cover-crop to the cell
            scale = max(CELL_W / image.width, CELL_H / image.height)
            image = image.resize((round(image.width * scale), round(image.height * scale)), Image.LANCZOS)
            left = (image.width - CELL_W) // 2
            top = (image.height - CELL_H) // 2
            image = image.crop((left, top, left + CELL_W, top + CELL_H))
            sheet.paste(image, (x, y))
        except Exception:  # noqa: BLE001
            draw.rectangle([x, y, x + CELL_W, y + CELL_H], fill=(30, 20, 40))

        draw.rectangle([x, y, x + CELL_W - 1, y + CELL_H + LABEL_H - 1], outline=(70, 50, 100))
        draw.text((x + 6, y + 4), str(index), font=index_font, fill=(255, 255, 255))
        title = clip["title"]
        if len(title) > 34:
            title = title[:33] + "…"
        draw.text((x + 6, y + CELL_H + 4), title, font=title_font, fill=(225, 215, 240))
        draw.text((x + 6, y + CELL_H + 18), f"{clip['duration']:.0f}s", font=small_font, fill=(150, 135, 175))

    draw.text((8, 6), f"coverr candidates · sheet {sheet_no}", font=small_font, fill=(0, 0, 0))
    path.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(path, quality=88)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--limit", type=int, default=60)
    parser.add_argument("--offset", type=int, default=0)
    args = parser.parse_args()

    everything = json.loads(CANDIDATES.read_text(encoding="utf-8"))
    clips = everything[args.offset : args.offset + args.limit]
    CACHE.mkdir(parents=True, exist_ok=True)
    OUT.mkdir(parents=True, exist_ok=True)
    print(f"building sheets for {len(clips)} clips (offset {args.offset})")

    for sheet_no, start in enumerate(range(0, len(clips), PER_SHEET), start=1):
        chunk = list(enumerate(clips))[start : start + PER_SHEET]
        chunk = [(index + args.offset, clip) for index, clip in chunk]
        path = OUT / f"sheet-{sheet_no + args.offset // PER_SHEET}.jpg"
        make_sheet(chunk, path, sheet_no + args.offset // PER_SHEET)
        print(f"  {path.name}: {len(chunk)} clips")


if __name__ == "__main__":
    main()
