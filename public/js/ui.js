/** UI primitives: icons, formatting, avatars, toasts, bottom sheets. */

import { icon } from './icons.js';

export { icon };

export const esc = (value) =>
  String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');

export function initials(name) {
  return String(name || '?')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => [...word][0] || '')
    .join('')
    .toUpperCase();
}

export function avatar(user, { size = null, plus = false, cls = '' } = {}) {
  const style = size ? ` style="--size:${size}px"` : '';
  return `<div class="avatar ${cls}${plus ? ' avatar--plus' : ''}"${style} aria-hidden="true">${esc(initials(user?.name))}</div>`;
}

export function fmtCount(value) {
  const n = Number(value) || 0;
  if (n < 1000) return String(n);
  if (n < 10_000) return `${(n / 1000).toFixed(1).replace('.', ',')} тыс.`;
  return `${Math.round(n / 1000)} тыс.`;
}

export function fmtPrice(value) {
  return `${Number(value || 0).toLocaleString('ru-RU')} ₽`;
}

export function clock(ts) {
  return new Date(ts).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
}

export function timeAgo(ts) {
  const diff = Math.max(0, Date.now() - ts);
  const min = Math.floor(diff / 60_000);
  if (min < 1) return 'сейчас';
  if (min < 60) return `${min} мин`;
  const hours = Math.floor(min / 60);
  if (hours < 24) return `${hours} ч`;
  const days = Math.floor(hours / 24);
  if (days === 1) return 'вчера';
  if (days < 7) return `${days} дн`;
  return new Date(ts).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' });
}

export function dayLabel(ts) {
  const date = new Date(ts);
  const today = new Date();
  const yesterday = new Date(Date.now() - 86_400_000);
  const same = (a, b) =>
    a.getDate() === b.getDate() && a.getMonth() === b.getMonth() && a.getFullYear() === b.getFullYear();
  if (same(date, today)) return 'Сегодня';
  if (same(date, yesterday)) return 'Вчера';
  return date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });
}

export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

export function el(html) {
  const template = document.createElement('template');
  template.innerHTML = html.trim();
  return template.content.firstElementChild;
}

/* ---------------- toasts ---------------- */

let toastTimer = 0;

export function toast(message, type = 'ok', ms = 2600, action = null) {
  const root = document.getElementById('toast-root');
  if (!root) return;
  const key = JSON.stringify([type, message, action?.label || '']);
  if ([...root.children].some((child) => child.dataset.toastKey === key)) return;
  const iconName = type === 'error' ? 'alert' : type === 'warn' ? 'lock' : 'check';
  const actionButton = action?.label
    ? `<button class="toast__action" type="button">${esc(action.label)}</button>`
    : '';
  const node = el(`<div class="toast toast--${type}${actionButton ? ' toast--action' : ''}">${icon(iconName)}<span>${esc(message)}</span>${actionButton}</div>`);
  node.dataset.toastKey = key;
  root.append(node);
  while (root.children.length > 3) root.firstElementChild?.remove();
  let removed = false;
  const remove = () => {
    if (removed) return;
    removed = true;
    node.classList.add('is-leaving');
    setTimeout(() => node.remove(), 260);
  };
  node.querySelector('.toast__action')?.addEventListener('click', () => {
    remove();
    try {
      action.onClick?.();
    } catch {
      /* action errors are handled by its owner */
    }
  });
  setTimeout(remove, ms);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    if (root.children.length > 3) root.firstElementChild?.remove();
  }, ms + 400);
}

/* ---------------- sheets ---------------- */

let onSheetClose = null;
let closing = false;

export function openSheet(node, { onClose = null, dismissible = true } = {}) {
  const root = document.getElementById('sheet-root');
  const previousFocus = document.activeElement;
  onSheetClose = onClose;
  closing = false;
  root.innerHTML = '';
  const backdrop = el('<div class="sheet-backdrop" data-sheet-close></div>');
  root.append(backdrop, node);
  root.classList.add('is-open');
  document.body.style.overflow = 'hidden';

  const close = (event) => {
    if (event.type === 'click' && !event.target.closest('[data-sheet-close]')) return;
    closeSheet();
  };
  if (dismissible) backdrop.addEventListener('click', close);
  const onKey = (event) => {
    if (event.key === 'Escape' && dismissible) closeSheet();
  };
  document.addEventListener('keydown', onKey);

  node.__cleanup = () => {
    document.removeEventListener('keydown', onKey);
    if (previousFocus && typeof previousFocus.focus === 'function') previousFocus.focus();
  };

  requestAnimationFrame(() => {
    const focusable = node.querySelector('input, textarea, select, button');
    if (focusable && node.dataset.autofocus !== 'off') focusable.focus({ preventScroll: true });
  });
  return node;
}

export function closeSheet() {
  const root = document.getElementById('sheet-root');
  if (!root.classList.contains('is-open') || closing) return;
  closing = true;
  const node = root.querySelector('.sheet');
  node?.__cleanup?.();
  root.classList.add('is-closing');
  setTimeout(() => {
    root.classList.remove('is-open', 'is-closing');
    root.innerHTML = '';
    document.body.style.overflow = '';
    closing = false;
    const callback = onSheetClose;
    onSheetClose = null;
    callback?.();
  }, 220);
}

export function isSheetOpen() {
  return document.getElementById('sheet-root').classList.contains('is-open');
}

/* ---------------- misc ---------------- */

export function haptic(ms = 8) {
  if (navigator.vibrate) navigator.vibrate(ms);
}

export function debounce(fn, wait = 300) {
  let timer = 0;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), wait);
  };
}

export function plural(n, one, few, many) {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return few;
  return many;
}
