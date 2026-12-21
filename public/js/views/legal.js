import { ApiError, api } from '../api.js';
import { refreshMe, rerender, store } from '../store.js';
import { closeSheet, el, esc, icon, openSheet } from '../ui.js';

const FALLBACK_URLS = {
  offer: '/legal/offer',
  privacy: '/legal/privacy',
  pd: '/legal/consent',
  distribution: '/legal/distribution',
};

function docUrl(id) {
  return store.legal?.documents?.find?.((document) => document.id === id)?.url || FALLBACK_URLS[id];
}

/**
 * Three independent, unchecked-by-default actions. They are deliberately not
 * wrapped in the registration submit: accepting the offer is not personal-data
 * consent, and publication of a profile needs a separate distribution consent.
 */
export function legalCheckboxesHTML() {
  return `
    <div class="legal-checks" data-role="legal-checks">
      <label class="legal-check">
        <input type="checkbox" data-legal-consent="offer" autocomplete="off" />
        <span>Принимаю <a href="${esc(docUrl('offer'))}" target="_blank" rel="noopener">Пользовательское соглашение (публичную оферту)</a> и <a href="${esc(docUrl('privacy'))}" target="_blank" rel="noopener">Политику обработки персональных данных</a>.</span>
      </label>
      <label class="legal-check">
        <input type="checkbox" data-legal-consent="pd" autocomplete="off" />
        <span>Даю отдельное <a href="${esc(docUrl('pd'))}" target="_blank" rel="noopener">согласие на обработку персональных данных</a>.</span>
      </label>
      <label class="legal-check">
        <input type="checkbox" data-legal-consent="distribution" autocomplete="off" />
        <span>Даю отдельное <a href="${esc(docUrl('distribution'))}" target="_blank" rel="noopener">согласие на распространение персональных данных</a> в публичной анкете.</span>
      </label>
    </div>
  `;
}

export function readLegalConsents(root) {
  const checked = (id) => root.querySelector(`input[data-legal-consent="${id}"]`)?.checked === true;
  return {
    version: store.legal?.version || '',
    offer: checked('offer'),
    pd: checked('pd'),
    distribution: checked('distribution'),
  };
}

export function allLegalConsentsGiven(consents) {
  return Boolean(consents && consents.offer && consents.pd && consents.distribution);
}

/** Blocking consent sheet for an existing account or the first Telegram launch. */
export function openLegalGate({
  title = 'Подтвердите согласия',
  intro = 'Чтобы продолжить пользоваться PARAHUB, прочитайте документы и отметьте каждый пункт отдельно.',
  submitLabel = 'Принять и продолжить',
  onSubmit,
  onAccepted = null,
} = {}) {
  const node = el(`
    <section class="sheet sheet--legal-gate" data-autofocus="off">
      <div class="sheet__handle"></div>
      <div class="sheet__head">
        <h2 class="sheet__title">${icon('info')} ${esc(title)}</h2>
        <p class="sheet__sub">${esc(intro)}</p>
      </div>
      <div class="sheet__body">
        ${legalCheckboxesHTML()}
        <div class="form-error" data-role="error" hidden></div>
        <button class="btn" type="button" data-action="legal-submit">${esc(submitLabel)}</button>
        <p class="form-note">
          Три отметки — это три разных действия: принятие условий сервиса, согласие на обработку
          данных и согласие на публикацию анкеты. Отозвать согласия можно по контактам Оператора
          из <a href="${esc(docUrl('privacy'))}" target="_blank" rel="noopener">Политики</a>.
        </p>
      </div>
    </section>
  `);

  openSheet(node, { dismissible: false });

  const button = node.querySelector('[data-action="legal-submit"]');
  const errorNode = node.querySelector('[data-role="error"]');

  button.addEventListener('click', async () => {
    if (button.disabled) return;
    errorNode.hidden = true;
    const consents = readLegalConsents(node);
    if (!allLegalConsentsGiven(consents)) {
      errorNode.hidden = false;
      errorNode.textContent = 'Поставьте все три отметки — без каждого отдельного согласия продолжить нельзя.';
      node.querySelector('input[data-legal-consent]:not(:checked)')?.focus();
      return;
    }

    button.disabled = true;
    const label = button.textContent;
    button.textContent = 'Секунду…';
    try {
      const result = await onSubmit(consents);
      closeSheet();
      if (onAccepted) setTimeout(() => onAccepted(result), 260);
    } catch (error) {
      errorNode.hidden = false;
      errorNode.textContent =
        error instanceof ApiError ? error.message : 'Не получилось сохранить согласие. Попробуйте ещё раз.';
      button.disabled = false;
      button.textContent = label;
      if (error?.code === 'legal_outdated') {
        try {
          const me = await api.get('/api/auth/me');
          if (me.legal) store.legal = me.legal;
        } catch {
          /* keep the current error visible */
        }
      }
    }
  });
}

/** The same gate for an already authenticated user whose consent is missing or outdated. */
export function openCurrentUserLegalGate({ onAccepted = null } = {}) {
  return openLegalGate({
    title: 'Обновлённые документы',
    intro: 'Мы обновили юридические документы. Прочитайте их и подтвердите согласия, чтобы продолжить.',
    onSubmit: async (legal) => {
      await api.post('/api/legal/accept', { legal });
      await refreshMe();
    },
    onAccepted: () => {
      rerender();
      onAccepted?.();
    },
  });
}
