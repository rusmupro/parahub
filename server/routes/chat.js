import fs from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { db, uid, now } from '../db.js';
import { config } from '../../config.js';
import { sendJson, readJson, badRequest, notFound, forbidden, HttpError, sendFile } from '../http.js';
import { requireUser, requireSubscription, validators, rateLimit } from '../auth.js';
import { conversationView, messageView } from '../serialize.js';
import { hasActiveSubscription } from '../db.js';
import { notifyNewMessage } from '../notifications.js';
import { isBlockedBetween } from '../safety.js';

const CHAT_MEDIA_ROOT = path.join(config.dataDir, 'chat-media');
const CHAT_MEDIA_TYPES = {
  voice: { 'audio/webm': 'weba', 'audio/ogg': 'ogg', 'audio/mp4': 'm4a' },
  circle: { 'video/webm': 'webm', 'video/mp4': 'mp4' },
};
const CHAT_MEDIA_SOURCES = { voice: 'chat-voice', circle: 'chat-circle' };

export function registerChatRoutes(router) {
  fs.mkdirSync(path.join(CHAT_MEDIA_ROOT, 'voice'), { recursive: true });
  fs.mkdirSync(path.join(CHAT_MEDIA_ROOT, 'circle'), { recursive: true });

  router.get('/api/conversations', async ({ res, user }) => {
    const me = requireUser(user);
    const rows = db
      .prepare(
        `SELECT * FROM conversations
          WHERE user_a = ? OR user_b = ?
          ORDER BY last_message_at DESC`,
      )
      .all(me.id, me.id);
    const visibleRows = rows.filter((row) => !isBlockedBetween(me.id, row.user_a === me.id ? row.user_b : row.user_a));
    sendJson(res, 200, {
      items: visibleRows.map((row) => conversationView(row, me.id)),
      capabilities: {
        canMessage: Boolean(hasActiveSubscription(me.id)),
        messagesRequireSubscription: config.monetization.messagesRequireSubscription,
      },
    });
  });

  router.post('/api/conversations', async ({ req, res, user }) => {
    const me = requireUser(user);
    const body = await readJson(req);
    const targetId = String(body.userId || '');
    if (!targetId) throw badRequest('Не указан пользователь');
    if (targetId === me.id) throw badRequest('Нельзя начать диалог с собой');
    const target = db
      .prepare('SELECT id, name, moderation_status FROM users WHERE id = ?')
      .get(targetId);
    if (!target) throw notFound('Профиль не найден');
    if (target.moderation_status !== 'approved') throw notFound('Профиль не найден');
    if (isBlockedBetween(me.id, targetId)) throw forbidden('Пользователь недоступен');

    const [a, b] = [me.id, targetId].sort();
    const existing = db.prepare('SELECT * FROM conversations WHERE user_a = ? AND user_b = ?').get(a, b);
    if (existing) {
      sendJson(res, 200, { conversation: conversationView(existing, me.id), created: false });
      return;
    }

    // Opening a dialogue is part of messaging, so the paywall applies here too.
    if (config.monetization.messagesRequireSubscription) requireSubscription(me);

    const id = uid();
    const at = now();
    db.prepare('INSERT INTO conversations (id, user_a, user_b, created_at, last_message_at) VALUES (?,?,?,?,?)').run(
      id,
      a,
      b,
      at,
      at,
    );
    sendJson(res, 201, {
      conversation: conversationView(db.prepare('SELECT * FROM conversations WHERE id = ?').get(id), me.id),
      created: true,
    });
  });

  router.get('/api/conversations/:id', async ({ res, params, user }) => {
    const me = requireUser(user);
    const conversation = loadConversation(params.id, me.id);
    const messages = db
      .prepare('SELECT * FROM messages WHERE conversation_id = ? ORDER BY created_at ASC LIMIT 200')
      .all(conversation.id);
    sendJson(res, 200, {
      conversation: conversationView(conversation, me.id),
      messages: messages.map((row) => messageView(row, me.id)),
      capabilities: { canMessage: Boolean(hasActiveSubscription(me.id)) },
    });
  });

  router.get('/api/messages/:id/media', async ({ req, res, params, user }) => {
    const me = requireUser(user);
    const row = db
      .prepare(
        `SELECT m.*, c.user_a, c.user_b
           FROM messages m
           JOIN conversations c ON c.id = m.conversation_id
          WHERE m.id = ?`,
      )
      .get(params.id);
    if (!row) throw notFound('Сообщение не найдено');
    if (row.user_a !== me.id && row.user_b !== me.id) throw forbidden('Это чужой диалог');
    if (!row.media_file || !['voice', 'circle'].includes(row.kind)) throw notFound('Вложение не найдено');
    const filePath = path.join(CHAT_MEDIA_ROOT, row.kind, path.basename(row.media_file));
    await sendFile(req, res, filePath, { cacheControl: 'private, max-age=3600' });
  });

  router.post('/api/conversations/:id/messages', async ({ req, res, params, user }) => {
    const me = requireUser(user);
    const conversation = loadConversation(params.id, me.id);
    const body = await readJson(req);
    const text = validators.text(body.text, { min: 1, max: config.limits.maxMessageLength, field: 'Сообщение' });

    // 🔒 The whole monetisation model in one line.
    if (config.monetization.messagesRequireSubscription) requireSubscription(me);
    rateLimit(`msg:${me.id}`, { limit: 30, windowMs: 60_000 });

    const id = uid();
    const at = now();
    db.prepare('INSERT INTO messages (id, conversation_id, sender_id, body, created_at) VALUES (?,?,?,?,?)').run(
      id,
      conversation.id,
      me.id,
      text,
      at,
    );
    db.prepare('UPDATE conversations SET last_message_at = ? WHERE id = ?').run(at, conversation.id);
    const recipientId = conversation.user_a === me.id ? conversation.user_b : conversation.user_a;
    void notifyNewMessage(recipientId, me, conversation.id, 'text', text);
    sendJson(res, 201, {
      message: messageView(db.prepare('SELECT * FROM messages WHERE id = ?').get(id), me.id),
      conversation: conversationView(
        db.prepare('SELECT * FROM conversations WHERE id = ?').get(conversation.id),
        me.id,
      ),
    });
  });

  /**
   * Voice notes and video circles are recorded in the app and sent as a raw
   * MediaRecorder blob. Duration is bounded on the server; the short-lived
   * media URL is only readable by the two participants of the dialog.
   */
  router.post('/api/conversations/:id/messages/media', async ({ req, res, params, url, user }) => {
    const me = requireUser(user);
    const conversation = loadConversation(params.id, me.id);
    const kind = String(url.searchParams.get('kind') || '').toLowerCase();
    const types = CHAT_MEDIA_TYPES[kind];
    if (!types) throw badRequest('Неизвестный тип вложения');
    if (config.monetization.messagesRequireSubscription) requireSubscription(me);

    const contentType = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
    const ext = types[contentType];
    if (!ext) {
      throw new HttpError(415, 'chat_media_type', 'Этот формат не поддерживается. Запишите сообщение в приложении.');
    }
    if (String(req.headers['x-parahub-source'] || '').toLowerCase() !== CHAT_MEDIA_SOURCES[kind]) {
      throw new HttpError(415, 'chat_media_source', 'Вложение должно быть записано в приложении');
    }

    const maxSeconds = kind === 'voice' ? config.limits.maxVoiceSeconds : config.limits.maxCircleSeconds;
    const maxBytes = kind === 'voice' ? config.limits.maxVoiceBytes : config.limits.maxCircleBytes;
    const durationSec = Number(url.searchParams.get('duration'));
    if (!Number.isFinite(durationSec) || durationSec <= 0) throw badRequest('Не указана длительность');
    if (durationSec > maxSeconds + 0.75) {
      throw badRequest(kind === 'voice' ? 'Голосовое — не длиннее минуты' : 'Видео-кружок — не длиннее минуты');
    }
    const declared = Number(req.headers['content-length']);
    if (!Number.isFinite(declared) || declared <= 0) throw badRequest('Не указан размер файла');
    if (declared > maxBytes) {
      throw new HttpError(
        413,
        'file_too_large',
        kind === 'voice' ? 'Голосовое больше 16 МБ' : 'Видео-кружок больше 48 МБ',
      );
    }
    rateLimit(`msg-media:${me.id}`, { limit: 12, windowMs: 60_000 });

    const dir = path.join(CHAT_MEDIA_ROOT, kind);
    fs.mkdirSync(dir, { recursive: true });
    const tmp = path.join(dir, `.upload-${uid()}.part`);
    const finalName = `${me.id}-${uid()}.${ext}`;
    const finalPath = path.join(dir, finalName);

    let written = 0;
    try {
      await pipeline(
        req,
        async function* count(source) {
          for await (const chunk of source) {
            written += chunk.length;
            if (written > maxBytes) {
              throw new HttpError(
                413,
                'file_too_large',
                kind === 'voice' ? 'Голосовое больше 16 МБ' : 'Видео-кружок больше 48 МБ',
              );
            }
            yield chunk;
          }
        },
        fs.createWriteStream(tmp),
      );
    } catch (error) {
      await fs.promises.rm(tmp, { force: true });
      throw error;
    }
    if (written < 256) {
      await fs.promises.rm(tmp, { force: true });
      throw badRequest('Файл слишком мал или повреждён');
    }

    const head = Buffer.alloc(16);
    const fd = await fs.promises.open(tmp, 'r');
    try {
      await fd.read(head, 0, 16, 0);
    } finally {
      await fd.close();
    }
    const isWebm = head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3;
    const isOgg = head.subarray(0, 4).toString('latin1') === 'OggS';
    const isMp4 = head.subarray(4, 8).toString('latin1') === 'ftyp';
    const signatureOk =
      ((ext === 'webm' || ext === 'weba') && isWebm) ||
      (ext === 'ogg' && isOgg) ||
      ((ext === 'm4a' || ext === 'mp4') && isMp4);
    if (!signatureOk) {
      await fs.promises.rm(tmp, { force: true });
      throw badRequest('Содержимое файла не похоже на голосовое сообщение или видео');
    }
    await fs.promises.rename(tmp, finalPath);

    const id = uid();
    const at = now();
    try {
      db.prepare(
        `INSERT INTO messages (id, conversation_id, sender_id, body, kind, media_file, duration_ms, created_at)
         VALUES (?,?,?,?,?,?,?,?)`,
      ).run(
        id,
        conversation.id,
        me.id,
        '',
        kind,
        finalName,
        Math.round(Math.min(durationSec, maxSeconds) * 1000),
        at,
      );
      db.prepare('UPDATE conversations SET last_message_at = ? WHERE id = ?').run(at, conversation.id);
      const recipientId = conversation.user_a === me.id ? conversation.user_b : conversation.user_a;
      void notifyNewMessage(recipientId, me, conversation.id, kind, '');
    } catch (error) {
      await fs.promises.rm(finalPath, { force: true });
      throw error;
    }

    sendJson(res, 201, {
      message: messageView(db.prepare('SELECT * FROM messages WHERE id = ?').get(id), me.id),
      conversation: conversationView(
        db.prepare('SELECT * FROM conversations WHERE id = ?').get(conversation.id),
        me.id,
      ),
    });
  });

  router.post('/api/conversations/:id/read', async ({ res, params, user }) => {
    const me = requireUser(user);
    const conversation = loadConversation(params.id, me.id);
    db.prepare(
      'UPDATE messages SET read_at = ? WHERE conversation_id = ? AND sender_id != ? AND read_at IS NULL',
    ).run(now(), conversation.id, me.id);
    sendJson(res, 200, { ok: true });
  });
}

function loadConversation(id, viewerId) {
  const conversation = db.prepare('SELECT * FROM conversations WHERE id = ?').get(id);
  if (!conversation) throw notFound('Диалог не найден');
  if (conversation.user_a !== viewerId && conversation.user_b !== viewerId) {
    throw forbidden('Это чужой диалог');
  }
  const otherId = conversation.user_a === viewerId ? conversation.user_b : conversation.user_a;
  if (isBlockedBetween(viewerId, otherId)) throw forbidden('Диалог недоступен: пользователь заблокирован');
  return conversation;
}
