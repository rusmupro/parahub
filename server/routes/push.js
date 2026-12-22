import { db, uid, now } from '../db.js';
import { sendJson, readJson, badRequest } from '../http.js';
import { requireUser } from '../auth.js';
import { vapidPublicKey, notifyUser } from '../notifications.js';

export function registerPushRoutes(router) {
  router.get('/api/push/config', async ({ res }) => {
    sendJson(res, 200, { enabled: true, publicKey: vapidPublicKey() });
  });

  router.post('/api/push/subscribe', async ({ req, res, user }) => {
    const me = requireUser(user);
    const body = await readJson(req);
    const subscription = body.subscription || {};
    const endpoint = String(subscription.endpoint || '').trim();
    const p256dh = String(subscription.keys?.p256dh || '').trim();
    const auth = String(subscription.keys?.auth || '').trim();
    if (!endpoint.startsWith('https://') || !p256dh || !auth) {
      throw badRequest('Некорректная подписка на уведомления');
    }
    const at = now();
    const existing = db.prepare('SELECT id, user_id FROM push_subscriptions WHERE endpoint = ?').get(endpoint);
    const userAgent = String(req.headers?.['user-agent'] || '').slice(0, 400);
    if (existing) {
      db.prepare(
        `UPDATE push_subscriptions
            SET user_id = ?, p256dh = ?, auth = ?, user_agent = ?, updated_at = ?, failure_count = 0
          WHERE id = ?`,
      ).run(me.id, p256dh, auth, userAgent, at, existing.id);
    } else {
      db.prepare(
        `INSERT INTO push_subscriptions
          (id, user_id, endpoint, p256dh, auth, user_agent, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?)`,
      ).run(uid(), me.id, endpoint, p256dh, auth, userAgent, at, at);
    }
    sendJson(res, 200, { subscribed: true });
  });

  router.post('/api/push/unsubscribe', async ({ req, res, user }) => {
    const me = requireUser(user);
    const body = await readJson(req);
    const endpoint = String(body.endpoint || '').trim();
    if (!endpoint) throw badRequest('Не указана подписка');
    db.prepare('DELETE FROM push_subscriptions WHERE endpoint = ? AND user_id = ?').run(endpoint, me.id);
    sendJson(res, 200, { subscribed: false });
  });

  router.post('/api/push/test', async ({ res, user }) => {
    const me = requireUser(user);
    const result = await notifyUser(me.id, {
      title: 'PARAHUB на связи 👋',
      body: 'Push-уведомления работают. Новые лайки и сообщения больше не потеряются.',
      url: '/app#/me',
      tag: 'push-test',
      dedupe: 'push-test',
      onlyPush: true,
    });
    sendJson(res, 200, { ok: result.push > 0, sent: result.push });
  });
}
