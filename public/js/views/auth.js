import { ApiError, api } from '../api.js';
import { refreshMe, rerender, store } from '../store.js';
import { avatar, closeSheet, el, esc, icon, openSheet, toast } from '../ui.js';
import { legalCheckboxesHTML, readLegalConsents, allLegalConsentsGiven, openCurrentUserLegalGate } from './legal.js';

const DEMO_ACCOUNTS = [
  {
    email: 'demo@parahub.app',
    name: 'Алекс',
    hint: 'Лента и лайки бесплатно, сообщения закрыты',
    premium: false,
  },
  {
    email: 'plus@parahub.app',
    name: 'Даниэль',
    hint: 'PARAHUB+ — переписка открыта',
    premium: true,
  },
];

export function openAuth({ mode = 'login', onSuccess = null, hint = '' } = {}) {
  let currentMode = mode;
  const welcomeDays = store.rules?.welcomeDays || 7;

  const node = el(`
    <section class="sheet sheet--auth">
      <div class="sheet__handle"></div>
      <div class="sheet__head">
        <h2 class="sheet__title">${icon('sparkles')} PARAHUB</h2>
        <p class="sheet__sub">
          ${esc(hint || `Смотрите видео и лайкайте бесплатно. Новым аккаунтам — ${welcomeDays} дней PARAHUB+ в подарок.`)}
        </p>
      </div>
      <div class="sheet__body">
        <div class="legal-signup" data-role="legal">
          <div class="legal-signup__title">Согласия для регистрации и быстрого входа</div>
          ${legalCheckboxesHTML()}
          <div class="form-error" data-role="legal-error" hidden></div>
        </div>
        <div data-role="oauth" hidden></div>
        <div class="auth-switch">
          <button type="button" data-mode="login">Вход</button>
          <button type="button" data-mode="register">Регистрация</button>
        </div>
        <div data-role="form"></div>
        <div class="demo-logins">
          <div class="demo-logins__title">Быстрый вход в демо</div>
          ${DEMO_ACCOUNTS.map(
            (account) => `
            <button class="demo-login" type="button" data-demo="${esc(account.email)}">
              ${avatar({ name: account.name }, { size: 34 })}
              <span class="demo-login__text">
                <b>${esc(account.name)}${account.premium ? ' · PARAHUB+' : ''}</b>
                <span>${esc(account.hint)}</span>
              </span>
              ${icon('back')}
            </button>`,
          ).join('')}
        </div>
      </div>
    </section>
  `);

  openSheet(node);

  const formHost = node.querySelector('[data-role="form"]');
  const modeButtons = [...node.querySelectorAll('[data-mode]')];
  const legalErrorNode = node.querySelector('[data-role="legal-error"]');

  function showLegalError(message) {
    legalErrorNode.hidden = !message;
    legalErrorNode.textContent = message || '';
  }

  // Show only providers whose OAuth credentials are configured on the server.
  api
    .get('/api/auth/providers')
    .then(({ providers }) => {
      if (!Array.isArray(providers) || !providers.length) return;
      const host = node.querySelector('[data-role="oauth"]');
      if (!host) return;
      const ref = store.referralCode ? `?ref=${encodeURIComponent(store.referralCode)}` : '';
      const badges = { yandex: 'Я', vk: 'VK', sber: 'СБ' };
      host.hidden = false;
      host.innerHTML = `
        <div class="oauth-title">Быстрый вход</div>
        <div class="oauth-grid">
          ${providers
            .map(
              (provider) => `
              <a class="oauth-btn oauth-btn--${esc(provider.tone || provider.id)}" href="/api/auth/oauth/${encodeURIComponent(provider.id)}/start${ref}">
                <span class="oauth-btn__badge" aria-hidden="true">${esc(badges[provider.id] || provider.label.slice(0, 2))}</span>
                <span>${esc(provider.label)}</span>
                ${icon('back')}
              </a>`,
            )
            .join('')}
        </div>
        <div class="oauth-sep"><span>или по e-mail</span></div>
      `;
      host.querySelectorAll('.oauth-btn').forEach((link) => {
        link.addEventListener('click', (event) => {
          if (!allLegalConsentsGiven(readLegalConsents(node))) {
            event.preventDefault();
            showLegalError('Перед быстрым входом поставьте все три отметки — это отдельные согласия.');
            return;
          }
          showLegalError('');
          const target = new URL(link.getAttribute('href'), location.origin);
          target.searchParams.set('accept_legal', '1');
          link.href = target.pathname + target.search;
        });
      });
    })
    .catch(() => {
      /* social login is an optional enhancement; keep the e-mail form usable */
    });

  function setMode(nextMode) {
    currentMode = nextMode;
    modeButtons.forEach((button) => button.classList.toggle('is-active', button.dataset.mode === nextMode));
    formHost.innerHTML = nextMode === 'login' ? loginForm() : registerForm();
    bindForm();
  }

  function loginForm() {
    return `
      <form novalidate>
        <label class="field"><span>E-mail</span>
          <input class="input" name="email" type="email" autocomplete="username" placeholder="you@example.com" required />
        </label>
        <label class="field"><span>Пароль</span>
          <input class="input" name="password" type="password" autocomplete="current-password" placeholder="Минимум 8 символов" required />
        </label>
        <div class="form-error" data-role="error" hidden></div>
        <button class="btn" type="submit">Войти</button>
        <p class="form-note">Нет аккаунта? <button type="button" class="link" data-switch="register">Зарегистрируйтесь</button></p>
      </form>`;
  }

  function registerForm() {
    return `
      <form novalidate>
        ${
          store.referralCode
            ? `<p class="form-note form-note--invite" style="margin:0 0 10px">Вас пригласили по ссылке. Вам — ${welcomeDays} дней PARAHUB+ в подарок. Друг получит свои +7 дней, когда вы добавите видео и заполните «О себе».</p>`
            : ''
        }
        <div class="form-row">
          <label class="field"><span>Имя</span>
            <input class="input" name="name" autocomplete="given-name" placeholder="Как вас зовут" required />
          </label>
          <label class="field"><span>Возраст</span>
            <input class="input" name="age" type="number" min="18" max="99" inputmode="numeric" placeholder="18+" required />
          </label>
        </div>
        <label class="field"><span>Город</span>
          <input class="input" name="city" autocomplete="address-level2" placeholder="Москва" required />
        </label>
        <label class="field"><span>E-mail</span>
          <input class="input" name="email" type="email" autocomplete="username" placeholder="you@example.com" required />
        </label>
        <label class="field"><span>Пароль</span>
          <input class="input" name="password" type="password" autocomplete="new-password" placeholder="Минимум 8 символов" required />
        </label>
        <div class="field"><span>Кто вы</span>
          <div class="segmented" data-role="gender">
            <button type="button" data-value="female" class="is-active">Девушка</button>
            <button type="button" data-value="male">Парень</button>
            <button type="button" data-value="other">Другое</button>
          </div>
        </div>
        <div class="form-error" data-role="error" hidden></div>
        <button class="btn" type="submit">Создать аккаунт</button>
        <p class="form-note">Регистрируясь, вы подтверждаете, что вам 18+. Данные хранятся в России.</p>
      </form>`;
  }

  function bindForm() {
    const form = formHost.querySelector('form');
    const errorNode = formHost.querySelector('[data-role="error"]');
    const submit = form.querySelector('button[type="submit"]');
    const genderHost = formHost.querySelector('[data-role="gender"]');
    let gender = 'female';

    genderHost?.addEventListener('click', (event) => {
      const button = event.target.closest('[data-value]');
      if (!button) return;
      gender = button.dataset.value;
      [...genderHost.children].forEach((child) => child.classList.toggle('is-active', child === button));
    });

    formHost.querySelector('[data-switch]')?.addEventListener('click', (event) => {
      setMode(event.currentTarget.dataset.switch);
    });

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (submit.disabled) return;
      errorNode.hidden = true;
      legalErrorNode.hidden = true;
      const data = Object.fromEntries(new FormData(form).entries());
      const legalConsents = readLegalConsents(node);

      if (currentMode === 'register' && !allLegalConsentsGiven(legalConsents)) {
        showLegalError('Поставьте все три отметки: принятие оферты, согласие на обработку ПД и согласие на распространение ПД.');
        return;
      }

      submit.disabled = true;
      const label = submit.textContent;
      submit.textContent = 'Секунду…';

      try {
        if (currentMode === 'register') {
          const result = await api.post('/api/auth/register', {
            name: data.name,
            age: Number(data.age),
            city: data.city,
            email: data.email,
            password: data.password,
            gender,
            ref: store.referralCode || undefined,
            legal: legalConsents,
          });
          try {
            localStorage.removeItem('parahub.ref');
          } catch {
            /* ignore */
          }
          store.referralCode = '';
          if (result.referralApplied?.pending) {
            toast(
              `Вы пришли по приглашению ${result.referralApplied.referrer}. Добавьте видео и заполните «О себе» — друг получит +${result.referralApplied.days} дней PARAHUB+`,
              'ok',
              4600,
            );
          }
          toast(`Аккаунт создан — ${welcomeDays} дней PARAHUB+ уже ваши. Запишите видео-визитку`, 'ok', 3600);
        } else {
          await api.post('/api/auth/login', { email: data.email, password: data.password });
          toast('С возвращением', 'ok');
        }
        await refreshMe();
        closeSheet();
        rerender();
        onSuccess?.();
        if (store.legal?.needsAcceptance) {
          setTimeout(() => openCurrentUserLegalGate({ onAccepted: () => rerender() }), 260);
        }
      } catch (error) {
        errorNode.hidden = false;
        errorNode.textContent = error instanceof ApiError ? error.message : 'Не получилось. Попробуйте ещё раз';
        submit.disabled = false;
        submit.textContent = label;
      }
    });
  }

  node.querySelectorAll('[data-demo]').forEach((button) => {
    button.addEventListener('click', async () => {
      button.disabled = true;
      try {
        await api.post('/api/auth/login', { email: button.dataset.demo, password: 'parahub123' });
        await refreshMe();
        closeSheet();
        toast(`Вы вошли как ${button.querySelector('b').textContent}`, 'ok');
        rerender();
        onSuccess?.();
        if (store.legal?.needsAcceptance) {
          setTimeout(() => openCurrentUserLegalGate({ onAccepted: () => rerender() }), 260);
        }
      } catch (error) {
        toast(error.message || 'Демо-аккаунт недоступен — запустите seed', 'error', 3600);
        button.disabled = false;
      }
    });
  });

  setMode(currentMode);
  return node;
}

/**
 * Second step after a first-time sign-in through Yandex / VK / Sber / Telegram:
 * providers don't know the user's age and city, so ask for them before opening
 * the feed. The account, welcome gift and session already exist at this point.
 */
export function openOAuthComplete({ provider = '' } = {}) {
  const me = store.me;
  if (!me) return;
  const providerNames = {
    yandex: 'Яндекс ID',
    vk: 'VK ID',
    sber: 'Сбер ID',
    telegram: 'Telegram',
  };
  const providerLabel = providerNames[provider] || '';
  const welcomeDays = store.rules?.welcomeDays || 7;
  let gender = ['female', 'male', 'other'].includes(me.gender) ? me.gender : 'other';

  const node = el(`
    <section class="sheet sheet--auth sheet--oauth-complete">
      <div class="sheet__handle"></div>
      <div class="sheet__head">
        <h2 class="sheet__title">${icon('sparkles')} Почти готово</h2>
        <p class="sheet__sub">
          ${providerLabel ? `Вход через ${esc(providerLabel)} выполнен. ` : 'Аккаунт создан. '}
          Укажите имя, возраст и город — и можно смотреть видео. ${welcomeDays} дней PARAHUB+ уже ваши.
        </p>
      </div>
      <div class="sheet__body">
        <form novalidate>
          <div class="form-row">
            <label class="field"><span>Имя</span>
              <input class="input" name="name" autocomplete="given-name" value="${esc(me.name || '')}" placeholder="Как вас зовут" required />
            </label>
            <label class="field"><span>Возраст</span>
              <input class="input" name="age" type="number" min="18" max="99" inputmode="numeric" value="${me.age ?? ''}" placeholder="18+" required />
            </label>
          </div>
          <label class="field"><span>Город</span>
            <input class="input" name="city" autocomplete="address-level2" value="${esc(me.city || '')}" placeholder="Москва" required />
          </label>
          <div class="field"><span>Кто вы</span>
            <div class="segmented" data-role="gender">
              ${[
                ['female', 'Девушка'],
                ['male', 'Парень'],
                ['other', 'Другое'],
              ]
                .map(
                  ([value, label]) =>
                    `<button type="button" data-value="${value}" class="${gender === value ? 'is-active' : ''}">${label}</button>`,
                )
                .join('')}
            </div>
          </div>
          <div class="form-error" data-role="error" hidden></div>
          <button class="btn" type="submit">Готово, в анкету</button>
          <p class="form-note">Продолжая, вы подтверждаете, что вам 18+. Данные хранятся в России.</p>
        </form>
      </div>
    </section>
  `);

  openSheet(node);

  const form = node.querySelector('form');
  const genderHost = node.querySelector('[data-role="gender"]');
  const errorNode = node.querySelector('[data-role="error"]');
  const submit = form.querySelector('button[type="submit"]');

  genderHost.addEventListener('click', (event) => {
    const button = event.target.closest('[data-value]');
    if (!button) return;
    gender = button.dataset.value;
    [...genderHost.children].forEach((child) => child.classList.toggle('is-active', child === button));
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (submit.disabled) return;
    errorNode.hidden = true;
    const data = Object.fromEntries(new FormData(form).entries());
    submit.disabled = true;
    submit.textContent = 'Сохраняем…';
    try {
      await api.patch('/api/me', {
        name: data.name,
        age: Number(data.age),
        city: data.city,
        gender,
      });
      await refreshMe();
      closeSheet();
      rerender();
      toast(`Добро пожаловать в PARAHUB! ${welcomeDays} дней PARAHUB+ уже ваши.`, 'ok', 3600);
    } catch (error) {
      errorNode.hidden = false;
      errorNode.textContent = error instanceof ApiError ? error.message : 'Не получилось сохранить. Попробуйте ещё раз';
      submit.disabled = false;
      submit.textContent = 'Готово, в анкету';
    }
  });
}
