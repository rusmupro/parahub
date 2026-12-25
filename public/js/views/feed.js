import { api } from '../api.js';
import { getLocale, languageSelectHtml } from '../i18n.js';
import { metrikaGoal } from '../metrika.js';
import { isPremium, store } from '../store.js';
import { navigate } from '../router.js';
import {
  $$,
  closeSheet,
  el,
  esc,
  haptic,
  icon,
  openSheet,
  toast,
} from '../ui.js';
import { openAuth } from './auth.js';
import { openPaywall } from './paywall.js';
import { openShareSheet } from '../share.js';
import { presenceHtml } from '../presence.js';
import { sharedInterests } from '../compatibility.js';

const PHT_COVERS = {
  first_beat: '№ 01 · Первый удар',
  three_day_streak: '№ 02 · Три дня',
  week_of_pulse: '№ 03 · Неделя на пульсе',
  perfect_rhythm: '№ 04 · Идеальный ритм',
  author_of_issue: '№ 05 · Автор выпуска',
  first_invite: '№ 06 · Пригласил своего',
  duo_pulse: '№ 07 · Двойной пульс',
};

/** Sound preference survives card switches and starts enabled on every visit. */
let soundOn = true;

export async function renderFeed(root) {
  root.innerHTML = `
    <section class="screen screen--feed">
      <header class="topbar">
        <div class="brand"><img class="brand__logo" src="/img/logo.svg" alt="PARAHUB" /></div>
        <div class="topbar__spacer"></div>
        ${languageSelectHtml(getLocale(), 'lang-select--compact')}
        <button class="showcase-toggle" type="button" data-action="showcase" aria-pressed="false">Витрина</button>
        <button class="icon-btn" data-action="filters" aria-label="Фильтры">${icon('sliders')}</button>
      </header>
      <div class="scroll-hint" aria-hidden="true">
        <svg class="scroll-hint__arrow" viewBox="0 0 34 64" focusable="false">
          <path d="M17 59C4 45 29 29 17 7" />
          <path d="M3 22 17 4l14 20" />
        </svg>
        <span class="scroll-hint__word">листай вверх</span>
      </div>
      <div class="feed-scroll" id="feed"></div>
    </section>
  `;

  const scroll = root.querySelector('#feed');
  const state = {
    loading: false,
    done: false,
    failed: false,
    active: null,
    viewed: new Set(),
    observer: null,
    hintTimer: 0,
    hintWaitTimer: 0,
    hintLifeTimer: 0,
    autoCollapseTimer: 0,
    foldHintTimer: 0,
    hintCard: null,
    soundBlocked: false,
    ignoreTapUntil: 0,
  };
  const infoResize =
    'ResizeObserver' in window
      ? new ResizeObserver((entries) => {
          for (const entry of entries) {
            const card = entry.target.closest('.card');
            if (card) syncDock(card);
          }
        })
      : null;

  // every visit starts from a clean feed so the cursor never continues mid-list
  store.feed.items = [];
  store.feed.nextCursor = null;

  root.querySelector('[data-action="filters"]').addEventListener('click', () => openFilters(applyFilters));
  root.querySelector('[data-action="showcase"]').addEventListener('click', () => {
    const current = store.feed.filters;
    applyFilters({ ...current, mode: current.mode === 'business' ? 'all' : 'business', category: '' });
  });

  function applyFilters(next) {
    store.feed.filters = next;
    const showcaseToggle = root.querySelector('[data-action="showcase"]');
    if (showcaseToggle) {
      showcaseToggle.classList.toggle('is-active', next.mode === 'business');
      showcaseToggle.setAttribute('aria-pressed', String(next.mode === 'business'));
    }
    state.done = false;
    state.failed = false;
    state.active = null;
    state.hintCard = null;
    clearTimeout(state.hintTimer);
    clearTimeout(state.autoCollapseTimer);
    clearTimeout(state.foldHintTimer);
    store.feed.items = [];
    store.feed.nextCursor = null;
    scroll.innerHTML = '';
    prependVideoNudge();
    loadPage();
  }

  function prependVideoNudge() {
    let dismissed = false;
    try {
      dismissed = sessionStorage.getItem('parahub.feedVideoNudgeDismissed') === '1';
    } catch {
      /* private mode */
    }
    const needsVideo = Boolean(
      store.me &&
        store.stats &&
        Number(store.stats.videos || 0) === 0 &&
        !dismissed,
    );
    if (!needsVideo) return;
    const nudge = el(`
      <aside class="feed-nudge" data-feed-nudge>
        <span class="feed-nudge__icon">${icon('camera')}</span>
        <span class="feed-nudge__copy">
          <b>Запишите видео-визитку</b>
          <small>До 10 секунд. Смотрите в камеру и расскажите о себе в одном предложении.</small>
        </span>
        <a class="feed-nudge__go" href="#/me">Записать</a>
        <button class="feed-nudge__close" type="button" aria-label="Скрыть">×</button>
      </aside>
    `);
    nudge.querySelector('a').addEventListener('click', () => metrikaGoal('feed_video_nudge_click'));
    nudge.querySelector('button').addEventListener('click', () => {
      try {
        sessionStorage.setItem('parahub.feedVideoNudgeDismissed', '1');
      } catch {
        /* private mode */
      }
      nudge.remove();
    });
    scroll.prepend(nudge);
  }

  function showRailHints(card, ms = 3000) {
    if (!card) return;
    card.classList.remove('is-hints-hidden');
    clearTimeout(state.hintTimer);
    const startCountdown = () => {
      if (!card.isConnected) return;
      if (
        !document.documentElement.dataset.parahubBoot ||
        document.querySelector('.splash, .intro, #sheet-root.is-open')
      ) {
        state.hintTimer = setTimeout(startCountdown, 180);
        return;
      }
      state.hintTimer = setTimeout(() => {
        if (state.active === card) card.classList.add('is-hints-hidden');
      }, ms);
    };
    startCountdown();
  }

  function syncDock(card) {
    const info = card.querySelector('.card__info');
    if (!info) return;
    // Anchor the action rail above the panel's current height. With five
    // actions the old expanded-height anchor could push the sound button into
    // the topbar on short phones; keeping the anchor stale after collapse also
    // wasted all the space freed by folding the profile card.
    card.style.setProperty('--dock-h', `${info.offsetHeight}px`);
  }

  function setInfoCollapsed(card, collapsed) {
    const fold = card.querySelector('[data-action="toggle-info"]');
    const word = fold?.querySelector('.card__fold-word');
    card.classList.toggle('is-collapsed', collapsed);
    fold?.setAttribute('aria-expanded', String(!collapsed));
    fold?.setAttribute('aria-label', collapsed ? 'Открыть описание' : 'Свернуть описание');
    if (word) word.textContent = collapsed ? 'Открыть' : 'Свернуть';
    clearTimeout(state.foldHintTimer);
    card.classList.remove('is-fold-hint-hidden');
    if (collapsed) {
      state.foldHintTimer = setTimeout(() => {
        if (state.active === card && card.classList.contains('is-collapsed')) {
          card.classList.add('is-fold-hint-hidden');
        }
      }, 3000);
    }
    syncDock(card);
  }

  function toggleInfo(card) {
    // A manual choice wins: no delayed collapse after the person has interacted.
    clearTimeout(state.autoCollapseTimer);
    state.autoCollapseTimer = 0;
    setInfoCollapsed(card, !card.classList.contains('is-collapsed'));
  }

  function scheduleAutoCollapse(card) {
    clearTimeout(state.autoCollapseTimer);
    const startCountdown = () => {
      if (state.active !== card || !card.isConnected) return;
      if (
        !document.documentElement.dataset.parahubBoot ||
        document.querySelector('.splash, .intro, #sheet-root.is-open')
      ) {
        state.autoCollapseTimer = setTimeout(startCountdown, 180);
        return;
      }
      state.autoCollapseTimer = setTimeout(() => {
        if (state.active !== card) return;
        // The rail labels, the expanded profile panel and the fold hint all
        // leave together after the same 3-second pause.
        card.classList.add('is-hints-hidden');
        setInfoCollapsed(card, true);
        clearTimeout(state.foldHintTimer);
        state.foldHintTimer = 0;
        card.classList.add('is-fold-hint-hidden');
      }, 3000);
    };
    startCountdown();
  }

  function paintSoundButtons() {
    const audible = soundOn && !state.soundBlocked;
    const label = audible ? 'Выключить звук' : 'Включить звук';
    scroll.querySelectorAll('[data-action="sound"]').forEach((button) => {
      button.setAttribute('aria-label', label);
      button.setAttribute('aria-pressed', String(audible));
      const iconHost = button.querySelector('[data-role="sound-icon"]');
      if (iconHost) iconHost.innerHTML = icon(audible ? 'volume' : 'mute');
      const labelHost = button.querySelector('[data-role="sound-label"]');
      if (labelHost) labelHost.textContent = label;
    });
  }

  function handlePlayFailure(video, error) {
    if (error?.name !== 'NotAllowedError' || !soundOn || state.active?.querySelector('video') !== video) return;
    // Unmuted autoplay was blocked. Let the video keep playing muted, and
    // enable sound automatically on the first real touch/click/key press.
    state.soundBlocked = true;
    video.muted = true;
    paintSoundButtons();
    video.play().catch(() => {});
  }

  function startVideo(video) {
    if (!video) return;
    video.muted = !soundOn;
    const attempt = video.play();
    if (attempt?.catch) attempt.catch((error) => handlePlayFailure(video, error));
  }

  function toggleSound() {
    const audible = soundOn && !state.soundBlocked;
    soundOn = !audible;
    state.soundBlocked = false;
    if (state.active) {
      const video = state.active.querySelector('video');
      if (video) {
        video.muted = !soundOn;
        if (soundOn) startVideo(video);
      }
    }
    paintSoundButtons();
  }

  function unlockSound(event) {
    if (!state.soundBlocked || !soundOn || !state.active) return;
    if (document.querySelector('.splash, .intro, #sheet-root.is-open')) return;
    if (event?.target?.closest?.('[data-action="sound"]')) return;
    const video = state.active.querySelector('video');
    if (!video) return;
    state.soundBlocked = false;
    state.ignoreTapUntil = Date.now() + 1200;
    video.muted = false;
    paintSoundButtons();
    const attempt = video.play();
    if (attempt?.catch) attempt.catch((error) => handlePlayFailure(video, error));
  }

  const soundUnlockEvents = ['pointerdown', 'touchstart', 'keydown', 'wheel'];
  for (const name of soundUnlockEvents) {
    document.addEventListener(name, unlockSound, { capture: true, passive: true });
  }

  function cardFor(item) {
    const user = item.user;
    const video = item.video;
    const premium = isPremium();
    const own = Boolean(item.isOwn);
    const canMessage = !own && premium && Boolean(store.me);
    const audible = soundOn && !state.soundBlocked;
    const shared = sharedInterests(store.me, user);
    const videoVerified = video?.moderationStatus === 'approved';
    const demo = Boolean(user.isDemo);
    const pht = user.cosmetics || {};
    const frame = ['frame_sunset', 'frame_neon', 'frame_duo'].includes(pht.frame) ? ` card--${pht.frame}` : '';
    const highlight = pht.highlight === 'highlight_gold' ? ' has-pht-highlight' : '';
    const phtBadge =
      pht.badge === 'badge_spark'
        ? ` <span class="pht-name-badge" title="Бейдж PHT «Искра»">${icon('sparkles')} Искра</span>`
        : pht.badge === 'badge_heart'
          ? ` <span class="pht-name-badge" title="Бейдж PHT «Сердце»">${icon('heart')} Сердце</span>`
          : '';
    const boostBadge = user.boostActive ? ` <span class="pht-boost-badge" title="Анкета поднята за PHT">${icon('sparkles')} В топе</span>` : '';
    const coverBadge = pht.cover ? ` <span class="pht-cover-badge" title="Коллекционная обложка PHT">${esc(PHT_COVERS[pht.cover] || 'Сезонный выпуск')}</span>` : '';
    const isShowcase = ['business', 'both'].includes(user.purpose);
    const showcaseCategory = isShowcase ? (store.showcaseCategories || []).find((cat) => cat.id === user.businessCategory)?.label || '' : '';
    const showcaseBadge = isShowcase ? ` <span class="card__business-chip">Витрина${showcaseCategory ? ` · ${esc(showcaseCategory)}` : ''}</span>` : '';
    const offerTitle = isShowcase && user.businessTitle ? user.businessTitle : user.job;

    const node = el(`
      <article class="card is-hints-hidden${own ? ' is-own' : ''}${frame}${highlight}" data-user="${esc(user.id)}">
        <div class="card__stage">
          ${video?.poster ? `<img class="card__poster" src="${esc(video.poster)}" alt="" />` : ''}
          <video
            class="card__video"
            playsinline
            muted
            loop
            preload="none"
            ${video?.poster ? `poster="${esc(video.poster)}"` : ''}
            data-src="${esc(video?.url || '')}"
          ></video>
          <div class="card__progress"><i></i></div>
          <div class="card__rail">
            <button class="rail-btn" type="button" data-action="sound" aria-label="${audible ? 'Выключить звук' : 'Включить звук'}" aria-pressed="${audible}">
              <span class="rail-btn__icon" data-role="sound-icon">${icon(audible ? 'volume' : 'mute')}</span>
              <span class="rail-btn__hint" data-role="sound-label">${audible ? 'Выключить звук' : 'Включить звук'}</span>
            </button>
            <button class="rail-btn" type="button" data-action="share" aria-label="Поделиться">
              <span class="rail-btn__icon">${icon('share')}</span>
              <span class="rail-btn__hint">Поделиться</span>
            </button>
            <button class="rail-btn ${own ? 'rail-btn--own' : canMessage ? '' : 'rail-btn--locked'}" type="button" data-action="message" aria-label="${own ? 'Это твоя анкета' : 'Написать'}"${own ? ' disabled' : ''}>
              <span class="rail-btn__icon">${icon('message')}${!own && !canMessage ? `<i class="rail-btn__lock">${icon('lock')}</i>` : ''}</span>
              <span class="rail-btn__hint">${own ? 'Это твоя анкета' : 'Написать'}</span>
            </button>
            <button class="rail-btn ${own ? 'rail-btn--own' : item.liked ? 'is-liked' : ''}" type="button" data-action="like" aria-label="${own ? 'Себя лайкнуть нельзя' : 'Лайкнуть'}"${own ? ' disabled' : ''}>
              <span class="rail-btn__icon">${icon('heart')}</span>
              <span class="rail-btn__hint">${own ? 'Себя лайкнуть нельзя' : 'Лайкнуть'}</span>
            </button>
            ${own ? '' : `<button class="rail-btn" type="button" data-action="skip" aria-label="Пропустить анкету">
              <span class="rail-btn__icon">${icon('close')}</span>
              <span class="rail-btn__hint">Пропустить</span>
            </button>`}
          </div>
        </div>
        <div class="card__info">
          ${own ? `<span class="card__own">${icon('user')}твоя анкета</span>` : ''}
          <div class="card__head">
            <h2 class="card__name">${esc(user.name)}, ${esc(user.age)}${demo ? ` <span class="demo-badge" title="Демонстрационная анкета: лицензированное стоковое видео, не реальный пользователь">Демо-анкета</span>` : videoVerified ? ` <span class="verified-video" title="Видео-визитка прошла проверку">${icon('check')} Видео проверено</span>` : ''}${boostBadge}${phtBadge}${coverBadge}${showcaseBadge}</h2>
            <button class="card__fold" type="button" data-action="toggle-info" aria-expanded="true" aria-label="Свернуть описание">
              <span class="card__fold-word">Свернуть</span>
              <span class="card__fold-icon" aria-hidden="true">${icon('back')}</span>
            </button>
          </div>
          <p class="card__sub">${icon('pin')}${esc(user.city || 'Город не указан')}${offerTitle ? ` · ${esc(offerTitle)}` : ''}${presenceHtml(user, 'card__presence') ? ` · ${presenceHtml(user, 'card__presence')}` : ''}</p>
          ${user.bio ? `<p class="card__bio">${esc(user.bio)}</p>` : ''}
          <div class="card__chips">
            ${shared.length ? `<span class="shared-chip" title="Общие интересы">${icon('sparkles')} Общие интересы: ${esc(shared.slice(0, 3).join(', '))}</span>` : ''}
            ${(user.interests || [])
              .slice(0, 3)
              .map((interest) => `<span class="chip">${esc(interest)}</span>`)
              .join('')}
          </div>
        </div>
      </article>
    `);

    const videoEl = node.querySelector('video');
    const progress = node.querySelector('.card__progress i');
    const likeBtn = node.querySelector('[data-action="like"]');

    videoEl.addEventListener('loadeddata', () => videoEl.classList.add('is-ready'));
    videoEl.addEventListener('timeupdate', () => {
      if (videoEl.duration) {
        progress.style.width = `${Math.min(100, (videoEl.currentTime / videoEl.duration) * 100)}%`;
      }
    });
    videoEl.addEventListener('ended', () => {
      progress.style.width = '0%';
    });

    likeBtn.addEventListener('click', () => toggleLike(item, node));
    node.querySelectorAll('[data-action="message"]').forEach((button) =>
      button.addEventListener('click', () => startChat(item)),
    );
    node.querySelector('[data-action="share"]').addEventListener('click', () => share(item));
    node.querySelector('[data-action="sound"]').addEventListener('click', toggleSound);
    node.querySelector('[data-action="toggle-info"]').addEventListener('click', () => toggleInfo(node));
    node.querySelector('[data-action="skip"]')?.addEventListener('click', () => skipCard(item, node));

    // tap = play/pause, double tap = like
    let lastTap = 0;
    let tapTimer = 0;
    node.addEventListener('click', (event) => {
      if (event.target.closest('button')) return;
      if (state.ignoreTapUntil > Date.now()) return;
      const now = Date.now();
      if (now - lastTap < 320) {
        clearTimeout(tapTimer);
        lastTap = 0;
        if (item.isOwn) return;
        burstHeart(node, event);
        toggleLike(item, node, { silent: true });
      } else {
        lastTap = now;
        tapTimer = setTimeout(() => {
          if (videoEl.paused) videoEl.play().catch(() => {});
          else videoEl.pause();
        }, 260);
      }
    });

    return node;
  }

  function burstHeart(card, event) {
    const rect = card.getBoundingClientRect();
    const heart = el(`<div class="heart-pop">${icon('heart')}</div>`);
    heart.style.left = `${event.clientX - rect.left - 48}px`;
    heart.style.top = `${event.clientY - rect.top - 48}px`;
    card.append(heart);
    setTimeout(() => heart.remove(), 900);
  }

  function paintLike(item, card) {
    const button = card.querySelector('[data-action="like"]');
    button.classList.toggle('is-liked', item.liked);
  }

  async function skipCard(item, card) {
    if (item.isOwn) return;
    if (!store.me) {
      openAuth({ hint: 'Чтобы скрывать неподходящие анкеты, нужен только бесплатный аккаунт.' });
      return;
    }
    const button = card.querySelector('[data-action="skip"]');
    if (button) button.disabled = true;
    try {
      await api.post(`/api/skips/${item.user.id}`);
    } catch (error) {
      if (button) button.disabled = false;
      if (error.isAuth) openAuth({ hint: 'Сессия истекла — войдите заново.' });
      else toast(error.message || 'Не удалось пропустить анкету', 'error');
      return;
    }
    const wasActive = state.active === card;
    const nextCard = card.nextElementSibling?.classList.contains('card')
      ? card.nextElementSibling
      : card.previousElementSibling?.classList.contains('card')
        ? card.previousElementSibling
        : null;
    if (wasActive) state.active = null;
    io.unobserve(card);
    card.querySelectorAll('video').forEach((video) => {
      video.pause();
      video.removeAttribute('src');
      video.load();
    });
    const index = store.feed.items.findIndex((entry) => entry.user.id === item.user.id);
    if (index >= 0) store.feed.items.splice(index, 1);
    card.remove();
    if (wasActive) {
      if (nextCard?.isConnected) activate(nextCard);
      else await loadPage();
      if (!state.active) {
        const first = scroll.querySelector('.card');
        if (first) activate(first);
      }
    }
  }

  async function toggleLike(item, card, { silent = false } = {}) {
    if (item.isOwn) return;
    if (!store.me) {
      // the card node dies on re-render, so the tap is just a signup entry point
      openAuth({
        hint: 'Лайки бесплатны — нужен только аккаунт. Никаких подписок.',
      });
      return;
    }
    const wasLiked = item.liked;
    item.liked = !wasLiked;
    item.user.liked = item.liked;
    item.user.likesCount += item.liked ? 1 : -1;
    paintLike(item, card);
    haptic(12);

    try {
      const result = await api.post(`/api/likes/${item.user.id}`);
      item.liked = result.liked;
      item.user.likesCount = result.likesCount;
      item.user.likesYou = result.likesYou;
      paintLike(item, card);
      if (result.liked) {
        toast(result.likesYou ? 'Взаимная симпатия — можно написать' : 'Лайк поставлен', 'ok', 5000, {
          label: 'Отменить',
          onClick: () => {
            if (item.liked) toggleLike(item, card);
          },
        });
      }
    } catch (error) {
      item.liked = wasLiked;
      item.user.likesCount += wasLiked ? 1 : -1;
      paintLike(item, card);
      if (error.isAuth) {
        openAuth({ hint: 'Сессия истекла — войдите заново.', onSuccess: () => toggleLike(item, card) });
      } else {
        toast(error.message || 'Не удалось поставить лайк', 'error');
      }
    }
  }

  async function startChat(item) {
    if (item.isOwn) return;
    if (!store.me) {
      openAuth({
        hint: 'Чтобы написать, войдите. Отправка сообщений — по подписке PARAHUB+.',
        onSuccess: () => startChat(item),
      });
      return;
    }
    if (!isPremium()) {
      openPaywall({ reason: 'messages', onSuccess: () => startChat(item) });
      return;
    }
    try {
      const { conversation } = await api.post('/api/conversations', { userId: item.user.id });
      navigate(`/chats/${conversation.id}`);
    } catch (error) {
      if (error.isSubscription) openPaywall({ reason: 'messages', onSuccess: () => startChat(item) });
      else toast(error.message || 'Не удалось открыть чат', 'error');
    }
  }

    function share(item) {
      openShareSheet(item.user);
    }

  function activate(card) {
    if (state.active === card) return;
    clearTimeout(state.autoCollapseTimer);
    clearTimeout(state.foldHintTimer);
    if (state.active) state.active.classList.add('is-hints-hidden');
    state.active = card;
    $$('.card', scroll).forEach((node) => node.classList.toggle('is-active', node === card));
    const video = card.querySelector('video');
    $$('.card video', scroll).forEach((node) => {
      if (node !== video) node.pause();
    });
    if (video && video.dataset.src) {
      if (!video.getAttribute('src')) {
        video.src = video.dataset.src;
        video.load();
      }
      startVideo(video);
    }
    setInfoCollapsed(card, false);
    syncDock(card);
    if (card === state.hintCard) showRailHints(card);
    else card.classList.add('is-hints-hidden');
    scheduleAutoCollapse(card);
    reportView(card);
  }

  function reportView(card) {
    const userId = card.dataset.user;
    const item = store.feed.items.find((entry) => entry.user.id === userId);
    if (!item || item.isOwn || !item.video) return;
    if (state.viewed.has(userId)) return;
    state.viewed.add(userId);
    setTimeout(() => {
      if (state.active !== card) return;
      api.post(`/api/videos/${item.video.id}/view`, { watchedMs: 2200 }).catch(() => {});
    }, 2200);
  }

  const io = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting && entry.intersectionRatio >= 0.65) activate(entry.target);
      }
    },
    { root: scroll, threshold: [0.65] },
  );

  const loader = new IntersectionObserver(
    (entries) => {
      if (entries.some((entry) => entry.isIntersecting)) loadPage();
    },
    { root: scroll, rootMargin: '600px 0px' },
  );

  function addCard(item) {
    const node = cardFor(item);
    if (!state.hintCard) state.hintCard = node;
    scroll.append(node);
    syncDock(node);
    infoResize?.observe(node.querySelector('.card__info'));
    io.observe(node);
    return node;
  }

  async function loadPage() {
    if (state.loading || state.done || state.failed) return;
    state.loading = true;
    const f = store.feed.filters;
    const params = new URLSearchParams({
      limit: '5',
      sort: f.sort,
      ageMin: String(f.ageMin),
      ageMax: String(f.ageMax),
    });
    if (f.city) params.set('city', f.city);
    if (f.gender) params.set('gender', f.gender);
    if (f.activeToday) params.set('activeToday', '1');
    if (f.mode && f.mode !== 'all') params.set('mode', f.mode);
    if (f.category) params.set('category', f.category);
    if (store.feed.nextCursor) params.set('cursor', store.feed.nextCursor);

    try {
      const data = await api.get(`/api/feed?${params}`);
      store.feed.nextCursor = data.nextCursor;
      store.feed.total = data.total;

      const fresh = data.items.filter(
        (item) => !store.feed.items.some((existing) => existing.user.id === item.user.id),
      );
      store.feed.items.push(...fresh);
      fresh.forEach(addCard);

      if (!data.nextCursor && !fresh.length) state.done = true;
      renderTail();
      if (fresh.length && !state.active) {
        const first = scroll.querySelector('.card');
        if (first) activate(first);
      }
    } catch (error) {
      state.failed = true;
      renderTail(true);
    } finally {
      state.loading = false;
    }
  }

  function renderTail(isError = false) {
    scroll.querySelector('.feed-end, .feed-loading')?.remove();
    if (isError) {
      const fallback = (() => {
        if (!store.fallbackUrl) return null;
        try {
          const url = new URL(store.fallbackUrl, location.origin);
          return url.origin !== location.origin ? url.href : null;
        } catch {
          return null;
        }
      })();
      const errorEnd = el(`
        <div class="feed-end feed-end--error">
          <span class="empty__icon">${icon('alert')}</span>
          <h3>Нет связи с сервером</h3>
          <p>Проверьте интернет или VPN. Если VPN блокирует основной адрес, попробуйте резервный.</p>
          <button class="btn" type="button" data-action="retry-feed">${icon('refresh')} Повторить</button>
          ${fallback ? `<a class="btn btn--ghost" data-action="use-fallback" href="${esc(fallback)}">${icon('logout')} Открыть резервный адрес</a>` : ''}
        </div>
      `);
      errorEnd.querySelector('[data-action="retry-feed"]').addEventListener('click', () => {
        if (state.loading) return;
        state.failed = false;
        errorEnd.remove();
        const loading = el('<div class="feed-loading feed-end"><p>Загружаем анкеты…</p></div>');
        scroll.append(loading);
        loadPage();
      });
      scroll.append(errorEnd);
      loader.disconnect();
      return;
    }
    if (state.done) {
      const hasItems = store.feed.items.length > 0;
      const end = el(`
        <div class="feed-end">
          <h3>${hasItems ? 'Подборка закончилась' : 'Здесь пока пусто'}</h3>
          <p>
            ${hasItems ? 'Вы посмотрели все анкеты по этим фильтрам.' : 'Попробуйте изменить фильтры — например, выбрать другой город.'}
          </p>
          <button class="btn" type="button" data-action="reload">${icon('refresh')} Обновить ленту</button>
          <button class="btn btn--ghost" type="button" data-action="filters">${icon('sliders')} Настроить фильтры</button>
        </div>
      `);
      end.querySelector('[data-action="reload"]').addEventListener('click', () => applyFilters({ ...store.feed.filters }));
      end.querySelector('[data-action="filters"]').addEventListener('click', () => openFilters(applyFilters));
      scroll.append(end);
      loader.disconnect();
      return;
    }
    const tail = el('<div class="feed-loading feed-end"><p>Загружаем анкеты…</p></div>');
    scroll.append(tail);
    loader.observe(tail);
  }

  prependVideoNudge();
  await loadPage();

  const scrollHint = root.querySelector('.scroll-hint');
  if (!scrollHint || !store.feed.items.length) {
    scrollHint?.remove();
  } else {
    const waitForFeedVisible = () => {
      if (!scrollHint.isConnected) return;
      const overlay = document.querySelector('.splash, .intro, #sheet-root.is-open');
      if (!document.documentElement.dataset.parahubBoot || overlay) {
        state.hintWaitTimer = setTimeout(waitForFeedVisible, 200);
        return;
      }
      scrollHint.classList.add('is-live');
      scroll.classList.add('is-opening');
      state.hintLifeTimer = setTimeout(() => {
        scrollHint.classList.add('is-hidden');
        setTimeout(() => scrollHint.remove(), 420);
      }, 3000);
    };
    waitForFeedVisible();
  }

  return () => {
    for (const name of soundUnlockEvents) {
      document.removeEventListener(name, unlockSound, { capture: true });
    }
    io.disconnect();
    loader.disconnect();
    infoResize?.disconnect();
    clearTimeout(state.hintTimer);
    clearTimeout(state.hintWaitTimer);
    clearTimeout(state.hintLifeTimer);
    clearTimeout(state.autoCollapseTimer);
    clearTimeout(state.foldHintTimer);
    $$('video', scroll).forEach((video) => video.pause());
  };
}

/* ---------------- filters ---------------- */

function openFilters(onApply) {
  const current = store.feed.filters;
  const draft = { ...current };
  const ages = [18, 21, 25, 30, 35, 40, 45];
  const cityOptions = [{ city: '', count: 0 }, ...store.cities.slice(0, 9)];

  const node = el(`
    <section class="sheet sheet--filters" data-autofocus="off">
      <div class="sheet__handle"></div>
      <header class="sheet__head">
        <h2 class="sheet__title">${icon('sliders')} Фильтры ленты</h2>
        <p class="sheet__sub">Смотреть и лайкать можно бесплатно — фильтры тоже свободны.</p>
      </header>
      <div class="sheet__body">
        <div class="field"><span>Город</span>
          <div class="chips-select" data-role="cities">
            ${cityOptions
              .map(
                (option) => `
              <button class="chip ${option.city === current.city ? 'is-selected' : ''}" type="button"
                      data-city="${esc(option.city)}">
                ${option.city ? esc(option.city) : 'Все города'}
              </button>`,
              )
              .join('')}
          </div>
        </div>
        <div class="field"><span>Кого показывать</span>
          <div class="segmented" data-role="gender">
            <button type="button" data-value="" class="${current.gender === '' ? 'is-active' : ''}">Все</button>
            <button type="button" data-value="female" class="${current.gender === 'female' ? 'is-active' : ''}">Девушки</button>
            <button type="button" data-value="male" class="${current.gender === 'male' ? 'is-active' : ''}">Парни</button>
          </div>
        </div>
        <div class="field"><span>Режим ленты</span>
          <div class="segmented" data-role="mode">
            <button type="button" data-value="all" class="${(current.mode || 'all') === 'all' ? 'is-active' : ''}">Все</button>
            <button type="button" data-value="dating" class="${current.mode === 'dating' ? 'is-active' : ''}">Знакомства</button>
            <button type="button" data-value="business" class="${current.mode === 'business' ? 'is-active' : ''}">Витрина</button>
          </div>
        </div>
        <label class="field" data-role="category-field"><span>Категория витрины</span>
          <select class="select" data-role="category">
            <option value="">Все категории</option>
            ${(store.showcaseCategories || []).map((cat) => `<option value="${esc(cat.id)}"${current.category === cat.id ? ' selected' : ''}>${esc(cat.label)}</option>`).join('')}
          </select>
        </label>
        <div class="field"><span>Возраст</span>
          <div class="form-row">
            <select class="select" data-role="ageMin">
              ${ages.map((age) => `<option value="${age}" ${current.ageMin === age ? 'selected' : ''}>от ${age}</option>`).join('')}
            </select>
            <select class="select" data-role="ageMax">
              ${ages.concat(60)
                .map((age) => `<option value="${age}" ${current.ageMax === age ? 'selected' : ''}>до ${age}</option>`)
                .join('')}
            </select>
          </div>
        </div>
        <div class="field"><span>Сортировка</span>
          <div class="segmented" data-role="sort">
            <button type="button" data-value="for-you" class="${current.sort === 'for-you' ? 'is-active' : ''}">Для вас</button>
            <button type="button" data-value="new" class="${current.sort === 'new' ? 'is-active' : ''}">Новые</button>
            <button type="button" data-value="popular" class="${current.sort === 'popular' ? 'is-active' : ''}">Популярные</button>
          </div>
        </div>
        <div class="field"><span>Кто в сети</span>
          <button class="chip ${current.activeToday ? 'is-selected' : ''}" type="button" data-action="active-today" aria-pressed="${Boolean(current.activeToday)}">
            ${icon('sparkles')} Активные сегодня
          </button>
        </div>
      </div>
      <div class="sheet__foot">
        <button class="btn" type="button" data-action="apply">Показать анкеты</button>
        <button class="btn btn--ghost" type="button" data-action="reset" style="margin-top:8px">Сбросить</button>
      </div>
    </section>
  `);

  openSheet(node);

  const cityHost = node.querySelector('[data-role="cities"]');
  cityHost.addEventListener('click', (event) => {
    const button = event.target.closest('[data-city]');
    if (!button) return;
    draft.city = button.dataset.city;
    [...cityHost.children].forEach((child) => child.classList.toggle('is-selected', child === button));
  });

  const bindSegmented = (role, key) => {
    const host = node.querySelector(`[data-role="${role}"]`);
    host.addEventListener('click', (event) => {
      const button = event.target.closest('[data-value]');
      if (!button) return;
      draft[key] = button.dataset.value;
      [...host.children].forEach((child) => child.classList.toggle('is-active', child === button));
    });
  };
  bindSegmented('gender', 'gender');
  bindSegmented('sort', 'sort');
  bindSegmented('mode', 'mode');
  node.querySelector('[data-role="category"]').addEventListener('change', (event) => {
    draft.category = event.currentTarget.value;
    if (draft.category && draft.mode !== 'business') {
      draft.mode = 'business';
      [...node.querySelectorAll('[data-role="mode"] [data-value]')].forEach((b) => b.classList.toggle('is-active', b.dataset.value === 'business'));
    }
  });

  const activeTodayBtn = node.querySelector('[data-action="active-today"]');
  activeTodayBtn.addEventListener('click', () => {
    draft.activeToday = !draft.activeToday;
    activeTodayBtn.classList.toggle('is-selected', draft.activeToday);
    activeTodayBtn.setAttribute('aria-pressed', String(draft.activeToday));
  });

  const ageMin = node.querySelector('[data-role="ageMin"]');
  const ageMax = node.querySelector('[data-role="ageMax"]');
  ageMin.addEventListener('change', () => {
    draft.ageMin = Number(ageMin.value);
    if (draft.ageMax < draft.ageMin) {
      draft.ageMax = draft.ageMin;
      ageMax.value = String(draft.ageMin);
    }
  });
  ageMax.addEventListener('change', () => {
    draft.ageMax = Number(ageMax.value);
    if (draft.ageMin > draft.ageMax) {
      draft.ageMin = draft.ageMax;
      ageMin.value = String(draft.ageMax);
    }
  });

  node.querySelector('[data-action="apply"]').addEventListener('click', () => {
    closeSheet();
    onApply(draft);
  });
  node.querySelector('[data-action="reset"]').addEventListener('click', () => {
    closeSheet();
    onApply({ city: '', gender: '', ageMin: 18, ageMax: 99, sort: 'for-you', activeToday: false, mode: 'all', category: '' });
  });
}
