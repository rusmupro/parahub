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
import {
  requireAdminUnlocked,
  createAdminSession,
  clearAdminSession,
  ADMIN_SESSION_TTL_MS,
} from '../adminAuth.js';
import { meView } from '../serialize.js';
import { notifyModerationResult } from '../notifications.js';
import {
  adminStats,
  adminAnalytics,
  moderationProfiles,
  recentProfiles,
  moderationVideos,
  recentVideos,
  supportMessages,
  linkedTelegramAdmins,
} from '../adminData.js';
import { PROMO_KINDS, createPromoCode, listPromoCodes, revokePromoCode } from '../promoCodes.js';
import {
  registrationOptions,
  verifyRegistration,
  authenticationOptions,
  verifyAuthentication,
  listPasskeys,
  removePasskey,
} from '../webauthn.js';
import {
  smmConnections,
  listSmmPosts,
  saveSmmDraft,
  publishSmmPost,
  createSmmAgentPost,
  approveSmmAgentPost,
} from '../smm.js';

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
    const adminExpiresAt = createAdminSession(res, user.id);
    sendJson(res, 200, { ...meView(user), adminExpiresAt });
  });

  // An already authenticated admin still has to re-enter the password to
  // unlock /admin. The ordinary 30-day app session does not grant admin API.
  router.post('/api/admin/unlock', async ({ req, res, ip, user }) => {
    const admin = requireAdmin(user);
    rateLimit(`admin-unlock:${ip}:${admin.id}`, { limit: 8, windowMs: 10 * 60_000 });
    const body = await readJson(req);
    const password = String(body.password || '');
    if (!verifyPassword(password, admin.password_hash)) {
      throw new HttpError(401, 'invalid_password', 'Неверный пароль владельца');
    }
    const adminExpiresAt = createAdminSession(res, admin.id);
    sendJson(res, 200, { ok: true, adminExpiresAt });
  });

  router.post('/api/admin/lock', async ({ req, res }) => {
    clearAdminSession(req, res);
    sendJson(res, 200, { ok: true });
  });

  router.post('/api/admin/passkeys/authentication/options', async ({ res, ip }) => {
    rateLimit(`passkey-options:${ip}`, { limit: 60, windowMs: 60_000 });
    sendJson(res, 200, authenticationOptions());
  });

  router.post('/api/admin/passkeys/authentication/verify', async ({ req, res, ip }) => {
    rateLimit(`passkey-verify:${ip}`, { limit: 30, windowMs: 60_000 });
    const body = await readJson(req);
    const user = verifyAuthentication(body.challengeId, body.credential);
    createSession(res, user.id, req.headers['user-agent']);
    const adminExpiresAt = createAdminSession(res, user.id);
    sendJson(res, 200, { ...meView(user), passkey: true, adminExpiresAt });
  });

  router.post('/api/admin/passkeys/registration/options', async ({ req, res, user }) => {
    const { admin } = requireAdminUnlocked(req, user);
    sendJson(res, 200, registrationOptions(admin));
  });

  router.post('/api/admin/passkeys/registration/verify', async ({ req, res, user }) => {
    const { admin } = requireAdminUnlocked(req, user);
    const body = await readJson(req);
    const passkey = verifyRegistration(admin, body.challengeId, body.credential, body.name);
    sendJson(res, 201, { ok: true, passkey });
  });

  router.delete('/api/admin/passkeys/:id', async ({ req, res, params, user }) => {
    const { admin } = requireAdminUnlocked(req, user);
    removePasskey(admin.id, params.id);
    sendJson(res, 200, { ok: true });
  });

  router.get('/api/admin/overview', async ({ req, res, user }) => {
    const guard = requireAdminUnlocked(req, user);
    const stats = adminStats();
    const pending = moderationProfiles('pending', 30, 'ASC');
    const recent = recentProfiles(40);
    const feedback = supportMessages(30);
    const linked = linkedTelegramAdmins();
    sendJson(res, 200, {
      admin: {
        expiresAt: guard.adminExpiresAt,
        ttlSeconds: ADMIN_SESSION_TTL_MS / 1000,
        passkeys: listPasskeys(guard.admin.id),
      },
      stats,
      analytics: adminAnalytics(),
      pending,
      recent,
      pendingVideos: moderationVideos('pending', 30, 'ASC'),
      recentVideos: recentVideos(30),
      promos: listPromoCodes(100),
      promoKinds: Object.values(PROMO_KINDS).map(({ id, label, description }) => ({ id, label, description })),
      feedback,
      telegram: {
        botUsername: botUsername(),
        linked,
      },
    });
  });

  router.post('/api/admin/users/:id/moderation', async ({ req, res, params, user }) => {
    const { admin } = requireAdminUnlocked(req, user);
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
    if (status === 'approved' || status === 'rejected') {
      void notifyModerationResult(target.id, { kind: 'profile', status });
    }
    sendJson(res, 200, { ok: true, id: target.id, moderationStatus: status });
  });

  router.post('/api/admin/videos/:id/moderation', async ({ req, res, params, user }) => {
    const { admin } = requireAdminUnlocked(req, user);
    const body = await readJson(req);
    const status = String(body.status || '');
    if (!['pending', 'approved', 'rejected'].includes(status)) {
      throw badRequest('Некорректный статус модерации видео');
    }
    const video = db.prepare('SELECT id, user_id FROM videos WHERE id = ?').get(params.id);
    if (!video) throw notFound('Видео не найдено');
    const at = now();
    const note = String(body.note || '').trim().slice(0, 500);
    db.prepare(
      'UPDATE videos SET moderation_status = ?, moderated_at = ?, moderated_by = ?, moderation_note = ? WHERE id = ?',
    ).run(status, at, admin.id, note, video.id);
    db.prepare(
      'INSERT INTO video_moderation_log (video_id, admin_id, action, note, created_at) VALUES (?,?,?,?,?)',
    ).run(video.id, admin.id, status, note, at);
    if (status === 'approved' || status === 'rejected') {
      void notifyModerationResult(video.user_id, { kind: 'video', status, note });
    }
    sendJson(res, 200, { ok: true, id: video.id, moderationStatus: status });
  });

  router.post('/api/admin/telegram/link-code', async ({ req, res, user }) => {
    const { admin } = requireAdminUnlocked(req, user);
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
    const { admin } = requireAdminUnlocked(req, user);
    const body = await readJson(req);
    const telegramId = String(body.telegramId || '');
    if (!telegramId) throw badRequest('Не указан Telegram');
    // Only links belonging to this administrator's own account are removed.
    db.prepare('DELETE FROM admin_telegram WHERE telegram_id = ? AND user_id = ?').run(telegramId, admin.id);
    sendJson(res, 200, { ok: true });
  });

  router.post('/api/admin/feedback/:id/read', async ({ req, res, params, user }) => {
    requireAdminUnlocked(req, user);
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

  router.post('/api/admin/promo-codes', async ({ req, res, user }) => {
    const { admin } = requireAdminUnlocked(req, user);
    const body = await readJson(req);
    const promo = createPromoCode(body.kind, admin.id);
    sendJson(res, 201, { promo });
  });

  router.post('/api/admin/promo-codes/:id/revoke', async ({ req, res, params, user }) => {
    const { admin } = requireAdminUnlocked(req, user);
    const promo = revokePromoCode(params.id, admin.id);
    sendJson(res, 200, { promo });
  });

  // SMM studio: the owner writes (or dictates) a post, chooses destinations
  // and publishes through official Telegram / VK / Instagram APIs.
  router.get('/api/admin/smm', async ({ req, res, user }) => {
    requireAdminUnlocked(req, user);
    sendJson(res, 200, {
      connections: await smmConnections(),
      posts: listSmmPosts(24),
    });
  });

  router.post('/api/admin/smm/drafts', async ({ req, res, user }) => {
    const { admin } = requireAdminUnlocked(req, user);
    const body = await readJson(req);
    const post = saveSmmDraft({
      text: body.text,
      mediaUrl: body.mediaUrl,
      adminId: admin.id,
    });
    sendJson(res, 201, { post });
  });

  router.post('/api/admin/smm/agent/generate', async ({ req, res, user }) => {
    const { admin } = requireAdminUnlocked(req, user);
    rateLimit(`admin-smm-agent:${admin.id}`, { limit: 20, windowMs: 10 * 60_000 });
    const body = await readJson(req);
    const post = await createSmmAgentPost({
      brief: body.brief,
      format: body.format,
      adminId: admin.id,
    });
    sendJson(res, 201, { post });
  });

  router.post('/api/admin/smm/agent/approve', async ({ req, res, user }) => {
    const { admin } = requireAdminUnlocked(req, user);
    const body = await readJson(req);
    const post = await approveSmmAgentPost({ id: body.id, text: body.text, adminId: admin.id });
    sendJson(res, 200, { post });
  });

  router.post('/api/admin/smm/publish', async ({ req, res, user }) => {
    const { admin } = requireAdminUnlocked(req, user);
    rateLimit(`admin-smm:${admin.id}`, { limit: 30, windowMs: 10 * 60_000 });
    const body = await readJson(req);
    const post = await publishSmmPost({
      text: body.text,
      networks: Array.isArray(body.networks) ? body.networks : [],
      mediaUrl: body.mediaUrl,
      adminId: admin.id,
      postId: body.postId || '',
    });
    sendJson(res, 200, { post });
  });
}
