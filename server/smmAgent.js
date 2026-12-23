/**
 * Local, no-API creative agent for PARAHUB SMM studio.
 *
 * It turns a short spoken/written brief into a publishable post and renders a
 * branded image (1080×1350) or a short vertical slideshow (1080×1920) on the
 * server. No third-party generation service or API key is involved.
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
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

function runFfmpeg(args, timeoutMs = 120_000) {
  return new Promise((resolve, reject) => {
    const child = spawn(ffmpegPath, args, { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
    let stderr = '';
    child.stderr.on('data', (chunk) => {
      stderr = (stderr + String(chunk)).slice(-12000);
    });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`ffmpeg завершился с кодом ${code}: ${stderr.split('\n').slice(-18).join(' | ')}`));
    });
    const timer = setTimeout(() => {
      try { child.kill('SIGKILL'); } catch { /* already done */ }
      reject(new Error('ffmpeg: превышено время рендера'));
    }, timeoutMs);
    child.on('close', () => clearTimeout(timer));
  });
}

/**
 * Converts display copy into words the Russian neural voice should pronounce
 * naturally.
 * Links and brand names are spelled the way they should sound, not read as
 * Latin characters or a URL.
 */
export function russianSpeechText(value) {
  return String(value || '')
    .replace(/https?:\/\/(?:www\.)?parahub\.ru[^\s)]*/gi, ' на сайте парахаб точка ру ')
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/@parahub_app\b/gi, ' парахаб приложение ')
    .replace(/PARAHUB\+/gi, 'Парахаб плюс')
    .replace(/PARAHUB\b/gi, 'Парахаб')
    .replace(/\b18\+/g, 'восемнадцать плюс')
    .replace(/[→←↑↓•·|#*_`<>«»"]/g, ' ')
    .replace(/\p{Extended_Pictographic}/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

async function readWavDurationMs(file) {
  const buffer = await fs.readFile(file);
  let offset = 12;
  let sampleRate = 22050;
  let channels = 1;
  let bits = 16;
  let dataBytes = Math.max(0, buffer.length - 44);
  while (offset + 8 <= buffer.length) {
    const id = buffer.toString('ascii', offset, offset + 4);
    const size = buffer.readUInt32LE(offset + 4);
    if (id === 'fmt ' && offset + 24 <= buffer.length) {
      channels = buffer.readUInt16LE(offset + 10);
      sampleRate = buffer.readUInt32LE(offset + 12);
      bits = buffer.readUInt16LE(offset + 22);
    } else if (id === 'data') {
      dataBytes = Math.min(size, buffer.length - offset - 8);
      break;
    }
    offset += 8 + size + (size % 2);
  }
  const bytesPerSecond = sampleRate * channels * (bits / 8);
  return Math.round((dataBytes / Math.max(1, bytesPerSecond)) * 1000);
}

function runPiper({ bin, model, text, wav, timeoutMs = 120_000 }) {
  return new Promise((resolve, reject) => {
    const child = spawn(
      bin,
      ['--model', model, '--output_file', wav, '--length-scale', '1.0', '--sentence-silence', '0.25'],
      { stdio: ['pipe', 'ignore', 'pipe'], windowsHide: true },
    );
    let stderr = '';
    child.stderr.on('data', (chunk) => {
      stderr = (stderr + String(chunk)).slice(-4000);
    });
    child.on('error', reject);
    const timer = setTimeout(() => {
      try { child.kill('SIGKILL'); } catch { /* already gone */ }
      reject(new Error('Русский голос: превышено время синтеза'));
    }, timeoutMs);
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(`Русский голос завершился с кодом ${code}: ${stderr.split('\n').slice(-2).join(' ')}`));
    });
    child.stdin.on('error', () => {});
    child.stdin.end(text, 'utf8');
  });
}

function runVoiceProcess({ python, script, args, timeoutMs = 180_000 }) {
  return new Promise((resolve, reject) => {
    const child = spawn(python, [script, ...args], { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
    let stderr = '';
    child.stderr.on('data', (chunk) => {
      stderr = (stderr + String(chunk)).slice(-4000);
    });
    child.on('error', reject);
    const timer = setTimeout(() => {
      try { child.kill('SIGKILL'); } catch { /* already gone */ }
      reject(new Error('Нейроголос: превышено время синтеза'));
    }, timeoutMs);
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(`Нейроголос завершился с кодом ${code}: ${stderr.split('\n').slice(-2).join(' ')}`.slice(0, 500)));
    });
  });
}

/**
 * Natural Russian neural voice (Silero v5_ru, local CPU inference).
 * Returns Opus/OGG for the preview and Telegram voice messages plus timed
 * caption phrases used to burn synchronized subtitles into the real-footage
 * video. No external service is called during synthesis.
 */
export async function synthesizeRussianVoice({ id, text, dir }) {
  const spoken = russianSpeechText(text);
  if (!spoken) return { audioUrl: '', durationMs: 0, error: 'Нет текста для озвучки', captions: [], engine: '' };
  const ttsRoot = String(process.env.SMM_TTS_DIR || '').trim() || path.join(config.dataDir, 'tts');
  const python = String(process.env.SMM_TTS_PYTHON || '').trim() || path.join(ttsRoot, 'venv', 'bin', 'python');
  const script = path.join(config.root, 'tools', 'ru_voice.py');
  const speaker = String(process.env.SMM_TTS_SPEAKER || '').trim() || 'eugene';
  if (!existsSync(python) || !existsSync(script)) {
    return { audioUrl: '', durationMs: 0, error: 'Русский нейроголос Silero не установлен на сервере', captions: [], engine: '' };
  }
  const textFile = path.join(dir, `${id}.voice.txt`);
  const captionsFile = path.join(dir, `${id}.captions.json`);
  const wav = path.join(dir, `${id}.voice.wav`);
  const ogg = path.join(dir, `${id}.ogg`);
  try {
    await fs.writeFile(textFile, spoken, 'utf8');
    await runVoiceProcess({
      python,
      script,
      args: ['--text-file', textFile, '--speaker', speaker, '--sample-rate', '48000', '--out-wav', wav, '--out-captions', captionsFile],
      timeoutMs: 180_000,
    });
    const raw = JSON.parse(await fs.readFile(captionsFile, 'utf8'));
    const captions = Array.isArray(raw)
      ? raw.map((item) => ({
          text: String(item.text || '').trim(),
          offset: Number(item.offset) || 0,
          duration: Number(item.duration) || 0,
        })).filter((item) => item.text && Number.isFinite(item.offset) && Number.isFinite(item.duration))
      : [];
    if (!captions.length) throw new Error('Нейроголос не вернул тайминги для субтитров');
    const durationMs = await readWavDurationMs(wav);
    if (!durationMs) throw new Error('Нейроголос вернул пустое аудио');
    await runFfmpeg(['-y', '-i', wav, '-vn', '-c:a', 'libopus', '-b:a', '96k', '-application', 'audio', '-ar', '48000', '-ac', '1', ogg]);
    const stat = await fs.stat(ogg);
    if (stat.size < 1000) throw new Error('Нейроголос вернул слишком короткое аудио');
    return { audioUrl: `/media/smm/${id}.ogg`, durationMs, error: '', captions, engine: `silero-v5_ru-${speaker}` };
  } catch (error) {
    await fs.rm(ogg, { force: true });
    return { audioUrl: '', durationMs: 0, error: String(error.message || error), captions: [], engine: '' };
  } finally {
    await Promise.all([fs.rm(textFile, { force: true }), fs.rm(captionsFile, { force: true }), fs.rm(wav, { force: true })]);
  }
}

async function renderSlideshowVideo({ headline, text, id, audioPath = '', audioDurationMs = 0 }) {
  const files = await renderVideoSlides({ headline, text, id });
  const dir = path.join(config.mediaDir, 'smm');
  const out = path.join(dir, `${id}.mp4`);
  // Slide 2 is the most useful poster frame for HTML5 players.
  await fs.copyFile(files[1], path.join(dir, `${id}.jpg`));
  const hasAudio = Boolean(audioPath && existsSync(audioPath));
  const totalSec = hasAudio ? Math.max(7, audioDurationMs / 1000 + 0.45) : 6.95;
  const fade = 0.4;
  const pad = (2 * fade) / 3;
  const d1 = totalSec * 0.24 + pad;
  const d2 = totalSec * 0.52 + pad;
  const d3 = totalSec * 0.24 + pad;
  const off1 = d1 - fade;
  const off2 = d1 + d2 - 2 * fade;
  const seconds = (value) => Number(value.toFixed(3)).toString();
  const filter = [
    '[0:v]fps=30,format=yuv420p,setsar=1[v0]',
    '[1:v]fps=30,format=yuv420p,setsar=1[v1]',
    '[2:v]fps=30,format=yuv420p,setsar=1[v2]',
    `[v0][v1]xfade=transition=fade:duration=${fade}:offset=${seconds(off1)}[x1]`,
    `[x1][v2]xfade=transition=fade:duration=${fade}:offset=${seconds(off2)},format=yuv420p[v]`,
  ].join(';');
  const args = [
    '-y',
    '-loop', '1', '-t', seconds(d1), '-i', files[0],
    '-loop', '1', '-t', seconds(d2), '-i', files[1],
    '-loop', '1', '-t', seconds(d3), '-i', files[2],
  ];
  if (hasAudio) args.push('-i', audioPath);
  args.push(
    '-filter_complex', filter,
    '-map', '[v]',
  );
  if (hasAudio) args.push('-map', '3:a', '-c:a', 'aac', '-b:a', '96k', '-ac', '1', '-ar', '48000');
  else args.push('-an');
  args.push(
    '-t', seconds(totalSec),
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '24',
    '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-r', '30', out,
  );
  try {
    await runFfmpeg(args, Math.min(240_000, Math.max(120_000, audioDurationMs + 120_000)));
  } finally {
    await Promise.all(files.map((file) => fs.rm(file, { force: true })));
  }
  return out;
}

const VIDEO_CLIP_PALETTES = {
  promo: ['mila', 'mark', 'demo', 'dasha', 'plus', 'sonya', 'lev', 'lera'],
  news: ['demo', 'mark', 'mila', 'plus', 'dasha', 'sonya', 'lev', 'lera'],
  tips: ['lera', 'sonya', 'mark', 'mila', 'plus', 'lev', 'demo', 'dasha'],
  question: ['plus', 'mila', 'sonya', 'lev', 'demo', 'dasha', 'mark', 'lera'],
};

function shortHash(value) {
  let hash = 2166136261;
  for (const char of String(value || '')) {
    hash ^= char.codePointAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function montageClipPath(name) {
  for (const candidate of [
    path.join(config.publicDir, 'landing', 'agent-clips', `${name}.mp4`),
    path.join(config.mediaDir, 'videos', `${name}.mp4`),
  ]) {
    if (existsSync(candidate)) return candidate;
  }
  return '';
}

function chooseMontageClips({ id, intent, totalSec }) {
  const palette = VIDEO_CLIP_PALETTES[intent] || VIDEO_CLIP_PALETTES.news;
  const count = Math.min(5, Math.max(3, Math.ceil(totalSec / 4.8)));
  const start = shortHash(id) % palette.length;
  const clips = [];
  for (let index = 0; index < count; index += 1) {
    const name = palette[(start + index * 3) % palette.length];
    const file = montageClipPath(name);
    if (file && !clips.some((clip) => clip.name === name)) clips.push({ name, file });
  }
  return clips;
}

function seconds(value) {
  return Number(Number(value).toFixed(3)).toString();
}

function filterPath(value) {
  return String(value).replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'");
}

function assTime(secondsValue) {
  const totalCs = Math.max(0, Math.round(secondsValue * 100));
  const cs = totalCs % 100;
  const totalSeconds = Math.floor(totalCs / 100);
  const secondsPart = totalSeconds % 60;
  const minutes = Math.floor(totalSeconds / 60) % 60;
  const hours = Math.floor(totalSeconds / 3600);
  return `${hours}:${String(minutes).padStart(2, '0')}:${String(secondsParts(secondsPart)).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

function secondsParts(value) {
  return String(value).padStart(2, '0');
}

function assEscape(text) {
  return String(text || '').replace(/[\\{}]/g, '').replace(/\r?\n/g, ' ').trim();
}

function wrapCoverLines(text, maxChars = 15, maxLines = 3) {
  const lines = [];
  let line = '';
  for (const word of String(text || '').toUpperCase().split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (line && next.length > maxChars) {
      lines.push(line);
      line = word;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines.slice(0, maxLines);
}

function captionChunks(boundaries, { maxChars = 34, maxWords = 5 } = {}) {
  const chunks = [];
  let current = [];
  const flush = () => {
    if (current.length) chunks.push(current);
    current = [];
  };
  for (const boundary of boundaries) {
    const previous = current[current.length - 1];
    const gap = previous ? boundary.offset - (previous.offset + previous.duration) : 0;
    const proposedText = [...current, boundary].map((item) => item.text).join(' ');
    if (current.length && (proposedText.length > maxChars || current.length >= maxWords || gap > 0.48)) flush();
    current.push(boundary);
  }
  flush();
  return chunks.map((chunk, index) => {
    const start = Math.max(0, chunk[0].offset - 0.04);
    const last = chunk[chunk.length - 1];
    const rawEnd = last.offset + last.duration + 0.22;
    const nextStart = index + 1 < chunks.length ? chunks[index + 1][0].offset - 0.05 : rawEnd;
    return { start, end: Math.max(start + 0.35, Math.min(rawEnd, nextStart)), text: chunk.map((item) => item.text).join(' ') };
  });
}

/**
 * Builds one ASS file containing both animated graphic titles and synchronized
 * bottom captions timed to the Silero sentence narration.
 */
async function buildVideoAss({ id, headline, captions, totalSec, dir }) {
  const lines = [
    '[Script Info]',
    'ScriptType: v4.00+',
    'PlayResX: 1080',
    'PlayResY: 1920',
    'WrapStyle: 0',
    'ScaledBorderAndShadow: yes',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    'Style: Caption,Montserrat,64,&H00FFFFFF,&H00FFFFFF,&H18181210,&H28181210,-1,0,0,0,100,100,0,0,3,22,0,2,58,58,248,1',
    'Style: Headline,Montserrat,94,&H00101010,&H00101010,&H003BD4FF,&H003BD4FF,-1,0,0,0,100,100,0,0,3,24,0,8,0,0,0,1',
    'Style: Sticker,Montserrat,38,&H00101010,&H00101010,&H00CCD53F,&H00CCD53F,-1,0,0,0,100,100,0,0,3,15,0,9,0,0,0,1',
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ];
  const cover = wrapCoverLines(headline, 15, 3).map(assEscape).join('\\N');
  if (cover) {
    const titleEnd = Math.min(Math.max(2.7, totalSec * 0.3), 4.8, totalSec - 0.5);
    lines.push(
      `Dialogue: 1,${assTime(0.18)},${assTime(titleEnd)},Headline,,0,0,0,,{\\an8\\pos(540,310)\\fad(240,320)\\fscx86\\fscy86\\t(0,300,\\fscx100\\fscy100)}${cover}`,
    );
  }
  lines.push(
    `Dialogue: 2,${assTime(0.62)},${assTime(Math.min(totalSec - 0.25, 4.4))},Sticker,,0,0,0,,{\\an9\\pos(1038,244)\\frz-6\\fad(260,300)}100% ЖИВОЕ`,
  );
  for (const chunk of captions) {
    const start = Math.max(0, Number(chunk.offset) || 0);
    const end = Math.min(totalSec - 0.05, start + (Number(chunk.duration) || 0));
    lines.push(
      `Dialogue: 3,${assTime(start)},${assTime(end)},Caption,,0,0,0,,{\\fad(70,60)}${assEscape(chunk.text)}`,
    );
  }
  const file = path.join(dir, `${id}.ass`);
  await fs.writeFile(file, `${lines.join('\n')}\n`, 'utf8');
  return file;
}

/** Transparent brand/gradient overlay placed over the footage. */
async function renderVideoOverlay(id, dir) {
  registerFonts();
  const width = 1080;
  const height = 1920;
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');
  const top = ctx.createLinearGradient(0, 0, 0, 330);
  top.addColorStop(0, 'rgba(5,11,10,0.84)');
  top.addColorStop(1, 'rgba(5,11,10,0)');
  ctx.fillStyle = top;
  ctx.fillRect(0, 0, width, 330);
  const bottom = ctx.createLinearGradient(0, 1120, 0, height);
  bottom.addColorStop(0, 'rgba(5,10,9,0)');
  bottom.addColorStop(0.48, 'rgba(5,10,9,0.52)');
  bottom.addColorStop(1, 'rgba(5,10,9,0.95)');
  ctx.fillStyle = bottom;
  ctx.fillRect(0, 1120, width, height - 1120);
  roundRect(ctx, 42, 44, 430, 116, 25, 'rgba(8,15,14,0.62)');
  await drawBrand(ctx, { x: 66, y: 58, light: true });
  roundRect(ctx, 870, 58, 150, 68, 20, 'rgba(8,15,14,0.68)');
  ctx.fillStyle = BRAND.cream;
  ctx.font = font(28, 800);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('18+', 945, 94);
  roundRect(ctx, 170, 1772, 740, 78, 39, BRAND.teal, BRAND.ink);
  ctx.fillStyle = BRAND.ink;
  ctx.font = font(29, 800);
  ctx.fillText('СМОТРЕТЬ АНКЕТЫ  →  PARAHUB.RU', 540, 1812);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  const file = path.join(dir, `${id}.overlay.png`);
  await fs.writeFile(file, canvas.toBuffer('image/png'));
  return file;
}

/**
 * New v3 video: real licensed stock clips, slow camera drift, color grade,
 * crossfades, animated title graphics, persistent brand/CTA overlay and
 * phrase-timed captions burned in at the bottom, with the neural voice track.
 */
async function renderVideo({ headline, text, id, audioPath = '', audioDurationMs = 0, captions = [], intent = 'news' }) {
  if (!audioPath || !existsSync(audioPath) || !captions?.length) {
    return renderSlideshowVideo({ headline, text, id, audioPath, audioDurationMs });
  }
  const dir = path.join(config.mediaDir, 'smm');
  const out = path.join(dir, `${id}.mp4`);
  const poster = path.join(dir, `${id}.jpg`);
  const totalSec = Math.max(6.7, audioDurationMs / 1000 + 0.6);
  const clips = chooseMontageClips({ id, intent, totalSec });
  if (clips.length < 3) return renderSlideshowVideo({ headline, text, id, audioPath, audioDurationMs });
  const fade = 0.45;
  const needed = totalSec + (clips.length - 1) * fade;
  const durations = clips.map(() => Number((needed / clips.length).toFixed(3)));
  durations[durations.length - 1] = Number((needed - durations.slice(0, -1).reduce((sum, value) => sum + value, 0)).toFixed(3));
  const overlayPath = await renderVideoOverlay(id, dir);
  const assPath = await buildVideoAss({ id, headline, captions, totalSec, dir });
  const args = ['-y'];
  for (let index = 0; index < clips.length; index += 1) {
    const duration = durations[index];
    const maxStart = Math.max(0, 10 - duration - 0.25);
    const start = Number((0.15 + ((shortHash(`${id}|${index}|${clips[index].name}`) % 1000) / 1000) * Math.min(2.6, maxStart)).toFixed(2));
    args.push('-stream_loop', '-1', '-ss', seconds(start), '-t', seconds(duration), '-i', clips[index].file);
  }
  const overlayIndex = clips.length;
  args.push('-loop', '1', '-framerate', '30', '-t', seconds(totalSec), '-i', overlayPath);
  const audioIndex = overlayIndex + 1;
  args.push('-i', audioPath);
  const graph = [];
  for (let index = 0; index < clips.length; index += 1) {
    const driftX = 24 + index * 4;
    const driftY = 16 + index * 3;
    const speed = 0.32 + index * 0.035;
    graph.push(
      `[${index}:v]scale=1200:2134:flags=lanczos,setsar=1,fps=30,` +
        `crop=w=1080:h=1920:x='(in_w-out_w)/2+${driftX}*sin(t*${speed})':y='(in_h-out_h)/2+${driftY}*cos(t*${(speed - 0.09).toFixed(3)})',` +
        `eq=contrast=1.07:saturation=1.13:brightness=0.012,unsharp=5:5:0.45,format=yuv420p,` +
        `trim=duration=${seconds(durations[index])},setpts=PTS-STARTPTS,fps=30,settb=AVTB[v${index}]`,
    );
  }
  let previous = 'v0';
  let offset = durations[0] - fade;
  for (let index = 1; index < clips.length; index += 1) {
    const label = `x${index}`;
    const transition = index % 2 === 1 ? 'smoothleft' : 'fade';
    graph.push(`[${previous}][v${index}]xfade=transition=${transition}:duration=${fade}:offset=${seconds(offset)}[${label}]`);
    previous = label;
    if (index < clips.length - 1) offset += durations[index] - fade;
  }
  graph.push(`[${previous}]format=yuv420p[vcross]`);
  graph.push(`[${overlayIndex}:v]format=rgba[ov]`);
  graph.push('[vcross][ov]overlay=0:0:shortest=1[vover]');
  const fontsDir = filterPath(path.join(config.publicDir, 'fonts'));
  graph.push(`[vover]ass=filename='${filterPath(assPath)}':fontsdir='${fontsDir}'[vout]`);
  args.push(
    '-filter_complex', graph.join(';'),
    '-map', '[vout]', '-map', `${audioIndex}:a`,
    '-t', seconds(totalSec),
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '25',
    '-pix_fmt', 'yuv420p', '-r', '30', '-movflags', '+faststart',
    '-c:a', 'aac', '-b:a', '128k', '-ac', '1', '-ar', '48000', out,
  );
  try {
    await runFfmpeg(args, 300_000);
    await runFfmpeg(['-y', '-ss', '1.8', '-i', out, '-frames:v', '1', '-q:v', '2', poster], 60_000);
    return out;
  } catch (error) {
    await Promise.all([fs.rm(out, { force: true }), fs.rm(poster, { force: true })]);
    throw error;
  } finally {
    await Promise.all([fs.rm(overlayPath, { force: true }), fs.rm(assPath, { force: true })]);
  }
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
  const voice = await synthesizeRussianVoice({ id, text: plan.text, dir });
  if (voice.error) console.warn(`[smm-agent] voiceover unavailable: ${voice.error}`);
  if (type === 'video' && !voice.audioUrl) {
    throw new Error(`Не удалось озвучить видео: ${voice.error || 'нейроголос недоступен'}`);
  }
  let file;
  if (type === 'video') file = await renderVideo({
    headline: plan.headline,
    text: plan.main,
    id,
    audioPath: voice.audioUrl ? path.join(dir, `${id}.ogg`) : '',
    audioDurationMs: voice.durationMs,
    captions: voice.captions || [],
    intent: plan.intent,
  });
  else file = await renderImage({ headline: plan.headline, subline: plan.subline, tag: plan.tag, id });
  const name = path.basename(file);
  return {
    ...plan,
    format: type,
    mediaUrl: `/media/smm/${name}`,
    posterUrl: type === 'video' ? `/media/smm/${id}.jpg` : '',
    audioUrl: voice.audioUrl,
    audioDurationMs: voice.durationMs,
    audioError: voice.error || '',
    engine: 'local-footage-v3-neural-voice',
  };
}

function headlineFromEditedText(value) {
  const lines = String(value || '').split('\n').map((line) => line.trim()).filter(Boolean);
  let line = lines.find((item) => !/^PARAHUB\s+—\s+живые видео-знакомства/iu.test(item)) || lines[0] || 'Живые видео-знакомства';
  line = line.replace(/^[—–-]\s*/u, '').replace(/[.!?…]+$/u, '').trim();
  if (line.length > 54) {
    let short = '';
    for (const word of line.split(/\s+/)) {
      if ((short ? `${short} ${word}` : word).length > 46) break;
      short = short ? `${short} ${word}` : word;
    }
    line = short || line.slice(0, 46);
  }
  return line || 'Живые видео-знакомства';
}

/**
 * Called only when the owner edits an agent draft before approval. Re-renders
 * the card/video and the Russian narration from the final approved text so
 * the voice never reads outdated copy.
 */
export async function reviseSmmAgentMedia({ id, text, format }) {
  const dir = path.join(config.mediaDir, 'smm');
  await fs.mkdir(dir, { recursive: true });
  const clean = String(text || '').trim();
  const voice = await synthesizeRussianVoice({ id, text: clean, dir });
  const headline = headlineFromEditedText(clean);
  if (format === 'video') {
    if (!voice.audioUrl) throw new Error(`Не удалось озвучить обновлённое видео: ${voice.error || 'нейроголос недоступен'}`);
    await renderVideo({
      headline,
      text: clean,
      id,
      audioPath: voice.audioUrl ? path.join(dir, `${id}.ogg`) : '',
      audioDurationMs: voice.durationMs,
      captions: voice.captions || [],
      intent: 'news',
    });
  } else {
    await renderImage({
      headline,
      subline: 'Живые видео-знакомства — 10 секунд с камеры',
      tag: 'PARAHUB',
      id,
    });
  }
  return { ...voice, audioError: voice.error || '' };
}
