import { api } from './api.js';
import { installHint } from './pwa.js';
import { toast } from './ui.js';

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(base64);
  const output = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) output[i] = raw.charCodeAt(i);
  return output;
}

export function pushSupported() {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

async function pushState() {
  if (!pushSupported()) return { supported: false, permission: 'unsupported', subscribed: false };
  try {
    const registration = await navigator.serviceWorker.ready;
    const subscription = await registration.pushManager.getSubscription();
    return {
      supported: true,
      permission: Notification.permission,
      subscribed: Boolean(subscription),
    };
  } catch {
    return { supported: false, permission: 'unsupported', subscribed: false };
  }
}

export function pushSettingsMarkup() {
  return `
    <div class="block push-settings" data-role="push-settings">
      <div class="block__head">
        <h3>Уведомления</h3>
        <span class="pill" data-role="push-pill">Проверяем…</span>
      </div>
      <p class="ref-card__text">Присылаем push на телефон: новые лайки, сообщения и результат проверки видео. Если вы привязали Telegram, те же события придут туда.</p>
      <p class="form-note push-settings__status" data-role="push-status">Проверяем поддержку уведомлений…</p>
      <button class="btn" type="button" data-action="push-toggle" disabled>Включить уведомления</button>
    </div>`;
}

export async function mountPushSettings(root) {
  const card = root.querySelector('[data-role="push-settings"]');
  if (!card) return;
  const button = card.querySelector('[data-action="push-toggle"]');
  const pill = card.querySelector('[data-role="push-pill"]');
  const status = card.querySelector('[data-role="push-status"]');
  let busy = false;
  let subscribed = false;

  const refresh = async () => {
    const state = await pushState();
    subscribed = state.subscribed;
    card.classList.toggle('is-enabled', state.subscribed);
    if (!state.supported) {
      pill.textContent = 'Недоступно';
      status.textContent =
        'Push-уведомления работают в Chrome / Edge, а на iPhone — после установки приложения на экран «Домой». ' +
        installHint();
      button.disabled = true;
      button.textContent = 'Уведомления недоступны';
      return;
    }
    if (state.subscribed) {
      pill.textContent = 'Включены';
      status.textContent = 'Уведомления включены на этом устройстве. Можно отключить в любой момент.';
      button.disabled = false;
      button.textContent = 'Отключить уведомления';
      return;
    }
    if (state.permission === 'denied') {
      pill.textContent = 'Запрещены';
      status.textContent = 'Уведомления запрещены в настройках браузера для parahub.ru. Разрешите их в настройках сайта.';
      button.disabled = true;
      button.textContent = 'Уведомления запрещены';
      return;
    }
    pill.textContent = 'Выключены';
    status.textContent = 'Нажмите кнопку — браузер спросит разрешение на уведомления.';
    button.disabled = false;
    button.textContent = 'Включить уведомления';
  };

  const enable = async () => {
    const config = await api.get('/api/push/config');
    if (!config.enabled || !config.publicKey) throw new Error('Push-уведомления пока не настроены на сервере');
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') throw new Error('Уведомления не разрешены в браузере');
    const registration = await navigator.serviceWorker.ready;
    let subscription = await registration.pushManager.getSubscription();
    if (!subscription) {
      subscription = await Promise.race([
        registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(config.publicKey),
        }),
        new Promise((_, reject) =>
          setTimeout(
            () => reject(new Error('Браузер не смог создать push-подписку. Проверьте интернет и разрешение.')),
            20_000,
          ),
        ),
      ]);
    }
    await api.post('/api/push/subscribe', { subscription: subscription.toJSON() });
    toast('Уведомления включены', 'ok');
    await api.post('/api/push/test').catch(() => {});
  };

  const disable = async () => {
    const registration = await navigator.serviceWorker.ready;
    const subscription = await registration.pushManager.getSubscription();
    if (!subscription) return;
    await api.post('/api/push/unsubscribe', { endpoint: subscription.endpoint }).catch(() => {});
    await subscription.unsubscribe();
    toast('Уведомления отключены', 'ok');
  };

  button.addEventListener('click', async () => {
    if (busy) return;
    busy = true;
    button.disabled = true;
    try {
      if (subscribed) await disable();
      else await enable();
    } catch (error) {
      toast(error.message || 'Не удалось изменить уведомления', 'error');
    } finally {
      busy = false;
      await refresh();
    }
  });

  await refresh();
}
