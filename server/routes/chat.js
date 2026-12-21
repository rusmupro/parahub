import { db, uid, now } from '../db.js';
import { config } from '../../config.js';
import { sendJson, readJson, badRequest, notFound, forbidden } from '../http.js';
import { requireUser, requireSubscription, validators, rateLimit } from '../auth.js';
import { conversationView, messageView } from '../serialize.js';
import { hasActiveSubscription } from '../db.js';

export function registerChatRoutes(router) {
  router.get('/api/conversations', async ({ res, user }) => {
    const me = requireUser(user);
    const rows = db
      .prepare(
        `SELECT * FROM conversations
          WHERE user_a = ? OR user_b = ?
          ORDER BY last_message_at DESC`,
      )
      .all(me.id, me.id);
    sendJson(res, 200, {
      items: rows.map((row) => conversationView(row, me.id)),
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
    const target = db.prepare('SELECT id, name FROM users WHERE id = ?').get(targetId);
    if (!target) throw notFound('Профиль не найден');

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
  return conversation;
}
