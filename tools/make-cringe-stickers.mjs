// Generates the intentionally over-confident PARAHUB social sticker pack.
// Usage: node tools/make-cringe-stickers.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCanvas, GlobalFonts, loadImage } from '@napi-rs/canvas';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'public/img/cringe');
fs.mkdirSync(outDir, { recursive: true });
for (const [name, file] of [['PHDisplay', 'segoeuib.ttf'], ['PHSerif', 'georgiab.ttf'], ['PHScript', 'georgiai.ttf']]) {
  const full = path.join('C:/Windows/Fonts', file);
  if (fs.existsSync(full)) GlobalFonts.registerFromPath(full, name);
}
const W = 1080;
const H = 1350;
const ink = '#111111';
const paper = '#f3ead9';
const yellow = '#ffd84a';
const teal = '#35d6c4';
const coral = '#ff766e';
const white = '#fffdf5';
const canvas = createCanvas(W, H);
const ctx = canvas.getContext('2d');
let logo;
try {
  logo = await loadImage(path.join(root, 'public/img/logo-word-ink.svg'));
} catch {
  logo = null;
}

function rr(x, y, w, h, r, fill, stroke = ink, line = 8) {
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
function base(color = paper) {
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = 'rgba(17,17,17,.075)';
  for (let y = 32; y < H; y += 42) {
    for (let x = 24 + ((y / 42) % 2) * 21; x < W; x += 42) {
      ctx.beginPath();
      ctx.arc(x, y, 1.4, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  if (logo) ctx.drawImage(logo, 54, 54, 305, 305 * (logo.height / logo.width));
  ctx.lineWidth = 12;
  ctx.strokeStyle = ink;
  ctx.strokeRect(14, 14, W - 28, H - 28);
}
function sticker(label, x, y, color, rot = -0.05, size = 40) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.font = `900 ${size}px PHDisplay`;
  const w = ctx.measureText(label).width + 48;
  rr(-w / 2, -size * 0.83, w, size * 1.8, 12, color, ink, 6);
  ctx.fillStyle = ink;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 0, 2);
  ctx.restore();
}
function save(name) {
  fs.writeFileSync(path.join(outDir, name), canvas.toBuffer('image/jpeg', 90));
  console.log('wrote', name);
}

// 1. «Я не ИИ, я натуральный»
base(teal);
ctx.fillStyle = ink;
ctx.font = '900 150px PHDisplay';
ctx.textAlign = 'left';
ctx.fillText('Я НЕ ИИ.', 66, 430);
ctx.fillStyle = yellow;
ctx.font = '900 98px PHDisplay';
ctx.fillText('Я НАТУРАЛЬНЫЙ.', 62, 585);
rr(60, 690, 940, 220, 28, ink, ink, 8);
ctx.fillStyle = white;
ctx.font = '900 74px PHDisplay';
ctx.textAlign = 'center';
ctx.fillText('ПРОВЕРЕНО', W / 2, 780);
ctx.fillStyle = teal;
ctx.fillText('КАМЕРОЙ.', W / 2, 862);
sticker('10 СЕКУНД ПРАВДЫ', W / 2, 1055, coral, 0.05, 50);
ctx.fillStyle = ink;
ctx.font = '800 43px PHDisplay';
ctx.textAlign = 'center';
ctx.fillText('PARAHUB.RU · 18+', W / 2, 1235);
save('ya-ne-ii.jpg');

// 2. «Твоя анкета слишком идеальна»
base(yellow);
ctx.fillStyle = ink;
ctx.textAlign = 'left';
ctx.font = '900 137px PHDisplay';
ctx.fillText('ТВОЯ АНКЕТА', 58, 420);
ctx.fillStyle = coral;
ctx.fillText('СЛИШКОМ', 58, 565);
ctx.fillStyle = ink;
ctx.fillText('ИДЕАЛЬНА.', 58, 710);
ctx.font = 'italic 700 74px PHSerif';
ctx.fillStyle = ink;
ctx.fillText('Подозрительно.', 70, 860);
rr(64, 925, 940, 155, 24, paper, ink, 8);
ctx.font = '800 53px PHDisplay';
ctx.textAlign = 'center';
ctx.fillStyle = ink;
ctx.fillText('ПОКАЖИ СЕБЯ В КАДРЕ.', W / 2, 1018);
ctx.fillStyle = ink;
ctx.font = '800 43px PHDisplay';
ctx.fillText('PARAHUB.RU · ЖИВОЕ ВИДЕО · 18+', W / 2, 1200);
save('tvoya-anketa-slishkom-idealna.jpg');

// 3. «Мама, я живой человек»
base(coral);
ctx.fillStyle = ink;
ctx.textAlign = 'left';
ctx.font = '900 159px PHDisplay';
ctx.fillText('МАМА,', 64, 430);
ctx.fillStyle = paper;
ctx.fillText('Я ЖИВОЙ', 64, 595);
ctx.fillText('ЧЕЛОВЕК!', 64, 755);
sticker('И У МЕНЯ ЕСТЬ ВИДЕО-ВИЗИТКА', W / 2, 935, yellow, -0.035, 38);
ctx.fillStyle = ink;
ctx.font = 'italic 700 67px PHSerif';
ctx.textAlign = 'center';
ctx.fillText('Это не ИИ. Это PARAHUB.', W / 2, 1090);
ctx.font = '800 43px PHDisplay';
ctx.fillText('PARAHUB.RU · 18+', W / 2, 1235);
save('mama-ya-zhivoy.jpg');

// 4. «Настоящее не генерируется»
base(paper);
ctx.fillStyle = ink;
ctx.textAlign = 'left';
ctx.font = '900 151px PHDisplay';
ctx.fillText('НАСТОЯЩЕЕ', 60, 425);
ctx.fillStyle = teal;
ctx.fillText('НЕ', 60, 585);
ctx.fillStyle = ink;
ctx.font = '900 118px PHDisplay';
ctx.fillText('ГЕНЕРИРУЕТСЯ.', 60, 745);
ctx.fillStyle = ink;
ctx.font = '600 42px PHDisplay';
ctx.fillText('10 секунд с камеры.', 66, 860);
ctx.fillText('Без фотошопа, фильтров и ИИ-аватаров.', 66, 922);
sticker('ТОЛЬКО ЖИВЫЕ ЛЮДИ', W / 2, 1070, yellow, 0.04, 53);
ctx.fillStyle = ink;
ctx.font = '800 43px PHDisplay';
ctx.textAlign = 'center';
ctx.fillText('PARAHUB.RU · 18+', W / 2, 1235);
save('nastoyashchee-ne-generiruetsya.jpg');
