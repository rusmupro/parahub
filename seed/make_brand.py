#!/usr/bin/env python3
"""Build the PARAHUB logo set from the brand definition seen in the promo clip.

Logo = glossy double heart (back heart offset up-left + front heart with a
white play triangle) + the wordmark where "PARA" is solid tiffany and
"HUB" is a white outline.

Outputs (public/img):
  logo.svg       full horizontal lockup
  logo-mark.svg  the mark only (favicon, app icon)
  logo-word.svg  the wordmark only (launch splash animation)
"""
from pathlib import Path

from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from fontTools.pens.svgPathPen import SVGPathPen

ROOT = Path(__file__).resolve().parent.parent
IMG = ROOT / "public" / "img"
FONT = ROOT / "seed" / "fonts" / "Montserrat-Variable.ttf"

ACCENT = "#39D6CE"
OUTLINE = "#F2FEFC"
HUB_FILL = "#FFFFFF"
HUB_OUTLINE = "#000000"
HUB_INK = "#111513"
PARA_INK = "#067E7A"
HEART_LIGHT = "#5AE8E2"
HEART_DARK = "#0BB2AD"
BACK_LIGHT = "#C2FCF8"
BACK_DARK = "#78EFE9"
SEAM = "#063A3D"

# A plump heart, 400 x 325 units. An 8px (post-scale) round stroke softens
# the silhouette the same way the 3D heart in the clip does.
HEART = (
    "M200 316C190 316 180 312 172 304C110 252 20 190 20 100"
    "C20 48 62 10 116 10C148 10 180 26 200 56"
    "C220 26 252 10 284 10C338 10 380 48 380 100"
    "C380 190 290 252 228 304C220 312 210 316 200 316Z"
)

# Mark geometry in a 200px-tall design box.
MARK_FRONT = "translate(42 36) scale(0.5)"
# the back heart is pulled further up-left so it reads as a separate heart
MARK_BACK = "translate(-6 0) scale(0.5)"
MARK_STROKE = 16  # in heart-local units -> 8px after scale(0.5)
PLAY = "M131 94L131 149L179 121.5Z"
PLAY_STROKE = 16
MARK_VIEW = "0 0 250 210"


def heart_mark() -> str:
    return (
        '<g class="ph-mark">'
        '<path d="{h}" transform="{back}" fill="url(#ph-back)" stroke="url(#ph-back)" '
        'stroke-width="{sw}" stroke-linejoin="round"/>'
        '<path d="{h}" transform="{front}" fill="none" stroke="{seam}" stroke-opacity="0.62" '
        'stroke-width="48" stroke-linejoin="round"/>'
        '<path d="{h}" transform="{front}" fill="url(#ph-front)" stroke="url(#ph-front)" '
        'stroke-width="{sw}" stroke-linejoin="round"/>'
        '<path d="{play}" fill="{outline}" stroke="{outline}" stroke-width="{ps}" '
        'stroke-linejoin="round"/>'
        "</g>"
    ).format(
        h=HEART,
        back=MARK_BACK,
        front=MARK_FRONT,
        sw=MARK_STROKE,
        play=PLAY,
        outline=OUTLINE,
        ps=PLAY_STROKE,
        seam=SEAM,
    )


def defs(prefix: str) -> str:
    return (
        f'<defs>'
        f'<linearGradient id="{prefix}front" x1="0.15" y1="0" x2="0.82" y2="1">'
        f'<stop offset="0" stop-color="{HEART_LIGHT}"/>'
        f'<stop offset="0.55" stop-color="#2DD8D1"/>'
        f'<stop offset="1" stop-color="{HEART_DARK}"/>'
        f"</linearGradient>"
        f'<linearGradient id="{prefix}back" x1="0.1" y1="0" x2="0.9" y2="1">'
        f'<stop offset="0" stop-color="{BACK_LIGHT}"/>'
        f'<stop offset="1" stop-color="{BACK_DARK}"/>'
        f"</linearGradient>"
        f"</defs>"
    )


def make_word(light=False):
    """Returns (svg_fragment, width_px, cap_px, baseline)."""
    font = TTFont(str(FONT))
    instantiateVariableFont(font, {"wght": 700}, inplace=True)
    upm = font["head"].unitsPerEm
    cap = font["OS/2"].sCapHeight  # 700
    cap_px = 62.0
    s = cap_px / cap
    # Montserrat is a little wider than the wordmark in the clip: condense
    # horizontally a touch so the lockup keeps the clip's proportions.
    sx = s * 0.8
    glyph_set = font.getGlyphSet()
    cmap = font.getBestCmap()
    hmtx = font["hmtx"]

    def glyph_path(ch):
        name = cmap[ord(ch)]
        pen = SVGPathPen(glyph_set)
        glyph_set[name].draw(pen)
        return name, pen.getCommands(), hmtx[name][0]

    # natural Montserrat fit; only a hair of extra air between glyphs
    seq = [glyph_path(c) for c in "PARAHUB"]
    natural = sum(w for _, _, w in seq)
    tracking = 6.0
    word_gap = 64.0  # extra air between PARA and HUB (font units)

    out = []
    x = 0.0
    para_end = None
    for i, (name, d, w) in enumerate(seq):
        if i == 4:  # after PARA
            para_end = x
        out.append((name, d, x))
        x += w + tracking
        if i == 3:
            x += word_gap
    width_units = x - tracking

    baseline = 148.0
    x0 = 278.0

    def emit(group, fill, stroke, stroke_width):
        body = []
        for name, d, ox in group:
            body.append(
                f'<path d="{d}" transform="translate({x0 + ox * sx:.2f} {baseline}) scale({sx:.6f} {-s:.6f})"/>'
            )
        attrs = f'fill="{fill}"'
        if stroke:
            attrs = f'fill="none" stroke="{stroke}" stroke-width="{stroke_width}" stroke-linejoin="round"'
        return f"<g {attrs}>" + "".join(body) + "</g>"

    # PARA is solid tiffany. HUB is solid white with a black contour so it
    # stays readable at small sizes (the old outline-only HUB disappeared).
    if light:
        # light surfaces: darker tiffany + solid ink HUB (no white outline needed)
        svg = emit(out[:4], PARA_INK, None, 0) + emit(out[4:], HUB_INK, None, 0)
    else:
        svg = (
            emit(out[:4], ACCENT, None, 0)
            + emit(out[4:], "none", HUB_OUTLINE, 46)
            + emit(out[4:], HUB_FILL, None, 0)
        )
    return svg, width_units * sx, x0


def main():
    word_svg, word_width, word_x = make_word()
    light_word_svg, _, _ = make_word(light=True)
    word_end = word_x + word_width
    print(f"word: x={word_x:.1f} width={word_width:.1f} end={word_end:.1f}")

    # full lockup -----------------------------------------------------------
    lock_w = int(round(word_end + 8))
    lock_h = 212
    full = f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {lock_w} {lock_h}" role="img" aria-label="PARAHUB">
{defs("ph-")}
<g transform="translate(0 2)">{heart_mark()}</g>
{word_svg}
</svg>
"""
    (IMG / "logo.svg").write_text(full, encoding="utf-8")

    # mark only -------------------------------------------------------------
    mark = f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="{MARK_VIEW}" role="img" aria-label="PARAHUB">
{defs("ph-")}
{heart_mark()}
</svg>
"""
    (IMG / "logo-mark.svg").write_text(mark, encoding="utf-8")

    # word only (splash) ----------------------------------------------------
    wx = int(word_x) - 2
    ww = int(word_width) + 4
    word_only = f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="{wx} 0 {ww} 204" role="img" aria-label="PARAHUB">
{word_svg}
</svg>
"""
    (IMG / "logo-word.svg").write_text(word_only, encoding="utf-8")

    # light-surface variants: for paper backgrounds inside the app
    light_full = f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {lock_w} {lock_h}" role="img" aria-label="PARAHUB">
{defs("ph-")}
<g transform="translate(0 2)">{heart_mark()}</g>
{light_word_svg}
</svg>
"""
    (IMG / "logo-ink.svg").write_text(light_full, encoding="utf-8")
    light_word_only = f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="{wx} 0 {ww} 204" role="img" aria-label="PARAHUB">
{light_word_svg}
</svg>
"""
    (IMG / "logo-word-ink.svg").write_text(light_word_only, encoding="utf-8")

    # tiny preview page for pixel checks
    preview = f"""<!doctype html><meta charset="utf-8">
<body style="margin:0;background:#08090a;display:flex;flex-direction:column;gap:24px;padding:32px;align-items:flex-start">
<img src="../public/img/logo.svg" style="height:64px">
<img src="../public/img/logo.svg" style="height:30px">
<div style="background:#101214;border-radius:20px;padding:24px 32px"><img src="../public/img/logo.svg" style="height:96px"></div>
<img src="../public/img/logo-mark.svg" style="height:96px">
<img src="../public/img/logo-word.svg" style="height:32px">
</body>"""
    (ROOT / "shots" / "logo-preview.html").write_text(preview, encoding="utf-8")


if __name__ == "__main__":
    main()
