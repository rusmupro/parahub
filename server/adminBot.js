import { db, now, hasActiveSubscription } from './db.js';
import fs from 'node:fs';
import https from 'node:https';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { config } from '../config.js';
import {
  adminStats,
  moderationProfiles,
  moderationVideos,
  videoForAdminById,
  linkedTelegramAdmins,
  supportMessages,
} from './adminData.js';
import { botToken, telegramApiBase, call, softCall } from './telegramApi.js';
import { notifyModerationResult } from './notifications.js';
import { handlePulseBotCommand } from './pulseTelegram.js';

const POLL_TIMEOUT_MS = 25_000;

function publicUrl() {
  return String(process.env.PARAHUB_PUBLIC_URL || 'https://parahub.ru').replace(/\/+$/, '');
}

function appUrl() {
  // A Cloudflare quick tunnel gives VPN users a non-Russian entry point when
  // their provider blocks the Russian origin IP. Its log holds the current URL.
  try {
    const logFile = process.env.PARAHUB_GLOBAL_TUNNEL_LOG || '/var/log/parahub-global.log';
    const log = fs.readFileSync(logFile, 'utf8');
    const urls = log.match(/https:\/\/[a-z0-9.-]+\.(?:trycloudflare\.com|lhr\.life|ophl\.link)/g);
    if (urls?.length) return `${urls[urls.length - 1]}/app`;
  } catch {
    /* tunnel is optional */
  }
  return `${publicUrl()}/app`;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function callMultipart(method, fields, fileField, filePath, timeoutMs = 60_000) {
  const token = botToken();
  if (!token) throw new Error('TELEGRAM_BOT_TOKEN is not configured');
  const file = fs.readFileSync(filePath);
  const boundary = `----PARAHUB${randomBytes(18).toString('hex')}`;
  const filename = path.basename(filePath).replace(/["\r\n]/g, '_');
  const chunks = [];
  for (const [name, value] of Object.entries(fields)) {
    if (value === undefined || value === null) continue;
    chunks.push(
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${String(value)}\r\n`),
    );
  }
  chunks.push(
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="${fileField}"; filename="${filename}"\r\nContent-Type: video/webm\r\n\r\n`,
    ),
  );
  chunks.push(file);
  chunks.push(Buffer.from(`\r\n--${boundary}--\r\n`));
  const body = Buffer.concat(chunks);
  const contentType = `multipart/form-data; boundary=${boundary}`;
  const target = new URL(`${telegramApiBase()}/bot${token}/${method}`);
  const pinnedIp = String(process.env.PARAHUB_TELEGRAM_API_IP || '').trim();

  if (pinnedIp && !process.env.PARAHUB_TELEGRAM_API_BASE) {
    return new Promise((resolve, reject) => {
      const request = https.request(
        target,
        {
          method: 'POST',
          headers: { 'content-type': contentType, 'content-length': body.length },
          lookup: (hostname, options, callback) => {
            if (options?.all) callback(null, [{ address: pinnedIp, family: 4 }]);
            else callback(null, pinnedIp, 4);
          },
          autoSelectFamily: false,
          timeout: timeoutMs,
        },
        (response) => {
          let text = '';
          response.setEncoding('utf8');
          response.on('data', (chunk) => (text += chunk));
          response.on('end', () => {
            let data;
            try {
              data = JSON.parse(text);
            } catch {
              reject(new Error(`Telegram ${method}: non-JSON response (${response.statusCode})`));
              return;
            }
            if (!data.ok) {
              reject(new Error(`Telegram ${method}: ${data.description || data.error_code || 'error'}`));
              return;
            }
            resolve(data.result);
          });
        },
      );
      request.on('timeout', () => request.destroy(new Error(`Telegram ${method}: timeout`)));
      request.on('error', reject);
      request.end(body);
    });
  }

  const response = await fetch(target, {
    method: 'POST',
    headers: { 'content-type': contentType, 'content-length': body.length },
    body,
    signal: AbortSignal.timeout(timeoutMs),
  });
  let data;
  try {
    data = await response.json();
  } catch {
    throw new Error(`Telegram ${method}: non-JSON response (${response.status})`);
  }
  if (!data.ok) throw new Error(`Telegram ${method}: ${data.description || data.error_code || 'error'}`);
  return data.result;
}

async function softUpload(method, fields, fileField, filePath, timeoutMs = 60_000) {
  try {
    return await callMultipart(method, fields, fileField, filePath, timeoutMs);
  } catch (error) {
    console.warn(`[admin-bot] ${method}: ${error.message}`);
    return null;
  }
}

function localVideoFile(video) {
  try {
    const pathname = new URL(video.url, 'https://parahub.local').pathname;
    if (!pathname.startsWith('/media/videos/')) return null;
    const file = decodeURIComponent(pathname.slice('/media/videos/'.length));
    if (!file || file !== path.basename(file)) return null;
    const candidate = path.join(config.mediaDir, 'videos', file);
    return fs.existsSync(candidate) ? candidate : null;
  } catch {
    return null;
  }
}

function adminByTelegram(telegramId) {
  return db
    .prepare(
      `SELECT a.*, u.id AS admin_user_id, u.name AS admin_name
         FROM admin_telegram a
         JOIN users u ON u.id = a.user_id AND u.is_admin = 1
        WHERE a.telegram_id = ?
        LIMIT 1`,
    )
    .get(String(telegramId));
}

function menuKeyboard() {
  return {
    keyboard: [
      [{ text: '📋 На проверке' }, { text: '🎬 Видео на проверке' }],
      [{ text: '✅ Опубликованные' }, { text: '📊 Статистика' }],
      [{ text: '💬 Сообщения' }, { text: '❓ Помощь' }],
    ],
    resize_keyboard: true,
    is_persistent: true,
  };
}

function appInlineKeyboard() {
  const url = appUrl();
  return {
    inline_keyboard: [[{ text: 'Открыть PARAHUB', web_app: { url } }]],
  };
}

function formatDate(ms) {
  try {
    return new Intl.DateTimeFormat('ru-RU', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'Europe/Moscow',
    }).format(new Date(Number(ms)));
  } catch {
    return '';
  }
}

function formatSeconds(ms) {
  const seconds = Math.max(0, Math.round((Number(ms) || 0) / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

function profileCaption(profile) {
  const lines = [
    `🆕 Анкета на проверке`,
    `${profile.name}${profile.age ? `, ${profile.age}` : ''} · ${profile.city || 'город не указан'}`,
    profile.job ? profile.job : '',
    profile.bio ? profile.bio : 'Без описания',
    '',
    profile.video
      ? `🎥 Видео-визитка: ${formatSeconds(profile.video.durationMs)}`
      : '🎥 Видео-визитка: ещё не добавлена',
    `Анкета заполнена: ${profile.profileCompleted ? 'да' : 'нет'}`,
    `Создана: ${formatDate(profile.createdAt)}`,
    `ID: ${profile.id}`,
  ];
  return lines.filter((line, index) => line !== '' || index === 0).join('\n');
}

async function sendProfileCard(profile, chatId) {
  const caption = profileCaption(profile);
  const keyboard = {
    inline_keyboard: [
      [
        { text: '✅ Одобрить', callback_data: `mod:approve:${profile.id}` },
        { text: '⛔ Отклонить', callback_data: `mod:reject:${profile.id}` },
      ],
    ],
  };
  if (profile.video?.poster) {
    const sent = await softCall('sendPhoto', {
      chat_id: chatId,
      photo: `${publicUrl()}${profile.video.poster}`,
      caption,
      reply_markup: keyboard,
    });
    if (sent) return sent;
  }
  return softCall('sendMessage', { chat_id: chatId, text: caption, reply_markup: keyboard });
}

async function sendPending(chatId) {
  const stats = adminStats();
  const profiles = moderationProfiles('pending', 10, 'ASC');
  if (!profiles.length) {
    await softCall('sendMessage', { chat_id: chatId, text: '📋 На проверке сейчас никого нет.' });
    return;
  }
  await softCall('sendMessage', {
    chat_id: chatId,
    text: `📋 На проверке: ${stats.users.pending}. Показываю первые ${profiles.length}.`,
  });
  for (const profile of profiles) await sendProfileCard(profile, chatId);
}

async function sendVideoCard(video, chatId) {
  const caption = [
    '🎬 Видео на проверке',
    `${video.name}${video.age ? `, ${video.age}` : ''} · ${video.city || 'город не указан'}`,
    video.caption ? `Подпись: ${video.caption}` : '',
    `Длительность: ${formatSeconds(video.durationMs)}`,
    '',
    'Проверьте, не нарушает ли видео законодательство и моральные нормы.',
    `ID видео: ${video.id}`,
    `Пользователь: ${video.email}`,
  ]
    .filter((line) => line !== '')
    .join('\n');
  const reply_markup = {
    inline_keyboard: [
      [
        { text: '✅ Опубликовать', callback_data: `vmod:approve:${video.id}` },
        { text: '⛔ Отклонить', callback_data: `vmod:reject:${video.id}` },
      ],
    ],
  };
  const url = `${publicUrl()}${video.url}`;
  // Upload the local file directly: Telegram's URL fetcher sometimes cannot
  // reach the Russian origin (or the review URL) and returns
  // "failed to get HTTP URL content". Direct multipart works regardless.
  const localFile = localVideoFile(video);
  if (localFile) {
    const fields = {
      chat_id: chatId,
      caption,
      reply_markup: JSON.stringify(reply_markup),
      supports_streaming: 'true',
    };
    const sent = await softUpload('sendVideo', fields, 'video', localFile);
    if (sent) return sent;
    delete fields.supports_streaming;
    const asDocument = await softUpload('sendDocument', fields, 'document', localFile);
    if (asDocument) return asDocument;
  }
  const sent = await softCall('sendVideo', { chat_id: chatId, video: url, caption, reply_markup });
  if (sent) return sent;
  const document = await softCall('sendDocument', { chat_id: chatId, document: url, caption, reply_markup });
  if (document) return document;
  return softCall('sendMessage', {
    chat_id: chatId,
    text: `${caption}\n\nВидео для проверки: ${url}`,
    reply_markup: reply_markup,
  });
}

async function sendPendingVideos(chatId) {
  const stats = adminStats();
  const videos = moderationVideos('pending', 10, 'ASC');
  if (!videos.length) {
    await softCall('sendMessage', { chat_id: chatId, text: '🎬 Видео на проверке сейчас нет.' });
    return;
  }
  await softCall('sendMessage', {
    chat_id: chatId,
    text: `🎬 Видео на проверке: ${stats.videoModeration.pending}. Показываю первые ${videos.length}.`,
  });
  for (const video of videos) await sendVideoCard(video, chatId);
}

export async function notifyTelegramVideoPending(videoId) {
  if (!botToken()) return false;
  const admins = linkedTelegramAdmins();
  if (!admins.length) return false;
  const video = videoForAdminById(videoId);
  if (!video || video.moderationStatus !== 'pending') return false;
  for (const admin of admins) await sendVideoCard(video, String(admin.telegramId));
  return true;
}

async function handleVideoModerationCallback(callback, admin) {
  const [, action, videoId] = String(callback.data || '').split(':');
  if (!['approve', 'reject'].includes(action)) return false;
  const video = db
    .prepare(
      `SELECT v.id, v.user_id, v.moderation_status, u.name, u.age, u.moderation_status AS user_status
         FROM videos v JOIN users u ON u.id = v.user_id WHERE v.id = ?`,
    )
    .get(videoId);
  if (!video) {
    await softCall('answerCallbackQuery', { callback_query_id: callback.id, text: 'Видео не найдено', show_alert: true });
    return true;
  }
  const status = action === 'approve' ? 'approved' : 'rejected';
  const at = now();
  db.prepare(
    'UPDATE videos SET moderation_status = ?, moderated_at = ?, moderated_by = ?, moderation_note = ? WHERE id = ?',
  ).run(status, at, admin.admin_user_id, '', video.id);
  db.prepare(
    'INSERT INTO video_moderation_log (video_id, admin_id, action, note, created_at) VALUES (?,?,?,?,?)',
  ).run(video.id, admin.admin_user_id, status, '', at);
  void notifyModerationResult(video.user_id, { kind: 'video', status });
  await softCall('answerCallbackQuery', {
    callback_query_id: callback.id,
    text: status === 'approved' ? '✅ Видео опубликовано' : '⛔ Видео отклонено',
  });
  const message = callback.message;
  if (message?.chat?.id && message.message_id) {
    await softCall('editMessageReplyMarkup', {
      chat_id: message.chat.id,
      message_id: message.message_id,
      reply_markup: { inline_keyboard: [] },
    });
    let text =
      status === 'approved'
        ? `✅ Видео «${video.name}${video.age ? `, ${video.age}` : ''}» одобрено и опубликовано.`
        : `⛔ Видео «${video.name}${video.age ? `, ${video.age}` : ''}» отклонено — в ленте оно не появится.`;
    if (status === 'approved' && video.user_status !== 'approved') {
      text += '\nАнкета пользователя ещё на проверке.';
    }
    await softCall('sendMessage', { chat_id: message.chat.id, text });
  }
  return true;
}

async function sendApproved(chatId) {
  const profiles = moderationProfiles('approved', 10, 'DESC');
  if (!profiles.length) {
    await softCall('sendMessage', { chat_id: chatId, text: 'Опубликованных анкет пока нет.' });
    return;
  }
  const lines = ['✅ Последние опубликованные анкеты:', ''];
  const keyboard = [];
  for (const profile of profiles) {
    lines.push(
      `• ${profile.name}${profile.age ? `, ${profile.age}` : ''} · ${profile.city || 'город не указан'}${profile.video ? '' : ' · без видео'}`,
    );
    keyboard.push([{ text: `⛔ Снять: ${profile.name}${profile.age ? `, ${profile.age}` : ''}`, callback_data: `mod:reject:${profile.id}` }]);
  }
  lines.push('', 'Нажмите на имя под списком, чтобы снять анкету с публикации.');
  await softCall('sendMessage', {
    chat_id: chatId,
    text: lines.join('\n'),
    reply_markup: { inline_keyboard: keyboard },
  });
}

async function sendStats(chatId) {
  const s = adminStats();
  const text = [
    '📊 PARAHUB — статистика',
    '',
    `👥 Пользователи: ${s.users.total}`,
    `   одобрено: ${s.users.approved} · на проверке: ${s.users.pending} · отклонено: ${s.users.rejected}`,
    `   новые за 24 часа: ${s.users.new24h}`,
    `🎬 Видео: ${s.videos} · на проверке: ${s.videoModeration.pending} · одобрено: ${s.videoModeration.approved} · отклонено: ${s.videoModeration.rejected}`,
    `   просмотры: ${s.views}`,
    `💘 Лайки: ${s.likes}`,
    `⭐ PARAHUB+: ${s.subscriptions.active} активных`,
    `💬 Сообщения: ${s.messages.total} · медиа: ${s.messages.media} · за сутки: ${s.messages.new24h}`,
    `📨 Обращения: ${s.feedback.total} · новых: ${s.feedback.unread}`,
    '',
    `Обновлено: ${formatDate(Date.now())}`,
  ].join('\n');
  await softCall('sendMessage', { chat_id: chatId, text });
}

async function sendInbox(chatId) {
  const messages = supportMessages(12);
  if (!messages.length) {
    await softCall('sendMessage', { chat_id: chatId, text: '💬 Обращений пока нет.' });
    return;
  }
  await softCall('sendMessage', {
    chat_id: chatId,
    text: `💬 Последние обращения: ${messages.length}. Новые отмечены 🆕.`,
  });
  for (const item of messages) {
    const who = [item.firstName || 'Без имени', item.username ? `@${item.username}` : '', `ID ${item.telegramId}`]
      .filter(Boolean)
      .join(' · ');
    const text = `💬 Обращение #${item.id}${item.readAt ? ' ✓' : ' 🆕'}\n${who}\n${formatDate(item.createdAt)}\n\n${String(item.text).slice(0, 3500)}`;
    await softCall('sendMessage', {
      chat_id: chatId,
      text,
      ...(item.readAt
        ? {}
        : { reply_markup: { inline_keyboard: [[{ text: '✅ Прочитано', callback_data: `support:read:${item.id}` }]] } }),
    });
  }
}

async function sendAdminWelcome(chatId, name = '') {
  const s = adminStats();
  await softCall('sendMessage', {
    chat_id: chatId,
    text: [
      `${name ? `${name}, здравствуйте! ` : ''}Это админка PARAHUB.`,
      '',
      `Сейчас на проверке: анкет ${s.users.pending}, видео ${s.videoModeration.pending}. Новых обращений: ${s.feedback.unread}.`,
      'Выберите раздел на клавиатуре ниже или введите команду.',
      '',
      '/pending — анкеты на проверке',
      '/videos — видео на проверке',
      '/approved — опубликованные анкеты',
      '/stats — статистика приложения',
      '/inbox — сообщения от пользователей',
      '/help — помощь',
    ].join('\n'),
    reply_markup: menuKeyboard(),
  });
}

async function sendSupportIntro(chatId) {
  await softCall('sendMessage', {
    chat_id: chatId,
    text: [
      'Здравствуйте! Это бот PARAHUB.',
      'Если с приложением что-то не так или есть вопрос — просто напишите сюда одним сообщением. Я передам его владельцу.',
      '',
      '/profile — ваша анкета и статистика',
      '/digest — ежедневная подборка анкет (включить и получить сейчас)',
      '/digest_off — отключить ежедневную подборку',
      '',
      `Приложение: ${appUrl()}`,
    ].join('\n'),
    reply_markup: appInlineKeyboard(),
  });
}

async function sendUserProfile(chatId, telegramId) {
  const user = db
    .prepare(
      `SELECT u.* FROM identities i JOIN users u ON u.id = i.user_id
        WHERE i.provider = 'telegram' AND i.provider_user_id = ? LIMIT 1`,
    )
    .get(String(telegramId));
  if (!user) {
    await softCall('sendMessage', {
      chat_id: chatId,
      text: 'Telegram ещё не привязан к анкете PARAHUB. Откройте приложение кнопкой ниже — вход выполнится автоматически, после чего /profile покажет вашу анкету.',
      reply_markup: appInlineKeyboard(),
    });
    return;
  }
  const likes = db.prepare('SELECT COUNT(*) AS c FROM likes WHERE target_id = ?').get(user.id).c;
  const views = db
    .prepare('SELECT COUNT(*) AS c FROM views w JOIN videos v ON v.id = w.video_id WHERE v.user_id = ?')
    .get(user.id).c;
  const video = db
    .prepare('SELECT moderation_status, duration_ms FROM videos WHERE user_id = ? AND is_primary = 1 ORDER BY created_at DESC LIMIT 1')
    .get(user.id);
  const profileStatus =
    user.moderation_status === 'approved'
      ? 'опубликована'
      : user.moderation_status === 'pending'
        ? 'на проверке'
        : 'отклонена';
  const videoStatus = !video
    ? 'ещё не записано'
    : video.moderation_status === 'approved'
      ? 'проверено и опубликовано'
      : video.moderation_status === 'pending'
        ? 'на проверке'
        : 'отклонено';
  const text = [
    '👤 Ваша анкета PARAHUB',
    `${user.name}${user.age ? `, ${user.age}` : ''}${user.city ? ` · ${user.city}` : ''}`,
    `Анкета: ${profileStatus}`,
    `Видео: ${videoStatus}`,
    `Лайков: ${likes} · Просмотров: ${views}`,
    `PARAHUB+: ${hasActiveSubscription(user.id) ? 'активен' : 'не активен'}`,
    '',
    'Записать новое видео и изменить описание можно в приложении.',
  ].join('\n');
  await softCall('sendMessage', {
    chat_id: chatId,
    text,
    reply_markup: { inline_keyboard: [[{ text: 'Открыть мою анкету', web_app: { url: `${appUrl()}#/me` } }]] },
  });
}

function digestProfiles(excludeId = '') {
  return db
    .prepare(
      `SELECT u.*, v.caption,
              (SELECT COUNT(*) FROM likes l WHERE l.target_id = u.id) AS likes_count
         FROM users u
         JOIN videos v ON v.user_id = u.id AND v.is_primary = 1
        WHERE u.discoverable = 1 AND u.moderation_status = 'approved'
          AND v.moderation_status = 'approved' AND u.id != ?
        ORDER BY CASE WHEN u.last_seen_at >= ? THEN 0 ELSE 1 END,
                 likes_count DESC, v.created_at DESC, u.id
        LIMIT 3`,
    )
    .all(excludeId, now() - 3 * 24 * 60 * 60_000);
}

async function sendDailyDigest(chatId, telegramId, { fromCommand = false } = {}) {
  const subscription = db
    .prepare('SELECT user_id FROM telegram_digest_subscriptions WHERE telegram_id = ?')
    .get(String(telegramId));
  const linked = subscription?.user_id
    ? null
    : db
        .prepare("SELECT user_id FROM identities WHERE provider = 'telegram' AND provider_user_id = ? LIMIT 1")
        .get(String(telegramId));
  const profiles = digestProfiles(subscription?.user_id || linked?.user_id || '');
  if (!profiles.length) {
    if (fromCommand) {
      await softCall('sendMessage', {
        chat_id: chatId,
        text: 'Пока нет опубликованных анкет для подборки. Попробуйте команду /digest позже.',
      });
    }
    return false;
  }
  const lines = profiles.map((profile, index) => {
    const title = `${index + 1}. ${profile.name}${profile.age ? `, ${profile.age}` : ''}${profile.city ? ` · ${profile.city}` : ''}`;
    return profile.caption ? `${title}\n${String(profile.caption).slice(0, 100)}` : title;
  });
  const lead = fromCommand ? '☀️ Ваша подборка PARAHUB' : '☀️ Доброе утро! Свежая подборка PARAHUB';
  const footer = fromCommand
    ? 'Подборка будет приходить раз в сутки. Отключить: /digest_off'
    : 'Открывайте видео в приложении. Отключить подборку: /digest_off';
  const sent = await softCall('sendMessage', {
    chat_id: chatId,
    text: `${lead}\n\n${lines.join('\n\n')}\n\n${footer}`,
    reply_markup: { inline_keyboard: [[{ text: 'Открыть подборку', web_app: { url: `${appUrl()}#/feed` } }]] },
  });
  if (sent) {
    db.prepare('UPDATE telegram_digest_subscriptions SET last_sent_at = ? WHERE telegram_id = ?').run(
      now(),
      String(telegramId),
    );
    return true;
  }
  return false;
}

async function runDailyDigests() {
  if (!botToken()) return;
  const due = db
    .prepare(
      `SELECT telegram_id FROM telegram_digest_subscriptions
        WHERE last_sent_at IS NULL OR last_sent_at <= ?`,
    )
    .all(now() - 24 * 60 * 60_000);
  for (const row of due) {
    try {
      const sent = await sendDailyDigest(row.telegram_id, row.telegram_id);
      if (!sent) {
        db.prepare('UPDATE telegram_digest_subscriptions SET last_sent_at = ? WHERE telegram_id = ?').run(
          now(),
          row.telegram_id,
        );
      }
    } catch (error) {
      console.warn(`[daily-digest] ${error.message}`);
    }
  }
}

async function linkAdminByCode(telegramUser, code) {
  const normalized = String(code || '').toUpperCase();
  const row = db
    .prepare(
      `SELECT c.*, u.is_admin, u.name
         FROM admin_link_codes c
         JOIN users u ON u.id = c.user_id
        WHERE c.code = ? AND c.used_at IS NULL AND c.expires_at > ?`,
    )
    .get(normalized, now());
  if (!row || !row.is_admin) return false;
  const at = now();
  db.prepare('DELETE FROM admin_telegram WHERE telegram_id = ?').run(String(telegramUser.id));
  db.prepare(
    'INSERT INTO admin_telegram (telegram_id, user_id, username, first_name, linked_at) VALUES (?,?,?,?,?)',
  ).run(
    String(telegramUser.id),
    row.user_id,
    telegramUser.username || '',
    telegramUser.first_name || '',
    at,
  );
  db.prepare('UPDATE admin_link_codes SET used_at = ? WHERE code = ?').run(at, normalized);
  return row;
}

async function handleModerationCallback(callback, admin) {
  const [prefix, action, targetId] = String(callback.data || '').split(':');
  if (prefix !== 'mod' || !['approve', 'reject', 'pending'].includes(action)) return false;
  const target = db.prepare('SELECT id, name, age FROM users WHERE id = ?').get(targetId);
  if (!target) {
    await softCall('answerCallbackQuery', { callback_query_id: callback.id, text: 'Анкета не найдена', show_alert: true });
    return true;
  }
  const status = action === 'approve' ? 'approved' : action === 'reject' ? 'rejected' : 'pending';
  const at = now();
  db.prepare('UPDATE users SET moderation_status = ?, moderated_at = ?, moderated_by = ? WHERE id = ?').run(
    status,
    at,
    admin.admin_user_id,
    target.id,
  );
  db.prepare('INSERT INTO moderation_log (user_id, admin_id, action, created_at) VALUES (?,?,?,?)').run(
    target.id,
    admin.admin_user_id,
    status,
    at,
  );
  if (status === 'approved' || status === 'rejected') {
    void notifyModerationResult(target.id, { kind: 'profile', status });
  }
  await softCall('answerCallbackQuery', {
    callback_query_id: callback.id,
    text: status === 'approved' ? '✅ Анкета одобрена' : status === 'rejected' ? '⛔ Анкета отклонена' : 'Возвращена на проверку',
  });
  const message = callback.message;
  if (message?.chat?.id && message.message_id) {
    await softCall('editMessageReplyMarkup', {
      chat_id: message.chat.id,
      message_id: message.message_id,
      reply_markup: { inline_keyboard: [] },
    });
    await softCall('sendMessage', {
      chat_id: message.chat.id,
      text:
        status === 'approved'
          ? `✅ Анкета «${target.name}${target.age ? `, ${target.age}` : ''}» одобрена и опубликована в ленте.`
          : status === 'rejected'
            ? `⛔ Анкета «${target.name}${target.age ? `, ${target.age}` : ''}» снята с публикации.`
            : `↩️ Анкета «${target.name}${target.age ? `, ${target.age}` : ''}» возвращена на проверку.`,
    });
  }
  return true;
}

async function handleSupportRead(callback) {
  const [prefix, action, id] = String(callback.data || '').split(':');
  if (prefix !== 'support' || action !== 'read') return false;
  db.prepare('UPDATE support_messages SET read_at = ? WHERE id = ? AND read_at IS NULL').run(now(), Number(id));
  await softCall('answerCallbackQuery', { callback_query_id: callback.id, text: 'Отмечено прочитанным' });
  if (callback.message?.chat?.id && callback.message.message_id) {
    await softCall('editMessageReplyMarkup', {
      chat_id: callback.message.chat.id,
      message_id: callback.message.message_id,
      reply_markup: { inline_keyboard: [] },
    });
  }
  return true;
}

async function forwardSupportToAdmins(telegramUser, text) {
  const at = now();
  db.prepare(
    'INSERT INTO support_messages (telegram_id, username, first_name, text, created_at) VALUES (?,?,?,?,?)',
  ).run(
    String(telegramUser.id),
    telegramUser.username || '',
    telegramUser.first_name || '',
    text,
    at,
  );
  const admins = linkedTelegramAdmins();
  const who = [telegramUser.first_name || 'Пользователь', telegramUser.username ? `@${telegramUser.username}` : '']
    .filter(Boolean)
    .join(' ');
  for (const admin of admins) {
    await softCall('sendMessage', {
      chat_id: admin.telegramId,
      text: `📨 Сообщение из приложения\n\nОт: ${who} (ID ${telegramUser.id})\n\n${text}`,
    });
  }
  await softCall('sendMessage', {
    chat_id: telegramUser.id,
    text: 'Спасибо! Сообщение передано владельцу PARAHUB.',
  });
}

export async function handleTelegramAdminUpdate(update) {
  if (update.my_chat_member) {
    const membership = update.my_chat_member;
    const chat = membership.chat;
    const member = membership.new_chat_member;
    const actor = membership.from;
    const expectedBot = String(process.env.TELEGRAM_BOT_USERNAME || 'parahub_app').toLowerCase();
    const bot = member?.user;
    const addedByAdmin = actor && adminByTelegram(actor.id);
    if (
      chat?.type === 'channel' &&
      ['administrator', 'creator'].includes(member?.status) &&
      bot?.is_bot &&
      String(bot.username || '').toLowerCase() === expectedBot &&
      addedByAdmin
    ) {
      db.prepare(
        "INSERT INTO admin_bot_state (key, value) VALUES ('smm_telegram_channel_id', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      ).run(String(chat.id));
      console.log(`[admin-bot] SMM Telegram channel saved: ${chat.id}`);
    }
    return;
  }
  if (update.callback_query) {
    const callback = update.callback_query;
    const admin = adminByTelegram(callback.from?.id);
    if (!admin) {
      await softCall('answerCallbackQuery', { callback_query_id: callback.id, text: 'Нет доступа' });
      return;
    }
    if (String(callback.data || '').startsWith('mod:')) {
      await handleModerationCallback(callback, admin);
      return;
    }
    if (String(callback.data || '').startsWith('vmod:')) {
      await handleVideoModerationCallback(callback, admin);
      return;
    }
    if (String(callback.data || '').startsWith('support:')) {
      await handleSupportRead(callback);
    }
    return;
  }

  const message = update.message;
  if (!message || message.chat?.type !== 'private' || !message.from) return;
  const telegramUser = message.from;
  const chatId = message.chat.id;
  const text = String(message.text || '').trim();
  if (!text) return;

  const tokens = text.split(/\s+/);
  const command = tokens[0].split('@')[0].toLowerCase();
  let linked = adminByTelegram(telegramUser.id);

  if (command === '/start' && tokens[1]?.startsWith('admin_')) {
    const code = tokens[1].slice('admin_'.length);
    const linkedUser = await linkAdminByCode(telegramUser, code);
    if (linkedUser) {
      linked = adminByTelegram(telegramUser.id);
      await softCall('sendMessage', {
        chat_id: chatId,
        text: '✅ Telegram привязан к админке PARAHUB. Теперь сюда будут приходить сообщения пользователей и новые видео на проверку, а вы сможете одобрять и снимать анкеты.',
      });
      await sendAdminWelcome(chatId, telegramUser.first_name || '');
    } else {
      await softCall('sendMessage', {
        chat_id: chatId,
        text: 'Код привязки недействителен или истёк. Создайте новый код в админке на сайте parahub.ru/admin.',
      });
    }
    return;
  }

  if (command === '/profile' || command === '/me') {
    await sendUserProfile(chatId, telegramUser.id);
    return;
  }

  if (command === '/digest' || command === '/daily') {
    const linkedUser = db
      .prepare(
        "SELECT user_id FROM identities WHERE provider = 'telegram' AND provider_user_id = ? LIMIT 1",
      )
      .get(String(telegramUser.id));
    db.prepare(
      `INSERT INTO telegram_digest_subscriptions (telegram_id, user_id, created_at)
       VALUES (?,?,?)
       ON CONFLICT(telegram_id) DO UPDATE SET user_id = excluded.user_id`,
    ).run(String(telegramUser.id), linkedUser?.user_id || null, now());
    await sendDailyDigest(chatId, telegramUser.id, { fromCommand: true });
    return;
  }

  if (command === '/digest_off' || command === '/digestoff') {
    db.prepare('DELETE FROM telegram_digest_subscriptions WHERE telegram_id = ?').run(String(telegramUser.id));
    await softCall('sendMessage', {
      chat_id: chatId,
      text: 'Ежедневная подборка отключена. Включить снова: /digest.',
    });
    return;
  }

  if (await handlePulseBotCommand({ command, tokens, telegramUser, chatId })) return;

  if (!linked) {
    if (command === '/start' || command === '/help') {
      await sendSupportIntro(chatId);
      return;
    }
    if (text.startsWith('/')) {
      await sendSupportIntro(chatId);
      return;
    }
    await forwardSupportToAdmins(telegramUser, text);
    return;
  }

  const menu = new Map([
    ['📋 на проверке', 'pending'],
    ['📋 анкеты на проверке', 'pending'],
    ['🎬 видео на проверке', 'videos'],
    ['🎬 видео', 'videos'],
    ['✅ опубликованные', 'approved'],
    ['📊 статистика', 'stats'],
    ['💬 сообщения', 'inbox'],
    ['❓ помощь', 'help'],
  ]);
  const intent =
    command === '/pending'
      ? 'pending'
      : command === '/videos' || command === '/video'
        ? 'videos'
      : command === '/approved'
        ? 'approved'
        : command === '/stats'
          ? 'stats'
          : command === '/inbox'
            ? 'inbox'
            : command === '/help' || command === '/start'
              ? 'help'
              : menu.get(text.toLowerCase()) || '';

  if (intent === 'pending') await sendPending(chatId);
  else if (intent === 'videos') await sendPendingVideos(chatId);
  else if (intent === 'approved') await sendApproved(chatId);
  else if (intent === 'stats') await sendStats(chatId);
  else if (intent === 'inbox') await sendInbox(chatId);
  else if (intent === 'help') await sendAdminWelcome(chatId, telegramUser.first_name || '');
  else {
    await softCall('sendMessage', {
      chat_id: chatId,
      text: 'Выберите раздел на клавиатуре ниже или используйте /help.',
      reply_markup: menuKeyboard(),
    });
  }
}

let botStarted = false;
let botRunning = false;
let digestInterval = null;

export function startTelegramAdminBot() {
  if (botStarted || !botToken()) return false;
  botStarted = true;
  botRunning = true;
  if (!digestInterval) {
    digestInterval = setInterval(() => {
      void runDailyDigests();
    }, 15 * 60_000);
    digestInterval.unref?.();
    setTimeout(() => {
      void runDailyDigests();
    }, 45_000).unref?.();
  }
  (async () => {
    try {
      const previous = db.prepare("SELECT value FROM admin_bot_state WHERE key = 'last_update_id'").get();
      await softCall('deleteWebhook', { drop_pending_updates: !previous });
      if (!previous) {
        db.prepare("INSERT INTO admin_bot_state (key, value) VALUES ('last_update_id', '0')").run();
      }
    } catch (error) {
      console.warn(`[admin-bot] init: ${error.message}`);
    }
    let offset = Number(db.prepare("SELECT value FROM admin_bot_state WHERE key = 'last_update_id'").get()?.value || 0);
    while (botRunning) {
      try {
        const updates = await call(
          'getUpdates',
          {
            offset: offset ? offset + 1 : undefined,
            timeout: POLL_TIMEOUT_MS / 1000,
            allowed_updates: ['message', 'callback_query', 'my_chat_member'],
          },
          POLL_TIMEOUT_MS + 10_000,
        );
        for (const update of updates || []) {
          if (typeof update.update_id === 'number' && update.update_id > offset) {
            offset = update.update_id;
            db.prepare(
              "INSERT INTO admin_bot_state (key, value) VALUES ('last_update_id', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            ).run(String(offset));
          }
          try {
            await handleTelegramAdminUpdate(update);
          } catch (error) {
            console.warn(`[admin-bot] update: ${error.message}`);
          }
        }
      } catch (error) {
        console.warn(`[admin-bot] poll: ${error.message}`);
        await sleep(3000);
      }
    }
  })();
  return true;
}
