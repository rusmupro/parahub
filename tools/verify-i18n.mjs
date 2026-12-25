// Verify localization catalogs and localized production routes.
// Usage: node tools/verify-i18n.mjs [baseUrl]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const base = (process.argv[2] || 'https://parahub.ru').replace(/\/+$/, '');
const source = JSON.parse(fs.readFileSync(path.join(root, 'locales/ru-source.json'), 'utf8')).strings.map((item) => item.text);
let failed = 0;
const check = (name, ok, extra = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${!ok && extra ? ` — ${extra}` : ''}`);
  if (!ok) failed += 1;
};
const placeholders = (value) => [...String(value).matchAll(/\{\d+\}/g)].map((m) => m[0]).sort().join(',');

const full = ['en', 'be', 'tt', 'kk', 'zh', 'sah'];
for (const locale of full) {
  const map = JSON.parse(fs.readFileSync(path.join(root, `locales/raw/${locale}.json`), 'utf8'));
  const entries = Object.entries(map);
  const missing = source.filter((key) => !Object.prototype.hasOwnProperty.call(map, key));
  const mismatch = entries.filter(([key, value]) => placeholders(key) !== placeholders(value));
  check(`${locale}: full catalog (${entries.length}/${source.length})`, missing.length <= 5 && entries.length >= 3900, `missing ${missing.length}`);
  check(`${locale}: no broken interpolation placeholders`, mismatch.length === 0, `${mismatch.length} broken`);
}
const xal = JSON.parse(fs.readFileSync(path.join(root, 'locales/raw/xal.json'), 'utf8'));
check(`xal: partial beta catalog present (${Object.keys(xal).length} strings)`, Object.keys(xal).length >= 300);
check('xal: no broken placeholders', Object.entries(xal).every(([key, value]) => placeholders(key) === placeholders(value)));

const expected = [
  ['be', 'be', '/be/'],
  ['tt', 'tt', '/tt/'],
  ['kk', 'kk', '/kk/'],
  ['xal', 'xal', '/xal/'],
  ['en', 'en', '/en/'],
  ['zh', 'zh-CN', '/zh/'],
  ['sah', 'sah', '/sah/'],
];
for (const [code, htmlLang, prefix] of expected) {
  const response = await fetch(`${base}${prefix}`);
  const html = await response.text();
  const ok =
    response.status === 200 &&
    html.includes(`<html lang="${htmlLang}">`) &&
    html.includes(`rel="canonical" href="https://parahub.ru${prefix}"`) &&
    (html.match(/rel="alternate" hreflang=/g) || []).length === 9 &&
    html.includes('/js/i18n.js') === false; // loaded through landing.js module graph
  check(`${prefix}: localized SSR landing, canonical and 9 hreflang links`, ok, `HTTP ${response.status}`);
  const redirect = await fetch(`${base}${prefix}app`, { redirect: 'manual' });
  check(`${prefix}app → app with language parameter`, [301, 302, 307, 308].includes(redirect.status) && (redirect.headers.get('location') || '').includes(`lang=${code}`), `${redirect.status} ${redirect.headers.get('location')}`);
}
const ru = await (await fetch(`${base}/`)).text();
check('root landing: alternate hreflang cluster', (ru.match(/rel="alternate" hreflang=/g) || []).length === 9);
const sitemap = await (await fetch(`${base}/sitemap.xml`)).text();
check('sitemap: includes all localized landing URLs', expected.every(([, , prefix]) => sitemap.includes(`https://parahub.ru${prefix}`)));

console.log(`\n${failed ? `${failed} failed` : 'All localization checks passed'}`);
process.exitCode = failed ? 1 : 0;
