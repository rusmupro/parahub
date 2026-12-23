import { db, now } from '../db.js';
import { sendJson, readJson, badRequest, notFound, forbidden } from '../http.js';
import { requireUser, rateLimit } from '../auth.js';
import { requireAdminUnlocked } from '../adminAuth.js';
import {
  REPORT_REASONS,
  REPORT_REASON_IDS,
  toggleBlock,
  createReport,
  adminReports,
  hasBlocked,
} from '../safety.js';

export function registerSafetyRoutes(router) {
  router.post('/api/users/:id/block', async ({ res, params, user }) => {
    const me = requireUser(user);
    if (me.id === params.id) throw badRequest('Нельзя заблокировать себя');
    const target = db.prepare('SELECT id FROM users WHERE id = ?').get(params.id);
    if (!target) throw notFound('Профиль не найден');
    rateLimit(`block:${me.id}`, { limit: 30, windowMs: 60_000 });
    const result = toggleBlock(me.id, params.id);
    sendJson(res, 200, { ...result, targetId: params.id });
  });

  router.post('/api/users/:id/report', async ({ req, res, params, user }) => {
    const me = requireUser(user);
    if (me.id === params.id) throw badRequest('Нельзя пожаловаться на себя');
    const target = db.prepare('SELECT id FROM users WHERE id = ?').get(params.id);
    if (!target) throw notFound('Профиль не найден');
    rateLimit(`report:${me.id}`, { limit: 20, windowMs: 10 * 60_000 });
    const body = await readJson(req);
    if (!REPORT_REASON_IDS.includes(body.reason)) throw badRequest('Выберите причину жалобы');
    const comment = String(body.comment || '').trim().slice(0, 500);
    const result = createReport(me.id, params.id, { reason: body.reason, comment });
    sendJson(res, 200, { reported: true, id: result.id });
  });

  router.get('/api/admin/reports', async ({ req, res, user, url }) => {
    requireAdminUnlocked(req, user);
    sendJson(res, 200, adminReports(url.searchParams.get('status') || 'open'));
  });

  router.post('/api/admin/reports/:id/resolve', async ({ req, res, user, params }) => {
    const admin = requireAdminUnlocked(req, user);
    const body = await readJson(req);
    const report = db.prepare('SELECT * FROM reports WHERE id = ?').get(params.id);
    if (!report) throw notFound('Жалоба не найдена');
    const dismiss = body.action === 'dismiss';
    const at = now();
    db.prepare('UPDATE reports SET status = ?, resolved_at = ?, resolved_by = ? WHERE id = ?').run(
      dismiss ? 'dismissed' : 'resolved',
      at,
      admin.id,
      report.id,
    );
    if (body.hideUser === true) {
      db.prepare("UPDATE users SET moderation_status = 'rejected', moderated_at = ?, moderated_by = ? WHERE id = ?").run(at, admin.id, report.target_user_id);
    }
    sendJson(res, 200, { ok: true, status: dismiss ? 'dismissed' : 'resolved', hidden: body.hideUser === true });
  });
}
