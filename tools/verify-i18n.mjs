// Verify localization catalogs and localized production routes.
// Usage: node tools/verify-i18n.mjs [baseUrl]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const offline = process.argv.includes('--catalogs-only');
const base = (process.argv.slice(2).find((arg) => !arg.startsWith('--')) || 'https://parahub.ru').replace(/\/+$/, '');
const source = JSON.parse(fs.readFileSync(path.join(root, 'locales/ru-source.json'), 'utf8')).strings.map((item) => item.text);
let failed = 0;
const check = (name, ok, extra = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${!ok && extra ? ` — ${extra}` : ''}`);
  if (!ok) failed += 1;
};
const placeholders = (value) => [...String(value).matchAll(/\{\d+\}/g)].map((m) => m[0]).sort().join(',');

const full = [
  'en', 'be', 'tt', 'kk', 'zh', 'sah',
  'ba', 'ce', 'cv', 'udm', 'bua', 'tyv', 'os', 'mhr', 'kv', 'krl',
  'av', 'lez', 'kbd', 'krc', 'ady', 'kjh', 'alt', 'crh',
];
for (const locale of full) {
  const map = JSON.parse(fs.readFileSync(path.join(root, `locales/raw/${locale}.json`), 'utf8'));
  const entries = Object.entries(map);
  const missing = source.filter((key) => !Object.prototype.hasOwnProperty.call(map, key));
  const mismatch = entries.filter(([key, value]) => placeholders(key) !== placeholders(value));
  check(`${locale}: full catalog (${entries.length}/${source.length})`, missing.length <= 12 && entries.length >= 3900, `missing ${missing.length}`);
  check(`${locale}: no broken interpolation placeholders`, mismatch.length === 0, `${mismatch.length} broken`);
}
const xal = JSON.parse(fs.readFileSync(path.join(root, 'locales/raw/xal.json'), 'utf8'));
check(`xal: partial beta catalog present (${Object.keys(xal).length} strings)`, Object.keys(xal).length >= 300);
check('xal: no broken placeholders', Object.entries(xal).every(([key, value]) => placeholders(key) === placeholders(value)));
for (const locale of ['dar', 'kum', 'inh']) {
  const map = JSON.parse(fs.readFileSync(path.join(root, `locales/raw/${locale}.json`), 'utf8'));
  check(`${locale}: beta placeholder catalog present, Russian fallback while translation is pending`, Object.keys(map).length === 0);
}
if (offline) {
  console.log(`\n${failed ? `${failed} failed` : `Catalog integrity passed for ${full.length} full locales and 4 betas`}`);
  process.exit(failed ? 1 : 0);
}

const expected = [
  ['be', 'be'], ['tt', 'tt'], ['kk', 'kk'], ['xal', 'xal'], ['en', 'en'], ['zh', 'zh-CN'], ['sah', 'sah'],
  ['ba', 'ba'], ['ce', 'ce'], ['cv', 'cv'], ['udm', 'udm'], ['bua', 'bua'], ['tyv', 'tyv'], ['os', 'os'],
  ['mhr', 'mhr'], ['kv', 'kv'], ['krl', 'krl'], ['av', 'av'], ['dar', 'dar'], ['kum', 'kum'],
  ['lez', 'lez'], ['inh', 'inh'], ['kbd', 'kbd'], ['krc', 'krc'], ['ady', 'ady'], ['kjh', 'kjh'],
  ['alt', 'alt'], ['crh', 'crh'],
];
for (const [code, htmlLang] of expected) {
  const prefix = `/${code}/`;
  const response = await fetch(`${base}${prefix}`);
  const html = await response.text();
  const ok =
    response.status === 200 &&
    html.includes(`<html lang="${htmlLang}">`) &&
    html.includes(`rel="canonical" href="https://parahub.ru${prefix}"`) &&
    (html.match(/rel="alternate" hreflang=/g) || []).length === expected.length + 2 &&
    html.includes('/js/i18n.js') === false; // loaded through landing.js module graph
  check(`${prefix}: localized SSR landing, canonical and ${expected.length + 2} hreflang links`, ok, `HTTP ${response.status}`);
  const redirect = await fetch(`${base}${prefix}app`, { redirect: 'manual' });
  check(`${prefix}app → app with language parameter`, [301, 302, 307, 308].includes(redirect.status) && (redirect.headers.get('location') || '').includes(`lang=${code}`), `${redirect.status} ${redirect.headers.get('location')}`);
}
const ru = await (await fetch(`${base}/`)).text();
check('root landing: alternate hreflang cluster', (ru.match(/rel="alternate" hreflang=/g) || []).length === expected.length + 2);
const sitemap = await (await fetch(`${base}/sitemap.xml`)).text();
check('sitemap: includes all localized landing URLs', expected.every(([code]) => sitemap.includes(`https://parahub.ru/${code}/`)));

console.log(`\n${failed ? `${failed} failed` : 'All localization checks passed'}`);
process.exitCode = failed ? 1 : 0;
