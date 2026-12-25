/**
 * PARAHUB runtime localization.
 *
 * Source UI stays Russian. On a non-Russian locale the module loads a cached
 * catalog and translates DOM text nodes and accessible attributes. This lets
 * every existing view, sheet, toast and API error participate without rewriting
 * hundreds of templates. User-generated content containers are skipped.
 */

import { metrikaGoal } from './metrika.js';

export const LOCALES = [
  { code: 'ru', label: 'Русский', htmlLang: 'ru', ogLocale: 'ru_RU', google: 'ru' },
  { code: 'be', label: 'Беларуская', htmlLang: 'be', ogLocale: 'be_BY', google: 'be' },
  { code: 'tt', label: 'Татарча', htmlLang: 'tt', ogLocale: 'tt_RU', google: 'tt' },
  { code: 'kk', label: 'Қазақша', htmlLang: 'kk', ogLocale: 'kk_KZ', google: 'kk' },
  { code: 'xal', label: 'Хальмг келн (бета)', htmlLang: 'xal', ogLocale: 'xal_RU', google: 'xal', beta: true },
  { code: 'en', label: 'English', htmlLang: 'en', ogLocale: 'en_US', google: 'en' },
  { code: 'zh', label: '中文（简体）', htmlLang: 'zh-CN', ogLocale: 'zh_CN', google: 'zh-CN' },
  { code: 'sah', label: 'Саха тыла', htmlLang: 'sah', ogLocale: 'sah_RU', google: 'sah' },
  { code: 'ba', label: 'Башҡортса', htmlLang: 'ba', ogLocale: 'ba_RU', google: 'ba' },
  { code: 'ce', label: 'Нохчийн', htmlLang: 'ce', ogLocale: 'ce_RU', google: 'ce' },
  { code: 'cv', label: 'Чӑвашла', htmlLang: 'cv', ogLocale: 'cv_RU', google: 'cv' },
  { code: 'udm', label: 'Удмурт кыл', htmlLang: 'udm', ogLocale: 'udm_RU', google: 'udm' },
  { code: 'bua', label: 'Буряад хэлэн', htmlLang: 'bua', ogLocale: 'bua_RU', google: 'bua' },
  { code: 'tyv', label: 'Тыва дыл', htmlLang: 'tyv', ogLocale: 'tyv_RU', google: 'tyv' },
  { code: 'os', label: 'Ирон ӕвзаг', htmlLang: 'os', ogLocale: 'os_RU', google: 'os' },
  { code: 'mhr', label: 'Олык марий', htmlLang: 'mhr', ogLocale: 'mhr_RU', google: 'mhr' },
  { code: 'kv', label: 'Коми кыв', htmlLang: 'kv', ogLocale: 'kv_RU', google: 'kv' },
  { code: 'krl', label: 'Karjalan kieli', htmlLang: 'krl', ogLocale: 'krl_RU', google: 'krl' },
  { code: 'av', label: 'Авар мацӀ', htmlLang: 'av', ogLocale: 'av_RU', google: 'av' },
  { code: 'dar', label: 'Дарган мез (бета)', htmlLang: 'dar', ogLocale: 'dar_RU', google: 'dar', beta: true },
  { code: 'kum', label: 'Къумукъ тил (бета)', htmlLang: 'kum', ogLocale: 'kum_RU', google: 'kum', beta: true },
  { code: 'lez', label: 'Лезги чӀал', htmlLang: 'lez', ogLocale: 'lez_RU', google: 'lez' },
  { code: 'inh', label: 'ГӀалгӀай мотт (бета)', htmlLang: 'inh', ogLocale: 'inh_RU', google: 'inh', beta: true },
  { code: 'kbd', label: 'Къэбэрдей-черкесыбзэ', htmlLang: 'kbd', ogLocale: 'kbd_RU', google: 'kbd' },
  { code: 'krc', label: 'Къарачай-малкъар тил', htmlLang: 'krc', ogLocale: 'krc_RU', google: 'krc' },
  { code: 'ady', label: 'Адыгабзэ', htmlLang: 'ady', ogLocale: 'ady_RU', google: 'ady' },
  { code: 'kjh', label: 'Хакас тілі', htmlLang: 'kjh', ogLocale: 'kjh_RU', google: 'kjh' },
  { code: 'alt', label: 'Алтай тил', htmlLang: 'alt', ogLocale: 'alt_RU', google: 'alt' },
  { code: 'crh', label: 'Къырымтатар тили', htmlLang: 'crh', ogLocale: 'crh_RU', google: 'crh' },
];
export const LOCALE_CODES = LOCALES.map((item) => item.code);
const STORAGE_KEY = 'parahub.locale';
const CYRILLIC = /[А-Яа-яЁё]/;
let current = 'ru';
let dictionary = Object.create(null);
let patterns = [];
let observer = null;
let initialized = false;

function clean(value) {
  return String(value || '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizeLocale(raw) {
  const value = String(raw || '').trim().toLowerCase().replace('_', '-');
  if (!value) return '';
  if (value === 'zh' || value.startsWith('zh-')) return 'zh';
  if (value.startsWith('xal') || value.startsWith('kalm')) return 'xal';
  if (value.startsWith('sah') || value.startsWith('sak')) return 'sah';
  for (const item of LOCALES) {
    const code = item.code.toLowerCase();
    if (value === code || value.startsWith(code + '-') || value.startsWith(item.htmlLang.toLowerCase())) return item.code;
  }
  return '';
}

function detectLocale() {
  const query = normalizeLocale(new URLSearchParams(location.search).get('lang'));
  if (query) return { code: query, source: 'query' };
  const html = normalizeLocale(document.documentElement.lang);
  if (html && html !== 'ru') return { code: html, source: 'html' };
  try {
    const saved = normalizeLocale(localStorage.getItem(STORAGE_KEY));
    if (saved) return { code: saved, source: 'saved' };
  } catch {
    /* private mode */
  }
  for (const candidate of navigator.languages || [navigator.language]) {
    const code = normalizeLocale(candidate);
    if (code) return { code, source: 'navigator' };
  }
  return { code: 'ru', source: 'default' };
}

export function getLocale() {
  return current;
}

export function localeMeta(code = current) {
  return LOCALES.find((item) => item.code === code) || LOCALES[0];
}

/** Russian fallback string helper for modules that want explicit interpolation. */
export function t(source) {
  if (current === 'ru' || !source) return source;
  return translateValue(String(source)) || source;
}

export function languageSelectHtml(selected = current, className = '') {
  return `<select class="lang-select ${className}" data-lang-switch aria-label="Язык интерфейса">${LOCALES.map(
    (item) =>
      `<option value="${item.code}"${item.code === selected ? ' selected' : ''} translate="no">${item.label}</option>`,
  ).join('')}</select>`;
}

function writeLocale(code, navigate) {
  try {
    localStorage.setItem(STORAGE_KEY, code);
  } catch {
    /* private mode */
  }
  if (navigate) location.reload();
}

export function setLocale(code, { navigate = true } = {}) {
  if (!LOCALE_CODES.includes(code) || code === current) return;
  metrikaGoal('locale_switch', { locale: code, from: current });
  try {
    localStorage.setItem(STORAGE_KEY, code);
  } catch {
    /* private mode */
  }
  if (!navigate) {
    current = code;
    return;
  }
  const url = new URL(location.href);
  url.searchParams.delete('lang');
  const prefix = new RegExp(`^/(${LOCALE_CODES.filter((code) => code !== 'ru').join('|')})(?:/|$)`).exec(url.pathname);
  const isLanding = url.pathname === '/' || Boolean(prefix);
  if (isLanding) {
    url.pathname = code === 'ru' ? '/' : `/${code}/`;
  } else {
    if (prefix) url.pathname = '/' + url.pathname.slice(prefix[0].length);
    if (code !== 'ru') url.searchParams.set('lang', code);
  }
  location.href = url.toString();
}

function buildPatterns() {
  patterns = [];
  for (const [key, translated] of Object.entries(dictionary)) {
    if (!/\{\d+\}/.test(key) || !/\{\d+\}/.test(translated)) continue;
    const parts = key.split(/(\{\d+\})/g);
    const literal = parts.filter((part) => !/^\{\d+\}$/.test(part)).join('');
    if (clean(literal).length < 2) continue;
    let expression = '';
    for (const part of parts) {
      const match = /^\{(\d+)\}$/.exec(part);
      if (match) expression += '(.+?)';
      else expression += escapeRegExp(part);
    }
    try {
      patterns.push({ regex: new RegExp(`^${expression}$`), translated, literalLength: clean(literal).length });
    } catch {
      /* skip malformed pattern */
    }
  }
  patterns.sort((a, b) => b.literalLength - a.literalLength);
}

const patternCache = new Map();

function translateValue(raw) {
  const key = clean(raw);
  if (!key) return '';
  if (Object.prototype.hasOwnProperty.call(dictionary, key)) return dictionary[key];
  if (patternCache.has(key)) return patternCache.get(key);
  let result = '';
  for (const pattern of patterns) {
    const match = pattern.regex.exec(key);
    if (!match) continue;
    result = pattern.translated.replace(/\{(\d+)\}/g, (token, index) => match[Number(index) + 1] ?? token);
    if (result) break;
  }
  patternCache.set(key, result);
  return result;
}

const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEXTAREA', 'CODE', 'PRE', 'SVG', 'PATH']);
const DIRECT_USER_TEXT = [
  '.card__bio',
  '.card__name',
  '.card__sub',
  '.bio-text',
  '.profile-business h3',
  '.profile-business p',
  '.chat-hdr__name',
  '.chat-hdr__meta',
  '.msg__bubble',
  '.msg__time',
  '.liveclip figcaption',
];
const USER_TEXT_SELECTOR = DIRECT_USER_TEXT.join(',');

function skipped(node) {
  const element = node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
  if (!element) return true;
  if (SKIP_TAGS.has(element.tagName)) return true;
  if (element.closest('[data-i18n-skip], [translate="no"], [contenteditable="true"]')) return true;
  if (node.nodeType === Node.TEXT_NODE && element.matches?.(USER_TEXT_SELECTOR)) return true;
  return false;
}

function translateTextNode(node) {
  const raw = node.nodeValue;
  if (!raw || node.__phI18nOutput === raw) return;
  if (!CYRILLIC.test(raw) || skipped(node)) return;
  const leading = raw.match(/^\s*/)[0];
  const trailing = raw.match(/\s*$/)[0];
  const translated = translateValue(raw);
  if (!translated) return;
  const output = leading + translated + trailing;
  node.__phI18nOutput = output;
  if (output !== raw) node.nodeValue = output;
}

const TRANSLATABLE_ATTRIBUTES = ['placeholder', 'aria-label', 'title', 'alt'];

function translateAttribute(element, name) {
  if (!TRANSLATABLE_ATTRIBUTES.includes(name) || !element.hasAttribute(name)) return;
  if (skipped(element)) return;
  const raw = element.getAttribute(name);
  if (!raw || element.__phI18nAttrs?.[name] === raw) return;
  if (!CYRILLIC.test(raw)) return;
  const translated = translateValue(raw);
  if (!translated) return;
  element.__phI18nAttrs = element.__phI18nAttrs || {};
  element.__phI18nAttrs[name] = translated;
  if (translated !== raw) element.setAttribute(name, translated);
}

function translateElement(element) {
  if (!element) return;
  if (element.nodeType === Node.TEXT_NODE) {
    translateTextNode(element);
    return;
  }
  if (element.nodeType !== Node.ELEMENT_NODE) return;
  if (skipped(element)) return;
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  let node;
  while ((node = walker.nextNode())) translateTextNode(node);
  for (const name of TRANSLATABLE_ATTRIBUTES) {
    if (element.hasAttribute(name)) translateAttribute(element, name);
  }
  for (const child of element.querySelectorAll('[placeholder], [aria-label], [title], [alt]')) {
    for (const name of TRANSLATABLE_ATTRIBUTES) translateAttribute(child, name);
  }
}

function onMutations(mutations) {
  for (const mutation of mutations) {
    if (mutation.type === 'characterData') translateTextNode(mutation.target);
    else if (mutation.type === 'attributes') translateAttribute(mutation.target, mutation.attributeName);
    else if (mutation.type === 'childList') {
      for (const node of mutation.addedNodes) {
        if (node.nodeType === Node.TEXT_NODE) translateTextNode(node);
        else if (node.nodeType === Node.ELEMENT_NODE) translateElement(node);
      }
    }
  }
}

export async function initI18n() {
  if (initialized) return current;
  initialized = true;
  const detected = detectLocale();
  current = detected.code;
  const meta = localeMeta(current);
  document.documentElement.lang = meta.htmlLang;
  try {
    localStorage.setItem(STORAGE_KEY, current);
  } catch {
    /* private mode */
  }
  document.addEventListener('change', (event) => {
    const select = event.target.closest?.('[data-lang-switch]');
    if (!select) return;
    setLocale(select.value, { navigate: true });
  });
  if (current !== 'ru') {
    try {
      const response = await fetch(`/locales/${current}.json`, { cache: 'no-cache' });
      if (!response.ok) throw new Error('locale ' + response.status);
      dictionary = await response.json();
      buildPatterns();
      translateElement(document.documentElement);
      observer = new MutationObserver(onMutations);
      observer.observe(document.documentElement, {
        subtree: true,
        childList: true,
        characterData: true,
        attributes: true,
        attributeFilter: TRANSLATABLE_ATTRIBUTES,
      });
      if (detected.source === 'navigator' && !sessionStorage.getItem('parahub.locale.autoTracked')) {
        sessionStorage.setItem('parahub.locale.autoTracked', '1');
        metrikaGoal('locale_auto_detected', { locale: current });
      }
    } catch (error) {
      metrikaGoal('locale_load_failed', { locale: current });
      console.warn('[i18n] fallback to Russian:', error.message);
      current = 'ru';
      document.documentElement.lang = 'ru';
    }
  }
  document.querySelectorAll('[data-lang-switch]').forEach((select) => {
    select.value = current;
  });
  return current;
}

export function retranslateNow(root = document.documentElement) {
  if (current !== 'ru') translateElement(root);
}
