#!/usr/bin/env python3
"""Natural Russian neural narration for PARAHUB's SMM agent (Silero v5_ru).

Runs locally on CPU. The script synthesizes each sentence as a whole for
natural prosody, inserts short pauses, writes a 48 kHz WAV and returns
caption-sized timed phrases for the video editor.
"""
from __future__ import annotations

import argparse
import json
import re
from pathlib import Path

import soundfile as sf
import torch
from silero import silero_tts


def split_sentences(text: str) -> list[str]:
    parts = [p.strip() for p in re.split(r"(?<=[.!?…])\s+", text.strip()) if p.strip()]
    result: list[str] = []
    for part in parts:
        if len(part) <= 220:
            result.append(part)
            continue
        # Very long sentence: split at commas/semicolons into manageable clauses.
        clauses = [c.strip() for c in re.split(r"(?<=[,;:])\s+", part) if c.strip()]
        current = ""
        for clause in clauses:
            candidate = f"{current} {clause}".strip()
            if current and len(candidate) > 220:
                result.append(current)
                current = clause
            else:
                current = candidate
        if current:
            result.append(current)
    return result or [text.strip()]


def caption_phrases(sentence: str, start: float, duration: float, max_chars: int = 34, max_words: int = 4) -> list[dict]:
    words = sentence.split()
    chunks: list[list[str]] = []
    current: list[str] = []
    for word in words:
        candidate = " ".join(current + [word])
        if current and (len(candidate) > max_chars or len(current) >= max_words):
            chunks.append(current)
            current = [word]
        else:
            current.append(word)
    if current:
        chunks.append(current)
    # Avoid an orphan last caption ("бесплатно.") when a neighbouring phrase
    # can donate one word while staying within the readable width.
    while len(chunks) > 1 and len(chunks[-1]) == 1 and len(chunks[-2]) > 2:
        moved = chunks[-2].pop()
        candidate = f"{moved} {' '.join(chunks[-1])}"
        if len(candidate) > max_chars or len(chunks[-1]) >= max_words:
            chunks[-2].append(moved)
            break
        chunks[-1].insert(0, moved)
    weights = [max(1, len(" ".join(chunk))) for chunk in chunks]
    total = max(1, sum(weights))
    position = start
    result = []
    for chunk, weight in zip(chunks, weights):
        span = duration * weight / total
        result.append(
            {
                "text": " ".join(chunk),
                "offset": round(position, 3),
                "duration": round(span, 3),
            }
        )
        position += span
    return result


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--text-file", required=True)
    parser.add_argument("--speaker", default="eugene")
    parser.add_argument("--sample-rate", type=int, default=48000)
    parser.add_argument("--out-wav", required=True)
    parser.add_argument("--out-captions", required=True)
    args = parser.parse_args()

    text = Path(args.text_file).read_text(encoding="utf-8").strip()
    if not text:
        raise RuntimeError("Текст для озвучки пуст")

    model, _example = silero_tts(language="ru", speaker="v5_ru")
    model.to(torch.device("cpu"))
    sr = args.sample_rate
    pause = torch.zeros(int(sr * 0.28), dtype=torch.float32)
    pieces: list[torch.Tensor] = []
    captions: list[dict] = []
    cursor = 0.0
    for sentence in split_sentences(text):
        audio = model.apply_tts(text=sentence, speaker=args.speaker, sample_rate=sr).detach().cpu().float().reshape(-1)
        # A short tail prevents clipped final consonants and sounds natural.
        fitted = torch.cat([audio, torch.zeros(int(sr * 0.08), dtype=torch.float32)])
        duration = len(fitted) / sr
        captions.extend(caption_phrases(sentence, cursor, duration))
        pieces.extend([fitted, pause])
        cursor += len(fitted) / sr + len(pause) / sr

    waveform = torch.cat(pieces).clamp(-1.0, 1.0).numpy()
    sf.write(args.out_wav, waveform, sr, subtype="PCM_16")
    Path(args.out_captions).write_text(json.dumps(captions, ensure_ascii=False), encoding="utf-8")
    print(json.dumps({"engine": f"silero-v5_ru-{args.speaker}", "duration": round(len(waveform) / sr, 3), "captions": len(captions)}))


if __name__ == "__main__":
    main()
