import { db, uid, now } from '../db.js';
import { sendJson, readJson, badRequest, notFound, HttpError } from '../http.js';
import { requireUser, validators, rateLimit } from '../auth.js';
import { SHOWCASE_CATEGORY_IDS } from '../showcase.js';
import { videoView } from '../serialize.js';

const REQUEST_TTL_MS = 14 * 86_400_000;
const REQUEST_LIMIT = 3;

db.exec(`
  CREATE TABLE IF NOT EXISTS requests (
    id         TEXT PRIMARY KEY,
    user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title      TEXT NOT NULL,
    body       TEXT NOT NULL,
    city       TEXT NOT NULL,
    category   TEXT NOT NULL DEFAULT '',
    status     TEXT NOT NULL DEFAULT 'active',
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_requests_active ON requests(status, expires_at, created_at);
  CREATE TABLE IF NOT EXISTS request_responses (
    id         TEXT PRIMARY KEY,
    request_id TEXT NOT NULL REFERENCES requests(id) ON DELETE CASCADE,
    user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    body       TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    UNIQUE (request_id, user_id)
  );
  CREATE INDEX IF NOT EXISTS idx_request_responses_request ON request_responses(request_id, created_at);
`);

function requestView(row, viewer) {
  return {
    id: row.id,
    title: row.title,
    body: row.body,
    city: row.city,
    category: row.category || '',
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    isOwn: Boolean(viewer && row.user_id === viewer.id),
    responded: Boolean(
      viewer &&
        db.prepare('SELECT 1 AS x FROM request_responses WHERE request_id = ? AND user_id = ?').get(row.id, viewer.id),
    ),
    responseCount: db.prepare('SELECT COUNT(*) AS c FROM request_responses WHERE request_id = ?').get(row.id).c,
    user: {
      id: row.user_id,
      name: row.author_name,
      age: row.author_age,
      city: row.author_city || row.city,
    },
  };
}

const requestSelect = `
  SELECT r.*, u.name AS author_name, u.age AS author_age, u.city AS author_city
    FROM requests r
    JOIN users u ON u.id = r.user_id`;

export function registerRequestRoutes(router) {
  router.get('/api/requests', async ({ res, url, user }) => {
    const limit = Math.min(30, Math.max(1, Math.floor(Number(url.searchParams.get('limit')) || 20)));
    const offset = Math.max(0, Math.floor(Number(url.searchParams.get('cursor')) || 0));
    const city = String(url.searchParams.get('city') || '').trim().slice(0, 60);
    const category = String(url.searchParams.get('category') || '').trim();
    const where = ["r.status = 'active'", 'r.expires_at > ?', "u.moderation_status = 'approved'", 'u.is_demo = 0'];
    const params = [now()];
    if (city) {
      where.push('r.city = ?');
      params.push(city);
    }
    if (category && SHOWCASE_CATEGORY_IDS.includes(category)) {
      where.push('r.category = ?');
      params.push(category);
    }
    const rows = db
      .prepare(`${requestSelect} WHERE ${where.join(' AND ')} ORDER BY r.created_at DESC, r.id DESC LIMIT ? OFFSET ?`)
      .all(...params, limit, offset);
    const total = db
      .prepare(`SELECT COUNT(*) AS c FROM requests r JOIN users u ON u.id = r.user_id WHERE ${where.join(' AND ')}`)
      .get(...params).c;
    sendJson(res, 200, {
      items: rows.map((row) => requestView(row, user)),
      nextCursor: rows.length === limit ? String(offset + limit) : null,
      total,
    });
  });

  router.post('/api/requests', async ({ req, res, user, ip }) => {
    const me = requireUser(user);
    rateLimit(`request:create:${me.id}`, { limit: 8, windowMs: 24 * 60 * 60_000 });
    rateLimit(`request:create:ip:${ip}`, { limit: 30, windowMs: 24 * 60 * 60_000 });
    const body = await readJson(req);
    const title = validators.text(body.title, { min: 5, max: 80, field: 'Запрос' });
    const details = validators.text(body.body, { min: 10, max: 400, field: 'Подробности' });
    const city = validators.text(body.city || me.city || '', { min: 2, max: 60, field: 'Город' });
    const category = String(body.category || '').trim();
    if (category && !SHOWCASE_CATEGORY_IDS.includes(category)) throw badRequest('Некорректная категория запроса');
    const active = db
      .prepare("SELECT COUNT(*) AS c FROM requests WHERE user_id = ? AND status = 'active' AND expires_at > ?")
      .get(me.id, now()).c;
    if (active >= REQUEST_LIMIT) throw new HttpError(429, 'request_limit', 'У вас уже три активных запроса');
    const id = uid();
    const createdAt = now();
    const expiresAt = createdAt + REQUEST_TTL_MS;
    db.prepare(
      `INSERT INTO requests (id, user_id, title, body, city, category, status, created_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?)`,
    ).run(id, me.id, title, details, city, category, createdAt, expiresAt);
    const row = db.prepare(`${requestSelect} WHERE r.id = ?`).get(id);
    sendJson(res, 201, { request: requestView(row, me) });
  });

  router.delete('/api/requests/:id', async ({ res, params, user }) => {
    const me = requireUser(user);
    const request = db.prepare('SELECT * FROM requests WHERE id = ?').get(params.id);
    if (!request) throw notFound('Запрос не найден');
    if (request.user_id !== me.id && !me.is_admin) throw new HttpError(403, 'not_owner', 'Можно удалить только свой запрос');
    db.prepare("UPDATE requests SET status = 'withdrawn' WHERE id = ?").run(request.id);
    sendJson(res, 200, { ok: true });
  });

  router.get('/api/requests/:id/responses', async ({ res, params, user }) => {
    const me = requireUser(user);
    const request = db.prepare('SELECT * FROM requests WHERE id = ?').get(params.id);
    if (!request) throw notFound('Запрос не найден');
    let rows;
    if (request.user_id === me.id || me.is_admin) {
      rows = db
        .prepare(
          `SELECT r.*, u.name, u.age, u.city FROM request_responses r JOIN users u ON u.id = r.user_id
            WHERE r.request_id = ? ORDER BY r.created_at ASC`,
        )
        .all(request.id);
    } else {
      rows = db
        .prepare(
          `SELECT r.*, u.name, u.age, u.city FROM request_responses r JOIN users u ON u.id = r.user_id
            WHERE r.request_id = ? AND r.user_id = ? ORDER BY r.created_at ASC`,
        )
        .all(request.id, me.id);
    }
    sendJson(res, 200, {
      items: rows.map((row) => {
        const videoRow = db
          .prepare(
            `SELECT * FROM videos
              WHERE user_id = ? AND is_primary = 1 AND moderation_status = 'approved'
              ORDER BY created_at DESC LIMIT 1`,
          )
          .get(row.user_id);
        const media = videoRow ? videoView(videoRow) : null;
        return {
          id: row.id,
          body: row.body,
          createdAt: row.created_at,
          mine: row.user_id === me.id,
          user: { id: row.user_id, name: row.name, age: row.age, city: row.city || '' },
          video: media ? { url: media.url, poster: media.poster, durationMs: media.durationMs } : null,
        };
      }),
    });
  });

  router.post('/api/requests/:id/responses', async ({ req, res, params, user }) => {
    const me = requireUser(user);
    rateLimit(`request:reply:${me.id}`, { limit: 30, windowMs: 60 * 60_000 });
    const request = db.prepare('SELECT * FROM requests WHERE id = ?').get(params.id);
    if (!request || request.status !== 'active' || request.expires_at <= now()) throw notFound('Запрос уже закрыт');
    if (request.user_id === me.id) throw badRequest('Нельзя откликнуться на собственный запрос');
    const body = await readJson(req);
    const message = validators.text(body.message, { min: 2, max: 280, field: 'Отклик' });
    const existing = db.prepare('SELECT id FROM request_responses WHERE request_id = ? AND user_id = ?').get(request.id, me.id);
    if (existing) throw new HttpError(409, 'already_responded', 'Вы уже откликнулись на этот запрос');
    db.prepare('INSERT INTO request_responses (id, request_id, user_id, body, created_at) VALUES (?, ?, ?, ?, ?)').run(
      uid(),
      request.id,
      me.id,
      message,
      now(),
    );
    sendJson(res, 201, { ok: true });
  });
}
