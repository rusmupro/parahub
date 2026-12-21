import { el, icon, isSheetOpen } from '../ui.js';
import { isPremium, store } from '../store.js';
import { navigate } from '../router.js';
import { openAuth } from './auth.js';
import { openPaywall } from './paywall.js';

const SEEN_KEY = 'parahub.intro.session.v1';

/** Shows the rules splash once per browser session (every new launch). */
export function maybeShowIntro() {
  try {
    if (sessionStorage.getItem(SEEN_KEY) === '1') return;
  } catch {
    /* private mode — show anyway */
  }
  showIntro();
}

export function showIntro({ force = false } = {}) {
  const phone = document.getElementById('phone');
  if (!phone || phone.querySelector('.intro')) return;
  if (!force && isSheetOpen()) return;

  const plans = store.plans.length ? store.plans : [];
  const welcomeDays = store.rules?.welcomeDays || 7;
  const priceLine = plans.length
    ? plans.map((plan) => `${plan.price.toLocaleString('ru-RU')} ₽ / ${plan.id === 'week' ? 'нед' : plan.id === 'year' ? 'год' : 'мес'}`).join(' · ')
    : '299 ₽ / нед · 899 ₽ / мес · 4 990 ₽ / год';

  const node = el(`
    <div class="intro" role="dialog" aria-modal="true" aria-label="Правила PARAHUB">
      <div class="intro__glow" aria-hidden="true"></div>
      <button class="intro__close" type="button" data-action="close" aria-label="Закрыть">${icon('close')}</button>
      <div class="intro__content">
        <img class="intro__logo" src="/img/logo-ink.svg" alt="PARAHUB" />
        <p class="intro__tagline">Видео-знакомства без бесконечных анкет</p>

        <ul class="intro__rules">
          <li>
            <span class="intro__icon">${icon('play')}</span>
            <span class="intro__text"><b>Смотреть — бесплатно</b><span>Вся лента видео, без регистрации и лимитов</span></span>
          </li>
          <li>
            <span class="intro__icon intro__icon--red">${icon('heart')}</span>
            <span class="intro__text"><b>Лайкать — бесплатно</b><span>Сколько угодно, подписка для этого не нужна</span></span>
          </li>
          <li>
            <span class="intro__icon">${icon('lock')}</span>
            <span class="intro__text"><b>Писать — по подписке</b><span>${priceLine}. Новым аккаунтам — ${welcomeDays} дней PARAHUB+ бесплатно</span></span>
          </li>
          <li>
            <span class="intro__icon">${icon('sparkles')}</span>
            <span class="intro__text"><b>Ещё неделя за друга</b><span>Друг зарегистрируется по ссылке, добавит видео и заполнит «О себе» — вы получите +7 дней</span></span>
          </li>
        </ul>

        <div class="intro__actions">
          <button class="btn" type="button" data-action="start">${icon('play')} Смотреть ленту</button>
          <button class="btn btn--ghost" type="button" data-action="account">
            ${store.me ? icon('user') : icon('logout')} ${isPremium() ? 'Моя анкета' : store.me ? 'Моя анкета' : 'Войти или создать аккаунт'}
          </button>
        </div>
        <p class="intro__note">18+ · видео-знакомства · демо-прототип</p>
        <p class="intro__legal">
          <a href="/legal/offer" target="_blank" rel="noopener">Публичная оферта</a>
          · <a href="/legal/privacy" target="_blank" rel="noopener">Политика ПД</a>
          · <a href="/legal/consent" target="_blank" rel="noopener">Согласие на обработку ПД</a>
          · <a href="/legal/distribution" target="_blank" rel="noopener">Согласие на распространение ПД</a>
        </p>
      </div>
    </div>
  `);

  const close = (after) => {
    try {
      sessionStorage.setItem(SEEN_KEY, '1');
    } catch {
      /* ignore */
    }
    node.classList.add('is-closing');
    setTimeout(() => {
      node.remove();
      after?.();
    }, 240);
  };

  node.querySelector('[data-action="close"]').addEventListener('click', () => close());
  node.querySelector('[data-action="start"]').addEventListener('click', () => close());
  node.querySelector('[data-action="account"]').addEventListener('click', () => {
    close(() => {
      if (store.me) navigate('/me');
      else openAuth({ hint: 'Смотрите ленту бесплатно. Сообщения — по подписке PARAHUB+.' });
    });
  });

  phone.append(node);
}
