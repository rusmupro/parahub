import { randomBytes } from 'node:crypto';
import { db, now } from '../db.js';
import {
  badRequest,
  sendJson,
  readJson,
  notFound,
  forbidden,
  HttpError,
} from '../http.js';
import { requireAdmin, verifyPassword, createSession, validators, rateLimit } from '../auth.js';
import { meView } from '../serialize.js';
import {
  adminStats,
  moderationProfiles,
  recentProfiles,
  supportMessages,
  linkedTelegramAdmins,
} from '../adminData.js';

function botUsername() {
  return process.env.TELEGRAM_BOT_USERNAME || 'parahub_app';
}

export function registerAdminRoutes(router) {
  router.post('/api/admin/login', async ({ req, res, ip }) => {
    rateLimit(`admin-login:${ip}`, { limit: 10, windowMs: 10 * 60_000 });
    const body = await readJson(req);
    const email = validators.email(body.email);
    const password = String(body.password || '');
    const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
    if (!user || !verifyPassword(password, user.password_hash)) {
      throw new HttpError(401, 'invalid_credentials', 'Неверный e-mail или пароль');
    }
    if (!user.is_admin) throw forbidden('У этого аккаунта нет доступа к админке PARAHUB');
    db.prepare('UPDATE users SET last_seen_at = ? WHERE id = ?').run(now(), user.id);
    createSession(res, user.id, req.headers['user-agent']);
    sendJson(res, 200, meView(user));
  });

  router.get('/api/admin/overview', async ({ res, user }) => {
    requireAdmin(user);
    const stats = adminStats();
    const pending = moderationProfiles('pending', 30, 'ASC');
    const recent = recentProfiles(40);
    const feedback = supportMessages(30);
    const linked = linkedTelegramAdmins();
    sendJson(res, 200, {
      stats,
      pending,
      recent,
      feedback,
      telegram: {
        botUsername: botUsername(),
        linked,
      },
    });
  });

  router.post('/api/admin/users/:id/moderation', async ({ req, res, params, user }) => {
    const admin = requireAdmin(user);
    const body = await readJson(req);
    const status = String(body.status || '');
    if (!['pending', 'approved', 'rejected'].includes(status)) {
      throw badRequest('Некорректный статус модерации');
    }
    const target = db.prepare('SELECT id, name FROM users WHERE id = ?').get(params.id);
    if (!target) throw notFound('Анкета не найдена');
    const at = now();
    db.prepare(
      'UPDATE users SET moderation_status = ?, moderated_at = ?, moderated_by = ? WHERE id = ?',
    ).run(status, at, admin.id, target.id);
    db.prepare(
      'INSERT INTO moderation_log (user_id, admin_id, action, created_at) VALUES (?,?,?,?)',
    ).run(target.id, admin.id, status, at);
    sendJson(res, 200, { ok: true, id: target.id, moderationStatus: status });
  });

  router.post('/api/admin/telegram/link-code', async ({ res, user }) => {
    const admin = requireAdmin(user);
    const at = now();
    const code = randomBytes(6).toString('hex').toUpperCase();
    const expiresAt = at + 15 * 60_000;
    db.prepare('UPDATE admin_link_codes SET used_at = ? WHERE user_id = ? AND used_at IS NULL').run(at, admin.id);
    db.prepare('INSERT INTO admin_link_codes (code, user_id, created_at, expires_at) VALUES (?,?,?,?)').run(
      code,
      admin.id,
      at,
      expiresAt,
    );
    const username = botUsername();
    sendJson(res, 200, {
      code,
      expiresAt,
      botUsername: username,
      link: `https://t.me/${username}?start=admin_${code}`,
    });
  });

  router.post('/api/admin/telegram/unlink', async ({ req, res, user }) => {
    const admin = requireAdmin(user);
    const body = await readJson(req);
    const telegramId = String(body.telegramId || '');
    if (!telegramId) throw badRequest('Не указан Telegram');
    // Only links belonging to this administrator's own account are removed.
    db.prepare('DELETE FROM admin_telegram WHERE telegram_id = ? AND user_id = ?').run(telegramId, admin.id);
    sendJson(res, 200, { ok: true });
  });

  router.post('/api/admin/feedback/:id/read', async ({ res, params, user }) => {
    requireAdmin(user);
    const result = db.prepare('UPDATE support_messages SET read_at = ? WHERE id = ? AND read_at IS NULL').run(
      now(),
      Number(params.id),
    );
    if (!result.changes) {
      const exists = db.prepare('SELECT 1 AS x FROM support_messages WHERE id = ?').get(Number(params.id));
      if (!exists) throw notFound('Сообщение не найдено');
    }
    sendJson(res, 200, { ok: true });
  });
}
