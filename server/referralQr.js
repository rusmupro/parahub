import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCanvas, GlobalFonts, loadImage } from '@napi-rs/canvas';
import qrcode from 'qrcode-generator';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
for (const [name, file] of [['PHDisplay', 'segoeuib.ttf']]) {
  const full = path.join('C:/Windows/Fonts', file);
  if (fs.existsSync(full)) GlobalFonts.registerFromPath(full, name);
}

const ink = '#111111';
const paper = '#f3ead9';
const white = '#fffdf5';
const yellow = '#ffd84a';
const teal = '#35d6c4';
const coral = '#ff766e';

let assetsPromise = null;
function assets() {
  if (!assetsPromise) {
    assetsPromise = Promise.all([
      loadImage(path.join(root, 'public/img/logo-word-ink.svg')),
      loadImage(path.join(root, 'public/img/logo-mark.svg')),
    ]).then(([wordmark, mark]) => ({ wordmark, mark }));
  }
  return assetsPromise;
}

function rr(ctx, x, y, w, h, r, fill, stroke = null, line = 8) {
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

function drawQr(ctx, qr, { x, y, size, mark, plaqueRatio = 0.17 }) {
  const count = qr.getModuleCount();
  const quiet = 4;
  const cell = Math.max(4, Math.floor(size / (count + quiet * 2)));
  const actual = cell * (count + quiet * 2);
  const left = x + Math.floor((size - actual) / 2);
  const top = y + Math.floor((size - actual) / 2);
  // White quiet zone card behind the code.
  rr(ctx, left - 22, top - 22, actual + 44, actual + 44, 24, white, ink, 8);
  ctx.fillStyle = ink;
  for (let row = 0; row < count; row++) {
    for (let col = 0; col < count; col++) {
      if (!qr.isDark(row, col)) continue;
      ctx.fillRect(left + (quiet + col) * cell, top + (quiet + row) * cell, cell, cell);
    }
  }
  // High error correction + small centre plaque: logo sits inside the QR, not on top of the quiet zone.
  const plaque = Math.max(76, Math.round(actual * plaqueRatio));
  const px = left + Math.round((actual - plaque) / 2);
  const py = top + Math.round((actual - plaque) / 2);
  rr(ctx, px, py, plaque, plaque, Math.round(plaque * 0.18), white, ink, Math.max(4, Math.round(plaque * 0.035)));
  const markWidth = Math.round(plaque * 0.74);
  const markHeight = Math.round(markWidth * (mark.height / mark.width));
  ctx.drawImage(mark, px + Math.round((plaque - markWidth) / 2), py + Math.round((plaque - markHeight) / 2), markWidth, markHeight);
}

function buildQr(url) {
  // Error-correction H (about 30% recovery) keeps centre-logo codes scannable.
  const qr = qrcode(0, 'H');
  qr.addData(url, 'Byte');
  qr.make();
  return qr;
}

function squareCard({ url, code, size, wordmark, mark }) {
  const W = Math.min(2000, Math.max(480, Number(size) || 1200));
  const canvas = createCanvas(W, W);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = paper;
  ctx.fillRect(0, 0, W, W);
  ctx.fillStyle = 'rgba(17,17,17,.08)';
  for (let y = 34; y < W; y += 36) {
    for (let x = 24 + ((y / 36) % 2) * 18; x < W - 24; x += 36) {
      ctx.beginPath();
      ctx.arc(x, y, 1.8, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // Frame and wordmark.
  const border = Math.max(5, Math.round(W / 150));
  ctx.lineWidth = border;
  ctx.strokeStyle = ink;
  ctx.strokeRect(border * 1.8, border * 1.8, W - border * 3.6, W - border * 3.6);
  const logoWidth = Math.round(W * 0.265);
  ctx.drawImage(wordmark, Math.round(W * 0.055), Math.round(W * 0.045), logoWidth, logoWidth * (wordmark.height / wordmark.width));
  // Tiny top-right sticker.
  ctx.save();
  ctx.translate(W * 0.78, W * 0.105);
  ctx.rotate(-0.06);
  ctx.font = `900 ${Math.round(W * 0.026)}px PHDisplay`;
  const tag = 'ЖИВОЕ ВИДЕО';
  const tw = ctx.measureText(tag).width + W * 0.055;
  rr(ctx, -tw / 2 + W * 0.006, -W * 0.034 + W * 0.008, tw, W * 0.068, W * 0.014, ink, null, 0);
  rr(ctx, -tw / 2, -W * 0.034, tw, W * 0.068, W * 0.014, teal, ink, Math.max(3, W / 300));
  ctx.fillStyle = ink;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(tag, 0, 2);
  ctx.restore();
  const qr = buildQr(url);
  const qrSize = Math.round(W * 0.62);
  drawQr(ctx, qr, { x: Math.round((W - qrSize) / 2), y: Math.round(W * 0.19), size: qrSize, mark });
  ctx.fillStyle = ink;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.font = `900 ${Math.round(W * 0.044)}px PHDisplay`;
  ctx.fillText('СКАНИРУЙ · ЗАХОДИ В PARAHUB', W / 2, W * 0.918);
  ctx.fillStyle = '#514a3c';
  ctx.font = `700 ${Math.round(W * 0.022)}px PHDisplay`;
  ctx.fillText(`реферальный код ${code}`, W / 2, W * 0.955);
  return canvas.toBuffer('image/png');
}

function storyCard({ url, code, wordmark, mark }) {
  const W = 1080;
  const H = 1350;
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = yellow;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = 'rgba(17,17,17,.08)';
  for (let y = 30; y < H; y += 36) {
    for (let x = 20 + ((y / 36) % 2) * 18; x < W - 20; x += 36) {
      ctx.beginPath();
      ctx.arc(x, y, 1.8, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.lineWidth = 10;
  ctx.strokeStyle = ink;
  ctx.strokeRect(16, 16, W - 32, H - 32);
  ctx.drawImage(wordmark, 58, 44, 286, 286 * (wordmark.height / wordmark.width));
  // Small friendly sticker.
  ctx.save();
  ctx.translate(824, 124);
  ctx.rotate(0.06);
  rr(ctx, -154, -44, 308, 88, 18, teal, ink, 7);
  ctx.fillStyle = ink;
  ctx.font = '900 27px PHDisplay';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('10 СЕКУНД · ЖИВОЕ', 0, 2);
  ctx.restore();
  // Headline.
  ctx.fillStyle = ink;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.font = '900 91px PHDisplay';
  ctx.fillText('У ТЕБЯ ЕСТЬ', 58, 338);
  ctx.fillStyle = coral;
  ctx.font = '900 120px PHDisplay';
  ctx.fillText('ДРУГ?', 56, 448);
  const qr = buildQr(url);
  const size = 628;
  drawQr(ctx, qr, { x: Math.round((W - size) / 2), y: 506, size, mark });
  ctx.fillStyle = ink;
  ctx.textAlign = 'center';
  ctx.font = '900 43px PHDisplay';
  ctx.fillText('Сканируй. Там живые люди.', W / 2, 1212);
  ctx.fillStyle = '#3f392f';
  ctx.font = '750 27px PHDisplay';
  ctx.fillText(`Реферальный код · ${code}`, W / 2, 1268);
  ctx.font = '800 23px PHDisplay';
  ctx.fillText('PARAHUB.RU · 18+', W / 2, 1314);
  return canvas.toBuffer('image/png');
}

const cache = new Map();

export async function renderReferralQr({ url, code, format = 'square', size = 1200 }) {
  const mode = format === 'card' ? 'card' : 'square';
  const safeSize = mode === 'card' ? 1080 : Math.min(2000, Math.max(480, Number(size) || 1200));
  const cacheKey = `${mode}:${safeSize}:${code}:${url}`;
  if (cache.has(cacheKey)) return cache.get(cacheKey);
  const { wordmark, mark } = await assets();
  const buffer =
    mode === 'card'
      ? storyCard({ url, code, wordmark, mark })
      : squareCard({ url, code, size: safeSize, wordmark, mark });
  if (cache.size > 80) cache.clear();
  cache.set(cacheKey, buffer);
  return buffer;
}
