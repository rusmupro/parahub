#!/usr/bin/env python3
"""
PARAHUB — generates demo profile videos (9:16) and posters.

Design: a vertical "video-visit card" — animated gradient field, a monogram ring,
and the profile's tagline fading in. Text identity (name/age/city) lives in the app
overlay, so the video itself only carries mood + voice.

Usage:
  python seed/generate_media.py                  # all profiles
  python seed/generate_media.py --only alisa,nika
  python seed/generate_media.py --force          # ignore existing files

ffmpeg is looked up in $FFMPEG_BIN, ./tools/ffmpeg.exe, or PATH.
"""

from __future__ import annotations

import argparse
import math
import os
import shutil
import subprocess
import sys
import tempfile
import wave
from dataclasses import dataclass
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parent.parent
VIDEO_DIR = ROOT / "data" / "media" / "videos"
POSTER_DIR = ROOT / "data" / "media" / "posters"

W, H = 720, 1280
SS = 2  # supersampling factor for text/monogram layer
FPS = 24
DURATION = 6.0
FRAMES = int(FPS * DURATION)

FONT_DIR = Path(r"C:\Windows\Fonts")
FONT_REGULAR = FONT_DIR / "segoeui.ttf"
FONT_SEMIBOLD = FONT_DIR / "seguisb.ttf"
FONT_BOLD = FONT_DIR / "segoeuib.ttf"


@dataclass
class Profile:
    slug: str
    name: str
    initials: str
    tagline: str
    palette: tuple[str, str, str]
    note: str = ""


PROFILES: list[Profile] = [
    Profile("alisa", "Алиса", "А", "Ищу того, кто выдержит мой плейлист в машине", ("#2a1140", "#ff3d81", "#ffd0e2")),
    Profile("mark", "Марк", "М", "Кофе, горы и немного сарказма", ("#0d1b3a", "#3d7bff", "#cfe0ff")),
    Profile("sonya", "Соня", "С", "Покажу город без фильтров", ("#221030", "#b44dff", "#f0dcff")),
    Profile("timur", "Тимур", "Т", "Соберу с тобой шкаф и не поссорюсь", ("#0b2a24", "#18c39a", "#d3fff2")),
    Profile("nika", "Ника", "Н", "Танцую на кухне лучше, чем в клубе", ("#3a1218", "#ff6b3d", "#ffe0c9")),
    Profile("lev", "Лев", "Л", "Люблю тишину и очень громкую музыку", ("#101426", "#6c5cff", "#ded9ff")),
    Profile("dasha", "Даша", "Д", "Море в шесть утра лучше любого свидания", ("#062a3a", "#12b6e8", "#cbf4ff")),
    Profile("artem", "Артём", "А", "Починю всё, кроме собственного будильника", ("#141b2b", "#4f8cff", "#d5e6ff")),
    Profile("mila", "Мила", "М", "Снимаю кино, в котором мы знакомимся", ("#301025", "#ff2f7d", "#ffd6e6")),
    Profile("ivan", "Иван", "И", "Накормлю, даже если ты не голодна", ("#2b1a0b", "#e89b3c", "#ffe9c7")),
    Profile("ksenia", "Ксения", "К", "Дежурю по ночам, но сердце свободно", ("#121a2e", "#2ec5d0", "#d5fbff")),
    Profile("dima", "Дима", "Д", "Пишу песни о людях, которых ещё не встретил", ("#1a1030", "#9b5cff", "#eaddff")),
    Profile("lera", "Лера", "Л", "Рисую тебя, пока ты не видишь", ("#2a1a12", "#ff8a5c", "#ffe2d1")),
    Profile("ruslan", "Руслан", "Р", "Ветер в волосах, кофе в руке", ("#062430", "#1fa8c9", "#d2f7ff")),
    Profile("demo", "Алекс", "А", "Первый день на PARAHUB — посмотрим, что будет", ("#1a0f2e", "#ff2f7d", "#ffd6e6")),
    Profile("plus", "Даниэль", "Д", "Уже внутри PARAHUB+, пишите", ("#0f1a3a", "#7b5cff", "#e3dcff")),
]


def hex_rgb(value: str) -> tuple[int, int, int]:
    value = value.lstrip("#")
    return tuple(int(value[i : i + 2], 16) for i in (0, 2, 4))  # type: ignore[return-value]


def font(path: Path, size: int) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(str(path), size)


def make_background(p: Profile) -> Image.Image:
    """Vertical gradient: near-black top, accent glow through the middle, dark bottom."""
    accent = np.array(hex_rgb(p.palette[1]), dtype=np.float32)
    top = np.array(hex_rgb(p.palette[0]), dtype=np.float32) * 0.55
    deep = np.array([10, 7, 24], dtype=np.float32)

    y = np.linspace(0, 1, H, dtype=np.float32)[:, None, None]
    glow = np.exp(-((y - 0.40) ** 2) / (2 * 0.21**2))

    base = top * (1 - y) ** 0.9 + deep * y
    base = base + accent[None, None, :] * glow * 0.40

    xs = np.linspace(-1, 1, W, dtype=np.float32)[None, :, None]
    base = base * (1 + 0.13 * xs) * (1 + 0.05 * np.sin(np.linspace(0, 3.1, W, dtype=np.float32))[None, :, None])

    img = Image.fromarray(np.clip(base, 0, 255).astype(np.uint8), "RGB")

    # soft vignette, keeps the card readable without muddying the color
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    dist = np.sqrt(((xx - W / 2) / (W * 0.78)) ** 2 + ((yy - H * 0.42) / (H * 0.82)) ** 2)
    vignette = np.clip(1.18 - dist * 0.72, 0.55, 1.0)[..., None]
    arr = np.asarray(img, dtype=np.float32) * vignette
    return Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), "RGB")


def radial_mask(size: int, power: float = 2.2) -> np.ndarray:
    y, x = np.mgrid[0:size, 0:size].astype(np.float32)
    c = (size - 1) / 2
    r = np.sqrt((x - c) ** 2 + (y - c) ** 2) / c
    return np.clip(1 - r, 0, 1) ** power


def make_grain() -> list[np.ndarray]:
    rng = np.random.default_rng(7)
    return [rng.normal(0, 3.4, (H, W, 1)).repeat(3, axis=2).astype(np.int16) for _ in range(4)]


MASK = radial_mask(192)
GRAIN = make_grain()


def make_glow(p: Profile, cy: int) -> Image.Image:
    """Smooth radial halo behind the monogram, precomputed once per profile."""
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    r = np.sqrt((xx - W / 2) ** 2 + (yy - cy) ** 2) / (W * 0.55)
    alpha = (np.clip(1 - r, 0, 1) ** 3.2) * 92
    arr = np.zeros((H, W, 4), dtype=np.uint8)
    arr[..., :3] = np.array(hex_rgb(p.palette[1]), dtype=np.uint8)
    arr[..., 3] = alpha.astype(np.uint8)
    return Image.fromarray(arr, "RGBA")


def add_blobs(layer: Image.Image, p: Profile, t: float, phase: float) -> Image.Image:
    """Screen-blended moving light blobs, drawn at 1/4 scale and upscaled."""
    w, h = W // 4, H // 4
    canvas = np.zeros((h, w, 3), dtype=np.float32)
    colors = [hex_rgb(p.palette[1]), hex_rgb(p.palette[2]), (255, 255, 255)]
    specs = [
        (0.50, 0.30, 0.52, 1.00, 0.00),
        (0.22, 0.50, 0.44, 0.80, 1.10),
        (0.80, 0.44, 0.36, 0.55, 2.30),
    ]
    for i, (bx, by, scale, strength, ph) in enumerate(specs):
        cx = (bx + 0.10 * math.sin(t * 0.55 + ph + phase)) * w
        cy = (by + 0.07 * math.cos(t * 0.42 + ph * 1.3 + phase)) * h
        size = int(min(w, h) * scale * (1 + 0.10 * math.sin(t * 0.7 + ph)))
        if size < 8:
            continue
        blob = (MASK * strength * (0.75 + 0.25 * math.sin(t * 1.1 + ph)))[..., None] * np.array(
            colors[i], dtype=np.float32
        )
        blob_img = Image.fromarray(np.clip(blob, 0, 255).astype(np.uint8), "RGB").resize((size, size), Image.BILINEAR)
        x0 = int(np.clip(cx - size / 2, -size, w))
        y0 = int(np.clip(cy - size / 2, -size, h))
        # paste with screen blend limited to the blob rectangle
        left, top = max(0, x0), max(0, y0)
        right, bottom = min(w, x0 + size), min(h, y0 + size)
        if right <= left or bottom <= top:
            continue
        crop = np.asarray(blob_img.crop((left - x0, top - y0, right - x0, bottom - y0)), dtype=np.float32)
        region = canvas[top:bottom, left:right]
        canvas[top:bottom, left:right] = 255 - (255 - region) * (255 - crop) / 255

    layer = Image.fromarray(np.clip(canvas, 0, 255).astype(np.uint8), "RGB").resize((W, H), Image.BICUBIC)
    return Image.fromarray(np.clip(np.asarray(layer, dtype=np.float32) * 0.9, 0, 255).astype(np.uint8), "RGB")


def wrap(draw: ImageDraw.ImageDraw, text: str, f: ImageFont.FreeTypeFont, max_width: int) -> list[str]:
    words = text.split()
    lines: list[str] = []
    current = ""
    for word in words:
        candidate = f"{current} {word}".strip()
        if draw.textlength(candidate, font=f) <= max_width:
            current = candidate
        else:
            if current:
                lines.append(current)
            current = word
    if current:
        lines.append(current)
    return lines


def compose_frame(p: Profile, bg: Image.Image, i: int, glow: Image.Image | None = None) -> Image.Image:
    t = i / FPS
    phase = (sum(ord(c) for c in p.slug) % 17) / 17 * math.tau

    frame = ImageChops_screen(bg, add_blobs(bg, p, t, phase))

    appear = min(1.0, max(0.0, (t - 0.25) / 0.7))
    ease = 1 - (1 - appear) ** 3

    # halo behind the monogram
    if glow is not None:
        pulse = 0.75 + 0.25 * math.sin(t * 1.2 + phase)
        alpha = np.asarray(glow.getchannel("A"), dtype=np.float32) * ease * pulse
        halo = glow.copy()
        halo.putalpha(Image.fromarray(np.clip(alpha, 0, 255).astype(np.uint8), "L"))
        frame = Image.alpha_composite(frame.convert("RGBA"), halo).convert("RGB")

    # ---- overlay layer (supersampled for crisp text) ----
    layer = Image.new("RGBA", (W * SS, H * SS), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)

    # monogram ring
    cx, cy = W * SS // 2, int(430 * SS)
    accent = hex_rgb(p.palette[1])
    light = hex_rgb(p.palette[2])

    r = int(112 * SS * (1 + 0.035 * math.sin(t * 1.4)))
    d.ellipse([cx - r, cy - r, cx + r, cy + r], outline=light + (int(165 * ease),), width=int(3 * SS))
    r2 = int(150 * SS * (1 + 0.02 * math.cos(t * 0.9 + 1)))
    d.ellipse([cx - r2, cy - r2, cx + r2, cy + r2], outline=accent + (int(55 * ease),), width=int(2 * SS))

    # rotating accent arc
    start = (t * 46 + phase * 40) % 360
    d.arc(
        [cx - r2, cy - r2, cx + r2, cy + r2],
        start=start,
        end=start + 74,
        fill=light + (int(215 * ease),),
        width=int(5 * SS),
    )

    glyph = font(FONT_BOLD, int(96 * SS))
    d.text((cx, cy), p.initials, font=glyph, fill=(255, 255, 255, int(235 * ease)), anchor="mm")

    # tagline
    body = font(FONT_SEMIBOLD, int(35 * SS))
    lines = wrap(d, p.tagline, body, int(540 * SS))
    line_h = int(48 * SS)
    y = int(700 * SS) - (len(lines) - 1) * line_h // 2 + int((1 - ease) * 18 * SS)
    for line in lines:
        d.text((W * SS // 2, y), line, font=body, fill=(255, 255, 255, int(232 * ease)), anchor="mm")
        y += line_h

    # small caption
    small = font(FONT_REGULAR, int(19 * SS))
    label = "ВИДЕО-ВИЗИТКА · PARAHUB"
    d.text(
        (W * SS // 2, int(880 * SS)),
        label,
        font=small,
        fill=(255, 255, 255, int(120 * ease)),
        anchor="mm",
    )

    frame = Image.alpha_composite(frame.convert("RGBA"), layer.resize((W, H), Image.LANCZOS)).convert("RGB")

    # grain — additive, keeps contrast unlike a blend
    noise = GRAIN[i % len(GRAIN)]
    arr = np.asarray(frame, dtype=np.int16) + noise
    return Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), "RGB")


def ImageChops_screen(a: Image.Image, b: Image.Image) -> Image.Image:
    from PIL import ImageChops

    return ImageChops.screen(a, b)


def make_audio(p: Profile, path: Path) -> None:
    """A soft two-chord synth pad so videos are not silent."""
    sr = 44100
    n = int(sr * DURATION)
    t = np.arange(n, dtype=np.float32) / sr
    roots = {
        "alisa": 220.0, "mark": 196.0, "sonya": 233.1, "timur": 174.6, "nika": 207.7,
        "lev": 185.0, "dasha": 246.9, "artem": 164.8, "mila": 220.0, "ivan": 196.0,
        "ksenia": 233.1, "dima": 174.6, "lera": 207.7, "ruslan": 185.0, "demo": 220.0, "plus": 196.0,
    }
    root = roots.get(p.slug, 196.0)
    chord_a = [root, root * 1.25, root * 1.5]
    chord_b = [root * 1.12, root * 1.33, root * 1.68]

    mix = np.zeros(n, dtype=np.float32)
    for idx in range(2):
        start = int(idx * DURATION / 2)
        end = int((idx + 1) * DURATION / 2)
        seg = t[start:end] - t[start]
        env = np.minimum(1, seg / 0.6) * np.minimum(1, (DURATION / 2 - seg) / 0.6)
        chord = chord_a if idx == 0 else chord_b
        for k, freq in enumerate(chord):
            amp = 0.11 / (k + 1)
            mix[start:end] += amp * env * (np.sin(2 * np.pi * freq * seg) + 0.3 * np.sin(2 * np.pi * freq * 2 * seg))
        # gentle tremolo
        mix[start:end] *= 0.9 + 0.1 * np.sin(2 * np.pi * 0.7 * seg)

    # simple one-pole low-pass to soften it
    alpha = 0.25
    out = np.zeros_like(mix)
    acc = 0.0
    for i in range(n):
        acc += alpha * (mix[i] - acc)
        out[i] = acc

    fade = int(sr * 0.35)
    out[:fade] *= np.linspace(0, 1, fade, dtype=np.float32)
    out[-fade:] *= np.linspace(1, 0, fade, dtype=np.float32)
    stereo = np.stack([out, np.roll(out, 90)], axis=1)
    pcm = np.clip(stereo * 32767 * 0.8, -32768, 32767).astype(np.int16)

    with wave.open(str(path), "wb") as wav:
        wav.setnchannels(2)
        wav.setsampwidth(2)
        wav.setframerate(sr)
        wav.writeframes(pcm.tobytes())


def ffmpeg_bin() -> str:
    candidates = [
        os.environ.get("FFMPEG_BIN"),
        str(ROOT / "tools" / "ffmpeg.exe"),
        shutil.which("ffmpeg"),
    ]
    for candidate in candidates:
        if candidate and Path(candidate).exists():
            return candidate
    raise SystemExit(
        "ffmpeg not found. Set FFMPEG_BIN=/path/to/ffmpeg or put ffmpeg.exe into ./tools/. "
        "Videos are only needed to regenerate the demo content; existing demos keep working."
    )


def build(p: Profile, ffmpeg: str, force: bool) -> None:
    video_path = VIDEO_DIR / f"{p.slug}.mp4"
    poster_path = POSTER_DIR / f"{p.slug}.jpg"
    if video_path.exists() and poster_path.exists() and not force:
        print(f"  · {p.slug}: already generated")
        return

    bg = make_background(p)
    glow = make_glow(p, int(430 * H / 1280))
    # keep scratch frames inside the project: sandboxed temp dirs are not always writable
    frames_dir = ROOT / "data" / ".tmp" / f"frames-{p.slug}-{os.getpid()}"
    frames_dir.mkdir(parents=True, exist_ok=True)
    audio_path = frames_dir / "audio.wav"

    try:
        for i in range(FRAMES):
            frame = compose_frame(p, bg, i, glow)
            frame.save(frames_dir / f"{i:04d}.png", compress_level=1)
            if i == 40:
                frame.save(poster_path, quality=88, optimize=True)

        make_audio(p, audio_path)

        cmd = [
            ffmpeg, "-y", "-loglevel", "error",
            "-framerate", str(FPS),
            "-i", str(frames_dir / "%04d.png"),
            "-i", str(audio_path),
            "-c:v", "libx264", "-preset", "medium", "-crf", "23",
            "-pix_fmt", "yuv420p", "-profile:v", "high",
            "-c:a", "aac", "-b:a", "96k", "-ar", "44100",
            "-shortest", "-movflags", "+faststart",
            "-r", str(FPS),
            str(video_path),
        ]
        subprocess.run(cmd, check=True)
        print(f"  ok {p.slug}: {video_path.name} ({video_path.stat().st_size // 1024} KB)", flush=True)
    finally:
        shutil.rmtree(frames_dir, ignore_errors=True)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--only", default="")
    parser.add_argument("--force", action="store_true")
    args = parser.parse_args()

    VIDEO_DIR.mkdir(parents=True, exist_ok=True)
    POSTER_DIR.mkdir(parents=True, exist_ok=True)

    selected = PROFILES
    if args.only:
        wanted = {s.strip() for s in args.only.split(",") if s.strip()}
        selected = [p for p in PROFILES if p.slug in wanted]
        if not selected:
            raise SystemExit(f"Unknown profile(s): {args.only}")

    ffmpeg = ffmpeg_bin()
    print(f"PARAHUB media generator · {len(selected)} profile(s) · ffmpeg={ffmpeg}")
    for p in selected:
        build(p, ffmpeg, args.force)
    print("Done.")


if __name__ == "__main__":
    sys.exit(main())
