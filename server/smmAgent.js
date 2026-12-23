/**
 * Local, no-API creative agent for PARAHUB SMM studio.
 *
 * It turns a short spoken/written brief into a publishable post and renders a
 * branded image (1080×1350) or a short vertical slideshow (1080×1920) on the
 * server. No third-party generation service or API key is involved.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createCanvas, loadImage, GlobalFonts } from '@napi-rs/canvas';
import ffmpegPath from 'ffmpeg-static';
import { config } from '../config.js';

const BRAND = {
  ink: '#101817',
  cream: '#f7f2e7',
  paper: '#fffdf7',
  teal: '#3fd5cc',
  aqua: '#b9f4ea',
  yellow: '#ffd43b',
  muted: '#51605d',
};

let fontsRegistered = false;
let logoCache;

function registerFonts() {
  if (fontsRegistered) return;
  fontsRegistered = true;
  GlobalFonts.registerFromPath(path.join(config.publicDir, 'fonts', 'montserrat-ph.ttf'), 'ParahubSans');
}

function font(size, weight = 700) {
  return `${weight} ${size}px ParahubSans`;
}

function roundRect(ctx, x, y, w, h, radius, fill, stroke = '') {
  const r = Math.min(radius, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 3;
    ctx.stroke();
  }
}

function wrapLines(ctx, text, maxWidth, breakLongWords = true) {
  const lines = [];
  for (const paragraph of String(text || '').split(/\n+/)) {
    let line = '';
    for (let word of paragraph.trim().split(/\s+/).filter(Boolean)) {
      if (breakLongWords && ctx.measureText(word).width > maxWidth) {
        if (line) {
          lines.push(line);
          line = '';
        }
        let chunk = '';
        for (const char of word) {
          if (ctx.measureText(chunk + char).width > maxWidth && chunk) {
            lines.push(chunk);
            chunk = char;
          } else chunk += char;
        }
        line = chunk;
        continue;
      }
      const next = line ? `${line} ${word}` : word;
      if (line && ctx.measureText(next).width > maxWidth) {
        lines.push(line);
        line = word;
      } else line = next;
    }
    if (line) lines.push(line);
  }
  return lines;
}

function fitText(ctx, text, { width, height, maxSize, minSize = 34, maxLines = 8, weight = 700, lineHeight = 1.06 }) {
  for (let size = maxSize; size >= minSize; size -= 2) {
    ctx.font = font(size, weight);
    const lines = wrapLines(ctx, text, width);
    if (lines.length <= maxLines && lines.length * size * lineHeight <= height) return { size, lines };
  }
  const size = minSize;
  ctx.font = font(size, weight);
  const lines = wrapLines(ctx, text, width).slice(0, maxLines);
  if (lines.length) lines[lines.length - 1] = `${lines[lines.length - 1].replace(/[\s.,…]+$/u, '')}…`;
  return { size, lines };
}

function drawLines(ctx, lines, x, y, size, lineHeight, color = BRAND.ink) {
  ctx.font = font(size, 700);
  ctx.fillStyle = color;
  ctx.textBaseline = 'top';
  lines.forEach((line, index) => ctx.fillText(line, x, y + index * size * lineHeight));
  return y + lines.length * size * lineHeight;
}

async function drawBrand(ctx, { x = 64, y = 62, light = false } = {}) {
  const color = light ? BRAND.cream : BRAND.ink;
  const icon = await logo();
  ctx.drawImage(icon, x, y, 86, 86);
  ctx.font = font(38, 800);
  ctx.fillStyle = color;
  ctx.textBaseline = 'top';
  ctx.fillText('PARAHUB', x + 106, y + 4);
  ctx.font = font(17, 600);
  ctx.fillStyle = light ? '#b5dcd6' : BRAND.muted;
  ctx.fillText('ЖИВЫЕ ВИДЕО-ЗНАКОМСТВА', x + 108, y + 55);
}

async function logo() {
  if (!logoCache) logoCache = await loadImage(path.join(config.publicDir, 'img', 'logo-mark.png'));
  return logoCache;
}

function drawDottedTexture(ctx, width, height) {
  ctx.fillStyle = '#ddd6c6';
  for (let y = 24; y < height; y += 30) {
    for (let x = 24 + ((y / 30) % 2 ? 15 : 0); x < width; x += 30) {
      ctx.beginPath();
      ctx.arc(x, y, 1.35, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function drawBadge(ctx, cx, cy, radius, top, bottom, { bg = BRAND.teal, fg = BRAND.ink } = {}) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(-0.12);
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = BRAND.ink;
  ctx.stroke();
  ctx.rotate(0.12);
  ctx.fillStyle = fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = font(Math.round(radius * 0.29), 800);
  ctx.fillText(top, 0, -radius * 0.15);
  ctx.font = font(Math.round(radius * 0.23), 700);
  ctx.fillText(bottom, 0, radius * 0.22);
  ctx.restore();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
}

function decoratePoster(ctx, W, H) {
  ctx.fillStyle = BRAND.cream;
  ctx.fillRect(0, 0, W, H);
  drawDottedTexture(ctx, W, H);
  ctx.save();
  ctx.globalAlpha = 0.95;
  ctx.beginPath();
  ctx.arc(W + 15, 140, 248, 0, Math.PI * 2);
  ctx.fillStyle = BRAND.teal;
  ctx.fill();
  ctx.restore();
  ctx.save();
  ctx.translate(W - 238, 178);
  ctx.rotate(0.14);
  roundRect(ctx, -150, -40, 300, 80, 20, BRAND.yellow, BRAND.ink);
  ctx.fillStyle = BRAND.ink;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = font(25, 800);
  ctx.fillText('100% ЖИВОЕ ВИДЕО', 0, 2);
  ctx.restore();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = BRAND.ink;
  ctx.fillRect(0, H - 18, W, 18);
  ctx.fillStyle = BRAND.teal;
  ctx.fillRect(0, H - 18, W * 0.63, 18);
}

function makeImageCanvas({ headline, subline, tag, W = 1080, H = 1350, poster = true }) {
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');
  decoratePoster(ctx, W, H);
  return { canvas, ctx };
}

async function renderImage({ headline, subline, tag, id, W = 1080, H = 1350, poster = true }) {
  registerFonts();
  const { canvas, ctx } = makeImageCanvas({ headline, subline, tag, W, H, poster });
  await drawBrand(ctx, { x: 62, y: 56 });
  ctx.save();
  ctx.translate(W - 124, 70);
  ctx.rotate(0.12);
  roundRect(ctx, -58, -22, 130, 48, 13, BRAND.ink);
  ctx.fillStyle = BRAND.cream;
  ctx.font = font(19, 800);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('18+', 7, 3);
  ctx.restore();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';

  ctx.fillStyle = BRAND.teal;
  ctx.beginPath();
  ctx.moveTo(58, 232);
  ctx.lineTo(110 + Math.min(260, headline.length * 9), 222);
  ctx.lineTo(86 + Math.min(300, headline.length * 10), 260);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = BRAND.ink;
  ctx.font = font(23, 800);
  ctx.fillText(tag.toUpperCase(), 68, 216);

  const fitted = fitText(ctx, headline, { width: W - 126, height: 505, maxSize: 118, minSize: 58, maxLines: 5 });
  const endY = drawLines(ctx, fitted.lines, 64, 314, fitted.size, 1.04);
  roundRect(ctx, 68, Math.min(endY + 26, 846), Math.min(350, W - 136), 16, 8, BRAND.yellow);

  ctx.fillStyle = BRAND.ink;
  ctx.font = font(31, 600);
  const sub = wrapLines(ctx, subline, W - 140).slice(0, 2);
  sub.forEach((line, i) => ctx.fillText(line, 68, 884 + i * 42));

  const ctaY = H - 190;
  roundRect(ctx, 64, ctaY, W - 128, 108, 25, BRAND.ink);
  ctx.fillStyle = BRAND.cream;
  ctx.font = font(32, 800);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('СМОТРЕТЬ АНКЕТЫ  →  PARAHUB.RU', W / 2, ctaY + 55);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  drawBadge(ctx, W - 155, ctaY - 94, 77, '10 сек', 'живого видео', { bg: BRAND.teal });

  const dir = path.join(config.mediaDir, 'smm');
  await fs.mkdir(dir, { recursive: true });
  const out = path.join(dir, `${id}.jpg`);
  await fs.writeFile(out, canvas.toBuffer('image/jpeg', 91));
  return out;
}

function drawVideoBase(ctx, W, H, bg) {
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  drawDottedTexture(ctx, W, H);
  ctx.save();
  ctx.globalAlpha = 0.16;
  ctx.beginPath();
  ctx.arc(W + 40, H * 0.22, 420, 0, Math.PI * 2);
  ctx.fillStyle = BRAND.teal;
  ctx.fill();
  ctx.restore();
}

export async function renderVideoSlides({ headline, text, id }) {
  registerFonts();
  const W = 1080;
  const H = 1920;
  const dir = path.join(config.mediaDir, 'smm');
  await fs.mkdir(dir, { recursive: true });
  const files = [`${id}-1.jpg`, `${id}-2.jpg`, `${id}-3.jpg`].map((name) => path.join(dir, name));

  // Slide 1 — brand opener.
  {
    const canvas = createCanvas(W, H);
    const ctx = canvas.getContext('2d');
    drawVideoBase(ctx, W, H, BRAND.ink);
    const icon = await logo();
    ctx.save();
    ctx.translate(W / 2, 625);
    ctx.beginPath();
    ctx.arc(0, 0, 262, 0, Math.PI * 2);
    ctx.fillStyle = BRAND.teal;
    ctx.fill();
    ctx.restore();
    ctx.drawImage(icon, W / 2 - 184, 441, 368, 368);
    ctx.fillStyle = BRAND.cream;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = font(116, 800);
    ctx.fillText('PARAHUB', W / 2, 1002);
    ctx.fillStyle = BRAND.teal;
    ctx.font = font(42, 700);
    ctx.fillText('ЖИВЫЕ ВИДЕО-ЗНАКОМСТВА', W / 2, 1102);
    ctx.fillStyle = '#d1dcd8';
    ctx.font = font(37, 500);
    ctx.fillText('10 секунд настоящего видео', W / 2, 1232);
    ctx.fillStyle = BRAND.cream;
    ctx.font = font(31, 700);
    ctx.fillText('ВМЕСТО ИДЕАЛЬНЫХ ФОТО', W / 2, 1300);
    roundRect(ctx, 330, 1690, 420, 76, 38, 'rgba(255,255,255,0.12)', '#516861');
    ctx.fillStyle = BRAND.ink;
    ctx.fillStyle = BRAND.cream;
    ctx.font = font(27, 700);
    ctx.fillText('ЛИСТАЙТЕ →', W / 2, 1729);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    await fs.writeFile(files[0], canvas.toBuffer('image/jpeg', 91));
  }

  // Slide 2 — the message / headline.
  {
    const canvas = createCanvas(W, H);
    const ctx = canvas.getContext('2d');
    drawVideoBase(ctx, W, H, BRAND.cream);
    await drawBrand(ctx, { x: 68, y: 84 });
    ctx.fillStyle = BRAND.teal;
    ctx.fillRect(68, 280, 272, 18);
    ctx.fillStyle = BRAND.ink;
    ctx.font = font(27, 800);
    ctx.fillText('ГЛАВНОЕ', 68, 318);
    const fitted = fitText(ctx, headline, { width: W - 136, height: 660, maxSize: 124, minSize: 64, maxLines: 5 });
    let y = drawLines(ctx, fitted.lines, 68, 410, fitted.size, 1.06);
    y += 46;
    ctx.fillStyle = BRAND.muted;
    ctx.font = font(39, 600);
    const body = wrapLines(ctx, text, W - 138).slice(0, 4);
    body.forEach((line) => {
      if (y < 1590) ctx.fillText(line, 68, y);
      y += 55;
    });
    roundRect(ctx, 68, 1668, 500, 72, 36, BRAND.ink);
    ctx.fillStyle = BRAND.cream;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = font(28, 800);
    ctx.fillText('ДАЛЬШЕ — САМОЕ ВАЖНОЕ', 318, 1705);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    await fs.writeFile(files[1], canvas.toBuffer('image/jpeg', 91));
  }

  // Slide 3 — CTA.
  {
    const canvas = createCanvas(W, H);
    const ctx = canvas.getContext('2d');
    drawVideoBase(ctx, W, H, BRAND.teal);
    await drawBrand(ctx, { x: 68, y: 84 });
    ctx.fillStyle = BRAND.ink;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.font = font(132, 800);
    ctx.fillText('10 СЕКУНД', 64, 520);
    ctx.fillStyle = BRAND.cream;
    ctx.fillText('ВМЕСТО', 64, 678);
    ctx.fillText('АБСОЛЮТНО', 64, 820);
    ctx.fillText('ВСЕХ ФОТО', 64, 962);
    ctx.fillStyle = BRAND.ink;
    ctx.font = font(46, 700);
    ctx.fillText('ЖИВОЕ ВИДЕО С КАМЕРЫ.', 68, 1180);
    roundRect(ctx, 64, 1340, W - 128, 250, 40, BRAND.cream, BRAND.ink);
    ctx.fillStyle = BRAND.ink;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = font(50, 800);
    ctx.fillText('СМОТРЕТЬ АНКЕТЫ', W / 2, 1435);
    ctx.font = font(66, 800);
    ctx.fillText('PARAHUB.RU →', W / 2, 1515);
    ctx.font = font(27, 700);
    ctx.fillText('БЕСПЛАТНО  •  18+', W / 2, 1660);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    await fs.writeFile(files[2], canvas.toBuffer('image/jpeg', 91));
  }
  return files;
}

function runFfmpeg(args) {
  return new Promise((resolve, reject) => {
    const child = spawn(ffmpegPath, args, { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
    let stderr = '';
    child.stderr.on('data', (chunk) => {
      stderr = (stderr + String(chunk)).slice(-12000);
    });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`ffmpeg завершился с кодом ${code}: ${stderr.split('\n').slice(-4).join(' ')}`));
    });
    const timer = setTimeout(() => {
      try { child.kill('SIGKILL'); } catch { /* already done */ }
    }, 120_000);
    child.on('close', () => clearTimeout(timer));
  });
}

async function renderVideo({ headline, text, id }) {
  const files = await renderVideoSlides({ headline, text, id });
  const dir = path.join(config.mediaDir, 'smm');
  const out = path.join(dir, `${id}.mp4`);
  // Slide 2 is the most useful poster frame for HTML5 players.
  await fs.copyFile(files[1], path.join(dir, `${id}.jpg`));
  const filter = [
    '[0:v]fps=30,format=yuv420p,setsar=1[v0]',
    '[1:v]fps=30,format=yuv420p,setsar=1[v1]',
    '[2:v]fps=30,format=yuv420p,setsar=1[v2]',
    '[v0][v1]xfade=transition=fade:duration=0.4:offset=2.0[x1]',
    '[x1][v2]xfade=transition=fade:duration=0.4:offset=4.25,format=yuv420p[v]',
  ].join(';');
  try {
    await runFfmpeg([
      '-y',
      '-loop', '1', '-t', '2.4', '-i', files[0],
      '-loop', '1', '-t', '2.65', '-i', files[1],
      '-loop', '1', '-t', '2.7', '-i', files[2],
      '-filter_complex', filter,
      '-map', '[v]', '-t', '6.95',
      '-an', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '24',
      '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-r', '30', out,
    ]);
  } finally {
    await Promise.all(files.map((file) => fs.rm(file, { force: true })));
  }
  return out;
}

export function localPostPlan(brief) {
  const raw = String(brief || '').replace(/\r/g, '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  if (raw.length < 3) throw new Error('Опишите идею поста хотя бы в двух словах');
  if (raw.length > 1200) throw new Error('Бриф слишком длинный — максимум 1200 символов');
  let main = raw
    .replace(/^(пожалуйста[,\s]+)?(сделай|создай|составь|напиши|придумай|подготовь|давай)\s+(мне\s+)?/i, '')
    .replace(/^(?:небольшой|короткий|новый|красивый|рекламный|продающий)\s+/i, '')
    .replace(/^(?:нужен|нужна|нужно)\s+/i, '')
    .replace(/^(?:пост|текст|публикац\w*|иде\w*)(?:[-\s]+(?:анонс|новост\w*|совет|напоминание|промо))?\s*(?::|—|-)?\s*/i, '')
    .replace(/^(?:на\s+тему|про|о|об)\s+(?:том,\s*)?(?:что|как)\s+/i, '')
    .replace(/^(?:на\s+тему|про|о|об)\s+/i, '')
    .replace(/^(?:рассказать|сообщить|объявить|объяснить),?\s+(?:что|о|об|про)\s+/i, '')
    .replace(/^[,;:.\-\s]+/, '')
    .trim();
  if (!main) main = raw;
  // A trailing request like “сделай бодро и добавь призыв…” is a style note,
  // not part of the message itself. It must not end up inside the published post.
  main = main.replace(/([.!?…])\s*(?:сделай|сделайте|добавь|добавьте|напиши|напишите|расскажи|расскажите|оформи|оформите|придумай|придумайте|используй|используйте|выбери|выберите|укажи|укажите|сократи|сократите|убери|уберите|постарайся|постарайтесь|пиши|пишите)(?=\s|$|[.,!?;:])[\s\S]*$/iu, '$1').trim();
  const styleTail = '(?:коротко|кратко|попроще|подробно|поподробнее|с\\s+юмором|бодро|дружелюбно|неформально|официально|по\\s+делу|продающе|эмоционально)';
  main = main.replace(new RegExp(`\\s*(?:[—–-]|,)\\s*${styleTail}(?:\\s+и\\s+${styleTail})*\\s*([.!?…]?)$`, 'iu'), '$1').trim();
  main = main.charAt(0).toUpperCase() + main.slice(1);
  if (!/[.!?…»"']$/.test(main)) main += '.';

  const lower = raw.toLowerCase();
  const intent = /бесплат|акци|скидк|подар|бонус|розыгрыш|промокод|пробн|регистрац|7 дней|дедлайн|успей/i.test(lower)
    ? 'promo'
    : /безопас|правил|совет|инструкц|как защит|как не|осторож|подскаж/i.test(lower)
      ? 'tips'
      : /вопрос|как вы|почему|расскажи|поделись|согласн|кто тоже|а у вас/i.test(lower)
        ? 'question'
        : 'news';

  const hasUrl = /https?:\/\//i.test(main);
  const site = hasUrl ? '' : '\n\nСмотреть анкеты → https://parahub.ru';
  let text;
  let tag;
  let subline = '10 секунд видео с камеры вместо идеальных фото';
  if (intent === 'promo') {
    tag = 'Новость';
    const tail = /бесплат/i.test(main) ? '18+' : 'Успейте посмотреть — это бесплатно. 18+';
    text = `PARAHUB — живые видео-знакомства.\n\n${main}${site}\n\n${tail}`;
  } else if (intent === 'tips') {
    tag = 'Полезно';
    text = `Полезное о живых знакомствах.\n\n${main}\n\nВ PARAHUB вместо идеальных фото — 10 секунд видео с камеры: голос, мимика и настоящий человек.${site}`;
  } else if (intent === 'question') {
    tag = 'Вопрос';
    text = `${main}\n\nПоделитесь мнением в комментариях. А посмотреть живые видеоанкеты можно здесь:${site.replace('\n\nСмотреть анкеты → ', '\n')}`;
    subline = 'Выскажитесь в комментариях — интересно ваше мнение';
  } else {
    tag = 'Новое';
    text = `PARAHUB — живые видео-знакомства.\n\n${main}${site}\n\nПокажите себя как есть. 18+`;
  }
  text = text.replace(/\n{3,}/g, '\n\n').trim();
  if (text.length > 1024) text = `${text.slice(0, 1018).replace(/\s+\S*$/u, '')}…`;

  const firstSentence = (main.split(/[.!?\n]/)[0] || main).replace(/^["«]|["»]$/g, '').trim();
  let headline = firstSentence;
  if (headline.length > 54) {
    const words = headline.split(/\s+/);
    let short = '';
  for (const word of words) {
      if ((short ? `${short} ${word}` : word).length > 46) break;
      short = short ? `${short} ${word}` : word;
    }
    headline = short.replace(/[,;:—–-]+$/u, '') || headline.slice(0, 46).replace(/\s+\S*$/u, '');
    // Do not end a big cover headline on a dangling preposition or conjunction.
    const dangling = /(?:^|\s)(?:и|а|но|в|во|на|с|со|к|ко|о|об|от|до|для|по|за|из|у|без|при|через|или|что|как|это)$/iu;
    while (dangling.test(headline)) headline = headline.replace(/\s+\S+$/u, '').trim();
  }
  headline = headline.replace(/[.!?]+$/g, '');
  if (!headline) headline = 'Живые видео-знакомства';
  return { brief: raw, main, intent, tag, headline, subline, text };
}

export async function generateSmmAgentContent({ id, brief, format = 'image' }) {
  const plan = localPostPlan(brief);
  const type = format === 'video' ? 'video' : 'image';
  const dir = path.join(config.mediaDir, 'smm');
  await fs.mkdir(dir, { recursive: true });
  let file;
  if (type === 'video') file = await renderVideo({ headline: plan.headline, text: plan.main, id });
  else file = await renderImage({ headline: plan.headline, subline: plan.subline, tag: plan.tag, id });
  const name = path.basename(file);
  return {
    ...plan,
    format: type,
    mediaUrl: `/media/smm/${name}`,
    posterUrl: type === 'video' ? `/media/smm/${id}.jpg` : '',
    engine: 'local-template-v1',
  };
}
