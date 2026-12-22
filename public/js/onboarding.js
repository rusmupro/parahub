import { navigate } from './router.js';
import { store } from './store.js';
import { closeSheet, el, esc, icon, openSheet } from './ui.js';

function hiddenKey() {
  return `parahub.onboarding.hidden.${store.me?.id || ''}`;
}

function isHidden() {
  try {
    return localStorage.getItem(hiddenKey()) === '1';
  } catch {
    return false;
  }
}

export function hideOnboarding() {
  try {
    localStorage.setItem(hiddenKey(), '1');
  } catch {
    /* private mode */
  }
}

export function onboardingState() {
  const profile = store.profile || {};
  const stats = store.stats || {};
  const steps = [
    {
      key: 'bio',
      done: Boolean(profile.bio),
      title: 'Заполните анкету',
      text: 'Добавьте «О себе» и интересы — это поможет найти общие темы.',
      action: 'bio',
      label: 'Заполнить',
    },
    {
      key: 'video',
      done: Boolean(profile.video),
      title: 'Запишите видео-визитку',
      text: '10 секунд живого видео с камеры — главное в вашей анкете.',
      action: 'video',
      label: 'Записать',
    },
    {
      key: 'like',
      done: Number(stats.likesGiven) > 0 || Number(stats.likesReceived) > 0,
      title: 'Получите первые лайки',
      text: 'Лайкайте понравившиеся анкеты — взаимная симпатия откроет чат.',
      action: 'feed',
      label: 'Смотреть ленту',
    },
  ];
  const done = steps.filter((step) => step.done).length;
  return { steps, done, total: steps.length, complete: done === steps.length };
}

function stepsMarkup(steps) {
  return steps
    .map(
      (step, index) => `
        <li class="onboarding-step${step.done ? ' is-done' : ''}">
          <span class="onboarding-step__num" aria-hidden="true">${step.done ? icon('check') : index + 1}</span>
          <div class="onboarding-step__body">
            <b>${esc(step.title)}</b>
            <span>${esc(step.text)}</span>
            ${step.done ? '' : `<button class="onboarding-step__action" type="button" data-onboarding-action="${esc(step.action)}">${esc(step.label)} →</button>`}
          </div>
        </li>`,
    )
    .join('');
}

export function onboardingCard() {
  if (!store.me || isHidden()) return '';
  const state = onboardingState();
  if (state.complete) return '';
  const percent = Math.round((state.done / state.total) * 100);
  return `
    <section class="onboarding-card" data-role="onboarding-card" aria-label="Старт в PARAHUB">
      <div class="onboarding-card__top">
        <span class="onboarding-card__eyebrow">${icon('sparkles')} старт в PARAHUB</span>
        <button class="onboarding-card__hide" type="button" data-action="onboarding-hide" aria-label="Скрыть подсказки">×</button>
      </div>
      <h2>Три шага — и вы в деле</h2>
      <p class="onboarding-card__lead">Пройдено ${state.done} из ${state.total} шагов. Можно идти в любом порядке.</p>
      <div class="onboarding-progress" aria-hidden="true"><i style="width:${percent}%"></i></div>
      <ol class="onboarding-steps">${stepsMarkup(state.steps)}</ol>
    </section>`;
}

function waitThen(selector, callback, attempts = 30) {
  const element = document.querySelector(selector);
  if (element) {
    callback(element);
    return;
  }
  if (attempts <= 0) return;
  setTimeout(() => waitThen(selector, callback, attempts - 1), 120);
}

export function runOnboardingAction(action) {
  if (action === 'bio') {
    navigate('/me');
    waitThen('textarea[name="bio"]', (field) => {
      field.scrollIntoView({ behavior: 'smooth', block: 'center' });
      field.focus({ preventScroll: true });
    }, 40);
  } else if (action === 'video') {
    navigate('/me');
    waitThen('[data-action="record"]', (button) => button.click(), 50);
  } else if (action === 'feed') {
    navigate('/feed');
  }
}

export function mountOnboarding(root) {
  const hide = root.querySelector('[data-action="onboarding-hide"]');
  hide?.addEventListener('click', () => {
    hideOnboarding();
    root.querySelector('[data-role="onboarding-card"]')?.remove();
  });
  root.querySelectorAll('[data-onboarding-action]').forEach((button) =>
    button.addEventListener('click', () => runOnboardingAction(button.dataset.onboardingAction)),
  );
}

/** Post-registration sheet: three concrete next steps. */
export function openOnboarding({ justRegistered = false } = {}) {
  if (!store.me) return;
  const state = onboardingState();
  if (state.complete) return;
  const node = el(`
    <section class="sheet sheet--onboarding">
      <div class="sheet__handle"></div>
      <header class="sheet__head">
        <h2 class="sheet__title">${icon('sparkles')} ${justRegistered ? 'Добро пожаловать в PARAHUB!' : 'Старт в PARAHUB'}</h2>
        <p class="sheet__sub">${justRegistered ? 'Аккаунт создан. Осталось несколько простых шагов, чтобы получить первые знакомства.' : 'Три шага, чтобы ваша анкета начала работать.'}</p>
      </header>
      <div class="sheet__body">
        <div class="onboarding-sheet__progress"><b>${state.done}</b> из ${state.total} шагов</div>
        <ol class="onboarding-steps onboarding-steps--sheet">${stepsMarkup(state.steps)}</ol>
        <button class="btn" type="button" data-onboarding-action="bio">Заполнить анкету</button>
        <button class="btn btn--ghost" type="button" data-action="onboarding-later" style="margin-top:8px">Позже, посмотрю ленту</button>
      </div>
    </section>`);
  node.querySelectorAll('[data-onboarding-action]').forEach((button) => {
    button.addEventListener('click', () => {
      const action = button.dataset.onboardingAction;
      closeSheet();
      runOnboardingAction(action);
    });
  });
  node.querySelector('[data-action="onboarding-later"]').addEventListener('click', () => {
    closeSheet();
    navigate('/feed');
  });
  openSheet(node);
}
