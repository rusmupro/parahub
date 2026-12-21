/**
 * PWA helpers shared by the landing page and the app shell.
 *
 * Chrome/Edge/Android fire `beforeinstallprompt` when the app meets the
 * installability criteria (manifest + icons + service worker + HTTPS).
 * iOS Safari has no such event, so we show short "Share -> Add to Home Screen"
 * instructions instead.
 */

let deferredPrompt = null;

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredPrompt = event;
    window.dispatchEvent(new CustomEvent('ph-pwa-ready'));
  });
  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    window.dispatchEvent(new CustomEvent('ph-pwa-installed'));
  });
}

export function isStandalone() {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    window.matchMedia('(display-mode: fullscreen)').matches ||
    window.navigator.standalone === true
  );
}

export function isIOS() {
  if (typeof navigator === 'undefined') return false;
  return /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

export function canPrompt() {
  return Boolean(deferredPrompt || window.__phInstallPrompt);
}

/** Shows the native install prompt (if the browser allows it). */
export async function promptInstall() {
  const prompt = deferredPrompt || window.__phInstallPrompt;
  if (!prompt) return { outcome: 'unavailable' };
  deferredPrompt = null;
  window.__phInstallPrompt = null;
  try {
    prompt.prompt();
    const choice = await (prompt.userChoice || Promise.resolve({ outcome: 'dismissed' }));
    return choice;
  } catch {
    return { outcome: 'unavailable' };
  }
}

/** Human instructions for browsers without a native prompt. */
export function installHint() {
  if (isIOS()) return 'На iPhone: нажмите «Поделиться» в Safari → «На экран „Домой“» → «Добавить».';
  return 'Откройте меню браузера (⋮) и выберите «Установить приложение» или «На главный экран».';
}

export function registerServiceWorker() {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      /* offline support is optional: ignore if the browser refuses */
    });
  });
}
