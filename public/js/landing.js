import { icon } from './icons.js';
import {
  canPrompt,
  isIOS,
  isStandalone,
  promptInstall,
  registerServiceWorker,
  waitForInstallPrompt,
} from './pwa.js';
import { initInstallBanner, openInstallGuide } from './installBanner.js';
import { captureSignupSource, trackVisit } from './signupSource.js';
import { getLocale, initI18n } from './i18n.js';
import { metrikaGoal } from './metrika.js';

await initI18n();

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
  if (/^[A-Z0-9_-]{3,40}$/.test(ref)) {
    void fetch('/api/referrals/track', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: ref, source: 'link' }),
      keepalive: true,
    }).catch(() => {});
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

/* ---------- «Не только про любовь»: animated showcase spread ---------- */
const showcase = document.querySelector('[data-showcase]');
document.querySelectorAll('a[href="/app?from=showcase"]').forEach((link) => {
  link.addEventListener('click', () => {
    try {
      window.ym?.(115406603, 'reachGoal', 'showcase_cta_click');
    } catch {
      /* Metrika is optional */
    }
  });
});
if (showcase) {
  const counters = [...showcase.querySelectorAll('[data-showcase-count]')];
  let countersDone = false;
  const runCounters = () => {
    if (countersDone || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    countersDone = true;
    for (const node of counters) {
      const target = Number(node.dataset.showcaseCount) || 0;
      const suffix = node.dataset.showcaseSuffix || '';
      if (!target) continue;
      const started = performance.now();
      const duration = 950 + target * 35;
      const frame = (time) => {
        const progress = Math.min(1, (time - started) / duration);
        const eased = 1 - Math.pow(1 - progress, 3);
        node.textContent = `${Math.round(target * eased)}${suffix}`;
        if (progress < 1) requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
    }
  };
  if ('IntersectionObserver' in window) {
    const showcaseObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          entry.target.classList.toggle('is-live', entry.isIntersecting);
          if (entry.isIntersecting) runCounters();
        }
      },
      { threshold: 0.16 },
    );
    showcaseObserver.observe(showcase);
  } else {
    showcase.classList.add('is-live');
    runCounters();
  }
}

/* ---------- editorial motion: stamps, marker sweep, lines and more counters ---------- */
const motionSections = [...document.querySelectorAll('[data-motion]')];
if (motionSections.length) {
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const counted = new WeakSet();

  const runMotionCounters = (section) => {
    if (reducedMotion) return;
    for (const node of section.querySelectorAll('[data-motion-count]')) {
      if (counted.has(node)) continue;
      counted.add(node);
      const target = Number(node.dataset.motionCount) || 0;
      const suffix = node.dataset.motionSuffix || '';
      if (!target) continue;
      const started = performance.now();
      const duration = 680 + target * 48;
      const frame = (time) => {
        const progress = Math.min(1, (time - started) / duration);
        const eased = 1 - Math.pow(1 - progress, 3);
        node.textContent = `${Math.round(target * eased)}${suffix}`;
        if (progress < 1) requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
    }
  };

  if ('IntersectionObserver' in window) {
    const motionObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          entry.target.classList.toggle('is-live', entry.isIntersecting);
          if (entry.isIntersecting) runMotionCounters(entry.target);
        }
      },
      { threshold: 0.16, rootMargin: '0px 0px -4% 0px' },
    );
    motionSections.forEach((section) => motionObserver.observe(section));
  } else {
    motionSections.forEach((section) => {
      section.classList.add('is-live');
      runMotionCounters(section);
    });
  }
}

/* ---------- sticky nav backdrop ---------- */
const nav = document.querySelector('.nav');
const onScroll = () => nav?.classList.toggle('is-scrolled', window.scrollY > 24);
onScroll();
window.addEventListener('scroll', onScroll, { passive: true });

/* ---------- play the reel only while it is on screen ---------- */
const filmObserver =
  'IntersectionObserver' in window
    ? new IntersectionObserver(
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
      )
    : null;

function registerFilm(video) {
  if (filmObserver) filmObserver.observe(video);
  else video.play().catch(() => {});
}

[...document.querySelectorAll('video')].forEach(registerFilm);

/* ---------- horizontal rail with real, moderated feed reels ---------- */
const reelsGrid = document.querySelector('[data-reels-grid]');
const reelsControls = document.querySelector('[data-reels-controls]');
const reelsNote = document.querySelector('[data-reels-note]');

if (reelsGrid) {
  const prevButton = document.querySelector('[data-reels-prev]');
  const nextButton = document.querySelector('[data-reels-next]');
  const reelGap = () => {
    const style = getComputedStyle(reelsGrid);
    return Number.parseFloat(style.columnGap || style.gap) || 0;
  };
  const reelStep = () => {
    const first = reelsGrid.querySelector('.liveclip');
    return (first ? first.getBoundingClientRect().width : reelsGrid.clientWidth * 0.8) + reelGap();
  };
  const syncReelButtons = () => {
    const max = Math.max(0, reelsGrid.scrollWidth - reelsGrid.clientWidth);
    if (prevButton) prevButton.disabled = reelsGrid.scrollLeft <= 4;
    if (nextButton) nextButton.disabled = reelsGrid.scrollLeft >= max - 4;
  };
  const scrollReels = (direction) => {
    reelsGrid.scrollBy({ left: direction * reelStep(), behavior: 'smooth' });
  };

  prevButton?.addEventListener('click', () => scrollReels(-1));
  nextButton?.addEventListener('click', () => scrollReels(1));
  reelsGrid.addEventListener('scroll', syncReelButtons, { passive: true });
  reelsGrid.addEventListener('keydown', (event) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    scrollReels(event.key === 'ArrowLeft' ? -1 : 1);
  });
  window.addEventListener('resize', syncReelButtons);

  const realReel = (item) => {
    const videoUrl = typeof item?.video?.url === 'string' ? item.video.url : '';
    const href = typeof item?.href === 'string' && item.href.startsWith('/app#/u/') ? item.href : '';
    if (!videoUrl.startsWith('/media/videos/') || !href) return null;

    const figure = document.createElement('figure');
    figure.className = 'liveclip';
    const link = document.createElement('a');
    link.className = 'liveclip__link';
    link.href = href;
    link.addEventListener('click', () => metrikaGoal('live_reel_open', { locale: getLocale() }));
    const video = document.createElement('video');
    video.muted = true;
    video.loop = true;
    video.playsInline = true;
    video.preload = 'metadata';
    video.src = videoUrl;
    if (typeof item.video.poster === 'string' && item.video.poster.startsWith('/media/posters/')) {
      video.poster = item.video.poster;
    }
    const caption = document.createElement('figcaption');
    caption.setAttribute('data-i18n-skip', '');
    const name = document.createElement('b');
    name.textContent = `${String(item.name || 'PARAHUB')}, ${Number(item.age) || ''}`.replace(/, $/, '');
    const city = document.createElement('span');
    city.textContent = String(item.city || '');
    caption.append(name, city);
    link.append(video, caption);
    figure.append(link);
    return { figure, video };
  };

  const loadRealReels = async () => {
    try {
      const response = await fetch('/api/reels?limit=8', { headers: { Accept: 'application/json' } });
      if (!response.ok) return;
      const data = await response.json();
      const items = Array.isArray(data.items) ? data.items.slice(0, 8) : [];
      const built = items.map(realReel).filter(Boolean);
      // Show only real, approved, non-demo profiles. If none are available yet,
      // keep the curated static SEO fallback cards.
      if (built.length < 1) return;
      const fragment = document.createDocumentFragment();
      for (const { figure } of built) fragment.append(figure);
      reelsGrid.replaceChildren(fragment);
      reelsGrid.classList.toggle('is-short', built.length < 4);
      for (const { video } of built) registerFilm(video);
      // The static note promises eight clips; hide it while the real feed is smaller.
      if (reelsNote && built.length < 8) reelsNote.hidden = true;
      if (reelsControls) reelsControls.hidden = false;
      requestAnimationFrame(syncReelButtons);
    } catch {
      /* Curated static fallback stays usable if the public API is unavailable. */
    }
  };
  void loadRealReels();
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
    if (!canPrompt() && !isIOS()) await waitForInstallPrompt(1200);
    if (canPrompt()) {
      const choice = await promptInstall();
      if (choice.outcome === 'accepted') {
        showHint('Устанавливаем PARAHUB…', 5000);
      } else if (choice.outcome === 'unavailable') {
        openInstallGuide();
      }
      return;
    }
    openInstallGuide();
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
