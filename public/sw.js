/* PARAHUB service worker: makes the app installable and lets the shell open offline. */
const VERSION = 'parahub-shell-v50';
const CACHE = `parahub-${VERSION}`;

const APP_SHELL = [
  '/app',
  '/manifest.webmanifest',
  '/css/styles.css',
  '/css/app-light.css',
  '/css/pwa-install.css',
  '/fonts/montserrat-ph.ttf',
  '/js/api.js',
  '/js/accountMerge.js',
  '/js/camera.js',
  '/js/installBanner.js',
  '/js/presence.js',
  '/js/compatibility.js',
  '/js/app.js',
  '/js/icons.js',
  '/js/router.js',
  '/js/share.js',
  '/js/store.js',
  '/js/telegram.js',
  '/js/ui.js',
  '/js/views/admin.js',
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
