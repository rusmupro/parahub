/** Server-rendered story cards for the PHT mini-game and streak sharing. */
import path from 'node:path';
import { createCanvas, GlobalFonts } from '@napi-rs/canvas';
import { config } from '../config.js';

let registered = false;
function registerFont() {
  if (registered) return;
  registered = true;
  try {
    GlobalFonts.registerFromPath(path.join(config.publicDir, 'fonts', 'montserrat-ph.ttf'), 'ParahubSans');
  } catch (error) {
    console.warn(`[pulse-card] font: ${error.message}`);
  }
}

function finish(hex) {
  return hex;
}

export function renderPhtShareCard(params = {}) {
  registerFont();
  const type = String(params.type || 'rhythm');
  const hits = Math.max(0, Math.min(8, Number(params.hits) || 0));
  const total = Math.max(1, Math.min(8, Number(params.total) || 8));
  const reward = Math.max(0, Math.min(15, Number(params.reward) || 0));
  const streak = Math.max(1, Math.min(999, Number(params.streak) || 1));
  const percent = Math.max(0, Math.min(100, Number(params.percent) || 0));
  const matches = Math.max(0, Math.min(5, Number(params.matches) || 0));
  const answerTotal = Math.max(1, Math.min(5, Number(params.total) || 5));
  const duoDays = Math.max(0, Math.min(7, Number(params.days) || 0));
  const clean = (value, max = 48) => String(value || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, max);
  const person = clean(params.name, 28);
  const W = 1080;
  const H = 1350;
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#f3eee3';
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = 'rgba(17,21,19,0.11)';
  for (let y = 16; y < H; y += 24) for (let x = 16; x < W; x += 24) ctx.fillRect(x, y, 2.4, 2.4);
  ctx.fillStyle = '#ffd34d';
  ctx.beginPath();
  ctx.moveTo(764, 0); ctx.lineTo(W, 0); ctx.lineTo(W, 360); ctx.lineTo(1024, 395); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = '#111513'; ctx.lineWidth = 6;
  ctx.beginPath(); ctx.moveTo(48, 100); ctx.lineTo(1032, 100); ctx.stroke();

  ctx.fillStyle = '#ffd34d';
  ctx.fillRect(58, 44, 326, 42);
  ctx.strokeStyle = '#111513'; ctx.lineWidth = 4;
  ctx.strokeRect(58, 44, 326, 42);
  ctx.fillStyle = '#111513';
  ctx.font = '900 25px ParahubSans';
  ctx.fillText('КОМИКС-ЖУРНАЛ', 76, 74);
  ctx.font = 'italic 27px Georgia';
  ctx.fillText('выпуск № PHT–01', 402, 75);

  const isRhythm = type === 'rhythm';
  let first = isRhythm ? (hits >= total ? 'ИДЕАЛЬНЫЙ' : 'РИТМ') : streak >= 7 ? 'НЕДЕЛЯ' : 'МОЙ';
  let second = isRhythm ? (hits >= total ? 'РИТМ.' : 'ПОЙМАН.') : streak >= 7 ? 'НА ПУЛЬСЕ.' : 'ПУЛЬС.';
  let bigValue = isRhythm ? `${hits}/${total}` : String(streak);
  let unitText = isRhythm ? 'УДАРОВ ПОЙМАНО' : 'ДНЕЙ ПОДРЯД';
  let noteText = isRhythm ? `+${reward} PHT за сегодняшний раунд` : 'Серия растёт. Присоединяйся.';
  if (type === 'streak') {
    first = 'МОЙ'; second = 'ПУЛЬС.'; bigValue = String(streak); unitText = streak >= 7 ? 'НЕДЕЛЯ НА ПУЛЬСЕ' : 'ДНЕЙ ПОДРЯД'; noteText = 'Серия растёт. Присоединяйся.';
  } else if (type === 'match' || type === 'matchInvite') {
    first = 'СОВПАДЁМ'; second = '?'; bigValue = type === 'match' ? `${percent}%` : '5'; unitText = type === 'match' ? `СОВПАЛО ${matches} ИЗ ${answerTotal}` : 'ВОПРОСОВ'; noteText = type === 'match' ? `Совпадение с ${person || 'создателем'}` : 'Проверь, совпадём ли мы!';
  } else if (type === 'issue') {
    first = 'МОЙ'; second = 'ВЫПУСК.'; bigValue = String(streak); unitText = 'ДНЕЙ НА ПУЛЬСЕ'; noteText = person ? `${person} · личный выпуск PARAHUB` : 'Твой личный выпуск PARAHUB';
  } else if (type === 'duo') {
    first = 'ДВОЙНОЙ'; second = 'ПУЛЬС.'; bigValue = `${duoDays}/7`; unitText = 'ДНЕЙ ВМЕСТЕ'; noteText = `Парный пульс с ${person || 'другом'}`;
  } else if (type === 'trophy') {
    first = 'МОЯ'; second = 'ОБЛОЖКА.'; bigValue = `№${clean(params.issue, 4) || '01'}`; unitText = clean(params.title, 24) || 'КОЛЛЕКЦИЯ PHT'; noteText = clean(params.description, 54) || 'Коллекционная обложка PARAHUB';
  }
  ctx.fillStyle = '#111513';
  ctx.font = `900 ${first.length > 8 ? 89 : 106}px ParahubSans`;
  ctx.fillText(first, 58, 226);
  ctx.font = `italic ${second.length > 9 ? 86 : 112}px Georgia`;
  ctx.fillText(second, 58, 346);

  ctx.fillStyle = '#111513';
  ctx.fillRect(62, 410, 956, 510);
  ctx.fillStyle = '#b9f2ed';
  for (let y = 428; y < 900; y += 26) for (let x = 82; x < 1000; x += 26) ctx.beginPath(), ctx.arc(x, y, 1.7, 0, 6.3), ctx.fill();
  ctx.fillStyle = '#ffd34d';
  ctx.font = `900 ${String(bigValue).length > 6 ? 210 : String(bigValue).length > 4 ? 238 : 270}px ParahubSans`;
  ctx.textAlign = 'center';
  ctx.fillText(bigValue, W / 2, 737);
  ctx.fillStyle = '#f3eee3';
  ctx.font = '800 34px ParahubSans';
  ctx.fillText(unitText, W / 2, 827);
  ctx.fillStyle = '#0bbdb7';
  ctx.font = `italic ${noteText.length > 44 ? 30 : 38}px Georgia`;
  ctx.fillText(noteText, W / 2, 882);
  ctx.textAlign = 'left';

  // Echo-heart with pulse line: a simple canvas version of the bespoke PHT mark.
  ctx.save();
  ctx.translate(842, 192);
  ctx.rotate(0.12);
  ctx.fillStyle = '#0bbdb7';
  ctx.beginPath(); ctx.arc(12, 12, 86, 0, 6.3); ctx.fill();
  ctx.fillStyle = '#111513';
  ctx.beginPath();
  ctx.moveTo(0, 31); ctx.bezierCurveTo(-58, -8, -72, -49, -44, -65); ctx.bezierCurveTo(-24, -77, -4, -61, 0, -43);
  ctx.bezierCurveTo(4, -61, 24, -77, 44, -65); ctx.bezierCurveTo(72, -49, 58, -8, 0, 31); ctx.fill();
  ctx.strokeStyle = '#ffd34d'; ctx.lineWidth = 9; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(-42, -17); ctx.lineTo(-20, -17); ctx.lineTo(-8, -41); ctx.lineTo(8, 4); ctx.lineTo(20, -20); ctx.lineTo(44, -20); ctx.stroke();
  ctx.restore();

  ctx.fillStyle = '#111513';
  ctx.font = '800 36px ParahubSans';
  ctx.fillText('ТВОЙ ВЫПУСК · PARAHUB', 60, 1004);
  ctx.fillStyle = '#0bbdb7';
  ctx.fillRect(58, 1030, 960, 8);
  ctx.fillStyle = '#111513';
  ctx.font = 'italic 46px Georgia';
  ctx.fillText('Настоящее не генерируется.', 58, 1122);
  ctx.font = '800 31px ParahubSans';
  ctx.fillText('Открывай свежий выпуск и собирай свой пульс →', 58, 1182);

  ctx.fillStyle = '#111513';
  ctx.beginPath(); ctx.ellipse(833, 1175, 181, 82, -0.11, 0, 6.3); ctx.fill();
  ctx.fillStyle = '#ffd34d'; ctx.beginPath(); ctx.ellipse(833, 1167, 173, 73, -0.11, 0, 6.3); ctx.fill();
  ctx.fillStyle = '#111513'; ctx.font = '900 38px ParahubSans'; ctx.textAlign = 'center';
  ctx.fillText('t.me/parahub_app', 833, 1180);
  ctx.font = '700 23px ParahubSans'; ctx.fillText('приглашай друга в Пульс', 833, 1212);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#5f6a64'; ctx.font = '700 21px ParahubSans';
  ctx.fillText('PHT — внутренние баллы PARAHUB. Не криптовалюта, не деньги и не вывод.', 58, 1318);
  return canvas.toBuffer('image/png');
}
