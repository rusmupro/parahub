// Generates the PARAHUB MERCH collection 01 «СКОРО» product cards.
// Usage: node tools/make-merch-art.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCanvas, GlobalFonts, loadImage } from '@napi-rs/canvas';
import { MERCH_ITEMS } from '../server/merch.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'public/img/merch');
fs.mkdirSync(outDir, { recursive: true });
for (const [name, file] of [['PHDisplay', 'segoeuib.ttf'], ['PHScript', 'georgiai.ttf']]) {
  const full = path.join('C:/Windows/Fonts', file);
  if (fs.existsSync(full)) GlobalFonts.registerFromPath(full, name);
}

const W = 1080;
const H = 1350;
const ink = '#111111';
const paper = '#f3ead9';
const white = '#fffdf5';
const yellow = '#ffd84a';
const teal = '#35d6c4';
const coral = '#ff766e';
const logoInk = await loadImage(path.join(root, 'public/img/logo-word-ink.svg'));
const logoLight = await loadImage(path.join(root, 'public/img/logo-word.svg'));

const canvas = createCanvas(W, H);
const ctx = canvas.getContext('2d');

function rr(x, y, w, h, r, fill, stroke = ink, line = 10) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.lineWidth = line;
    ctx.strokeStyle = stroke;
    ctx.lineJoin = 'round';
    ctx.stroke();
  }
}

function drawLogo(image, x, y, width, alpha = 1) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.drawImage(image, x, y, width, width * (image.height / image.width));
  ctx.restore();
}

function sticker(label, x, y, fill) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(-0.115);
  ctx.font = '900 62px PHDisplay';
  const width = ctx.measureText(label).width + 64;
  rr(-width / 2 + 9, -52 + 10, width, 108, 16, ink, null, 0);
  rr(-width / 2, -52, width, 108, 16, fill, ink, 8);
  ctx.fillStyle = ink;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 0, 3);
  ctx.restore();
}

function base(bg, category, index) {
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  // dot grid in the corners
  ctx.fillStyle = bg === ink ? 'rgba(255,255,255,.12)' : 'rgba(17,17,17,.09)';
  for (let y = 190; y < 1110; y += 34) {
    for (let x = 24 + ((y / 34) % 2) * 17; x < 150; x += 34) {
      ctx.beginPath();
      ctx.arc(x, y, 2.4, 0, Math.PI * 2);
      ctx.fill();
    }
    for (let x = 930 + ((y / 34) % 2) * 17; x < W - 20; x += 34) {
      ctx.beginPath();
      ctx.arc(x, y, 2.4, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // editorial top rule
  ctx.fillStyle = bg === ink ? paper : ink;
  ctx.font = '800 25px PHDisplay';
  ctx.textAlign = 'left';
  ctx.fillText(`${String(index + 1).padStart(2, '0')} / 10`, 56, 92);
  ctx.textAlign = 'right';
  ctx.fillText(category.toUpperCase(), W - 56, 92);
  drawLogo(bg === ink ? logoLight : logoInk, 56, 118, 272);
  sticker('СКОРО', 795, 238, bg === yellow || bg === paper ? coral : yellow);
  // bottom rule
  ctx.fillStyle = bg === ink ? paper : ink;
  ctx.fillRect(56, 1288, W - 112, 3);
  ctx.font = '800 24px PHDisplay';
  ctx.textAlign = 'left';
  ctx.fillText('PARAHUB.RU · MERCH', 56, 1266);
  ctx.textAlign = 'right';
  ctx.fillText('КОЛЛЕКЦИЯ 01', W - 56, 1266);
}

function title(item) {
  ctx.fillStyle = ink;
  ctx.font = '900 66px PHDisplay';
  ctx.textAlign = 'center';
  ctx.fillText(item.title.toUpperCase(), W / 2, 1188);
  ctx.fillStyle = '#3f392f';
  ctx.font = '600 31px PHDisplay';
  ctx.fillText(`${item.priceRub.toLocaleString('ru-RU')} ₽  ·  ${item.pricePrh} PRH`, W / 2, 1240);
}

function tshirt(fill, logo, caption = true) {
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(376, 330);
  ctx.lineTo(238, 392);
  ctx.lineTo(112, 655);
  ctx.lineTo(248, 708);
  ctx.lineTo(330, 558);
  ctx.lineTo(330, 1036);
  ctx.lineTo(750, 1036);
  ctx.lineTo(750, 558);
  ctx.lineTo(832, 708);
  ctx.lineTo(968, 655);
  ctx.lineTo(842, 392);
  ctx.lineTo(704, 330);
  ctx.quadraticCurveTo(650, 418, 540, 418);
  ctx.quadraticCurveTo(430, 418, 376, 330);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = 11;
  ctx.strokeStyle = ink;
  ctx.stroke();
  // collar shadow and stitch
  ctx.beginPath();
  ctx.moveTo(398, 360);
  ctx.quadraticCurveTo(452, 442, 540, 442);
  ctx.quadraticCurveTo(628, 442, 682, 360);
  ctx.lineWidth = 8;
  ctx.strokeStyle = 'rgba(17,17,17,.32)';
  ctx.stroke();
  // sleeve seams
  ctx.lineWidth = 4;
  ctx.strokeStyle = 'rgba(17,17,17,.25)';
  ctx.beginPath();
  ctx.moveTo(238, 392);
  ctx.lineTo(330, 558);
  ctx.moveTo(842, 392);
  ctx.lineTo(750, 558);
  ctx.stroke();
  // subtle fabric block
  ctx.fillStyle = 'rgba(255,255,255,.08)';
  ctx.fillRect(334, 560, 412, 472);
  drawLogo(logo, 385, 590, 310);
  if (caption) {
    ctx.fillStyle = fill === ink ? yellow : ink;
    ctx.font = '800 28px PHDisplay';
    ctx.textAlign = 'center';
    ctx.fillText('10 СЕКУНД ПРАВДЫ', 540, 832);
  }
  ctx.restore();
}

function hoodie(fill, logo) {
  ctx.save();
  // hood behind shoulders
  ctx.beginPath();
  ctx.moveTo(390, 345);
  ctx.quadraticCurveTo(390, 202, 540, 200);
  ctx.quadraticCurveTo(690, 202, 690, 345);
  ctx.lineTo(648, 424);
  ctx.lineTo(432, 424);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = 11;
  ctx.strokeStyle = ink;
  ctx.stroke();
  // body + long sleeves
  ctx.beginPath();
  ctx.moveTo(392, 334);
  ctx.lineTo(236, 382);
  ctx.lineTo(116, 884);
  ctx.lineTo(278, 930);
  ctx.lineTo(332, 650);
  ctx.lineTo(332, 1056);
  ctx.lineTo(748, 1056);
  ctx.lineTo(748, 650);
  ctx.lineTo(802, 930);
  ctx.lineTo(964, 884);
  ctx.lineTo(844, 382);
  ctx.lineTo(688, 334);
  ctx.quadraticCurveTo(632, 442, 540, 442);
  ctx.quadraticCurveTo(448, 442, 392, 334);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = 11;
  ctx.strokeStyle = ink;
  ctx.stroke();
  // hood opening
  ctx.beginPath();
  ctx.ellipse(540, 330, 118, 92, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(17,17,17,.3)';
  ctx.fill();
  ctx.lineWidth = 8;
  ctx.strokeStyle = ink;
  ctx.stroke();
  // drawstrings
  ctx.lineWidth = 8;
  ctx.strokeStyle = ink;
  ctx.beginPath();
  ctx.moveTo(506, 405);
  ctx.lineTo(500, 530);
  ctx.moveTo(574, 405);
  ctx.lineTo(580, 530);
  ctx.stroke();
  // kangaroo pocket
  rr(394, 858, 292, 168, 22, fill === ink ? '#252525' : 'rgba(17,17,17,.12)', ink, 7);
  drawLogo(logo, 398, 480, 284);
  ctx.fillStyle = fill === ink ? yellow : ink;
  ctx.font = '900 30px PHDisplay';
  ctx.textAlign = 'center';
  ctx.fillText('НАСТОЯЩЕЕ', 540, 720);
  ctx.fillText('НЕ ГЕНЕРИРУЕТСЯ', 540, 760);
  ctx.restore();
}

function crewneck(fill, logo) {
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(390, 334);
  ctx.lineTo(228, 384);
  ctx.lineTo(126, 834);
  ctx.lineTo(288, 878);
  ctx.lineTo(334, 640);
  ctx.lineTo(334, 1044);
  ctx.lineTo(746, 1044);
  ctx.lineTo(746, 640);
  ctx.lineTo(792, 878);
  ctx.lineTo(954, 834);
  ctx.lineTo(852, 384);
  ctx.lineTo(690, 334);
  ctx.quadraticCurveTo(630, 414, 540, 414);
  ctx.quadraticCurveTo(450, 414, 390, 334);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = 11;
  ctx.strokeStyle = ink;
  ctx.stroke();
  // ribbed neckline
  ctx.beginPath();
  ctx.ellipse(540, 374, 122, 48, 0, 0, Math.PI * 2);
  ctx.lineWidth = 8;
  ctx.strokeStyle = fill === ink ? yellow : ink;
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(540, 374, 94, 32, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(17,17,17,.28)';
  ctx.fill();
  // cuffs and hem
  ctx.beginPath();
  ctx.moveTo(132, 798);
  ctx.lineTo(280, 840);
  ctx.moveTo(800, 840);
  ctx.lineTo(948, 798);
  ctx.moveTo(334, 992);
  ctx.lineTo(746, 992);
  ctx.lineWidth = 6;
  ctx.strokeStyle = 'rgba(255,255,255,.25)';
  ctx.stroke();
  drawLogo(logo, 385, 516, 310);
  ctx.fillStyle = fill === ink ? yellow : ink;
  ctx.font = '800 34px PHDisplay';
  ctx.textAlign = 'center';
  ctx.fillText('В ЭФИРЕ С ПЕРВОЙ СЕКУНДЫ', 540, 785);
  ctx.restore();
}

function cap(fill, accent) {
  ctx.save();
  ctx.translate(540, 660);
  ctx.rotate(-0.05);
  // crown
  ctx.beginPath();
  ctx.moveTo(-258, 145);
  ctx.bezierCurveTo(-265, -115, -148, -236, 0, -236);
  ctx.bezierCurveTo(148, -236, 265, -115, 258, 145);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = 12;
  ctx.strokeStyle = ink;
  ctx.stroke();
  // panels
  ctx.lineWidth = 5;
  ctx.strokeStyle = 'rgba(17,17,17,.28)';
  ctx.beginPath();
  ctx.moveTo(0, -230);
  ctx.quadraticCurveTo(-24, -40, -12, 145);
  ctx.moveTo(0, -230);
  ctx.quadraticCurveTo(24, -40, 12, 145);
  ctx.moveTo(-152, -164);
  ctx.quadraticCurveTo(-90, -30, -100, 145);
  ctx.moveTo(152, -164);
  ctx.quadraticCurveTo(90, -30, 100, 145);
  ctx.stroke();
  // brim
  ctx.beginPath();
  ctx.moveTo(-270, 122);
  ctx.quadraticCurveTo(-180, 250, 52, 210);
  ctx.quadraticCurveTo(262, 176, 282, 78);
  ctx.quadraticCurveTo(240, 55, 190, 88);
  ctx.quadraticCurveTo(0, 182, -270, 122);
  ctx.closePath();
  ctx.fillStyle = accent;
  ctx.fill();
  ctx.lineWidth = 12;
  ctx.strokeStyle = ink;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, -234, 18, 0, Math.PI * 2);
  ctx.fillStyle = accent;
  ctx.fill();
  ctx.lineWidth = 8;
  ctx.strokeStyle = ink;
  ctx.stroke();
  drawLogo(logoInk, -138, -76, 276);
  ctx.restore();
}

function beanie(fill, accent) {
  ctx.save();
  // dome
  ctx.beginPath();
  ctx.moveTo(252, 780);
  ctx.bezierCurveTo(245, 450, 345, 318, 540, 318);
  ctx.bezierCurveTo(735, 318, 835, 450, 828, 780);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = 12;
  ctx.strokeStyle = ink;
  ctx.stroke();
  // knit ribs
  ctx.strokeStyle = 'rgba(255,255,255,.14)';
  ctx.lineWidth = 5;
  for (let x = 330; x <= 750; x += 42) {
    ctx.beginPath();
    ctx.moveTo(x, 420 + Math.abs(540 - x) * 0.22);
    ctx.lineTo(x, 735);
    ctx.stroke();
  }
  // cuff
  rr(236, 712, 608, 228, 30, accent, ink, 12);
  ctx.strokeStyle = 'rgba(17,17,17,.30)';
  ctx.lineWidth = 4;
  for (let x = 286; x <= 800; x += 43) {
    ctx.beginPath();
    ctx.moveTo(x, 748);
    ctx.lineTo(x, 904);
    ctx.stroke();
  }
  // patch label on cuff
  rr(360, 752, 360, 170, 15, paper, ink, 7);
  drawLogo(logoInk, 410, 777, 260);
  ctx.fillStyle = ink;
  ctx.font = '800 24px PHDisplay';
  ctx.textAlign = 'center';
  ctx.fillText('10 СЕКУНД', 540, 684);
  // pom
  ctx.beginPath();
  ctx.arc(540, 310, 58, 0, Math.PI * 2);
  ctx.fillStyle = accent;
  ctx.fill();
  ctx.lineWidth = 10;
  ctx.strokeStyle = ink;
  ctx.stroke();
  ctx.restore();
}

function tote(fill) {
  ctx.save();
  // handles behind
  ctx.lineWidth = 28;
  ctx.strokeStyle = ink;
  ctx.beginPath();
  ctx.moveTo(342, 545);
  ctx.bezierCurveTo(338, 330, 448, 292, 540, 292);
  ctx.bezierCurveTo(632, 292, 742, 330, 738, 545);
  ctx.stroke();
  ctx.lineWidth = 14;
  ctx.strokeStyle = fill;
  ctx.stroke();
  // bag
  ctx.beginPath();
  ctx.moveTo(226, 528);
  ctx.lineTo(854, 528);
  ctx.lineTo(912, 1050);
  ctx.quadraticCurveTo(540, 1102, 168, 1050);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.lineWidth = 12;
  ctx.strokeStyle = ink;
  ctx.stroke();
  // top hem
  ctx.beginPath();
  ctx.moveTo(231, 594);
  ctx.lineTo(849, 594);
  ctx.lineWidth = 5;
  ctx.strokeStyle = 'rgba(17,17,17,.28)';
  ctx.stroke();
  drawLogo(logoInk, 342, 646, 396);
  ctx.fillStyle = ink;
  ctx.font = '900 55px PHDisplay';
  ctx.textAlign = 'center';
  ctx.fillText('Я НЕ ИИ.', 540, 888);
  ctx.fillStyle = coral;
  ctx.fillText('Я НАТУРАЛЬНЫЙ.', 540, 958);
  ctx.fillStyle = ink;
  ctx.font = '700 28px PHDisplay';
  ctx.fillText('ПРОВЕРЕНО КАМЕРОЙ', 540, 1016);
  ctx.restore();
}

function mug(fill) {
  ctx.save();
  // handle behind
  ctx.lineWidth = 78;
  ctx.strokeStyle = ink;
  ctx.beginPath();
  ctx.arc(806, 680, 172, -Math.PI * 0.48, Math.PI * 0.48);
  ctx.stroke();
  ctx.lineWidth = 55;
  ctx.strokeStyle = fill;
  ctx.stroke();
  // body
  rr(208, 384, 604, 584, 78, fill, ink, 12);
  // rim ellipse
  ctx.beginPath();
  ctx.ellipse(510, 414, 302, 74, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#2b1c18';
  ctx.fill();
  ctx.lineWidth = 11;
  ctx.strokeStyle = ink;
  ctx.stroke();
  ctx.beginPath();
  ctx.ellipse(510, 422, 260, 47, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#51392e';
  ctx.fill();
  // face highlight
  rr(252, 500, 28, 300, 14, 'rgba(255,255,255,.18)', null, 0);
  // print
  drawLogo(logoInk, 316, 574, 390);
  ctx.fillStyle = ink;
  ctx.font = '900 45px PHDisplay';
  ctx.textAlign = 'center';
  ctx.fillText('ЖИВЫЕ ЛЮДИ.', 510, 838);
  ctx.font = '700 25px PHDisplay';
  ctx.fillText('БЕЗ АНКЕТ. БЕЗ ИИ.', 510, 884);
  // base line
  ctx.beginPath();
  ctx.ellipse(510, 944, 190, 20, 0, 0, Math.PI);
  ctx.strokeStyle = 'rgba(17,17,17,.22)';
  ctx.lineWidth = 5;
  ctx.stroke();
  ctx.restore();
}

function notebook(fill, accent) {
  ctx.save();
  ctx.translate(540, 662);
  ctx.rotate(-0.065);
  // shadow and back cover
  rr(-260 + 20, -350 + 22, 560, 748, 26, ink, null, 0);
  rr(-280, -374, 560, 748, 26, fill, ink, 12);
  // elastic band
  ctx.fillStyle = accent;
  ctx.fillRect(210, -374, 28, 748);
  // cover print frame
  rr(-222, -308, 404, 540, 18, null, accent, 4);
  drawLogo(logoLight, -172, -214, 330);
  ctx.fillStyle = accent;
  ctx.font = '900 46px PHDisplay';
  ctx.textAlign = 'center';
  ctx.fillText('ИДЕЯ №1', -20, 126);
  ctx.font = '600 26px PHDisplay';
  ctx.fillText('ЗАПИШИ, ПОКА НЕ ЗАБЫЛ', -20, 178);
  // ruled lines
  ctx.strokeStyle = 'rgba(255,255,255,.16)';
  ctx.lineWidth = 3;
  for (let y = 236; y <= 340; y += 34) {
    ctx.beginPath();
    ctx.moveTo(-172, y);
    ctx.lineTo(132, y);
    ctx.stroke();
  }
  // spiral rings
  for (let y = -300; y <= 302; y += 78) {
    ctx.beginPath();
    ctx.ellipse(-272, y, 26, 33, 0, 0, Math.PI * 2);
    ctx.fillStyle = paper;
    ctx.fill();
    ctx.lineWidth = 8;
    ctx.strokeStyle = ink;
    ctx.stroke();
  }
  ctx.restore();
}

function socks(light, dark) {
  ctx.save();
  const draw = (x, rotate, fill, label, accent) => {
    ctx.save();
    ctx.translate(x, 690);
    ctx.rotate(rotate);
    ctx.scale(0.82, 0.82);
    ctx.beginPath();
    ctx.moveTo(-112, -360);
    ctx.lineTo(80, -360);
    ctx.quadraticCurveTo(118, -360, 118, -318);
    ctx.lineTo(118, 140);
    ctx.quadraticCurveTo(118, 206, 188, 242);
    ctx.quadraticCurveTo(282, 290, 264, 388);
    ctx.quadraticCurveTo(240, 462, 130, 450);
    ctx.lineTo(-70, 430);
    ctx.quadraticCurveTo(-132, 420, -128, 356);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineWidth = 11;
    ctx.strokeStyle = ink;
    ctx.stroke();
    // cuff
    rr(-112, -360, 230, 102, 10, accent, ink, 9);
    ctx.fillStyle = accent === ink ? yellow : ink;
    ctx.font = `900 ${label.length > 6 ? 34 : 45}px PHDisplay`;
    ctx.textAlign = 'center';
    ctx.fillText(label, 3, -289);
    // logo on shin
    ctx.save();
    ctx.translate(-76, -176);
    ctx.rotate(Math.PI / 2);
    drawLogo(logoInk, -48, -62, 198);
    ctx.restore();
    // toe patch
    ctx.beginPath();
    ctx.moveTo(116, 366);
    ctx.quadraticCurveTo(192, 332, 250, 368);
    ctx.quadraticCurveTo(254, 411, 212, 434);
    ctx.lineTo(147, 450);
    ctx.closePath();
    ctx.fillStyle = accent;
    ctx.fill();
    ctx.lineWidth = 7;
    ctx.strokeStyle = ink;
    ctx.stroke();
    ctx.restore();
  };
  draw(370, -0.12, light, 'ПАРА', ink);
  draw(705, 0.13, dark, 'ПО ЛЮБВИ', yellow);
  // dangling little hearts
  ctx.fillStyle = coral;
  ctx.font = '900 64px PHDisplay';
  ctx.textAlign = 'center';
  ctx.fillText('♥', 540, 448);
  ctx.restore();
}

function stickerpack() {
  ctx.save();
  ctx.translate(540, 700);
  ctx.rotate(0.035);
  rr(-370, -405, 740, 790, 28, white, ink, 12);
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(-370, -405, 740, 790, 28);
  ctx.clip();
  // die-cut sticker sheet grid
  const cells = [
    [-272, -300, 170, 150, teal, 'h'],
    [-85, -300, 170, 150, coral, 'text:Я НЕ ИИ'],
    [102, -300, 170, 150, yellow, 'text:10 СЕК'],
    [-272, -128, 170, 150, yellow, 'text:ТЫ В КАДРЕ'],
    [-85, -128, 170, 150, coral, 'h'],
    [102, -128, 170, 150, teal, 'text:PARAHUB'],
    [-272, 44, 170, 150, white, 'text:СКОРО'],
    [-85, 44, 170, 150, teal, 'text:♥'],
    [102, 44, 170, 150, coral, 'text:ЖИВОЕ'],
  ];
  for (const [x, y, w, h, fill, kind] of cells) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate((((x + y) / 7) % 6) * 0.011 - 0.025);
    rr(0, 0, w, h, 28, fill, ink, 7);
    if (kind === 'h') {
      ctx.fillStyle = ink;
      ctx.font = '900 102px PHDisplay';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('♥', w / 2, h / 2 + 6);
    } else {
      const parts = kind.slice(5).split(' ');
      ctx.fillStyle = ink;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `900 ${parts.length > 1 ? 26 : 31}px PHDisplay`;
      parts.forEach((part, i) => ctx.fillText(part, w / 2, h / 2 + (i - (parts.length - 1) / 2) * 31 + 2));
    }
    ctx.restore();
  }
  ctx.fillStyle = ink;
  ctx.font = '800 25px PHDisplay';
  ctx.textAlign = 'center';
  ctx.fillText('12 ВИНИЛОВЫХ НАКЛЕЕК', 0, 295);
  ctx.font = '700 20px PHDisplay';
  ctx.fillText('PARAHUB · COLLECTION 01', 0, 333);
  ctx.restore();
  ctx.restore();
}

const art = {
  'tee-live-frame': () => {
    base(paper, 'Одежда', 0);
    tshirt(teal, logoInk);
    title(MERCH_ITEMS[0]);
  },
  'hoodie-real-thing': () => {
    base(yellow, 'Одежда', 1);
    hoodie(coral, logoLight);
    title(MERCH_ITEMS[1]);
  },
  'sweatshirt-air': () => {
    base(teal, 'Одежда', 2);
    crewneck(ink, logoLight);
    title(MERCH_ITEMS[2]);
  },
  'cap-parahub': () => {
    base(coral, 'Аксессуары', 3);
    cap(teal, yellow);
    title(MERCH_ITEMS[3]);
  },
  'beanie-ten-seconds': () => {
    base(yellow, 'Аксессуары', 4);
    beanie(ink, yellow);
    title(MERCH_ITEMS[4]);
  },
  'tote-not-ai': () => {
    base(teal, 'Аксессуары', 5);
    tote(paper);
    title(MERCH_ITEMS[5]);
  },
  'mug-live-people': () => {
    base(paper, 'Дом и офис', 6);
    mug(coral);
    title(MERCH_ITEMS[6]);
  },
  'notebook-idea-one': () => {
    base(coral, 'Дом и офис', 7);
    notebook(ink, yellow);
    title(MERCH_ITEMS[7]);
  },
  'socks-love-pair': () => {
    base(paper, 'Одежда', 8);
    socks(teal, coral);
    title(MERCH_ITEMS[8]);
  },
  'stickerpack-screen-tests': () => {
    base(yellow, 'Канцелярия', 9);
    stickerpack();
    title(MERCH_ITEMS[9]);
  },
};

for (const item of MERCH_ITEMS) {
  art[item.id]();
  const name = path.basename(item.image);
  fs.writeFileSync(path.join(outDir, name), canvas.toBuffer('image/jpeg', 91));
  console.log('wrote', name);
}
