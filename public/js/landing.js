import { icon } from './icons.js';
import {
  canPrompt,
  installHint,
  isStandalone,
  promptInstall,
  registerServiceWorker,
} from './pwa.js';
import { initInstallBanner } from './installBanner.js';
import { captureSignupSource, trackVisit } from './signupSource.js';

captureSignupSource();
trackVisit();

/* ---------- icons (same bespoke PARAHUB set as the app) ---------- */
document.querySelectorAll('[data-icon]').forEach((node) => {
  node.innerHTML = icon(node.dataset.icon);
});

/* ---------- referral passthrough: /?ref=CODE ---------- */
const ref = (new URLSearchParams(location.search).get('ref') || '').trim().toUpperCase();
if (ref) {
  try {
    localStorage.setItem('parahub.ref', ref);
  } catch {
    /* private mode */
  }
  document.querySelectorAll('a[href^="/app"]').forEach((link) => {
    const url = new URL(link.getAttribute('href'), location.origin);
    url.searchParams.set('ref', ref);
    link.setAttribute('href', url.pathname + url.search + url.hash);
  });
}

/* ---------- reveal on scroll ---------- */
const revealNodes = [...document.querySelectorAll('.reveal')];
if ('IntersectionObserver' in window) {
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        entry.target.classList.add('is-visible');
        observer.unobserve(entry.target);
      }
    },
    { threshold: 0.12, rootMargin: '0px 0px -6% 0px' },
  );
  revealNodes.forEach((node) => observer.observe(node));
} else {
  revealNodes.forEach((node) => node.classList.add('is-visible'));
}

/* ---------- sticky nav backdrop ---------- */
const nav = document.querySelector('.nav');
const onScroll = () => nav?.classList.toggle('is-scrolled', window.scrollY > 24);
onScroll();
window.addEventListener('scroll', onScroll, { passive: true });

/* ---------- play the reel only while it is on screen ---------- */
const videos = [...document.querySelectorAll('video')];
if ('IntersectionObserver' in window) {
  const filmObserver = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        const video = entry.target;
        if (entry.isIntersecting) {
          video.play().catch(() => {});
        } else {
          video.pause();
        }
      }
    },
    { threshold: 0.25 },
  );
  videos.forEach((video) => filmObserver.observe(video));
} else {
  videos.forEach((video) => video.play().catch(() => {}));
}

/* ---------- promo film sound toggle ---------- */
const promo = document.getElementById('promo');
const soundToggle = document.getElementById('sound-toggle');
if (promo && soundToggle) {
  const label = soundToggle.querySelector('.film__sound-label');
  const iconHost = soundToggle.querySelector('[data-icon]');
  const sync = () => {
    if (label) label.textContent = promo.muted ? 'Включить звук' : 'Выключить звук';
    if (iconHost) {
      iconHost.innerHTML = icon(promo.muted ? 'mute' : 'volume');
      iconHost.dataset.icon = promo.muted ? 'mute' : 'volume';
    }
  };
  soundToggle.addEventListener('click', async () => {
    promo.muted = !promo.muted;
    if (!promo.muted) {
      try {
        await promo.play();
      } catch {
        /* autoplay restrictions */
      }
    }
    sync();
  });
  promo.addEventListener('volumechange', sync);
  sync();
}

/* ---------- install as a phone app (PWA) ---------- */
const installButtons = [...document.querySelectorAll('[data-install]')];
const hintBox = document.getElementById('install-hint');
const hintText = document.getElementById('install-hint-text');
let hintTimer = null;

function showHint(text, timeout = 11000) {
  if (!hintBox || !hintText) return;
  hintText.textContent = text;
  hintBox.hidden = false;
  clearTimeout(hintTimer);
  hintTimer = setTimeout(() => {
    hintBox.hidden = true;
  }, timeout);
}

document.querySelector('[data-install-close]')?.addEventListener('click', () => {
  if (hintBox) hintBox.hidden = true;
  clearTimeout(hintTimer);
});

if (isStandalone()) document.body.classList.add('is-standalone');

window.addEventListener('ph-pwa-installed', () => {
  installButtons.forEach((button) => {
    button.hidden = true;
  });
  showHint('Готово! PARAHUB теперь на экране «Домой».', 7000);
});

for (const button of installButtons) {
  button.addEventListener('click', async () => {
    if (isStandalone()) return;
    if (canPrompt()) {
      const choice = await promptInstall();
      if (choice.outcome === 'accepted') {
        showHint('Устанавливаем PARAHUB…', 5000);
      } else if (choice.outcome === 'unavailable') {
        showHint(installHint());
      }
      return;
    }
    showHint(installHint());
  });
}

/* ---------- service worker: makes the app installable + offline shell ---------- */
registerServiceWorker();
initInstallBanner();

async function renderCityLinks() {
  const host = document.querySelector('[data-city-links]');
  if (!host) return;
  try {
    const response = await fetch('/api/meta');
    if (!response.ok) throw new Error('meta');
    const data = await response.json();
    const cities = (data.cities || []).filter((entry) => entry.slug);
    if (!cities.length) {
      host.hidden = true;
      return;
    }
    const lead = document.createElement('a');
    lead.href = '/cities';
    lead.textContent = 'Города:';
    host.append(lead);
    for (const city of cities) {
      const link = document.createElement('a');
      link.href = `/city/${encodeURIComponent(city.slug)}`;
      link.textContent = city.city;
      host.append(link);
    }
  } catch {
    host.hidden = true;
  }
}
void renderCityLinks();
