/**
 * Yandex Metrika page-view tracking for the PARAHUB hash SPA.
 *
 * The counter snippet in index.html records the initial page load. When the
 * hash route changes without a reload, this module sends one virtual hit for
 * the new screen. Dynamic ids and admin screens are not sent as URLs.
 */
const METRIKA_ID = 115406603;
let lastVirtualUrl = null;

function virtualUrlFor(path) {
  if (/^\/admin(?:\/|$)/.test(path)) return '';
  if (/^\/chats\/[^/]+\/?$/.test(path)) return '/app#/chat';
  if (/^\/u\/[^/]+\/?$/.test(path)) return '/app#/profile';
  return `/app#${path}`;
}

export function trackMetrikaPage(path, title) {
  const url = virtualUrlFor(path);
  if (!url) return;
  if (lastVirtualUrl === null) {
    // The head snippet already counted the initial document URL.
    lastVirtualUrl = url;
    return;
  }
  if (lastVirtualUrl === url) return;
  lastVirtualUrl = url;
  try {
    if (typeof window.ym === 'function') window.ym(METRIKA_ID, 'hit', url, { title: title || document.title });
  } catch {
    /* analytics must never break navigation */
  }
}

/** Send a JS goal to Metrika. List of goal ids: docs/METRIKA.md. Never throws. */
export function metrikaGoal(name, params) {
  try {
    if (typeof window.ym === 'function') window.ym(METRIKA_ID, 'reachGoal', name, params);
  } catch {
    /* analytics is best-effort */
  }
}
