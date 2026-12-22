import fs from 'node:fs';
import path from 'node:path';
import * as webpush from 'web-push';
import { config } from '../config.js';
import { db, now } from './db.js';
import { globalAppUrl } from './globalEntry.js';
import { botToken, softCall } from './telegramApi.js';

const VAPID_FILE = path.join(config.dataDir, 'webpush-vapid.json');
const recentNotifications = new Map();
let vapid = null;
let configuredKey = '';

function loadVapid() {
  if (vapid) return vapid;
  const envPublic = String(process.env.VAPID_PUBLIC_KEY || '').trim();
  const envPrivate = String(process.env.VAPID_PRIVATE_KEY || '').trim();
  if (envPublic && envPrivate) {
    vapid = { publicKey: envPublic, privateKey: envPrivate };
    return vapid;
  }
  try {
    const saved = JSON.parse(fs.readFileSync(VAPID_FILE, 'utf8'));
    if (saved?.publicKey && saved?.privateKey) {
      vapid = saved;
      return vapid;
    }
  } catch {
    /* first run: generate the instance key below */
  }
  vapid = webpush.generateVAPIDKeys();
  try {
    fs.mkdirSync(config.dataDir, { recursive: true });
    fs.writeFileSync(VAPID_FILE, JSON.stringify(vapid), { mode: 0o600 });
  } catch (error) {
    console.warn(`[push] could not save VAPID keys: ${error.message}`);
  }
  return vapid;
}

export function vapidPublicKey() {
  return loadVapid().publicKey;
}

function configureWebPush() {
  const keys = loadVapid();
  const signature = `${keys.publicKey}:${keys.privateKey}`;
  if (configuredKey === signature) return;
  webpush.setVapidDetails(
    String(process.env.VAPID_SUBJECT || 'mailto:admin@parahub.ru'),
    keys.publicKey,
    keys.privateKey,
  );
  configuredKey = signature;
}

function appUrl() {
  return (
    globalAppUrl() ||
    `${String(process.env.PARAHUB_PUBLIC_URL || 'https://parahub.ru').replace(/\/+$/, '')}/app`
  );
}

function absoluteAppUrl(relative) {
  const suffix = String(relative || '/app');
  return suffix.startsWith('/app') ? `${appUrl()}${suffix.slice(4)}` : `${appUrl()}${suffix}`;
}

async function sendWebPush(userId, payload) {
  const rows = db.prepare('SELECT * FROM push_subscriptions WHERE user_id = ?').all(userId);
  if (!rows.length) return 0;
  try {
    configureWebPush();
  } catch (error) {
    console.warn(`[push] configuration: ${error.message}`);
    return 0;
  }
  let sent = 0;
  await Promise.all(
    rows.map(async (row) => {
      try {
        await webpush.sendNotification(
          { endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } },
          JSON.stringify(payload),
          { TTL: 86400, urgency: 'normal', contentEncoding: 'aes128gcm' },
        );
        sent += 1;
        db.prepare(
          'UPDATE push_subscriptions SET last_success_at = ?, failure_count = 0 WHERE id = ?',
        ).run(now(), row.id);
      } catch (error) {
        const status = Number(error?.statusCode) || 0;
        if (status === 404 || status === 410) {
          db.prepare('DELETE FROM push_subscriptions WHERE id = ?').run(row.id);
        } else {
          db.prepare(
            'UPDATE push_subscriptions SET last_failure_at = ?, failure_count = failure_count + 1 WHERE id = ?',
          ).run(now(), row.id);
          console.warn(`[push] ${status || 'network'}: ${error.message || 'send failed'}`);
        }
      }
    }),
  );
  return sent;
}

async function sendTelegramNotification(userId, { text, url }) {
  if (!botToken()) return false;
  const identity = db
    .prepare("SELECT provider_user_id FROM identities WHERE user_id = ? AND provider = 'telegram'")
    .get(userId);
  if (!identity?.provider_user_id) return false;
  const payload = {
    chat_id: String(identity.provider_user_id),
    text,
    ...(url
      ? { reply_markup: { inline_keyboard: [[{ text: 'Открыть PARAHUB', url: absoluteAppUrl(url) }]] } }
      : {}),
  };
  const result = await softCall('sendMessage', payload);
  return Boolean(result);
}

/**
 * Fan out one user-facing event to Web Push and (when linked) Telegram.
 * Returns counts for diagnostics; callers normally fire-and-forget it.
 */
export async function notifyUser(userId, { title, body, url = '/app', tag = '', dedupe = '', onlyPush = false }) {
  if (!userId) return { push: 0, telegram: false };
  if (dedupe) {
    const key = `${userId}:${dedupe}`;
    const timestamp = Date.now();
    if (timestamp - (recentNotifications.get(key) || 0) < 45_000) return { push: 0, telegram: false };
    recentNotifications.set(key, timestamp);
    if (recentNotifications.size > 500) {
      for (const [entry, at] of recentNotifications) {
        if (timestamp - at > 10 * 60_000) recentNotifications.delete(entry);
      }
    }
  }
  const push = await sendWebPush(userId, {
    title,
    body,
    url,
    tag: tag || undefined,
  }).catch((error) => {
    console.warn(`[push] fan-out: ${error.message}`);
    return 0;
  });
  const telegram = onlyPush
    ? false
    : await sendTelegramNotification(userId, { text: `${title}\n${body || ''}`.trim(), url }).catch(() => false);
  return { push, telegram };
}

function actorLabel(actor) {
  return `${actor?.name || 'Кто-то'}${actor?.age ? `, ${actor.age}` : ''}`;
}

export function notifyLikeReceived(targetId, actor) {
  return notifyUser(targetId, {
    title: 'Новая симпатия ❤️',
    body: `${actorLabel(actor)} поставил(а) вам лайк. Посмотрите, кто это.`,
    url: '/app#/likes',
    tag: 'likes',
    dedupe: `like:${actor?.id || ''}`,
  });
}

export function notifyNewMessage(recipientId, sender, conversationId, kind = 'text', text = '') {
  const body =
    kind === 'voice'
      ? 'Голосовое сообщение'
      : kind === 'circle'
        ? 'Видео-кружок'
        : String(text || '').trim().slice(0, 140);
  return notifyUser(recipientId, {
    title: `Новое сообщение от ${actorLabel(sender)}`,
    body: body || 'Откройте PARAHUB, чтобы прочитать',
    url: `/app#/chats/${encodeURIComponent(conversationId)}`,
    tag: `chat-${conversationId}`,
  });
}

export function notifyModerationResult(userId, { kind = 'video', status, note = '' } = {}) {
  if (!['approved', 'rejected'].includes(status)) return Promise.resolve({ push: 0, telegram: false });
  const isVideo = kind === 'video';
  let title;
  let body;
  if (status === 'approved') {
    title = isVideo ? 'Видео проверено ✅' : 'Анкета одобрена ✅';
    body = isVideo
      ? 'Ваша видео-визитка опубликована и уже доступна в ленте.'
      : 'Ваша анкета опубликована и уже доступна в ленте.';
  } else {
    title = isVideo ? 'Видео не прошло проверку' : 'Анкета не прошла проверку';
    body = note || (isVideo ? 'Запишите новое видео в профиле.' : 'Проверьте описание и попробуйте ещё раз.');
  }
  return notifyUser(userId, {
    title,
    body,
    url: '/app#/me',
    tag: `moderation-${kind}`,
    dedupe: `moderation:${kind}:${status}:${note || ''}`,
  });
}
