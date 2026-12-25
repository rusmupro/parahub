/* PARAHUB service worker: makes the app installable and lets the shell open offline. */
const VERSION = 'parahub-shell-v84';
const CACHE = `parahub-${VERSION}`;

const APP_SHELL = [
  '/app',
  '/manifest.webmanifest',
  '/css/styles.css',
  '/css/app-light.css',
  '/css/pulse.css',
  '/css/showcase-app.css',
  '/css/i18n.css',
  '/css/showcase.css',
  '/css/download.css',
  '/css/motion.css',
  '/css/pwa-install.css',
  '/fonts/montserrat-ph.ttf',
  '/js/api.js',
  '/js/accountMerge.js',
  '/js/camera.js',
  '/js/installBanner.js',
  '/js/presence.js',
  '/js/compatibility.js',
  '/js/push.js',
  '/js/onboarding.js',
  '/js/signupSource.js',
  '/js/metrika.js',
  '/js/i18n.js',
  '/js/i18n-boot.js',
  '/js/pwa.js',
  '/js/app.js',
  '/js/views/pulse.js',
  '/js/views/match.js',
  '/js/icons.js',
  '/js/router.js',
  '/js/share.js',
  '/js/store.js',
  '/js/telegram.js',
  '/js/ui.js',
  '/js/views/admin.js',
  '/js/views/adminSmm.js',
  '/js/views/auth.js',
  '/js/views/chats.js',
  '/js/views/feed.js',
  '/js/views/intro.js',
  '/js/views/likes.js',
  '/js/views/legal.js',
  '/js/views/paywall.js',
  '/js/views/profile.js',
  '/js/views/splash.js',
  '/img/logo.svg',
  '/img/logo-word.svg',
  '/img/logo-ink.svg',
  '/img/logo-word-ink.svg',
  '/img/logo-mark.svg',
  '/img/logo-mark.png',
  '/img/icon-192.png',
  '/img/icon-512.png',
  '/img/icon-maskable-512.png',
  '/img/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // API responses must always be fresh (and may contain private data).
  if (url.pathname.startsWith('/api/')) return;
  // Range-streamed video / posters: let the browser handle them normally.
  if (url.pathname.startsWith('/media/')) return;

  if (request.mode === 'navigate') {
    // Network-first navigation: always try to show fresh HTML, fall back to the cached shell.
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(CACHE).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(async () => {
          const cached = await caches.match(request, { ignoreSearch: true });
          if (cached) return cached;
          return (await caches.match('/app')) || Response.error();
        }),
    );
    return;
  }

  // Static assets: network-first so deploys show up immediately, cache as offline fallback.
  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(request, copy));
        }
        return response;
      })
      .catch(async () => (await caches.match(request, { ignoreSearch: true })) || Response.error()),
  );
});

self.addEventListener('push', (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = { body: event.data ? event.data.text() : '' };
  }
  const title = payload.title || 'PARAHUB';
  const options = {
    body: payload.body || '',
    icon: '/img/icon-192.png',
    badge: '/img/icon-192.png',
    data: { url: payload.url || '/app' },
    ...(payload.tag ? { tag: payload.tag } : {}),
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || '/app', self.location.origin).href;
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const existing = windows.find((client) => new URL(client.url).origin === self.location.origin);
      if (existing) {
        await existing.focus().catch(() => {});
        if (typeof existing.navigate === 'function') await existing.navigate(target).catch(() => {});
        return;
      }
      await self.clients.openWindow(target);
    })(),
  );
});
