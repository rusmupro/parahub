// Offline QR scannability check + optional public production contract check.
// Usage: node tools/verify-referral-qr.mjs [https://parahub.ru]
import fs from 'node:fs';
import path from 'node:path';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import jsQR from 'jsqr';
import { renderReferralQr } from '../server/referralQr.js';

let failed = 0;
const check = (name, ok, extra = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${!ok && extra ? ` — ${extra}` : ''}`);
  if (!ok) failed += 1;
};
const code = 'PH7K2M9Q';
const encoded = `https://parahub.ru/r/${code}?src=qr`;
for (const format of ['square', 'card']) {
  const buffer = await renderReferralQr({ url: encoded, code, format, size: 1200 });
  check(`${format}: PNG rendered with bytes`, buffer.length > 40_000 && buffer.subarray(0, 8).toString('hex') === '89504e470d0a1a0a');
  const image = await loadImage(buffer);
  const expected = format === 'card' ? [1080, 1350] : [1200, 1200];
  check(`${format}: dimensions ${expected.join('×')}`, image.width === expected[0] && image.height === expected[1], `${image.width}×${image.height}`);
  const canvas = createCanvas(image.width, image.height);
  const context = canvas.getContext('2d');
  context.drawImage(image, 0, 0);
  const pixels = context.getImageData(0, 0, image.width, image.height);
  const decoded = jsQR(new Uint8ClampedArray(pixels.data), image.width, image.height)?.data;
  check(`${format}: decodes to exact referral URL even with center logo`, decoded === encoded, decoded || 'no decode');
}
const base = process.argv[2]?.replace(/\/+$/, '');
if (base) {
  check('referral API requires sign-in', (await fetch(`${base}/api/referrals`)).status === 401);
  check('personal QR endpoint requires sign-in', (await fetch(`${base}/api/referrals/qr.png`)).status === 401);
  const unknown = await fetch(`${base}/r/UNKNOWN_${Date.now()}?src=qr`, { redirect: 'manual' });
  check('unknown short referral code safely lands home', [301, 302, 307, 308].includes(unknown.status) && unknown.headers.get('location') === '/');
  const profile = await (await fetch(`${base}/js/views/profile.js`)).text();
  const landing = await (await fetch(`${base}/js/landing.js`)).text();
  check('profile ships QR image, download links and scan counters', profile.includes('ref-qr__card') && profile.includes('qrImageUrl') && profile.includes('download="parahub-ref-') && profile.includes('qrScans'));
  check('landing tracks link visits with ref preserved', landing.includes('/api/referrals/track') && landing.includes("source: 'link'") && landing.includes("localStorage.setItem('parahub.ref'"));
}
console.log(`\n${failed ? `${failed} failed` : 'Referral QR checks passed'}`);
process.exitCode = failed ? 1 : 0;
