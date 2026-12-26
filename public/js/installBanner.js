import { canPrompt, installHint, isIOS, isStandalone, promptInstall, waitForInstallPrompt } from './pwa.js';
import { closeSheet, el, esc, openSheet } from './ui.js';

let started = false;

/** Compact manual route only after the browser confirms no native prompt is available. */
export function openInstallGuide() {
  const sheet = el(`
    <section class="sheet install-guide">
      <div class="sheet__handle"></div>
      <header class="sheet__head">
        <h2 class="sheet__title">PARAHUB на телефоне</h2>
        <p class="sheet__sub">Быстрый запуск с экрана «Домой»</p>
      </header>
      <div class="sheet__body install-guide__body">
        <img class="install-guide__logo" src="/img/logo-mark.svg" alt="" width="78" height="78" />
        <p class="install-guide__hint">${esc(installHint())}</p>
        <button class="btn btn--wide install-guide__ok" type="button">Закрыть</button>
      </div>
    </section>`);
  openSheet(sheet);
  sheet.querySelector('.install-guide__ok').addEventListener('click', closeSheet);
  return sheet;
}

/**
 * A small, dismissible install-as-app banner for browser visits. Native
 * beforeinstallprompt is used when the browser offers it; otherwise the
 * button explains the browser menu / iOS Share → Add to Home Screen route.
 */
export function initInstallBanner() {
  if (started || isStandalone()) return;
  started = true;
  document.documentElement.classList.toggle('has-app-shell', Boolean(document.getElementById('tabbar')));

  let banner = null;
  let waitTimer = 0;

  const dismiss = () => {
    try {
      sessionStorage.setItem('parahub.installBanner.dismissed', '1');
    } catch {
      /* private mode */
    }
    banner?.remove();
    banner = null;
  };

  const show = () => {
    if (banner || isStandalone()) return;
    if (document.documentElement.classList.contains('is-telegram')) return;
    try {
      if (sessionStorage.getItem('parahub.installBanner.dismissed') === '1') return;
    } catch {
      /* private mode */
    }
    banner = el(`
      <aside class="install-banner" role="region" aria-label="Установить PARAHUB как приложение">
        <img class="install-banner__logo" src="/img/logo-mark.svg" alt="" width="36" height="36" />
        <div class="install-banner__copy">
          <b>PARAHUB на телефоне</b>
          <span data-role="install-hint">Быстрый запуск с экрана «Домой»</span>
        </div>
        <button class="btn install-banner__action" type="button" data-action="install-app">Установить</button>
        <button class="install-banner__close" type="button" data-action="install-close" aria-label="Закрыть предложение установки">×</button>
      </aside>`);
    banner.querySelector('[data-action="install-close"]').addEventListener('click', dismiss);
    banner.querySelector('[data-action="install-app"]').addEventListener('click', async (event) => {
      const button = event.currentTarget;
      if (button.dataset.busy === '1') return;
      button.dataset.busy = '1';
      button.disabled = true;
      // Keep the plate actionable: never replace its label with instructions.
      if (!canPrompt() && !isIOS()) await waitForInstallPrompt(1200);
      if (!canPrompt()) {
        button.dataset.busy = '0';
        button.disabled = false;
        openInstallGuide();
        return;
      }
      const choice = await promptInstall();
      if (choice?.outcome === 'accepted') {
        dismiss();
        return;
      }
      button.dataset.busy = '0';
      button.disabled = false;
      if (choice?.outcome === 'unavailable') openInstallGuide();
    });
    document.body.appendChild(banner);
    window.addEventListener('ph-pwa-installed', dismiss, { once: true });
  };

  const waitForPage = () => {
    if (isStandalone()) return;
    if (
      document.documentElement.dataset.parahubBoot !== '1' &&
      document.body.classList.contains('ph-landing')
    ) {
      waitTimer = window.setTimeout(waitForPage, 250);
      return;
    }
    if (document.querySelector('.splash, .intro, .sheet-root.is-open')) {
      waitTimer = window.setTimeout(waitForPage, 300);
      return;
    }
    show();
  };

  // Give the browser a beat to fire beforeinstallprompt and the app shell a
  // beat to show the splash, then present the banner once the screen is clear.
  waitTimer = window.setTimeout(waitForPage, 700);
  window.addEventListener('appinstalled', () => window.clearTimeout(waitTimer), { once: true });
}
