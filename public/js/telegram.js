/**
 * Telegram Mini App bootstrap.
 *
 * Telegram opens the app with launch parameters in the URL fragment
 * (#tgWebAppData=...&tgWebAppVersion=...&tgWebAppPlatform=...). That fragment
 * collides with our hash router, so we read the launch data first, apply the
 * Telegram UI settings, restore a normal route fragment and only then render.
 *
 * The official telegram-web-app.js SDK is loaded only inside Telegram, so a
 * regular browser visit makes no third-party requests.
 */

const SDK_URL = 'https://telegram.org/js/telegram-web-app.js';
let sdkPromise = null;
let backButtonWired = false;

function hashParams() {
  return new URLSearchParams(location.hash.replace(/^#/, ''));
}

function isTelegramLaunch() {
  const params = hashParams();
  return (
    params.has('tgWebAppData') ||
    params.has('tgWebAppVersion') ||
    params.has('tgWebAppPlatform')
  );
}

function loadTelegramSdk() {
  if (window.Telegram?.WebApp) return Promise.resolve(window.Telegram.WebApp);
  if (sdkPromise) return sdkPromise;

  sdkPromise = new Promise((resolve) => {
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      resolve(window.Telegram?.WebApp || null);
    };
    const script = document.createElement('script');
    script.src = SDK_URL;
    script.async = true;
    script.onload = finish;
    script.onerror = finish;
    document.head.appendChild(script);
    // Never block the app if Telegram's CDN is slow or unreachable.
    window.setTimeout(finish, 3000);
  });

  return sdkPromise;
}

function readStartParam(webApp) {
  if (webApp?.initDataUnsafe?.start_param) return webApp.initDataUnsafe.start_param;

  const hash = hashParams();
  const rawInitData = hash.get('tgWebAppData');
  if (rawInitData) {
    try {
      const data = new URLSearchParams(rawInitData);
      const fromInitData = data.get('start_param');
      if (fromInitData) return fromInitData;
    } catch {
      /* ignore malformed launch data */
    }
  }

  return (
    hash.get('tgWebAppStartParam') ||
    new URLSearchParams(location.search).get('tgWebAppStartParam') ||
    ''
  );
}

/**
 * Deep links:
 *   startapp=u_alisa  -> /u/u_alisa
 *   startapp=likes    -> /likes
 *   startapp=chats    -> /chats
 *   startapp=me       -> /me
 *   startapp=ref_CODE -> referral code is remembered, then /feed
 */
function routeFromStartParam(value) {
  const raw = String(value || '').trim();
  if (!raw) return null;

  if (/^ref_/i.test(raw)) {
    const code = raw.slice(4).trim().toUpperCase();
    if (code) {
      try {
        localStorage.setItem('parahub.ref', code);
      } catch {
        /* ignore */
      }
    }
    return '/feed';
  }

  if (/^duo_/i.test(raw)) {
    try {
      localStorage.setItem('parahub.duoCode', raw.slice(4).trim().toUpperCase());
    } catch {
      /* ignore */
    }
    return '/pulse';
  }

  if (/^match_[A-Za-z0-9]+$/i.test(raw)) return `/match/${raw.slice(6).toUpperCase()}`;

  if (/^duo$/i.test(raw)) return '/pulse';
  if (/^(likes|chats|me|feed|pulse)$/i.test(raw)) return `/${raw.toLowerCase()}`;

  // Seed profile ids look like u_alisa; also accept the u/alisa shorthand.
  if (/^u\/[A-Za-z0-9_-]+$/.test(raw)) return `/u/${encodeURIComponent(raw.slice(2))}`;
  if (/^u_[A-Za-z0-9_-]+$/.test(raw)) return `/u/${encodeURIComponent(raw)}`;

  return null;
}

function applyViewport(webApp) {
  const height = webApp?.viewportStableHeight;
  if (Number.isFinite(height) && height > 0) {
    document.documentElement.style.setProperty('--tg-viewport-stable-height', `${height}px`);
  }
}

/**
 * Call once at startup, before the hash router reads location.hash.
 * Returns null outside Telegram. Never throws: if the SDK can't load,
 * the app still opens in Telegram using the launch params from the URL.
 */
export async function initTelegram() {
  if (!isTelegramLaunch()) return null;

  const rawInitData = hashParams().get('tgWebAppData') || '';
  document.documentElement.classList.add('is-telegram');
  const webApp = await loadTelegramSdk();
  const initData = webApp?.initData || rawInitData;
  const startParam = readStartParam(webApp);

  if (webApp) {
    try {
      webApp.ready();
      webApp.expand();
      webApp.setHeaderColor?.('#f3eee3');
      webApp.setBackgroundColor?.('#f3eee3');
      webApp.setBottomBarColor?.('#f3eee3');
      // Keep accidental vertical swipes from minimizing the mini app while
      // the user scrolls the video feed. Available in newer Telegram versions.
      webApp.disableVerticalSwipes?.();
    } catch {
      /* old Telegram clients can ignore some of these calls */
    }
    applyViewport(webApp);
    try {
      webApp.onEvent?.('viewportChanged', () => applyViewport(webApp));
    } catch {
      /* ignore */
    }
  }

  const route = routeFromStartParam(startParam) || '/feed';

  // Restore a regular hash route. The SDK (and our readStartParam above) has
  // already consumed the launch data by now, so the router can take over.
  try {
    const next = new URL(location.href);
    next.hash = `#${route}`;
    next.searchParams.delete('tgWebAppStartParam');
    history.replaceState(null, '', next.pathname + next.search + next.hash);
  } catch {
    location.hash = `#${route}`;
  }

  return { webApp, initData, startParam, route };
}

/** Keep Telegram's native BackButton in sync with secondary app screens. */
export function syncTelegramBackButton(visible) {
  const backButton = window.Telegram?.WebApp?.BackButton;
  if (!backButton) return;

  try {
    if (!visible) {
      backButton.hide();
      return;
    }
    if (!backButtonWired) {
      backButton.onClick(() => {
        if (history.length > 1) history.back();
        else location.hash = '#/feed';
      });
      backButtonWired = true;
    }
    backButton.show();
  } catch {
    /* ignore */
  }
}
