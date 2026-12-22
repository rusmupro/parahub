import { el, icon, isSheetOpen } from '../ui.js';
import { directSalesEnabled, store } from '../store.js';
import { navigate } from '../router.js';
import { openAuth } from './auth.js';

const SEEN_KEY = 'parahub.intro.session.v1';
const HIDE_KEY = 'parahub.intro.hidden.v1';

export function introIsHidden() {
  try {
    return localStorage.getItem(HIDE_KEY) === '1';
  } catch {
    return false;
  }
}

function setIntroHidden(hidden) {
  try {
    if (hidden) localStorage.setItem(HIDE_KEY, '1');
    else localStorage.removeItem(HIDE_KEY);
  } catch {
    /* storage can be unavailable in private mode */
  }
}

/** Shows the welcome tour once per browser session unless it was switched off. */
export function maybeShowIntro() {
  try {
    if (introIsHidden()) return;
    if (sessionStorage.getItem(SEEN_KEY) === '1') return;
  } catch {
    /* private mode — show the tour anyway */
  }
  const attempt = () => {
    const phone = document.getElementById('phone');
    if (!phone || phone.querySelector('.intro')) return;
    if (isSheetOpen()) {
      // Authentication can finish into an obligatory legal gate. Wait until
      // that sheet is closed, then continue with the first-load tour.
      setTimeout(attempt, 300);
      return;
    }
    showIntro();
  };
  attempt();
}

export function showIntro({ force = false } = {}) {
  const phone = document.getElementById('phone');
  if (!phone || phone.querySelector('.intro')) return;
  if (!force && isSheetOpen()) return;

  const plans = store.plans.length ? store.plans : [];
  const welcomeDays = store.rules?.welcomeDays || 7;
  const salesEnabled = directSalesEnabled();
  const priceLine = salesEnabled
    ? plans.length
      ? plans
          .map((plan) => `${plan.price.toLocaleString('ru-RU')} ₽ / ${plan.id === 'week' ? 'нед' : plan.id === 'year' ? 'год' : 'мес'}`)
          .join(' · ')
      : '299 ₽ / нед · 899 ₽ / мес · 4 990 ₽ / год'
    : 'Открыть PARAHUB+: промокод или приглашение друга';
  const accountLabel = store.me ? 'Моя анкета' : 'Войти или создать аккаунт';
  const accountIcon = store.me ? 'user' : 'logout';

  const node = el(`
    <div class="intro tour" role="dialog" aria-modal="true" aria-labelledby="tour-title-1">
      <header class="tour__top">
        <div class="tour__brand">
          <img src="/img/logo.svg" alt="PARAHUB" />
        </div>
        <span class="tour__counter" data-role="counter" aria-live="polite">1 / 4</span>
        <button class="tour__close" type="button" data-action="close" aria-label="Закрыть тур">${icon('close')}</button>
      </header>

      <main class="tour__viewport" data-role="viewport">
        <div class="tour__track">
          <section class="tour__slide is-active" data-slide="0" aria-labelledby="tour-title-1">
            <div class="tour__visual tour__visual--watch">
              <div class="tour__watch-card">
                <video class="tour__watch-video" poster="/media/posters/alisa.jpg" muted loop playsinline autoplay preload="metadata">
                  <source src="/media/videos/alisa.mp4" type="video/mp4" />
                </video>
                <span class="tour__watch-tag">${icon('play')} живое видео</span>
                <span class="tour__watch-time">10 сек</span>
                <div class="tour__watch-meta">
                  <b>Алиса, 24</b>
                  <span>Сочи · дизайнер</span>
                </div>
                <span class="tour__watch-heart" aria-hidden="true">${icon('heart')}</span>
              </div>
              <span class="tour__balloon">это она. прямо сейчас!</span>
            </div>
            <div class="tour__copy">
              <p class="tour__kicker">шаг 1 · смотри</p>
              <h2 id="tour-title-1">Живые видео. <em>Без анкет.</em></h2>
              <p class="tour__text">Лента коротких видео-визиток: человек, город, характер. Листай вверх — в кадре уже следующая анкета.</p>
            </div>
          </section>

          <section class="tour__slide" data-slide="1" hidden aria-labelledby="tour-title-2">
            <div class="tour__visual tour__visual--swipe">
              <div class="tour__deck">
                <div class="tour__deck-card tour__deck-card--back">
                  <img src="/media/posters/mark.jpg" alt="" />
                  <span>Марк, 27</span>
                </div>
                <div class="tour__deck-card tour__deck-card--front">
                  <img src="/media/posters/dasha.jpg" alt="" />
                  <span>Даша, 22</span>
                </div>
              </div>
              <svg class="tour__swipe-arrow" viewBox="0 0 34 64" aria-hidden="true">
                <path d="M17 59C4 45 29 29 17 7" />
                <path d="M3 22 17 4l14 20" />
              </svg>
              <span class="tour__swipe-word">листай вверх</span>
              <span class="tour__like-burst" aria-hidden="true">${icon('heart')}</span>
              <span class="tour__like-tag">лайк — бесплатно</span>
            </div>
            <div class="tour__copy">
              <p class="tour__kicker">шаг 2 · листай</p>
              <h2 id="tour-title-2">Листай вверх. <em>Лайкай бесплатно.</em></h2>
              <p class="tour__text">Свайп — и новый человек в кадре. Сердце — бесплатно и без лимитов.</p>
            </div>
          </section>

          <section class="tour__slide" data-slide="2" hidden aria-labelledby="tour-title-3">
            <div class="tour__visual tour__visual--chat">
              <div class="tour__chat">
                <div class="tour__chat-head">
                  <span class="tour__chat-ava">Н</span>
                  <span class="tour__chat-who"><b>Ника, 26</b><small>онлайн</small></span>
                </div>
                <p class="tour__msg">Привет! Как проходит вечер?</p>
                <p class="tour__msg tour__msg--mine">Стало лучше 😊</p>
                <div class="tour__typing" aria-hidden="true"><i></i><i></i><i></i></div>
              </div>
              <span class="tour__gift"><b>${welcomeDays} дней</b><span>PARAHUB+ бесплатно</span></span>
            </div>
            <div class="tour__copy">
              <p class="tour__kicker">шаг 3 · общайся</p>
              <h2 id="tour-title-3">Симпатия? <em>Напиши.</em></h2>
              <p class="tour__text">Переписка открывается в PARAHUB+. Новым аккаунтам — ${welcomeDays} дней бесплатно. ${salesEnabled ? 'Отмена — в один клик.' : 'Дальше — промокод или приглашение друга.'}</p>
              <p class="tour__fine">${priceLine}</p>
            </div>
          </section>

          <section class="tour__slide" data-slide="3" hidden aria-labelledby="tour-title-4">
            <div class="tour__visual tour__visual--record">
              <div class="tour__rec-card">
                <img src="/media/posters/timur.jpg" alt="Тимур" />
                <span class="tour__rec-badge"><i></i> запись</span>
                <span class="tour__rec-time">0:07 / 0:10</span>
                <span class="tour__rec-ring" aria-hidden="true">${icon('camera')}</span>
              </div>
              <span class="tour__invite"><b>+7 дней</b><span>за друга</span></span>
            </div>
            <div class="tour__copy">
              <p class="tour__kicker">шаг 4 · будь в кадре</p>
              <h2 id="tour-title-4">Твой характер <em>видно сразу.</em></h2>
              <p class="tour__text">Видео-визитка — только с камеры, до 10 секунд. Позови друга — получи +7 дней PARAHUB+.</p>
              <p class="tour__legal">
                18+ · видео-знакомства ·
                <a href="/legal/offer" target="_blank" rel="noopener">Оферта</a> ·
                <a href="/legal/privacy" target="_blank" rel="noopener">Политика ПД</a> ·
                <a href="/legal/consent" target="_blank" rel="noopener">Согласие на ПД</a> ·
                <a href="/legal/distribution" target="_blank" rel="noopener">Согласие на распространение ПД</a>
              </p>
            </div>
          </section>
        </div>
      </main>

      <footer class="tour__foot">
        <div class="tour__pips" role="group" aria-label="Шаги приветственного тура">
          ${[0, 1, 2, 3]
            .map(
              (index) =>
                `<button class="tour__pip${index === 0 ? ' is-active' : ''}" type="button" data-step="${index}" aria-label="Шаг ${index + 1}"${index === 0 ? ' aria-current="step"' : ''}><span></span></button>`,
            )
            .join('')}
        </div>
        <div class="tour__controls">
          <button class="btn btn--ghost tour__back" type="button" data-action="tour-back" disabled>${icon('back')} Назад</button>
          <button class="btn tour__next" type="button" data-action="tour-next">Далее <span aria-hidden="true">→</span></button>
        </div>
        <label class="tour__never">
          <input type="checkbox" data-role="never"${introIsHidden() ? ' checked' : ''} />
          <span>Больше не показывать</span>
        </label>
        <div class="tour__meta">
          <button class="tour__account" type="button" data-action="account">${icon(accountIcon)} ${accountLabel}</button>
          <button class="tour__start" type="button" data-action="start">Сразу в ленту →</button>
        </div>
      </footer>
    </div>
  `);

  const slides = [...node.querySelectorAll('.tour__slide')];
  const pips = [...node.querySelectorAll('.tour__pip')];
  const counter = node.querySelector('[data-role="counter"]');
  const viewport = node.querySelector('[data-role="viewport"]');
  const backButton = node.querySelector('[data-action="tour-back"]');
  const nextButton = node.querySelector('[data-action="tour-next"]');
  const never = node.querySelector('[data-role="never"]');
  let step = 0;
  let closing = false;

  const close = (after) => {
    if (closing) return;
    closing = true;
    try {
      sessionStorage.setItem(SEEN_KEY, '1');
    } catch {
      /* ignore */
    }
    node.querySelectorAll('video').forEach((video) => video.pause());
    document.removeEventListener('keydown', onKeyDown);
    node.classList.add('is-closing');
    setTimeout(() => {
      node.remove();
      after?.();
    }, 240);
  };

  const setStep = (nextStep) => {
    step = Math.max(0, Math.min(slides.length - 1, nextStep));
    slides.forEach((slide, index) => {
      const active = index === step;
      slide.hidden = !active;
      slide.classList.toggle('is-active', active);
    });
    pips.forEach((pip, index) => {
      const active = index === step;
      pip.classList.toggle('is-active', active);
      if (active) pip.setAttribute('aria-current', 'step');
      else pip.removeAttribute('aria-current');
    });
    counter.textContent = `${step + 1} / ${slides.length}`;
    const heading = slides[step]?.querySelector('h2');
    if (heading?.id) node.setAttribute('aria-labelledby', heading.id);
    backButton.disabled = step === 0;
    nextButton.innerHTML = step === slides.length - 1
      ? 'Смотреть ленту <span aria-hidden="true">→</span>'
      : 'Далее <span aria-hidden="true">→</span>';
    viewport.scrollTop = 0;
    slides.forEach((slide) => {
      slide.querySelectorAll('video').forEach((video) => {
        if (slide.hidden) video.pause();
        else video.play().catch(() => {});
      });
    });
  };

  function onKeyDown(event) {
    if (event.key === 'Escape') {
      close();
      return;
    }
    if (event.target.closest?.('input, textarea, select, [contenteditable="true"]')) return;
    if (event.key === 'ArrowRight') setStep(step + 1);
    if (event.key === 'ArrowLeft') setStep(step - 1);
  }

  node.querySelector('[data-action="close"]').addEventListener('click', () => close());
  node.querySelector('[data-action="start"]').addEventListener('click', () => close());
  node.querySelector('[data-action="account"]').addEventListener('click', () => {
    close(() => {
      if (store.me) navigate('/me');
      else openAuth({ hint: 'Смотрите ленту бесплатно. Сообщения — по подписке PARAHUB+.' });
    });
  });
  backButton.addEventListener('click', () => setStep(step - 1));
  nextButton.addEventListener('click', () => {
    if (step === slides.length - 1) close();
    else setStep(step + 1);
  });
  pips.forEach((pip) => pip.addEventListener('click', () => setStep(Number(pip.dataset.step))));
  never.addEventListener('change', () => setIntroHidden(never.checked));
  document.addEventListener('keydown', onKeyDown);

  let swipeStart = null;
  viewport.addEventListener('pointerdown', (event) => {
    swipeStart = { x: event.clientX, y: event.clientY };
  });
  viewport.addEventListener('pointerup', (event) => {
    if (!swipeStart) return;
    const dx = event.clientX - swipeStart.x;
    const dy = event.clientY - swipeStart.y;
    swipeStart = null;
    if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.4) {
      setStep(step + (dx < 0 ? 1 : -1));
    }
  });
  viewport.addEventListener('pointercancel', () => {
    swipeStart = null;
  });

  phone.append(node);
  setStep(0);
}
