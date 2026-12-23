import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { config } from '../config.js';
import { generateSmmAgentContent, reviseSmmAgentMedia } from './smmAgent.js';
import { db, now } from './db.js';
import { badRequest } from './http.js';
import { botToken, call, callMultipart } from './telegramApi.js';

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

// Small additive migrations for the owner-only local SMM agent.
function ensureSmmColumn(name, definition) {
  const columns = db.prepare('PRAGMA table_info(smm_posts)').all().map((column) => column.name);
  if (!columns.includes(name)) db.exec(`ALTER TABLE smm_posts ADD COLUMN ${name} ${definition}`);
}
ensureSmmColumn('source', "TEXT NOT NULL DEFAULT 'manual'");
ensureSmmColumn('brief', "TEXT NOT NULL DEFAULT ''");
ensureSmmColumn('approved_at', 'INTEGER');
ensureSmmColumn('audio_url', "TEXT NOT NULL DEFAULT ''");
ensureSmmColumn('audio_duration_ms', 'INTEGER NOT NULL DEFAULT 0');
ensureSmmColumn('audio_error', "TEXT NOT NULL DEFAULT ''");

export const SMM_NETWORKS = Object.freeze({
  telegram: { id: 'telegram', label: 'Telegram', maxText: 4096 },
  vk: { id: 'vk', label: 'ВКонтакте', maxText: 16384 },
  instagram: { id: 'instagram', label: 'Instagram', maxText: 2200 },
});

const env = (name) => String(process.env[name] || '').trim();
const botUsername = () => env('TELEGRAM_BOT_USERNAME') || 'parahub_app';
const publicBase = () => String(process.env.PARAHUB_PUBLIC_URL || 'https://parahub.ru').replace(/\/+$/, '');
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
  const supplied = String(mediaUrl || '').trim();
  if (supplied.startsWith('/')) return `${publicBase()}${supplied}`;
  return supplied || env('SMM_INSTAGRAM_IMAGE_URL') || `${publicBase()}/img/og-cover.jpg`;
}

async function vkMethod(method, params = {}, timeoutMs = 20_000) {
  const token = env('VK_SMM_TOKEN');
  if (!token) throw new Error('ВКонтакте не подключён');
  const body = new URLSearchParams({
    ...Object.fromEntries(Object.entries(params).map(([key, value]) => [key, String(value)])),
    access_token: token,
    v: env('SMM_VK_API_VERSION') || '5.199',
  });
  const response = await fetch(`https://api.vk.com/method/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body,
    signal: AbortSignal.timeout(timeoutMs),
  });
  const data = await response.json().catch(() => null);
  if (!data) throw new Error('ВКонтакте вернул некорректный ответ');
  if (data.error) {
    const error = new Error(data.error.error_msg || `Ошибка VK API ${data.error.error_code || ''}`.trim());
    error.vkCode = data.error.error_code;
    error.vkSubcode = data.error.error_subcode;
    throw error;
  }
  return data.response;
}

function localSmmMedia(mediaUrl) {
  const match = /^\/media\/smm\/([A-Za-z0-9_-]+\.(jpg|mp4))$/i.exec(String(mediaUrl || '').trim());
  if (!match) return null;
  return {
    kind: match[2].toLowerCase() === 'mp4' ? 'video' : 'image',
    filename: match[1],
    path: path.join(config.mediaDir, 'smm', match[1]),
  };
}

function localSmmAudio(audioUrl) {
  const match = /^\/media\/smm\/([A-Za-z0-9_-]+\.ogg)$/i.exec(String(audioUrl || '').trim());
  if (!match) return null;
  return { filename: match[1], path: path.join(config.mediaDir, 'smm', match[1]) };
}

function normalizeAudioUrl(value) {
  const url = String(value || '').trim();
  if (!url) return '';
  if (!/^\/media\/smm\/[A-Za-z0-9_-]+\.ogg$/i.test(url)) throw badRequest('Некорректная ссылка на озвучку');
  return url;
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
    media: [],
    audio: false,
  };
  if (tg.configured) {
    try {
      const chat = await call('getChat', { chat_id: telegramChannel });
      tg.title = chat.title || telegramChannel;
      tg.target = chat.username ? `@${chat.username}` : chat.title || telegramChannel;
      tg.detail = `Бот @${botUsername()} → ${tg.target}`;
      await call('sendChatAction', { chat_id: telegramChannel, action: 'typing' });
      tg.ready = true;
      tg.media = ['image', 'video'];
      tg.audio = true;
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
    media: [],
  };
  if (vk.configured) {
    vk.ready = true;
    try {
      if (Number(vkOwner()) < 0) {
        const access = await vkMethod('groups.getTokenPermissions', { group_id: Math.abs(Number(vkOwner())) });
        vk.permissions = Array.isArray(access.permissions) ? access.permissions.map((item) => item.name) : [];
        if (!vk.permissions.includes('wall')) {
          vk.ready = false;
          vk.error = 'Ключу VK нужно право «Стена сообщества» — пересоздайте ключ в разделе «Работа с API».';
        } else if (vk.permissions.includes('photos')) {
          vk.media = ['image'];
          vk.detail = 'Публикация текста и изображений на стене сообщества через VK API.';
        } else {
          vk.detail = 'Публикация текста на стене сообщества. Для картинок нужно право «Фотографии сообщества».';
        }
      }
    } catch (error) {
      vk.error = `Не удалось проверить права ключа VK: ${String(error.message || 'ошибка API')}`;
    }
  } else vk.error = 'Для подключения нужны VK_SMM_TOKEN (wall) и VK_SMM_OWNER_ID.';
  const instagram = {
    id: 'instagram',
    label: 'Instagram',
    configured: Boolean(env('INSTAGRAM_ACCESS_TOKEN') && instagramUser()),
    ready: false,
    target: instagramUser() || 'не выбран',
    detail: 'Публикация изображения с подписью через Instagram Graph API профессионального аккаунта.',
    error: '',
    maxText: SMM_NETWORKS.instagram.maxText,
    media: [],
  };
  if (instagram.configured) {
    instagram.ready = true;
    instagram.media = ['image'];
  }
  else instagram.error = 'Для подключения нужны INSTAGRAM_ACCESS_TOKEN и INSTAGRAM_USER_ID.';
  return [tg, vk, instagram];
}

function postView(row, deliveries = []) {
  const mediaUrl = row.media_url || '';
  const mediaKind = /\.mp4(?:\?.*)?$/i.test(mediaUrl) ? 'video' : mediaUrl ? 'image' : '';
  return {
    id: row.id,
    text: row.text,
    mediaUrl,
    mediaKind,
    posterUrl: mediaKind === 'video' && mediaUrl.startsWith('/media/smm/') ? mediaUrl.replace(/\.mp4$/i, '.jpg') : '',
    audioUrl: row.audio_url || '',
    audioDurationMs: Number(row.audio_duration_ms) || 0,
    audioError: row.audio_error || '',
    status: row.status,
    source: row.source || 'manual',
    brief: row.brief || '',
    approvedAt: row.approved_at || null,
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
  if (/^\/media\/smm\/[A-Za-z0-9_-]+\.(?:jpg|mp4)$/i.test(url)) return url;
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

/**
 * Local creative agent: one request produces a complete draft with copy and a
 * rendered image or short video. The draft is deliberately NOT publishable
 * until approveSmmAgentPost() records the owner's approval.
 */
export async function createSmmAgentPost({ brief, format = 'image', adminId }) {
  const cleanBrief = String(brief || '').replace(/\r/g, '').trim();
  if (cleanBrief.length < 3) throw badRequest('Опишите идею поста хотя бы в двух словах');
  if (cleanBrief.length > 1200) throw badRequest('Бриф слишком длинный — максимум 1200 символов');
  const kind = format === 'video' ? 'video' : 'image';
  const id = randomUUID();
  let generated;
  try {
    generated = await generateSmmAgentContent({ id, brief: cleanBrief, format: kind });
  } catch (error) {
    throw badRequest(`Агент не смог собрать публикацию: ${String(error.message || 'ошибка генерации')}`);
  }
  const at = now();
  const text = normalizeText(generated.text);
  const media = normalizeMediaUrl(generated.mediaUrl);
  const audioUrl = normalizeAudioUrl(generated.audioUrl || '');
  const audioDurationMs = Math.max(0, Math.round(Number(generated.audioDurationMs) || 0));
  const audioError = String(generated.audioError || '').slice(0, 500);
  db.prepare(
    "INSERT INTO smm_posts (id, admin_id, text, media_url, status, created_at, updated_at, source, brief, audio_url, audio_duration_ms, audio_error) VALUES (?,?,?,?, 'review', ?, ?, 'agent', ?, ?, ?, ?)",
  ).run(id, String(adminId), text, media, at, at, cleanBrief, audioUrl, audioDurationMs, audioError);
  return getSmmPost(id);
}

export async function approveSmmAgentPost({ id, text, adminId }) {
  const row = db.prepare('SELECT * FROM smm_posts WHERE id = ?').get(id);
  if (!row || row.source !== 'agent') throw badRequest('Черновик агента не найден');
  if (!['review', 'approved', 'partial', 'failed'].includes(row.status)) {
    throw badRequest('Этот пост уже отправлен на публикацию — дождитесь результата');
  }
  const cleanText = normalizeText(text);
  const media = localSmmMedia(row.media_url);
  if (media && cleanText.length > 1024) {
    throw badRequest('Для публикации изображения или видео в Telegram подпись должна быть не длиннее 1024 символов');
  }
  let audioUrl = row.audio_url || '';
  let audioDurationMs = Number(row.audio_duration_ms) || 0;
  let audioError = row.audio_error || '';
  if (cleanText !== row.text) {
    // Editing changes what the narrator must say: rebuild both the creative
    // and its Russian voice track from the final approved text.
    let revised;
    try {
      revised = await reviseSmmAgentMedia({ id, text: cleanText, format: media?.kind || 'video' });
    } catch (error) {
      throw badRequest(`Не удалось обновить озвучку и креатив: ${String(error.message || 'ошибка генерации')}`);
    }
    audioUrl = normalizeAudioUrl(revised.audioUrl || '');
    audioDurationMs = Math.max(0, Math.round(Number(revised.durationMs) || 0));
    audioError = String(revised.error || '').slice(0, 500);
  }
  const at = now();
  db.prepare("UPDATE smm_posts SET text = ?, audio_url = ?, audio_duration_ms = ?, audio_error = ?, status = 'approved', approved_at = ?, updated_at = ?, admin_id = ? WHERE id = ?").run(
    cleanText,
    audioUrl,
    audioDurationMs,
    audioError,
    at,
    at,
    String(adminId),
    id,
  );
  return getSmmPost(id);
}

async function publishTelegram(text, media, audio) {
  const target = telegramTarget();
  let message;
  if (media?.kind === 'image') {
    message = await callMultipart(
      'sendPhoto',
      { chat_id: target, caption: text },
      { field: 'photo', path: media.path, filename: media.filename, contentType: 'image/jpeg' },
    );
    if (audio?.path) {
      try {
        await callMultipart(
          'sendVoice',
          { chat_id: target, ...(audio.durationSec ? { duration: audio.durationSec } : {}) },
          { field: 'voice', path: audio.path, filename: audio.filename, contentType: 'audio/ogg' },
        );
      } catch (error) {
        const wrapped = new Error(
          `Фото уже опубликовано (сообщение ${message.message_id}), но голосовая озвучка не отправилась: ${String(error.message || 'ошибка Telegram')}`,
        );
        wrapped.partialPublished = true;
        throw wrapped;
      }
    }
  } else if (media?.kind === 'video') {
    message = await callMultipart(
      'sendVideo',
      { chat_id: target, caption: text, supports_streaming: 'true' },
      { field: 'video', path: media.path, filename: media.filename, contentType: 'video/mp4' },
    );
  } else {
    message = await call('sendMessage', {
      chat_id: target,
      text,
      disable_web_page_preview: false,
    });
  }
  const handle = String(target).replace(/^@/, '');
  return {
    externalId: String(message.message_id || ''),
    externalUrl: /^[A-Za-z]/.test(handle) ? `https://t.me/${handle}/${message.message_id}` : '',
  };
}

async function uploadVkWallPhoto(media, ownerId) {
  const groupId = String(Math.abs(Number(ownerId)));
  if (Number(ownerId) < 0) {
    let access;
    try {
      access = await vkMethod('groups.getTokenPermissions', { group_id: groupId });
    } catch {
      // Let the upload API itself return the authoritative permission error.
    }
    const permitted = !access || (Array.isArray(access.permissions) && access.permissions.some((item) => item.name === 'photos'));
    if (!permitted) {
      throw new Error(
        'Для публикации изображения в VK нужно право «Фотографии сообщества». Откройте «Работа с API» сообщества и создайте ключ с правами «Стена сообщества» и «Фотографии сообщества».',
      );
    }
  }
  const server = await vkMethod('photos.getWallUploadServer', Number(ownerId) < 0 ? { group_id: groupId } : {});
  if (!server?.upload_url) throw new Error('ВКонтакте не выдал адрес для загрузки изображения');
  const bytes = await fs.readFile(media.path);
  const form = new FormData();
  form.append('photo', new Blob([bytes], { type: 'image/jpeg' }), media.filename);
  const uploadedResponse = await fetch(server.upload_url, {
    method: 'POST',
    body: form,
    signal: AbortSignal.timeout(35_000),
  });
  const uploaded = await uploadedResponse.json().catch(() => null);
  if (!uploaded || uploaded.error || !uploaded.photo) {
    throw new Error(uploaded?.error?.message || uploaded?.error || 'ВКонтакте не принял изображение');
  }
  const saved = await vkMethod('photos.saveWallPhoto', {
    ...(Number(ownerId) < 0 ? { group_id: groupId } : {}),
    server: uploaded.server,
    photo: uploaded.photo,
    hash: uploaded.hash,
  });
  const photo = Array.isArray(saved) ? saved[0] : saved?.id ? saved : saved?.[0];
  if (!photo?.id || !photo?.owner_id) throw new Error('ВКонтакте не сохранил изображение на стене');
  return `photo${photo.owner_id}_${photo.id}`;
}

async function publishVk(text, media) {
  const token = env('VK_SMM_TOKEN');
  const ownerId = vkOwner();
  if (!token || !ownerId) throw new Error('ВКонтакте не подключён');
  let attachment = '';
  if (media?.kind === 'video') {
    throw new Error('Видео из локального агента можно опубликовать в Telegram. Для VK выберите изображение или текст.');
  }
  if (media?.kind === 'image') attachment = await uploadVkWallPhoto(media, ownerId);
  const params = { owner_id: ownerId, message: text };
  if (Number(ownerId) < 0) params.from_group = 1;
  if (attachment) params.attachments = attachment;
  const response = await vkMethod('wall.post', params);
  const postId = response?.post_id;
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
  telegram: (text, _mediaUrl, media, audio) => publishTelegram(text, media, audio),
  vk: (text, _mediaUrl, media) => publishVk(text, media),
  instagram: (text, mediaUrl) => publishInstagram(text, mediaUrl),
};

export async function publishSmmPost({ text, networks = [], mediaUrl = '', adminId, postId = '' }) {
  const selected = [...new Set(networks.map((item) => String(item)))];
  if (!selected.length) throw badRequest('Выберите хотя бы одну площадку для публикации');
  let cleanText;
  let cleanMedia;
  let id;
  let existing = null;
  if (postId) {
    existing = db.prepare('SELECT * FROM smm_posts WHERE id = ?').get(String(postId));
    if (!existing) throw badRequest('Черновик не найден — возможно, он уже удалён');
    if (existing.status === 'publishing') throw badRequest('Этот пост уже публикуется');
    if (existing.source === 'agent') {
      if (!['approved', 'partial', 'failed'].includes(existing.status)) {
        throw badRequest('Сначала одобрите текст и креатив агента — без этого публикация недоступна');
      }
    } else if (!['draft', 'partial', 'failed'].includes(existing.status)) {
      throw badRequest('Этот пост уже опубликован');
    }
    cleanText = normalizeText(existing.text);
    cleanMedia = normalizeMediaUrl(existing.media_url || '');
    id = existing.id;
  } else {
    cleanText = normalizeText(text);
    cleanMedia = normalizeMediaUrl(mediaUrl);
    id = randomUUID();
  }
  const media = localSmmMedia(cleanMedia);
  if (media) {
    try {
      const stat = await fs.stat(media.path);
      if (!stat.isFile()) throw new Error('not a file');
    } catch {
      throw badRequest('Сгенерированный файл не найден — попросите агента собрать публикацию заново');
    }
  }
  let audio = null;
  if (existing?.audio_url) {
    audio = localSmmAudio(existing.audio_url);
    if (audio) {
      try {
        const stat = await fs.stat(audio.path);
        if (!stat.isFile()) throw new Error('not a file');
      } catch {
        throw badRequest('Файл русской озвучки не найден — попросите агента собрать публикацию заново');
      }
      audio.durationSec = Math.max(1, Math.ceil((Number(existing.audio_duration_ms) || 0) / 1000));
    }
  }
  for (const network of selected) {
    if (!SMM_NETWORKS[network]) throw badRequest(`Неизвестная площадка: ${network}`);
    const max = network === 'telegram' && media ? 1024 : SMM_NETWORKS[network].maxText;
    if (cleanText.length > max) {
      throw badRequest(
        network === 'telegram' && media
          ? `Для Telegram с изображением или видео подпись до 1024 символов — сейчас ${cleanText.length}`
          : `Для ${SMM_NETWORKS[network].label} максимум ${max} символов — сейчас ${cleanText.length}`,
      );
    }
  }
  if (selected.includes('instagram') && media?.kind === 'video') {
    throw badRequest('Видео из локального агента можно опубликовать в Telegram. Для Instagram выберите изображение.');
  }
  if (audio && selected.some((network) => network !== 'telegram')) {
    throw badRequest('Озвученные посты пока публикуются только в Telegram. Оставьте только Telegram или создайте вариант без озвучки.');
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

  const at = now();
  if (existing) {
    db.prepare("UPDATE smm_posts SET text = ?, media_url = ?, status = 'publishing', updated_at = ?, admin_id = ? WHERE id = ?").run(
      cleanText,
      cleanMedia,
      at,
      String(adminId),
      id,
    );
    db.prepare('DELETE FROM smm_deliveries WHERE post_id = ?').run(id);
  } else {
    db.prepare(
      "INSERT INTO smm_posts (id, admin_id, text, media_url, status, created_at, updated_at) VALUES (?,?,?,?, 'publishing', ?, ?)",
    ).run(id, String(adminId), cleanText, cleanMedia, at, at);
  }
  const insertDelivery = db.prepare(
    "INSERT INTO smm_deliveries (post_id, network, status, attempted_at) VALUES (?,?, 'pending', ?)",
  );
  for (const network of selected) insertDelivery.run(id, network, at);

  let okCount = 0;
  for (const network of selected) {
    try {
      const result = await publishers[network](cleanText, cleanMedia, media, audio);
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
