import { randomUUID } from 'node:crypto';
import { db, now } from './db.js';
import { badRequest } from './http.js';
import { botToken, call } from './telegramApi.js';

db.exec(`
  CREATE TABLE IF NOT EXISTS smm_posts (
    id TEXT PRIMARY KEY,
    admin_id TEXT NOT NULL,
    text TEXT NOT NULL,
    media_url TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'draft',
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL,
    published_at INTEGER
  );
  CREATE INDEX IF NOT EXISTS idx_smm_posts_created ON smm_posts(created_at);
  CREATE TABLE IF NOT EXISTS smm_deliveries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    post_id TEXT NOT NULL,
    network TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    external_id TEXT NOT NULL DEFAULT '',
    external_url TEXT NOT NULL DEFAULT '',
    error TEXT NOT NULL DEFAULT '',
    attempted_at INTEGER,
    UNIQUE(post_id, network)
  );
  CREATE INDEX IF NOT EXISTS idx_smm_deliveries_post ON smm_deliveries(post_id);
`);

export const SMM_NETWORKS = Object.freeze({
  telegram: { id: 'telegram', label: 'Telegram', maxText: 4096 },
  vk: { id: 'vk', label: 'ВКонтакте', maxText: 16384 },
  instagram: { id: 'instagram', label: 'Instagram', maxText: 2200 },
});

const env = (name) => String(process.env[name] || '').trim();
const botUsername = () => env('TELEGRAM_BOT_USERNAME') || 'parahub_app';
function telegramTarget() {
  const configured = env('SMM_TELEGRAM_CHANNEL');
  if (configured) return configured;
  try {
    return String(
      db.prepare("SELECT value FROM admin_bot_state WHERE key = 'smm_telegram_channel_id'").get()?.value || '',
    ).trim();
  } catch {
    return '';
  }
}
const vkOwner = () => env('VK_SMM_OWNER_ID');
const instagramUser = () => env('INSTAGRAM_USER_ID');

function telegramFriendlyError(message) {
  const raw = String(message || 'Telegram недоступен');
  if (/not a member|not enough rights|CHAT_ADMIN_REQUIRED|member list is inaccessible/i.test(raw)) {
    return `Добавьте @${botUsername()} администратором канала ${telegramTarget()} с правом публикации.`;
  }
  if (/chat not found/i.test(raw)) return `Канал ${telegramTarget()} не найден. Проверьте @username в настройках.`;
  if (/bot was blocked/i.test(raw)) return `Бот @${botUsername()} заблокирован в канале.`;
  return raw.replace(/^Telegram\s+\w+:\s*/i, '');
}

function instagramImageUrl(mediaUrl) {
  return (
    String(mediaUrl || '').trim() ||
    env('SMM_INSTAGRAM_IMAGE_URL') ||
    `${String(process.env.PARAHUB_PUBLIC_URL || 'https://parahub.ru').replace(/\/+$/, '')}/img/og-cover.jpg`
  );
}

/**
 * Describes which destinations are configured and, for Telegram, whether the
 * bot can actually publish right now. No secret values are ever returned.
 */
export async function smmConnections() {
  const telegramChannel = telegramTarget();
  const tg = {
    id: 'telegram',
    label: 'Telegram',
    configured: Boolean(botToken() && telegramChannel),
    ready: false,
    target: telegramChannel || 'не выбран',
    detail: `Бот @${botUsername()} → ${telegramChannel ? 'канал сервиса' : 'канал не выбран'}`,
    error: '',
    maxText: SMM_NETWORKS.telegram.maxText,
  };
  if (tg.configured) {
    try {
      const chat = await call('getChat', { chat_id: telegramChannel });
      tg.title = chat.title || telegramChannel;
      tg.target = chat.username ? `@${chat.username}` : chat.title || telegramChannel;
      tg.detail = `Бот @${botUsername()} → ${tg.target}`;
      await call('sendChatAction', { chat_id: telegramChannel, action: 'typing' });
      tg.ready = true;
    } catch (error) {
      tg.error = telegramFriendlyError(error.message);
    }
  } else {
    tg.error = botToken()
      ? `Канал для публикации ещё не определён. Добавьте @${botUsername()} администратором канала — его ID сохранится автоматически.`
      : 'Не задан TELEGRAM_BOT_TOKEN в окружении.';
  }
  const vk = {
    id: 'vk',
    label: 'ВКонтакте',
    configured: Boolean(env('VK_SMM_TOKEN') && vkOwner()),
    ready: false,
    target: vkOwner() || 'не выбран',
    detail: 'Публикация на стену сообщества или личной страницы через VK API.',
    error: '',
    maxText: SMM_NETWORKS.vk.maxText,
  };
  if (vk.configured) vk.ready = true;
  else vk.error = 'Для подключения нужны VK_SMM_TOKEN (wall) и VK_SMM_OWNER_ID.';
  const instagram = {
    id: 'instagram',
    label: 'Instagram',
    configured: Boolean(env('INSTAGRAM_ACCESS_TOKEN') && instagramUser()),
    ready: false,
    target: instagramUser() || 'не выбран',
    detail: 'Публикация изображения с подписью через Instagram Graph API профессионального аккаунта.',
    error: '',
    maxText: SMM_NETWORKS.instagram.maxText,
  };
  if (instagram.configured) instagram.ready = true;
  else instagram.error = 'Для подключения нужны INSTAGRAM_ACCESS_TOKEN и INSTAGRAM_USER_ID.';
  return [tg, vk, instagram];
}

function postView(row, deliveries = []) {
  return {
    id: row.id,
    text: row.text,
    mediaUrl: row.media_url || '',
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    publishedAt: row.published_at || null,
    deliveries: deliveries.map((d) => ({
      network: d.network,
      label: SMM_NETWORKS[d.network]?.label || d.network,
      status: d.status,
      externalId: d.external_id || '',
      externalUrl: d.external_url || '',
      error: d.error || '',
      attemptedAt: d.attempted_at || null,
    })),
  };
}

export function listSmmPosts(limit = 24) {
  const rows = db.prepare('SELECT * FROM smm_posts ORDER BY created_at DESC LIMIT ?').all(Math.min(Math.max(Number(limit) || 24, 1), 100));
  return rows.map((row) =>
    postView(row, db.prepare('SELECT * FROM smm_deliveries WHERE post_id = ? ORDER BY id').all(row.id)),
  );
}

export function getSmmPost(id) {
  const row = db.prepare('SELECT * FROM smm_posts WHERE id = ?').get(id);
  return row ? postView(row, db.prepare('SELECT * FROM smm_deliveries WHERE post_id = ? ORDER BY id').all(row.id)) : null;
}

function normalizeText(value) {
  const text = String(value || '').replace(/\r\n/g, '\n').trim();
  if (!text) throw badRequest('Текст поста пока пуст');
  if (text.length > 4096) throw badRequest('Максимум 4096 символов для одного поста');
  return text;
}

function normalizeMediaUrl(value) {
  const url = String(value || '').trim();
  if (!url) return '';
  if (url.length > 1000 || !/^https:\/\//i.test(url)) {
    throw badRequest('Ссылка на изображение должна начинаться с https://');
  }
  return url;
}

export function saveSmmDraft({ text, mediaUrl = '', adminId }) {
  const cleanText = normalizeText(text);
  const cleanMedia = normalizeMediaUrl(mediaUrl);
  const id = randomUUID();
  const at = now();
  db.prepare(
    'INSERT INTO smm_posts (id, admin_id, text, media_url, status, created_at, updated_at) VALUES (?,?,?,?,?,?,?)',
  ).run(id, String(adminId), cleanText, cleanMedia, 'draft', at, at);
  return getSmmPost(id);
}

async function publishTelegram(text) {
  const target = telegramTarget();
  const message = await call('sendMessage', {
    chat_id: target,
    text,
    disable_web_page_preview: false,
  });
  const handle = String(target).replace(/^@/, '');
  return {
    externalId: String(message.message_id || ''),
    externalUrl: /^[A-Za-z]/.test(handle) ? `https://t.me/${handle}/${message.message_id}` : '',
  };
}

async function publishVk(text) {
  const token = env('VK_SMM_TOKEN');
  const ownerId = vkOwner();
  if (!token || !ownerId) throw new Error('ВКонтакте не подключён');
  const params = new URLSearchParams({
    owner_id: ownerId,
    message: text,
    access_token: token,
    v: env('SMM_VK_API_VERSION') || '5.199',
  });
  if (Number(ownerId) < 0) params.set('from_group', '1');
  const response = await fetch('https://api.vk.com/method/wall.post', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: params,
    signal: AbortSignal.timeout(20_000),
  });
  const data = await response.json().catch(() => null);
  if (!data) throw new Error('ВКонтакте вернул некорректный ответ');
  if (data.error) throw new Error(data.error.error_msg || `Ошибка VK API ${data.error.error_code || ''}`.trim());
  const postId = data.response?.post_id;
  if (!postId) throw new Error('ВКонтакте не вернул номер записи');
  return { externalId: String(postId), externalUrl: `https://vk.com/wall${ownerId}_${postId}` };
}

async function graphJson(url, options) {
  const response = await fetch(url, { ...options, signal: AbortSignal.timeout(25_000) });
  const data = await response.json().catch(() => null);
  if (!data) throw new Error('Instagram вернул некорректный ответ');
  if (data.error) throw new Error(data.error.message || `Ошибка Instagram API ${data.error.code || ''}`.trim());
  return data;
}

async function publishInstagram(text, mediaUrl) {
  const token = env('INSTAGRAM_ACCESS_TOKEN');
  const userId = instagramUser();
  if (!token || !userId) throw new Error('Instagram не подключён');
  const version = env('SMM_INSTAGRAM_GRAPH_VERSION') || 'v23.0';
  const base = `https://graph.facebook.com/${version}/${encodeURIComponent(userId)}`;
  const imageUrl = instagramImageUrl(mediaUrl);

  const creation = await graphJson(`${base}/media`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ image_url: imageUrl, caption: text, access_token: token }),
  });
  if (!creation.id) throw new Error('Instagram не создал контейнер публикации');

  // An image container can take a few seconds to finish processing.
  let ready = false;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const status = await graphJson(
      `https://graph.facebook.com/${version}/${encodeURIComponent(creation.id)}?fields=status_code&access_token=${encodeURIComponent(token)}`,
      { method: 'GET' },
    );
    if (!status.status_code || status.status_code === 'FINISHED' || status.status_code === 'PUBLISHED') {
      ready = true;
      break;
    }
    if (status.status_code === 'ERROR') throw new Error('Instagram не смог обработать изображение');
    await new Promise((resolve) => setTimeout(resolve, 1500));
  }
  if (!ready) throw new Error('Instagram ещё обрабатывает изображение — повторите через минуту');

  const published = await graphJson(`${base}/media_publish`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ creation_id: creation.id, access_token: token }),
  });
  let permalink = '';
  if (published.id) {
    try {
      const info = await graphJson(
        `https://graph.facebook.com/${version}/${encodeURIComponent(published.id)}?fields=permalink&access_token=${encodeURIComponent(token)}`,
        { method: 'GET' },
      );
      permalink = info.permalink || '';
    } catch {
      // The post is already published; a missing permalink must not mark it failed.
    }
  }
  return { externalId: String(published.id || ''), externalUrl: permalink };
}

const publishers = {
  telegram: (text) => publishTelegram(text),
  vk: (text) => publishVk(text),
  instagram: (text, mediaUrl) => publishInstagram(text, mediaUrl),
};

export async function publishSmmPost({ text, networks = [], mediaUrl = '', adminId }) {
  const cleanText = normalizeText(text);
  const cleanMedia = normalizeMediaUrl(mediaUrl);
  const selected = [...new Set(networks.map((item) => String(item)))];
  if (!selected.length) throw badRequest('Выберите хотя бы одну площадку для публикации');
  for (const network of selected) {
    if (!SMM_NETWORKS[network]) throw badRequest(`Неизвестная площадка: ${network}`);
    const max = SMM_NETWORKS[network].maxText;
    if (cleanText.length > max) {
      throw badRequest(`Для ${SMM_NETWORKS[network].label} максимум ${max} символов — сейчас ${cleanText.length}`);
    }
  }
  if (selected.includes('instagram') && !/^https:\/\//i.test(instagramImageUrl(cleanMedia))) {
    throw badRequest('Для Instagram нужна публичная HTTPS-ссылка на изображение');
  }
  if (selected.includes('vk') && !(env('VK_SMM_TOKEN') && vkOwner())) {
    throw badRequest('ВКонтакте не подключён: добавьте VK_SMM_TOKEN и VK_SMM_OWNER_ID в окружение');
  }
  if (selected.includes('instagram') && !(env('INSTAGRAM_ACCESS_TOKEN') && instagramUser())) {
    throw badRequest('Instagram не подключён: добавьте INSTAGRAM_ACCESS_TOKEN и INSTAGRAM_USER_ID в окружение');
  }
  if (selected.includes('telegram') && !botToken()) {
    throw badRequest('Telegram не подключён: не задан TELEGRAM_BOT_TOKEN');
  }

  const id = randomUUID();
  const at = now();
  db.prepare(
    "INSERT INTO smm_posts (id, admin_id, text, media_url, status, created_at, updated_at) VALUES (?,?,?,?, 'publishing', ?, ?)",
  ).run(id, String(adminId), cleanText, cleanMedia, at, at);
  const insertDelivery = db.prepare(
    "INSERT INTO smm_deliveries (post_id, network, status, attempted_at) VALUES (?,?, 'pending', ?)",
  );
  for (const network of selected) insertDelivery.run(id, network, at);

  let okCount = 0;
  for (const network of selected) {
    try {
      const result = await publishers[network](cleanText, cleanMedia);
      db.prepare(
        "UPDATE smm_deliveries SET status = 'published', external_id = ?, external_url = ?, error = '', attempted_at = ? WHERE post_id = ? AND network = ?",
      ).run(result.externalId || '', result.externalUrl || '', now(), id, network);
      okCount += 1;
    } catch (error) {
      const message = network === 'telegram'
        ? telegramFriendlyError(error.message)
        : String(error.message || 'Не удалось опубликовать');
      db.prepare(
        "UPDATE smm_deliveries SET status = 'failed', error = ?, attempted_at = ? WHERE post_id = ? AND network = ?",
      ).run(message.slice(0, 1000), now(), id, network);
    }
  }
  const status = okCount === selected.length ? 'published' : okCount ? 'partial' : 'failed';
  const finishedAt = now();
  db.prepare('UPDATE smm_posts SET status = ?, updated_at = ?, published_at = ? WHERE id = ?').run(
    status,
    finishedAt,
    okCount ? finishedAt : null,
    id,
  );
  return getSmmPost(id);
}
