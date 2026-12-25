/** Server-side localization helpers for crawlable landing pages. */
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';

export const PAGE_LOCALES = [
  { code: 'ru', htmlLang: 'ru', ogLocale: 'ru_RU' },
  { code: 'be', htmlLang: 'be', ogLocale: 'be_BY' },
  { code: 'tt', htmlLang: 'tt', ogLocale: 'tt_RU' },
  { code: 'kk', htmlLang: 'kk', ogLocale: 'kk_KZ' },
  { code: 'xal', htmlLang: 'xal', ogLocale: 'xal_RU' },
  { code: 'en', htmlLang: 'en', ogLocale: 'en_US' },
  { code: 'zh', htmlLang: 'zh-CN', ogLocale: 'zh_CN' },
  { code: 'sah', htmlLang: 'sah', ogLocale: 'sah_RU' },
  { code: 'ba', htmlLang: 'ba', ogLocale: 'ba_RU' },
  { code: 'ce', htmlLang: 'ce', ogLocale: 'ce_RU' },
  { code: 'cv', htmlLang: 'cv', ogLocale: 'cv_RU' },
  { code: 'udm', htmlLang: 'udm', ogLocale: 'udm_RU' },
  { code: 'bua', htmlLang: 'bua', ogLocale: 'bua_RU' },
  { code: 'tyv', htmlLang: 'tyv', ogLocale: 'tyv_RU' },
  { code: 'os', htmlLang: 'os', ogLocale: 'os_RU' },
  { code: 'mhr', htmlLang: 'mhr', ogLocale: 'mhr_RU' },
  { code: 'kv', htmlLang: 'kv', ogLocale: 'kv_RU' },
  { code: 'krl', htmlLang: 'krl', ogLocale: 'krl_RU' },
  { code: 'av', htmlLang: 'av', ogLocale: 'av_RU' },
  { code: 'dar', htmlLang: 'dar', ogLocale: 'dar_RU', beta: true },
  { code: 'kum', htmlLang: 'kum', ogLocale: 'kum_RU', beta: true },
  { code: 'lez', htmlLang: 'lez', ogLocale: 'lez_RU' },
  { code: 'inh', htmlLang: 'inh', ogLocale: 'inh_RU', beta: true },
  { code: 'kbd', htmlLang: 'kbd', ogLocale: 'kbd_RU' },
  { code: 'krc', htmlLang: 'krc', ogLocale: 'krc_RU' },
  { code: 'ady', htmlLang: 'ady', ogLocale: 'ady_RU' },
  { code: 'kjh', htmlLang: 'kjh', ogLocale: 'kjh_RU' },
  { code: 'alt', htmlLang: 'alt', ogLocale: 'alt_RU' },
  { code: 'crh', htmlLang: 'crh', ogLocale: 'crh_RU' },
];
export const PAGE_LOCALE_CODES = PAGE_LOCALES.map((item) => item.code);
const localeMaps = new Map();

function dictionary(locale) {
  if (localeMaps.has(locale)) return localeMaps.get(locale);
  let map = null;
  try {
    map = JSON.parse(fs.readFileSync(path.join(config.publicDir, 'locales', `${locale}.json`), 'utf8'));
  } catch {
    map = null;
  }
  localeMaps.set(locale, map);
  return map;
}

const clean = (value) => String(value || '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
const escapeHtml = (value) =>
  String(value).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);

function decodeEntities(value) {
  return value
    .replace(/&nbsp;/g, ' ')
    .replace(/&laquo;/g, '«')
    .replace(/&raquo;/g, '»')
    .replace(/&mdash;/g, '—')
    .replace(/&ndash;/g, '–')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)));
}

function lookup(value, map) {
  if (!map) return '';
  const key = clean(decodeEntities(value));
  return map[key] || '';
}

/**
 * Replaces only known text nodes and attribute values. Scripts, styles and
 * JSON-LD stay intact; unknown strings (including user data) fall back to source.
 */
export function localizeHtml(html, locale) {
  if (locale === 'ru') return html;
  const map = dictionary(locale);
  if (!map) return html;
  const parts = html.split(
    /(<script\b[^>]*>[\s\S]*?<\/script>|<style\b[^>]*>[\s\S]*?<\/style>|<!--[\s\S]*?-->|<[^>]+>|[^<]+)/gi,
  );
  let optionSkip = false;
  return parts
    .map((part) => {
      if (!part) return part;
      if (part.startsWith('<')) {
        if (/^<option\b/i.test(part)) optionSkip = /\btranslate="no"/i.test(part);
        if (/^<\/option/i.test(part)) optionSkip = false;
        if (/^<script|^<style|^<!--/i.test(part)) return part;
        return part.replace(
          /\b(placeholder|aria-label|title|alt|content)\s*=\s*"([^"]*)"/gi,
          (match, name, raw) => {
            const translated = lookup(raw, map);
            return translated ? `${name}="${escapeHtml(translated)}"` : match;
          },
        );
      }
      if (optionSkip || !/[А-Яа-яЁё]/.test(part)) return part;
      const leading = part.match(/^\s*/)[0];
      const trailing = part.match(/\s*$/)[0];
      const translated = lookup(part, map);
      return translated ? leading + escapeHtml(translated) + trailing : part;
    })
    .join('');
}

export function localizedLandingHtml(locale) {
  const base = 'https://parahub.ru';
  const source = fs.readFileSync(path.join(config.publicDir, 'landing.html'), 'utf8');
  const html = localizeHtml(source, locale);
  const meta = PAGE_LOCALES.find((item) => item.code === locale) || PAGE_LOCALES[0];
  let result = html
    .replace(/\s*<link rel="alternate" hreflang="[^"]+" href="[^"]+"\s*\/>/g, '')
    .replace(/<html lang="[^"]*">/, `<html lang="${meta.htmlLang}">`)
    .replace(/<meta property="og:locale" content="[^"]*"\s*\/?>/, `<meta property="og:locale" content="${meta.ogLocale}" />`)
    .replace(
      /<link rel="canonical" href="[^"]*"\s*\/?>/,
      `<link rel="canonical" href="${base}/${locale}/" />`,
    )
    .replace(
      /<meta property="og:url" content="[^"]*"\s*\/?>/,
      `<meta property="og:url" content="${base}/${locale}/" />`,
    );
  const alternates = PAGE_LOCALES.map(
    (item) =>
      `<link rel="alternate" hreflang="${item.htmlLang}" href="${base}${item.code === 'ru' ? '/' : `/${item.code}/`}" />`,
  ).join('\n    ');
  const alternateBlock = `${alternates}\n    <link rel="alternate" hreflang="x-default" href="${base}/" />`;
  result = result.replace('</head>', `    ${alternateBlock}\n  </head>`);
  return result;
}

export function localeRedirectTarget(locale, restPath, search = '') {
  const params = new URLSearchParams(search);
  params.set('lang', locale);
  const q = params.toString();
  return `/${String(restPath || '').replace(/^\/+/, '')}${q ? `?${q}` : ''}`;
}
