import { api } from '../api.js';
import { isPremium, store } from '../store.js';
import { navigate } from '../router.js';
import {
  $$,
  avatar,
  closeSheet,
  el,
  esc,
  fmtCount,
  haptic,
  icon,
  openSheet,
  toast,
} from '../ui.js';
import { openAuth } from './auth.js';
import { openPaywall } from './paywall.js';
import { openShareSheet } from '../share.js';

/** Sound preference survives card switches, but autoplay always starts muted. */
let soundOn = false;

export async function renderFeed(root) {
  root.innerHTML = `
    <section class="screen screen--feed">
      <header class="topbar">
        <div class="brand"><img class="brand__logo" src="/img/logo.svg" alt="PARAHUB" /></div>
        <div class="topbar__spacer"></div>
        <button class="icon-btn" data-action="filters" aria-label="Фильтры">${icon('sliders')}</button>
        ${
          store.me
            ? `<button class="icon-btn" data-action="me" aria-label="Мой профиль" style="padding:0;border-radius:50%">${avatar(store.me, { size: 34 })}</button>`
            : `<button class="pill pill--grad" data-action="login">Войти</button>`
        }
      </header>
      <div class="feed-scroll" id="feed"></div>
    </section>
  `;

  const scroll = root.querySelector('#feed');
  const state = { loading: false, done: false, active: null, viewed: new Set(), observer: null };

  // every visit starts from a clean feed so the cursor never continues mid-list
  store.feed.items = [];
  store.feed.nextCursor = null;

  root.querySelector('[data-action="filters"]').addEventListener('click', () => openFilters(applyFilters));
  root.querySelector('[data-action="login"]')?.addEventListener('click', () => openAuth({}));
  root.querySelector('[data-action="me"]')?.addEventListener('click', () => navigate('/me'));

  function applyFilters(next) {
    store.feed.filters = next;
    state.done = false;
    state.active = null;
    store.feed.items = [];
    store.feed.nextCursor = null;
    scroll.innerHTML = '';
    loadPage();
  }

  function cardFor(item) {
    const user = item.user;
    const video = item.video;
    const premium = isPremium();
    const canMessage = premium && Boolean(store.me);

    const node = el(`
      <article class="card" data-user="${esc(user.id)}">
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
            <button class="rail-btn ${item.liked ? 'is-liked' : ''}" type="button" data-action="like" aria-label="Нравится">
              <span class="rail-btn__icon">${icon('heart')}</span>
              <span class="rail-btn__label" data-role="likes">${fmtCount(user.likesCount)}</span>
            </button>
            <button class="rail-btn" type="button" data-action="share" aria-label="Ссылка">
              <span class="rail-btn__icon">${icon('share')}</span>
              <span class="rail-btn__label">Ссылка</span>
            </button>
            <button class="rail-btn ${canMessage ? '' : 'rail-btn--locked'}" type="button" data-action="message" aria-label="Написать">
              <span class="rail-btn__icon">${icon('message')}${canMessage ? '' : `<i class="rail-btn__lock">${icon('lock')}</i>`}</span>
              <span class="rail-btn__label">Написать</span>
            </button>
          </div>
        </div>
        <div class="card__info">
          <h2 class="card__name">${esc(user.name)}, ${esc(user.age)}</h2>
          <p class="card__sub">${icon('pin')}${esc(user.city || 'Город не указан')}${user.job ? ` · ${esc(user.job)}` : ''}</p>
          ${user.bio ? `<p class="card__bio">${esc(user.bio)}</p>` : ''}
          <div class="card__chips">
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

    // tap = play/pause, double tap = like
    let lastTap = 0;
    let tapTimer = 0;
    node.addEventListener('click', (event) => {
      if (event.target.closest('button')) return;
      const now = Date.now();
      if (now - lastTap < 320) {
        clearTimeout(tapTimer);
        lastTap = 0;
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
    button.querySelector('[data-role="likes"]').textContent = fmtCount(item.user.likesCount);
  }

  async function toggleLike(item, card, { silent = false } = {}) {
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
      if (result.liked && result.likesYou) toast('Взаимная симпатия — можно написать', 'ok');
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
      video.muted = !soundOn;
      video.play().catch(() => {});
    }
    reportView(card);
  }

  function reportView(card) {
    const userId = card.dataset.user;
    if (state.viewed.has(userId)) return;
    state.viewed.add(userId);
    const item = store.feed.items.find((entry) => entry.user.id === userId);
    if (!item?.video) return;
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
    scroll.append(node);
    io.observe(node);
    return node;
  }

  async function loadPage() {
    if (state.loading || state.done) return;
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
      toast(error.message || 'Лента не загрузилась', 'error');
      renderTail(true);
    } finally {
      state.loading = false;
    }
  }

  function renderTail(isError = false) {
    scroll.querySelector('.feed-end, .feed-loading')?.remove();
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

  await loadPage();

  return () => {
    io.disconnect();
    loader.disconnect();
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
    onApply({ city: '', gender: '', ageMin: 18, ageMax: 99, sort: 'for-you' });
  });
}
