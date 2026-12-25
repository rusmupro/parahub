// Render a 9:16 silent brand teaser for the localization release.
// Usage: node tools/make-language-promo.mjs
// Requires Windows fonts and tools/ffmpeg.exe; output is committed under public/img/.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { createCanvas, GlobalFonts, loadImage } from '@napi-rs/canvas';
import { LOCALES } from '../public/js/i18n.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const W = 1080;
const H = 1920;
const FPS = 24;
const DURATION = 9;
const frames = Math.round(FPS * DURATION);
const paper = '#f3ead9';
const ink = '#111111';
const yellow = '#ffd84a';
const teal = '#35d6c4';
const coral = '#ff766e';
const white = '#fffdf5';

function register(name, file) {
  const full = path.join('C:/Windows/Fonts', file);
  if (fs.existsSync(full)) GlobalFonts.registerFromPath(full, name);
}
register('PHBold', 'segoeuib.ttf');
register('PHText', 'segoeui.ttf');
register('PHArial', 'arialbd.ttf');
register('PHCJK', 'msyhbd.ttc');
register('PHSerif', 'georgiab.ttf');
const display = 'PHBold, PHArial, PHCJK';
const text = 'PHText, PHArial, PHCJK';
const serif = 'PHSerif, PHCJK';

const canvas = createCanvas(W, H);
const ctx = canvas.getContext('2d');
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const ease = (v) => 1 - Math.pow(1 - clamp(v), 3);
const fade = (t, start, length = 0.32) => ease((t - start) / length);
const lerp = (a, b, k) => a + (b - a) * k;

function rr(x, y, w, h, r, fill, stroke = ink, line = 6) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.lineWidth = line;
    ctx.strokeStyle = stroke;
    ctx.stroke();
  }
}

function sticker(label, x, y, color, rotate = -0.06, size = 38) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rotate);
  ctx.font = `900 ${size}px ${display}`;
  const w = ctx.measureText(label).width + 42;
  rr(-w / 2, -size * 0.84, w, size * 1.75, 10, color, ink, 5);
  ctx.fillStyle = ink;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 0, 1);
  ctx.restore();
}

let logo;
try {
  logo = await loadImage(path.join(root, 'public/img/logo-word-ink.svg'));
} catch {
  logo = null;
}

function frameBase() {
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = paper;
  ctx.fillRect(0, 0, W, H);
  // Paper grain / printed dots. Deterministic so every render is identical.
  ctx.fillStyle = 'rgba(17,17,17,0.07)';
  for (let y = 38; y < H; y += 46) {
    for (let x = 26 + ((y / 46) % 2) * 23; x < W; x += 46) {
      ctx.beginPath();
      ctx.arc(x, y, 1.3, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // Masthead.
  if (logo) {
    const lw = 360;
    const lh = lw * (logo.height / logo.width);
    ctx.drawImage(logo, 64, 78, lw, lh);
  } else {
    ctx.fillStyle = ink;
    ctx.font = `900 54px ${display}`;
    ctx.textAlign = 'left';
    ctx.fillText('PARAHUB', 64, 132);
  }
  sticker('29 ЯЗЫКОВ', W - 172, 116, yellow, 0.05, 30);
  ctx.fillStyle = ink;
  ctx.fillRect(0, H - 20, W, 20);
}

function phaseOne(t) {
  const k = ease(clamp((t - 0.08) / 0.72));
  ctx.save();
  ctx.translate(W / 2, 760);
  ctx.scale(lerp(0.7, 1, k), lerp(0.7, 1, k));
  ctx.rotate(-0.035);
  ctx.globalAlpha = k;
  rr(-370, -325, 740, 650, 54, yellow, ink, 12);
  ctx.globalAlpha = 1;
  ctx.fillStyle = ink;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `900 470px ${display}`;
  ctx.fillText('29', 0, -28);
  ctx.font = `900 70px ${display}`;
  ctx.fillText('ЯЗЫКОВ', 0, 248);
  ctx.restore();
  ctx.globalAlpha = fade(t, 0.58);
  ctx.fillStyle = ink;
  ctx.textAlign = 'center';
  ctx.font = `900 72px ${display}`;
  ctx.fillText('вместо восьми', W / 2, 1230);
  ctx.font = `600 42px ${text}`;
  ctx.fillStyle = '#4b463d';
  ctx.fillText('24 полных машинных каталога · 4 беты', W / 2, 1320);
  ctx.globalAlpha = 1;
}

const rows = [];
for (let r = 0; r < 4; r += 1) rows.push([]);
LOCALES.forEach((item, i) => rows[i % rows.length].push(item.label.replace(' (бета)', '')));
const palette = [
  [ink, white],
  [yellow, ink],
  [teal, ink],
  [coral, ink],
];

function phaseTwo(t) {
  const local = t - 2.15;
  if (local < 0) return;
  ctx.globalAlpha = fade(local, 0);
  ctx.fillStyle = ink;
  ctx.textAlign = 'left';
  ctx.font = `900 76px ${display}`;
  ctx.fillText('Теперь — на родном.', 64, 350);
  ctx.font = `600 38px ${text}`;
  ctx.fillStyle = '#4b463d';
  ctx.fillText('Язык выбирается в шапке ленты или в профиле.', 64, 415);
  for (let r = 0; r < rows.length; r += 1) {
    ctx.font = `800 46px ${display}`;
    const h = 98;
    const gap = 18;
    const widths = rows[r].map((label) => ctx.measureText(label).width + 58);
    const total = widths.reduce((a, b) => a + b, 0) + gap * rows[r].length;
    const speed = r % 2 === 0 ? 170 : -150;
    let shift = ((((local * speed) % total) + total) % total);
    if (r % 2 === 1) shift -= total;
    let x = shift;
    const y = 540 + r * 230;
    while (x < W + 20) {
      for (let c = 0; c < rows[r].length; c += 1) {
        const [bg, fg] = palette[(c + r) % palette.length];
        const w = widths[c];
        if (x + w > -20 && x < W + 20) {
          rr(x, y, w, h, 26, bg, ink, 5);
          ctx.fillStyle = fg;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(rows[r][c], x + w / 2, y + h / 2 + 3);
        }
        x += w + gap;
        if (x > W + 20) break;
      }
    }
  }
  ctx.globalAlpha = 1;
}

function phaseThree(t) {
  const local = t - 5.15;
  if (local < 0) return;
  ctx.globalAlpha = fade(local, 0);
  ctx.fillStyle = ink;
  ctx.textAlign = 'left';
  ctx.font = `900 112px ${display}`;
  ctx.fillText('Честно,', 64, 410);
  ctx.font = `italic 900 112px ${serif}`;
  ctx.fillText('как в анкете.', 64, 540);
  const rows3 = [
    ['24 полных каталога', teal],
    ['4 беты — пока не идеально', yellow],
    ['Нужна вычитка носителей', ink],
  ];
  rows3.forEach(([label, bg], i) => {
    const k = fade(local, 0.2 + i * 0.17);
    if (!k) return;
    ctx.save();
    ctx.globalAlpha = k;
    ctx.translate(lerp(-90, 0, k), 0);
    ctx.font = `800 51px ${display}`;
    const w = ctx.measureText(label).width + 68;
    rr(64, 720 + i * 170, w, 114, 22, bg, ink, 6);
    ctx.fillStyle = bg === ink ? white : ink;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, 98, 781 + i * 170);
    ctx.restore();
  });
  ctx.globalAlpha = fade(local, 0.75);
  ctx.fillStyle = ink;
  ctx.textAlign = 'left';
  ctx.font = `600 42px ${text}`;
  ctx.fillText('Калмыцкий · даргинский · кумыкский · ингушский', 64, 1325);
  ctx.fillText('остаются в бете и ждут носителей.', 64, 1388);
  ctx.globalAlpha = 1;
}

function phaseFour(t) {
  const local = t - 7.05;
  if (local < 0) return;
  ctx.globalAlpha = fade(local, 0);
  const k = ease(clamp(local / 0.5));
  ctx.save();
  ctx.translate(lerp(0, 0, k), lerp(80, 0, k));
  ctx.globalAlpha = k;
  ctx.fillStyle = ink;
  ctx.textAlign = 'left';
  ctx.font = `900 144px ${display}`;
  ctx.fillText('Выбери', 64, 790);
  ctx.fillStyle = teal;
  ctx.fillText('свой язык.', 64, 950);
  ctx.globalAlpha = 1;
  ctx.restore();
  ctx.globalAlpha = fade(local, 0.28);
  rr(64, 1090, 820, 126, 28, yellow, ink, 8);
  ctx.fillStyle = ink;
  ctx.font = `900 68px ${display}`;
  ctx.textBaseline = 'middle';
  ctx.fillText('parahub.ru  →', 106, 1156);
  ctx.globalAlpha = fade(local, 0.5);
  rr(64, 1300, 950, 260, 26, ink, ink, 8);
  ctx.fillStyle = white;
  ctx.font = `italic 700 58px ${serif}`;
  ctx.fillText('Переводится интерфейс.', 102, 1388);
  ctx.fillStyle = yellow;
  ctx.fillText('Химия — нет.', 102, 1480);
  ctx.globalAlpha = 1;
}

function draw(t) {
  frameBase();
  if (t < 2.35) phaseOne(t);
  else if (t < 5.35) {
    phaseTwo(t);
    // A thin wipe keeps the marquee entrance from feeling like a hard cut.
    const z = clamp((t - 2.15) / 0.25);
    if (z < 1) {
      ctx.fillStyle = paper;
      ctx.fillRect(W * z, 0, W * (1 - z), H);
    }
  } else if (t < 7.25) phaseThree(t);
  else phaseFour(t);
  // A subtle 9:16-safe frame and a progress pencil at the bottom.
  ctx.strokeStyle = ink;
  ctx.lineWidth = 12;
  ctx.strokeRect(14, 14, W - 28, H - 28);
  ctx.fillStyle = yellow;
  ctx.fillRect(48, H - 58, (W - 96) * clamp(t / DURATION), 16);
  ctx.strokeStyle = ink;
  ctx.lineWidth = 5;
  ctx.strokeRect(48, H - 58, W - 96, 16);
}

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'parahub-lang-promo-'));
try {
  for (let i = 0; i < frames; i += 1) {
    draw(i / FPS);
    fs.writeFileSync(path.join(temp, `f-${String(i).padStart(4, '0')}.png`), canvas.toBuffer('image/png'));
  }
  draw(1.1);
  fs.writeFileSync(path.join(root, 'public/img/parahub-29-languages.jpg'), canvas.toBuffer('image/jpeg', 86));
  const out = path.join(root, 'public/img/parahub-29-languages.mp4');
  execFileSync(
    path.join(root, 'tools/ffmpeg.exe'),
    ['-y', '-hide_banner', '-loglevel', 'error', '-framerate', String(FPS), '-i', path.join(temp, 'f-%04d.png'), '-an', '-c:v', 'libx264', '-preset', 'slow', '-crf', '21', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out],
    { stdio: 'inherit' },
  );
  console.log('wrote', out, fs.statSync(out).size, 'bytes');
  console.log('wrote poster', path.join(root, 'public/img/parahub-29-languages.jpg'));
} finally {
  fs.rmSync(temp, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
}
