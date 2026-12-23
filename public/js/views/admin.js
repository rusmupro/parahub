import { api } from '../api.js';
import { esc, icon, toast } from '../ui.js';
import { store, refreshMe } from '../store.js';
import { navigate } from '../router.js';
import { mountAdminSmm, stopAdminSmm } from './adminSmm.js';

const STATUS_LABEL = { pending: 'На проверке', approved: 'Опубликована', rejected: 'Отклонена' };
const VIDEO_STATUS_LABEL = { pending: 'На проверке', approved: 'Опубликовано', rejected: 'Отклонено' };
const PROMO_STATUS_LABEL = { active: 'Свободен', used: 'Использован', revoked: 'Отозван' };

function when(ts) {
  try {
    return new Intl.DateTimeFormat('ru-RU', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'Europe/Moscow',
    }).format(new Date(ts));
  } catch {
    return '';
  }
}

function base64urlToBytes(value) {
  const padded = String(value || '')
    .replace(/-/g, '+')
    .replace(/_/g, '/')
    .padEnd(Math.ceil(String(value || '').length / 4) * 4, '=');
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function bytesToBase64url(value) {
  const bytes = value instanceof Uint8Array ? value : new Uint8Array(value);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function passkeySupported() {
  return Boolean(window.PublicKeyCredential && navigator.credentials?.get && navigator.credentials?.create);
}

function prepareCreationOptions(options) {
  return {
    ...options,
    challenge: base64urlToBytes(options.challenge),
    user: { ...options.user, id: base64urlToBytes(options.user.id) },
    excludeCredentials: (options.excludeCredentials || []).map((item) => ({
      ...item,
      id: base64urlToBytes(item.id),
    })),
  };
}

function prepareRequestOptions(options) {
  return {
    ...options,
    challenge: base64urlToBytes(options.challenge),
    allowCredentials: (options.allowCredentials || []).map((item) => ({
      ...item,
      id: base64urlToBytes(item.id),
    })),
  };
}

function passkeyCredentialJson(credential, kind) {
  const response = {
    clientDataJSON: bytesToBase64url(credential.response.clientDataJSON),
  };
  if (kind === 'create') {
    response.attestationObject = bytesToBase64url(credential.response.attestationObject);
    response.transports = credential.response.getTransports?.() || [];
  } else {
    response.authenticatorData = bytesToBase64url(credential.response.authenticatorData);
    response.signature = bytesToBase64url(credential.response.signature);
    if (credential.response.userHandle) {
      response.userHandle = bytesToBase64url(credential.response.userHandle);
    }
  }
  return {
    id: credential.id,
    rawId: bytesToBase64url(credential.rawId),
    type: credential.type,
    response,
  };
}

function passkeyErrorMessage(error) {
  if (error?.name === 'NotAllowedError') {
    return 'Passkey не подтверждён или отменён. Попробуйте ещё раз или войдите по паролю.';
  }
  if (error?.name === 'InvalidStateError') return 'Этот passkey уже добавлен на устройстве.';
  if (error?.name === 'SecurityError') return 'Откройте админку по адресу https://parahub.ru — passkey работает только на защищённом адресе.';
  if (error?.name === 'NotSupportedError') return 'На этом устройстве passkey недоступен.';
  return error?.message || 'Не удалось использовать passkey';
}

function passkeyDeviceName() {
  const ua = navigator.userAgent || '';
  if (/iPhone/i.test(ua)) return 'iPhone';
  if (/iPad/i.test(ua)) return 'iPad';
  if (/Android/i.test(ua)) return 'Android';
  if (/Macintosh/i.test(ua)) return 'Mac';
  if (/Windows/i.test(ua)) return 'Windows';
  return 'Это устройство';
}

function statCard(label, value, note = '', accent = '') {
  return `<div class="admin-stat ${accent}"><b>${esc(value)}</b><span>${esc(label)}</span>${note ? `<small>${esc(note)}</small>` : ''}</div>`;
}

const FUNNEL_STAGES = [
  ['visitors', 'Зашли на сайт'],
  ['registered', 'Зарегистрировались'],
  ['withVideo', 'Записали видео'],
  ['profileCompleted', 'Заполнили анкету'],
  ['liked', 'Поставили первый лайк'],
  ['gotLike', 'Получили лайк'],
  ['wrote', 'Написали сообщение'],
  ['paid', 'Оформили подписку'],
];

function sourceLabel(source) {
  const labels = {
    website: 'Сайт / прямой вход',
    telegram: 'Telegram',
    'oauth:yandex': 'Яндекс ID',
    'oauth:vk': 'VK ID',
    referral: 'По приглашению',
  };
  return labels[source] || source.replace(/^oauth:/, 'Вход: ');
}

function analyticsFunnelMarkup(funnel) {
  if (!funnel) return '';
  const max = Math.max(1, funnel.visitors || 0, funnel.registered || 0);
  let previous = null;
  return `<div class="admin-funnel">${FUNNEL_STAGES.map(([key, label]) => {
    const value = Number(funnel[key] || 0);
    const conversion = previous == null || !previous ? '' : `${Math.round((value / previous) * 100)}% от пред.`;
    const bar = Math.round((value / max) * 100);
    previous = value;
    return `<div class="admin-funnel__row">
      <div class="admin-funnel__line"><span>${esc(label)}</span><b>${value}</b></div>
      <div class="admin-funnel__track"><i style="width:${bar}%"></i></div>
      ${conversion ? `<small>${esc(conversion)}</small>` : ''}
    </div>`;
  }).join('')}</div>`;
}

function analyticsSection(analytics) {
  if (!analytics) return '';
  const funnels = analytics.funnels || {};
  const sources = analytics.sources || [];
  const maxSource = Math.max(1, ...sources.map((item) => Number(item.total) || 0));
  return `
    <section class="admin-section admin-analytics" data-role="admin-analytics">
      <div class="admin-section__head"><h2>${icon('sliders')} Воронка и источники</h2></div>
      <div class="admin-analytics__tabs" role="tablist" aria-label="Период аналитики">
        ${[[7, '7 дней'], [30, '30 дней'], ['all', 'Всё время']].map(([days, label], index) => `<button type="button" class="admin-analytics__tab${index === 1 ? ' is-active' : ''}" data-analytics-days="${days}" aria-pressed="${index === 1}">${label}</button>`).join('')}
      </div>
      <p class="admin-analytics__note">Пользователи без демо-анкет. Воронка считается по дате регистрации за период; действия — по факту наличия.</p>
      <div data-role="analytics-funnel">${analyticsFunnelMarkup(funnels[30] || funnels['30'])}</div>
      <div class="admin-sources">
        <h3>Откуда пришли зарегистрированные</h3>
        ${sources.length ? sources.map((item) => `<div class="admin-source"><span>${esc(sourceLabel(item.source))}</span><b>${item.total}</b><i style="width:${Math.round((item.total / maxSource) * 100)}%"></i></div>`).join('') : '<p class="admin-empty">Пока нет данных об источниках.</p>'}
      </div>
    </section>`;
}

function profileCard(profile) {
  const photo = profile.video?.poster
    ? `<img class="admin-profile__photo" src="${esc(profile.video.poster)}" alt="" loading="lazy" />`
    : `<span class="admin-profile__photo admin-profile__photo--empty">${icon('user')}</span>`;
  const pending = profile.moderationStatus === 'pending';
  return `
    <article class="admin-profile admin-profile--${esc(profile.moderationStatus)}">
      ${photo}
      <div class="admin-profile__body">
        <div class="admin-profile__top">
          <h3>${esc(profile.name)}${profile.age ? `, ${esc(profile.age)}` : ''}</h3>
          <span class="admin-status admin-status--${esc(profile.moderationStatus)}">${esc(STATUS_LABEL[profile.moderationStatus] || profile.moderationStatus)}</span>
        </div>
        <p class="admin-profile__meta">${esc(profile.city || 'Город не указан')}${profile.job ? ` · ${esc(profile.job)}` : ''}</p>
        ${profile.bio ? `<p class="admin-profile__bio">${esc(profile.bio)}</p>` : ''}
        <p class="admin-profile__meta">${esc(profile.email)} · ${esc(when(profile.createdAt))}${profile.video ? ` · видео ${Math.round((profile.video.durationMs || 0) / 1000)} с` : ' · без видео'}</p>
        <div class="admin-profile__actions">
          ${pending ? `<button class="admin-btn admin-btn--ok" type="button" data-action="moderation" data-id="${esc(profile.id)}" data-status="approved">${icon('check')}Одобрить</button>` : ''}
          ${pending ? `<button class="admin-btn admin-btn--bad" type="button" data-action="moderation" data-id="${esc(profile.id)}" data-status="rejected">${icon('close')}Отклонить</button>` : ''}
          ${profile.moderationStatus === 'approved' ? `<button class="admin-btn admin-btn--bad" type="button" data-action="moderation" data-id="${esc(profile.id)}" data-status="rejected">${icon('close')}Снять с публикации</button>` : ''}
          ${profile.moderationStatus === 'rejected' ? `<button class="admin-btn admin-btn--ok" type="button" data-action="moderation" data-id="${esc(profile.id)}" data-status="approved">${icon('check')}Одобрить</button>` : ''}
        </div>
      </div>
    </article>`;
}

function videoCard(video) {
  const pending = video.moderationStatus === 'pending';
  const status = esc(video.moderationStatus || 'approved');
  return `
    <article class="admin-video admin-video--${status}">
      <div class="admin-video__top">
        <div>
          <h3>${esc(video.name)}${video.age ? `, ${esc(video.age)}` : ''}</h3>
          <p class="admin-profile__meta">${esc(video.city || 'Город не указан')} · ${esc(video.email)}</p>
        </div>
        <span class="admin-status admin-status--${status}">${esc(VIDEO_STATUS_LABEL[video.moderationStatus] || video.moderationStatus)}</span>
      </div>
      <video class="admin-video__player" src="${esc(video.url)}" controls playsinline preload="metadata"></video>
      <p class="admin-video__meta">
        ${Math.max(1, Math.round((video.durationMs || 0) / 1000))} с · загружено ${esc(when(video.createdAt))}
        ${video.userModerationStatus !== 'approved' ? ' · анкета на проверке' : ''}
      </p>
      ${video.caption ? `<p class="admin-video__caption">${esc(video.caption)}</p>` : ''}
      ${video.moderationNote ? `<p class="admin-video__note">Примечание: ${esc(video.moderationNote)}</p>` : ''}
      <div class="admin-profile__actions">
        ${(pending || video.moderationStatus === 'rejected') ? `<button class="admin-btn admin-btn--ok" type="button" data-action="video-moderation" data-id="${esc(video.id)}" data-status="approved">${icon('check')}Одобрить видео</button>` : ''}
        ${(pending || video.moderationStatus === 'approved') ? `<button class="admin-btn admin-btn--bad" type="button" data-action="video-moderation" data-id="${esc(video.id)}" data-status="rejected">${icon('close')}${pending ? 'Отклонить' : 'Снять видео'}</button>` : ''}
      </div>
    </article>`;
}

function promoCard(promo) {
  const status = esc(promo.status || 'active');
  return `
    <article class="admin-promo admin-promo--${status}">
      <div class="admin-promo__main">
        <div class="admin-promo__top">
          <b>${esc(promo.label)}</b>
          <span class="admin-status admin-status--promo-${status}">${esc(PROMO_STATUS_LABEL[promo.status] || promo.status)}</span>
        </div>
        <code class="admin-promo__code">${esc(promo.code)}</code>
        <p class="admin-profile__meta">
          ${promo.status === 'used'
            ? `Использован ${esc(when(promo.usedAt))}${promo.usedByName ? ` · ${esc(promo.usedByName)}` : ''}${promo.usedByEmail ? ` · ${esc(promo.usedByEmail)}` : ''}`
            : `Создан ${esc(when(promo.createdAt))}`}
        </p>
      </div>
      <div class="admin-promo__actions">
        ${promo.status === 'active' ? `<button class="admin-btn admin-btn--small" type="button" data-action="promo-copy" data-code="${esc(promo.code)}">Копировать</button>` : ''}
        ${promo.status === 'active' ? `<button class="admin-btn admin-btn--small admin-btn--bad" type="button" data-action="promo-revoke" data-id="${esc(promo.id)}">Отозвать</button>` : ''}
      </div>
    </article>`;
}

export async function renderAdmin(root) {
  let alive = true;
  let current = null;
  let link = null;

  root.innerHTML = `
    <section class="screen screen--admin">
      <header class="admin-hdr">
        <img src="/img/logo-word-ink.svg" alt="PARAHUB" width="110" height="36" />
        <div class="admin-hdr__spacer"></div>
        <button class="icon-btn" type="button" data-action="admin-back" aria-label="Назад">${icon('back')}</button>
      </header>
      <div class="admin-scroll" data-role="admin-body"><div class="admin-loading">Загрузка…</div></div>
    </section>`;
  const body = root.querySelector('[data-role="admin-body"]');
  root.querySelector('[data-action="admin-back"]').addEventListener('click', () => navigate('/feed'));

  function inlineError(error) {
    return error?.message || 'Не удалось выполнить действие';
  }

  function bindBack() {
    body.querySelectorAll('[data-action="admin-back"]').forEach((button) => {
      button.addEventListener('click', () => navigate('/feed'));
    });
  }

  function bindPasskeyLogin(button) {
    if (!button) return;
    if (!passkeySupported()) {
      button.hidden = false;
      button.disabled = true;
      button.textContent = 'Passkey не поддерживается этим браузером';
      return;
    }
    button.hidden = false;
    button.addEventListener('click', async () => {
      if (button.disabled) return;
      const original = button.innerHTML;
      button.disabled = true;
      button.textContent = 'Ждём подтверждение…';
      try {
        const options = await api.post('/api/admin/passkeys/authentication/options', {});
        const credential = await navigator.credentials.get({
          publicKey: prepareRequestOptions(options.publicKey),
        });
        if (!credential) throw new Error('Passkey не выбран');
        await api.post('/api/admin/passkeys/authentication/verify', {
          challengeId: options.challengeId,
          credential: passkeyCredentialJson(credential, 'get'),
        });
        await refreshMe();
        toast('Вход по passkey выполнен', 'ok');
        if (alive) await load();
      } catch (error) {
        button.disabled = false;
        button.innerHTML = original;
        toast(passkeyErrorMessage(error), 'error', 4200);
      }
    });
  }

  async function registerAdminPasskey(button) {
    if (!passkeySupported()) {
      toast('Этот браузер не поддерживает passkey. Откройте админку на телефоне.', 'error', 3800);
      return;
    }
    const original = button.innerHTML;
    button.disabled = true;
    button.textContent = 'Ждём подтверждение…';
    try {
      const options = await api.post('/api/admin/passkeys/registration/options', {});
      const credential = await navigator.credentials.create({
        publicKey: prepareCreationOptions(options.publicKey),
      });
      if (!credential) throw new Error('Passkey не создан');
      const credentialJson = passkeyCredentialJson(credential, 'create');
      await api.post('/api/admin/passkeys/registration/verify', {
        challengeId: options.challengeId,
        credential: credentialJson,
        name: passkeyDeviceName(),
      });
      toast('Passkey добавлен — теперь можно входить по отпечатку', 'ok', 3600);
      await load();
    } catch (error) {
      button.disabled = false;
      button.innerHTML = original;
      toast(passkeyErrorMessage(error), 'error', 4200);
    }
  }

  function renderLogin(notice = '') {
    body.innerHTML = `
      <div class="admin-login">
        <img src="/img/logo.svg" alt="PARAHUB" width="86" height="86" />
        <h1>Вход в админку</h1>
        <p class="admin-lead">Только для владельца PARAHUB. Войдите своей почтой и паролем от анкеты.</p>
        ${notice ? `<div class="admin-notice admin-notice--error">${esc(notice)}</div>` : ''}
        <form class="admin-login__form" data-role="admin-login-form">
          <label class="field"><span>E-mail</span><input class="input" type="email" name="email" autocomplete="username" required /></label>
          <label class="field"><span>Пароль</span><input class="input" type="password" name="password" autocomplete="current-password" required /></label>
          <div class="form-error" data-role="error" hidden></div>
          <button class="btn" type="submit">Войти в админку</button>
        </form>
        <button class="btn admin-passkey-button" type="button" data-action="passkey-login" hidden>${icon('user')} Войти по отпечатку / Face ID</button>
        <p class="form-note">Passkey работает на телефоне вместо пароля — отпечаток пальца, Face ID или экран блокировки.</p>
        <button class="link" type="button" data-action="admin-back">← Вернуться в приложение</button>
        <p class="form-note">Адрес входа: parahub.ru/admin</p>
      </div>`;
    bindBack();
    body.querySelector('form').addEventListener('submit', async (event) => {
      event.preventDefault();
      const form = event.currentTarget;
      const errorEl = form.querySelector('[data-role="error"]');
      errorEl.hidden = true;
      const button = form.querySelector('button[type="submit"]');
      button.disabled = true;
      try {
        const data = FormData ? new FormData(form) : null;
        await api.post('/api/admin/login', {
          email: String(data.get('email') || ''),
          password: String(data.get('password') || ''),
        });
        await refreshMe();
        if (alive) await load();
      } catch (error) {
        errorEl.textContent = inlineError(error);
        errorEl.hidden = false;
        button.disabled = false;
      }
    });
    bindPasskeyLogin(body.querySelector('[data-action="passkey-login"]'));
  }

  function renderError(error) {
    body.innerHTML = `
      <div class="admin-login">
        <span class="empty__icon">${icon('alert')}</span>
        <h1>Не удалось открыть админку</h1>
        <p class="admin-lead">${esc(inlineError(error))}</p>
        <button class="btn" type="button" data-action="admin-retry">Попробовать ещё раз</button>
        <button class="link" type="button" data-action="admin-back">← Вернуться в приложение</button>
      </div>`;
    bindBack();
    body.querySelector('[data-action="admin-retry"]').addEventListener('click', () => load(true));
  }

  function renderUnlock(notice = '') {
    const email = store.me?.email ? ` как ${esc(store.me.email)}` : '';
    body.innerHTML = `
      <div class="admin-login">
        <img src="/img/logo.svg" alt="PARAHUB" width="86" height="86" />
        <h1>Подтвердите вход</h1>
        <p class="admin-lead">Вы уже вошли${email}. Введите пароль владельца, чтобы открыть админку на 30 минут.</p>
        ${notice ? `<div class="admin-notice admin-notice--error">${esc(notice)}</div>` : ''}
        <form class="admin-login__form" data-role="admin-unlock-form">
          <label class="field"><span>Пароль владельца</span><input class="input" type="password" name="password" autocomplete="current-password" required autofocus /></label>
          <div class="form-error" data-role="error" hidden></div>
          <button class="btn" type="submit">Открыть админку</button>
        </form>
        <button class="btn admin-passkey-button" type="button" data-action="passkey-login" hidden>${icon('user')} Подтвердить по отпечатку / Face ID</button>
        <p class="form-note">Вместо пароля можно использовать passkey на телефоне.</p>
        <button class="link" type="button" data-action="admin-back">← Вернуться в приложение</button>
        <p class="form-note">Пароль спрашивается заново для каждого входа в админку и действует 30 минут.</p>
      </div>`;
    bindBack();
    body.querySelector('form').addEventListener('submit', async (event) => {
      event.preventDefault();
      const form = event.currentTarget;
      const errorEl = form.querySelector('[data-role="error"]');
      errorEl.hidden = true;
      const button = form.querySelector('button[type="submit"]');
      button.disabled = true;
      try {
        await api.post('/api/admin/unlock', {
          password: String(new FormData(form).get('password') || ''),
        });
        if (alive) await load();
      } catch (error) {
        errorEl.textContent = inlineError(error);
        errorEl.hidden = false;
        button.disabled = false;
      }
    });
    bindPasskeyLogin(body.querySelector('[data-action="passkey-login"]'));
  }

  function renderDashboard(data, pht = null, reports = null) {
    const s = data.stats;
    const telegram = data.telegram || {};
    const linked = telegram.linked || [];
    const pending = data.pending || [];
    const recent = (data.recent || []).slice(0, 18);
    const feedback = data.feedback || [];
    const pendingVideos = data.pendingVideos || [];
    const recentVideos = (data.recentVideos || []).slice(0, 10);
    const promos = (data.promos || []).slice(0, 80);
    const promoKinds = data.promoKinds || [];
    const activePromos = promos.filter((promo) => promo.status === 'active').length;
    const passkeys = data.admin?.passkeys || [];
    body.innerHTML = `
      <div class="admin-title">
        <div>
          <p class="admin-kicker">PARAHUB · панель владельца</p>
          <h1>Админка</h1>
          <p class="admin-lead">Здесь можно одобрять анкеты и смотреть, что происходит в приложении.</p>
          ${data.admin?.expiresAt ? `<p class="admin-session">Доступ владельца подтверждён до ${esc(when(data.admin.expiresAt))}</p>` : ''}
        </div>
        <div class="admin-title__actions">
          <button class="admin-btn" type="button" data-action="admin-smm-top">${icon('send')}SMM-студия</button>
          <button class="admin-btn" type="button" data-action="admin-refresh">${icon('refresh')}Обновить</button>
          <button class="admin-btn" type="button" data-action="admin-logout">${icon('logout')}Закрыть админку</button>
        </div>
      </div>

      <div class="admin-stats">
        ${statCard('пользователей', s.users.total, `+${s.users.new24h} за сутки`)}
        ${statCard('на проверке', s.users.pending, 'ждут решения', s.users.pending ? 'admin-stat--pending' : '')}
        ${statCard('опубликовано', s.users.approved, `${s.users.rejected} отклонено`)}
        ${statCard('видео', s.videos, `${s.views} просм. · ${s.videoModeration.pending} на проверке`, s.videoModeration.pending ? 'admin-stat--pending' : '')}
        ${statCard('лайков', s.likes, '')}
        ${statCard('PARAHUB+', s.subscriptions.active, 'активных подписок')}
        ${statCard('сообщений', s.messages.total, `медиа: ${s.messages.media}`)}
        ${statCard('обращений', s.feedback.total, `${s.feedback.unread} новых`, s.feedback.unread ? 'admin-stat--pending' : '')}
      </div>

      <div data-role="admin-smm"></div>

      ${analyticsSection(data.analytics)}

      ${pht ? `<section class="admin-section admin-pht">
        <div class="admin-section__head"><h2>${icon('pulse')}Пульс PARAHUB · PHT</h2><span class="admin-count">${pht.totals.accounts}</span></div>
        <div class="admin-pht__stats">
          <div><span>В обороте</span><b>${pht.totals.circulation} PHT</b></div>
          <div><span>Начислено всего</span><b>${pht.totals.minted} PHT</b></div>
          <div><span>Потрачено</span><b>${pht.totals.spent} PHT</b></div>
          <div><span>Активных счетов</span><b>${pht.totals.activeAccounts}</b></div>
        </div>
        <div class="admin-pht__cols">
          <div>
            <h3>Топ по заработку</h3>
            ${pht.top.slice(0, 8).map((row) => `<p><b>${esc(row.name)}</b> — ${row.balance} на балансе · всего +${row.lifetime_earned} PHT</p>`).join('') || '<p class="admin-empty">Пока нет данных.</p>'}
          </div>
          <div>
            <h3>Источники начислений и трат</h3>
            ${pht.reasons.map((row) => `<p><b>${esc(row.reason)}</b> — ${row.operations} операций · ${row.volume} PHT</p>`).join('') || '<p class="admin-empty">Пока нет операций.</p>'}
          </div>
        </div>
        <h3>Последние операции</h3>
        <div class="admin-pht__ledger">
          ${pht.recent.slice(0, 16).map((row) => `<p><span>${esc(row.user_name)}</span><b class="${row.amount > 0 ? 'is-plus' : 'is-minus'}">${row.amount > 0 ? '+' : ''}${row.amount} PHT</b><span>${esc(row.note)}</span><time>${new Date(row.created_at).toLocaleString('ru-RU')}</time></p>`).join('') || '<p class="admin-empty">Пока нет операций.</p>'}
        </div>
      </section>` : ''}

      ${reports ? `<section class="admin-section admin-reports">
        <div class="admin-section__head"><h2>${icon('alert')}Жалобы на анкеты</h2><span class="admin-count">${reports.counts.open || 0}</span></div>
        ${reports.items.length ? reports.items.map((report) => `<article class="admin-report">
          <div><b>${esc(report.target.name)}</b><span>${esc(report.target.id)} · ${report.target.isDemo ? 'демо' : 'реальный'} · статус: ${esc(report.target.moderationStatus)}</span></div>
          <p><b>${esc(report.reason)}</b>${report.comment ? ` — ${esc(report.comment)}` : ''}</p>
          <small>от ${esc(report.reporter.name)} · ${new Date(report.createdAt).toLocaleString('ru-RU')}</small>
          <div class="admin-report__actions"><button class="admin-btn admin-btn--small" type="button" data-report-id="${esc(report.id)}" data-report-action="dismiss">Отклонить</button><button class="admin-btn admin-btn--small" type="button" data-report-id="${esc(report.id)}" data-report-action="resolve">Закрыть</button><button class="admin-btn admin-btn--small" type="button" data-report-id="${esc(report.id)}" data-report-action="hide">Скрыть анкету</button></div>
        </article>`).join('') : '<p class="admin-empty">Открытых жалоб нет.</p>'}
      </section>` : ''}

      <section class="admin-section">
        <div class="admin-section__head">
          <h2>${icon('camera')}Видео на проверке</h2>
          <span class="admin-count">${s.videoModeration.pending}</span>
        </div>
        ${pendingVideos.length ? pendingVideos.map(videoCard).join('') : `<p class="admin-empty">Новых видео на проверке нет.</p>`}
      </section>

      <section class="admin-section">
        <div class="admin-section__head">
          <h2>${icon('eye')}Анкеты на проверке</h2>
          <span class="admin-count">${s.users.pending}</span>
        </div>
        ${pending.length ? pending.map(profileCard).join('') : `<p class="admin-empty">Новых анкет на проверке нет.</p>`}
      </section>

      <section class="admin-section">
        <div class="admin-section__head"><h2>${icon('camera')}Последние видео</h2></div>
        ${recentVideos.length ? recentVideos.map(videoCard).join('') : `<p class="admin-empty">Видео пока нет.</p>`}
      </section>

      <section class="admin-section">
        <div class="admin-section__head"><h2>${icon('users')}Последние анкеты</h2></div>
        <div class="admin-recent">${recent.map(profileCard).join('') || `<p class="admin-empty">Анкет пока нет.</p>`}</div>
      </section>

      <section class="admin-section">
        <div class="admin-section__head"><h2>${icon('message')}Сообщения пользователей</h2><span class="admin-count">${s.feedback.unread}</span></div>
        ${feedback.length ? feedback.map((item) => `
          <article class="admin-feedback ${item.readAt ? '' : 'is-unread'}">
            <div class="admin-feedback__top">
              <b>${esc(item.firstName || 'Без имени')}${item.username ? ` · @${esc(item.username)}` : ''}</b>
              <span>${esc(when(item.createdAt))}</span>
            </div>
            <p>${esc(item.text)}</p>
            <div class="admin-feedback__foot">
              <span>Telegram ID ${esc(item.telegramId)}</span>
              ${item.readAt ? `<span>✓ прочитано</span>` : `<button class="admin-btn admin-btn--small" type="button" data-action="feedback-read" data-id="${esc(item.id)}">Отметить прочитанным</button>`}
            </div>
          </article>`).join('') : `<p class="admin-empty">Обращений пока нет. Когда пользователь напишет боту, сообщение появится здесь.</p>`}
      </section>

      <section class="admin-section admin-promos">
        <div class="admin-section__head"><h2>${icon('star')}Промокоды</h2><span class="admin-count">${activePromos}</span></div>
        <p class="admin-lead">Уникальные одноразовые коды на подписку. Создайте код, скопируйте и передайте его получателю — активировать его можно в анкете в разделе подписки.</p>
        <div class="admin-promo-kinds">
          ${promoKinds.map((kind) => `
            <button class="admin-btn admin-btn--promo" type="button" data-action="promo-create" data-kind="${esc(kind.id)}" title="${esc(kind.description)}">
              ${icon('plus')}${esc(kind.label)}
            </button>`).join('')}
        </div>
        <div class="admin-promo-list">
          ${promos.length ? promos.map(promoCard).join('') : `<p class="admin-empty">Промокодов пока нет. Нажмите кнопку выше, чтобы создать первый.</p>`}
        </div>
      </section>

      <section class="admin-section admin-passkeys">
        <div class="admin-section__head"><h2>${icon('user')}Вход по отпечатку / Face ID</h2><span class="admin-count">${passkeys.length}</span></div>
        <p class="admin-lead">Passkey хранится на устройстве и заменяет пароль при входе в админку. Добавьте его на телефоне — затем входите по отпечатку пальца, Face ID или экрану блокировки.</p>
        ${passkeys.length
          ? passkeys.map((item) => `
            <div class="admin-passkey">
              <div>
                <b>${esc(item.name || 'Passkey')}</b>
                <p class="admin-profile__meta">Добавлен ${esc(when(item.createdAt))}${item.lastUsedAt ? ` · вход ${esc(when(item.lastUsedAt))}` : ' · ещё не использовался'}</p>
              </div>
              <button class="admin-btn admin-btn--small admin-btn--bad" type="button" data-action="passkey-remove" data-id="${esc(item.id)}">Удалить</button>
            </div>`).join('')
          : `<p class="admin-empty">Passkey пока не добавлен. Нажмите кнопку ниже на телефоне — браузер предложит сохранить ключ в отпечатке или Face ID.</p>`}
        <button class="btn admin-passkey-add" type="button" data-action="passkey-add">${icon('plus')}Добавить passkey на этом устройстве</button>
        <p class="form-note">После добавления на экране входа и подтверждения входа появится кнопка «Войти по отпечатку / Face ID».</p>
      </section>

      <section class="admin-section admin-telegram">
        <div class="admin-section__head"><h2>${icon('send')}Telegram-бот</h2></div>
        <p class="admin-lead">Привяжите свой Telegram — через бота можно одобрять и снимать анкеты, смотреть статистику и читать обращения пользователей.</p>
        <p><a class="admin-bot-link" href="https://t.me/${esc(telegram.botUsername || 'parahub_app')}" target="_blank" rel="noopener">@${esc(telegram.botUsername || 'parahub_app')}</a></p>
        <div class="admin-linked">
          ${linked.length
            ? linked.map((item) => `
              <div class="admin-linked__row">
                <span><b>${esc(item.firstName || item.name || 'Telegram')}</b>${item.username ? ` · @${esc(item.username)}` : ''} · ID ${esc(item.telegramId)}</span>
                <button class="admin-btn admin-btn--small admin-btn--bad" type="button" data-action="telegram-unlink" data-id="${esc(item.telegramId)}">Отвязать</button>
              </div>`).join('')
            : `<p class="admin-empty">Telegram пока не привязан.</p>`}
        </div>
        <button class="btn admin-link-button" type="button" data-action="telegram-link">Получить код для привязки</button>
        <div data-role="telegram-link-result"></div>
      </section>`;

    if (link) showTelegramLink(link);

    const handleActionError = (error, button = null) => {
      if (error.code === 'admin_locked') {
        toast('Доступ к админке истёк — подтвердите пароль заново', 'error');
        load();
        return;
      }
      if (button) button.disabled = false;
      toast(inlineError(error), 'error');
    };

    body.querySelector('[data-action="admin-refresh"]')?.addEventListener('click', () => load(true));
    body.querySelector('[data-action="admin-smm-top"]')?.addEventListener('click', () => {
      body.querySelector('.admin-smm')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    body.querySelector('[data-action="admin-logout"]')?.addEventListener('click', async () => {
      await api.post('/api/admin/lock', {}).catch(() => {});
      toast('Админка закрыта — в следующий раз спросим пароль');
      if (alive) navigate('/feed');
    });
    body.querySelectorAll('[data-analytics-days]').forEach((button) => {
      button.addEventListener('click', () => {
        const funnel = data.analytics?.funnels?.[button.dataset.analyticsDays];
        if (!funnel) return;
        body.querySelectorAll('[data-analytics-days]').forEach((tab) => {
          const active = tab === button;
          tab.classList.toggle('is-active', active);
          tab.setAttribute('aria-pressed', String(active));
        });
        const host = body.querySelector('[data-role="analytics-funnel"]');
        if (host) host.innerHTML = analyticsFunnelMarkup(funnel);
      });
    });
    body.querySelectorAll('[data-action="moderation"]').forEach((button) => {
      button.addEventListener('click', async () => {
        const status = button.dataset.status;
        const labels = { approved: 'одобрить', rejected: 'отклонить' }[status] || 'изменить';
        if (!window.confirm(`Вы хотите ${labels} эту анкету?`)) return;
        button.disabled = true;
        try {
          await api.post(`/api/admin/users/${encodeURIComponent(button.dataset.id)}/moderation`, { status });
          toast(status === 'approved' ? 'Анкета одобрена' : 'Анкета снята с публикации');
          await load();
        } catch (error) {
          handleActionError(error, button);
        }
      });
    });
    body.querySelectorAll('[data-action="video-moderation"]').forEach((button) => {
      button.addEventListener('click', async () => {
        const status = button.dataset.status;
        const action = status === 'approved' ? 'опубликовать' : 'отклонить';
        if (!window.confirm(`Вы хотите ${action} это видео?`)) return;
        button.disabled = true;
        try {
          await api.post(`/api/admin/videos/${encodeURIComponent(button.dataset.id)}/moderation`, { status });
          toast(status === 'approved' ? 'Видео одобрено и опубликовано' : 'Видео отклонено');
          await load();
        } catch (error) {
          handleActionError(error, button);
        }
      });
    });
    body.querySelectorAll('[data-action="promo-create"]').forEach((button) => {
      button.addEventListener('click', async () => {
        button.disabled = true;
        try {
          const result = await api.post('/api/admin/promo-codes', { kind: button.dataset.kind });
          toast(`Промокод ${result.promo.code} создан`, 'ok', 3400);
          await load();
          body.querySelector('.admin-promos')?.scrollIntoView({ block: 'start' });
        } catch (error) {
          handleActionError(error, button);
        }
      });
    });
    body.querySelectorAll('[data-action="promo-copy"]').forEach((button) => {
      button.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(button.dataset.code || '');
          toast('Промокод скопирован');
        } catch {
          toast('Не удалось скопировать — выделите код вручную', 'error');
        }
      });
    });
    body.querySelectorAll('[data-action="promo-revoke"]').forEach((button) => {
      button.addEventListener('click', async () => {
        if (!window.confirm('Отозвать промокод? Он перестанет действовать.')) return;
        button.disabled = true;
        try {
          await api.post(`/api/admin/promo-codes/${encodeURIComponent(button.dataset.id)}/revoke`, {});
          toast('Промокод отозван');
          await load();
        } catch (error) {
          handleActionError(error, button);
        }
      });
    });
    body.querySelector('[data-action="passkey-add"]')?.addEventListener('click', (event) => {
      registerAdminPasskey(event.currentTarget);
    });
    body.querySelectorAll('[data-action="passkey-remove"]').forEach((button) => {
      button.addEventListener('click', async () => {
        if (!window.confirm('Удалить этот passkey? Войти по нему больше не получится.')) return;
        button.disabled = true;
        try {
          await api.delete(`/api/admin/passkeys/${encodeURIComponent(button.dataset.id)}`);
          toast('Passkey удалён');
          await load();
        } catch (error) {
          handleActionError(error, button);
        }
      });
    });
    body.querySelectorAll('[data-action="feedback-read"]').forEach((button) => {
      button.addEventListener('click', async () => {
        button.disabled = true;
        try {
          await api.post(`/api/admin/feedback/${encodeURIComponent(button.dataset.id)}/read`, {});
          await load();
        } catch (error) {
          handleActionError(error, button);
        }
      });
    });
    body.querySelectorAll('[data-report-id]').forEach((button) => {
      button.addEventListener('click', async () => {
        const mode = button.dataset.reportAction;
        if (mode === 'hide' && !window.confirm('Скрыть анкету пользователя после жалобы?')) return;
        button.disabled = true;
        try {
          await api.post(`/api/admin/reports/${encodeURIComponent(button.dataset.reportId)}/resolve`, {
            action: mode === 'dismiss' ? 'dismiss' : 'resolve',
            hideUser: mode === 'hide',
          });
          toast(mode === 'hide' ? 'Анкета скрыта, жалоба закрыта' : 'Жалоба обработана', 'ok');
          await load();
        } catch (error) {
          handleActionError(error, button);
        }
      });
    });
    body.querySelector('[data-action="telegram-link"]')?.addEventListener('click', async (event) => {
      const button = event.currentTarget;
      button.disabled = true;
      try {
        link = await api.post('/api/admin/telegram/link-code', {});
        showTelegramLink(link);
      } catch (error) {
        handleActionError(error, button);
      } finally {
        button.disabled = false;
      }
    });
    body.querySelectorAll('[data-action="telegram-unlink"]').forEach((button) => {
      button.addEventListener('click', async () => {
        if (!window.confirm('Отвязать этот Telegram от админки?')) return;
        button.disabled = true;
        try {
          await api.post('/api/admin/telegram/unlink', { telegramId: button.dataset.id });
          link = null;
          await load();
        } catch (error) {
          handleActionError(error, button);
        }
      });
    });
    void mountAdminSmm(body.querySelector('[data-role="admin-smm"]'));
  }

  function showTelegramLink(result) {
    const host = body.querySelector('[data-role="telegram-link-result"]');
    if (!host) return;
    host.innerHTML = `
      <div class="admin-link-box">
        <p>Откройте бота и отправьте ему этот код. Ссылка действует 15 минут и одноразовая.</p>
        <button class="admin-code" type="button" data-role="copy-code" title="Скопировать код">${esc(result.code)}</button>
        <a class="btn admin-link-open" href="${esc(result.link)}" target="_blank" rel="noopener">Открыть бота и привязать</a>
        <p class="form-note">Или отправьте боту: <code>/start admin_${esc(result.code)}</code></p>
      </div>`;
    const copy = host.querySelector('[data-role="copy-code"]');
    copy?.addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(result.code);
        toast('Код скопирован');
      } catch {
        toast('Не удалось скопировать — выделите код вручную', 'error');
      }
    });
  }

  async function load(showBusy = false) {
    if (showBusy) body.innerHTML = `<div class="admin-loading">Загрузка…</div>`;
    try {
      const [data, pht, reports] = await Promise.all([
        api.get('/api/admin/overview'),
        api.get('/api/admin/pht').catch(() => null),
        api.get('/api/admin/reports').catch(() => null),
      ]);
      if (!alive) return;
      current = data;
      renderDashboard(data, pht, reports);
    } catch (error) {
      if (!alive) return;
      if (error.code === 'admin_locked') {
        renderUnlock();
      } else if (error.status === 401) {
        renderLogin('');
      } else if (error.status === 403 || error.code === 'admin_only') {
        renderLogin(inlineError(error));
      } else {
        renderError(error);
      }
    }
  }

  await load();
  return () => {
    alive = false;
    stopAdminSmm();
  };
}
