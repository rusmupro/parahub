import { db, now } from '../db.js';
import { sendJson, readJson } from '../http.js';

export function registerAnalyticsRoutes(router) {
  router.post('/api/visit', async ({ req, res }) => {
    const body = await readJson(req).catch(() => ({}));
    const visitorId = String(body.visitorId || '').trim().slice(0, 80);
    if (!/^[a-zA-Z0-9-]{16,80}$/.test(visitorId)) {
      sendJson(res, 200, { ok: false });
      return;
    }
    const at = now();
    const day = new Date(at).toISOString().slice(0, 10);
    const source = String(body.source || '')
      .replace(/[\u0000-\u001f]/g, '')
      .trim()
      .slice(0, 60);
    db.prepare('INSERT OR IGNORE INTO analytics_visits (visitor_id, day, created_at, source) VALUES (?,?,?,?)').run(
      visitorId,
      day,
      at,
      source,
    );
    sendJson(res, 200, { ok: true });
  });
}
