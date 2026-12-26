import { bootstrap, on, refreshMe, setRerender, store } from './store.js';
import { currentPath, navigate } from './router.js';
import { icon, toast } from './ui.js';
import { api } from './api.js';
import { renderFeed } from './views/feed.js';
import { renderChats, renderChat } from './views/chats.js';
import { renderMe, renderUser } from './views/profile.js';
import { renderLikes } from './views/likes.js';
import { renderRequests } from './views/requests.js';
import { renderScreenTests } from './views/screenTests.js';
import { renderMerch } from './views/merch.js';
import { renderAdmin } from './views/admin.js';
import { renderPulse } from './views/pulse.js';
import { renderMatch } from './views/match.js';
import { introIsHidden, maybeShowIntro } from './views/intro.js';
import { playSplash } from './views/splash.js';
import { openAuth, openOAuthComplete } from './views/auth.js';
import { openLegalGate, openCurrentUserLegalGate } from './views/legal.js';
import { registerServiceWorker } from './pwa.js';
import { initInstallBanner } from './installBanner.js';
import { initTelegram, syncTelegramBackButton } from './telegram.js';
import { captureSignupSource, trackVisit } from './signupSource.js';
import { trackMetrikaPage } from './metrika.js';
import { initI18n } from './i18n.js';

await initI18n();

captureSignupSource();
trackVisit();

const view = document.getElementById('view');
const tabbar = document.getElementById('tabbar');

let cleanup = null;
let renderToken = 0;
let activeRoute = { tab: 'feed', fullscreen: false };

let presenceTimer = 0;
function pingPresence() {
  if (!store.me || document.visibilityState === 'hidden') return;
  api.post('/api/presence').catch(() => {});
}

function initPresence() {
  pingPresence();
  clearInterval(presenceTimer);
  presenceTimer = window.setInterval(pingPresence, 60_000);
  document.addEventListener('visibilitychange', pingPresence);
  on('me', pingPresence);
}

function showWelcomeAfterAuth() {
  setTimeout(() => maybeShowIntro(), 400);
}

async function fallbackReachable(origin) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);
  try {
    await fetch(`${origin}/api/health`, {
      mode: 'no-cors',
      cache: 'no-store',
      credentials: 'omit',
      signal: controller.signal,
    });
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

async function redirectToFallback() {
  if (!store.fallbackUrl) return false;
  try {
    const fallback = new URL(store.fallbackUrl, location.origin);
    if (fallback.origin === location.origin) return false;
    if (!(await fallbackReachable(fallback.origin))) return false;
    location.replace(`${fallback.origin}/app${location.search}${location.hash}`);
    return true;
  } catch {
    return false;
  }
}

const ROUTES = [
  { pattern: /^\/feed\/?$/, tab: 'feed', title: 'Лента', render: (root) => renderFeed(root) },
  { pattern: /^\/likes\/?$/, tab: 'likes', title: 'Симпатии', render: (root) => renderLikes(root) },
  { pattern: /^\/requests\/?$/, tab: 'requests', title: 'Запросы', render: (root) => renderRequests(root) },
  { pattern: /^\/screen-tests\/?$/, tab: 'requests', title: 'Кинопробы недели', render: (root) => renderScreenTests(root) },
  { pattern: /^\/merch\/?$/, tab: 'me', title: 'Мерч PARAHUB', render: (root) => renderMerch(root) },
  { pattern: /^\/pulse\/?$/, tab: 'pulse', title: 'Пульс', render: (root) => renderPulse(root) },
  { pattern: /^\/match\/([A-Za-z0-9]+)\/?$/, tab: 'pulse', title: 'Совпадём?', render: (root, code) => renderMatch(root, code) },
  { pattern: /^\/chats\/?$/, tab: 'chats', title: 'Сообщения', render: (root) => renderChats(root) },
  {
    pattern: /^\/chats\/([\w-]+)\/?$/,
    tab: 'chats',
    title: 'Диалог',
    fullscreen: true,
    render: (root, id) => renderChat(root, id),
  },
  { pattern: /^\/me\/?$/, tab: 'me', title: 'Моя анкета', render: (root) => renderMe(root) },
  { pattern: /^\/admin\/?$/, tab: 'me', title: 'Админка', fullscreen: true, render: (root) => renderAdmin(root) },
  { pattern: /^\/u\/([\w-]+)\/?$/, tab: 'feed', title: 'Анкета', render: (root, id) => renderUser(root, id) },
];

async function renderRoute() {
  const path = currentPath();
  const route = ROUTES.find((entry) => entry.pattern.test(path));
  if (!route) {
    navigate('/feed');
    return;
  }

  const token = ++renderToken;
  if (typeof cleanup === 'function') cleanup();
  cleanup = null;

  const match = route.pattern.exec(path);
  const params = match ? match.slice(1) : [];
  view.innerHTML = '';

  try {
    const result = await route.render(view, ...params);
    if (token !== renderToken) {
      if (typeof result === 'function') result();
      return;
    }
    cleanup = typeof result === 'function' ? result : null;
  } catch (error) {
    console.error('[parahub]', error);
    view.innerHTML = `
      <section class="screen">
        <div class="empty" style="margin:auto">
          <span class="empty__icon">${icon('alert')}</span>
          <h3>Что-то сломалось</h3>
          <p>${error.message || 'Не удалось открыть экран'}</p>
          <button class="btn" data-action="reload" style="max-width:200px;margin-top:10px">Обновить</button>
        </div>
      </section>`;
    view.querySelector('[data-action="reload"]')?.addEventListener('click', () => location.reload());
  }

  activeRoute = { tab: route.tab, fullscreen: Boolean(route.fullscreen) };
  renderTabbar(route.tab, route.fullscreen);
  document.title = `${route.title} · PARAHUB`;
  trackMetrikaPage(path, document.title);
  syncTelegramBackButton(Boolean(route.fullscreen) || path.startsWith('/u/'));
}

function tabButton({ id, label, iconName, badge }) {
  return `
    <button class="tab" type="button" data-tab="${id}" aria-label="${label}">
      ${icon(iconName)}
      <span>${label}</span>
      ${badge ? `<span class="tab__badge" data-role="unread">${badge}</span>` : ''}
    </button>`;
}

function renderTabbar(active, hidden = false) {
  if (hidden) {
    tabbar.style.display = 'none';
    return;
  }
  tabbar.style.display = '';
  const unread = store.unreadTotal;
  tabbar.className = `tabbar${active === 'feed' ? ' tabbar--over' : ''}`;
  tabbar.innerHTML = [
    tabButton({ id: 'feed', label: 'Лента', iconName: 'play' }),
    tabButton({ id: 'likes', label: 'Симпатии', iconName: 'heart' }),
    tabButton({ id: 'requests', label: 'Запросы', iconName: 'send' }),
    tabButton({ id: 'pulse', label: 'Пульс', iconName: 'pulse' }),
    tabButton({ id: 'chats', label: 'Чаты', iconName: 'message', badge: unread > 9 ? '9+' : unread || '' }),
    tabButton({ id: 'me', label: 'Анкета', iconName: 'user' }),
  ].join('');

  tabbar.querySelectorAll('.tab').forEach((button) => {
    button.classList.toggle('is-active', button.dataset.tab === active);
    button.addEventListener('click', () => {
      if (button.dataset.tab === 'feed') navigate('/feed');
      else navigate(`/${button.dataset.tab}`);
    });
  });
}

function updateUnreadBadge() {
  renderTabbar(activeRoute.tab, activeRoute.fullscreen);
}

async function loadUnread() {
  if (!store.me) return;
  try {
    const data = await api.get('/api/conversations');
    store.unreadTotal = data.items.reduce((sum, item) => sum + item.unread, 0);
    updateUnreadBadge();
  } catch {
    /* silent */
  }
}

async function start() {
  const telegram = await initTelegram();
  registerServiceWorker();
  initInstallBanner();

  // referral links look like /?ref=PH7K2M9Q — remember the code until sign-up
  const refFromUrl = new URLSearchParams(location.search).get('ref');
  if (refFromUrl) {
    store.referralCode = refFromUrl.trim().toUpperCase();
    try {
      localStorage.setItem('parahub.ref', store.referralCode);
    } catch {
      /* ignore */
    }
  } else {
    try {
      store.referralCode = localStorage.getItem('parahub.ref') || '';
    } catch {
      store.referralCode = '';
    }
  }

  try {
    await bootstrap();
  } catch (error) {
    console.error(error);
    if (error?.code === 'network' && (await redirectToFallback())) return;
    toast('Сервер недоступен', 'error', 4000);
  }

  // Inside a Telegram Mini App sign in with the verified Telegram launch data.
  // The regular e-mail/password session still works as a fallback.
  let telegramAuth = null;
  let telegramNeedsLegal = false;
  if (telegram?.initData && !store.me) {
    try {
      telegramAuth = await api.post('/api/auth/telegram', { initData: telegram.initData });
      await refreshMe();
    } catch (error) {
      if (error.code === 'legal_required' || error.status === 409) {
        telegramNeedsLegal = true;
      } else {
        console.warn('Telegram sign-in:', error.message || error);
      }
    }
  }

  const cityFromUrl = new URLSearchParams(location.search).get('city');
  if (cityFromUrl && store.cities?.some((entry) => entry.city === cityFromUrl)) {
    store.feed.filters.city = cityFromUrl;
  }

  setRerender(renderRoute);
  window.addEventListener('hashchange', renderRoute);

  if (!location.hash) {
    location.hash = '#/feed';
  } else {
    await renderRoute();
  }

  await loadUnread();

  on('unread', () => updateUnreadBadge());
  on('me', () => loadUnread());
  initPresence();

  // launch branding on every load, unless the welcome sequence was switched off
  if (!introIsHidden()) await playSplash();
  document.documentElement.dataset.parahubBoot = '1';

  // Telegram gives us signed initData on launch, but the first launch must not
  // create an account before the person confirms the three separate consents.
  if (!store.me && telegram?.initData && telegramNeedsLegal) {
    openLegalGate({
      title: 'Перед входом в Telegram',
      intro: 'Telegram передал нам ваши данные. Прочитайте документы и отметьте каждый пункт — только после этого мы создадим аккаунт PARAHUB.',
      submitLabel: 'Продолжить в Telegram',
      onSubmit: async (legal) => {
        const result = await api.post('/api/auth/telegram', { initData: telegram.initData, legal });
        telegramAuth = result;
        await refreshMe();
        return result;
      },
      onAccepted: async (result) => {
        loadUnread();
        await renderRoute();
        if (result.telegramAuth?.created) {
          openOAuthComplete({ provider: 'telegram', onClose: showWelcomeAfterAuth });
        } else {
          maybeShowIntro();
        }
      },
    });
    return;
  }

  // Existing accounts (and older Telegram/OAuth accounts) may have accepted an
  // earlier version or neither document. No main actions until fresh consent.
  if (store.me && store.legal?.needsAcceptance) {
    openCurrentUserLegalGate({ onAccepted: () => maybeShowIntro() });
    return;
  }

  // Links from the landing (/app?auth=login or ?auth=register) open the auth sheet directly.
  const authMode = new URLSearchParams(location.search).get('auth');
  const provider = new URLSearchParams(location.search).get('provider') || '';
  const oauthError = new URLSearchParams(location.search).get('oauth_error') || '';
  if ((authMode === 'login' || authMode === 'register') && !store.me) {
    openAuth({
      mode: authMode === 'register' ? 'register' : 'login',
      hint: oauthError ? `Не удалось войти: ${oauthError}` : '',
      onClose: showWelcomeAfterAuth,
    });
    try {
      history.replaceState(null, '', location.pathname + location.hash);
    } catch {
      /* ignore */
    }
  } else if (store.me && (authMode === 'complete' || telegramAuth?.telegramAuth?.created)) {
    openOAuthComplete({
      provider: authMode === 'complete' ? provider : 'telegram',
      onClose: showWelcomeAfterAuth,
    });
    try {
      history.replaceState(null, '', location.pathname + location.hash);
    } catch {
      /* ignore */
    }
  } else {
    maybeShowIntro();
  }
}

start();
