import { db, now } from '../db.js';
import { sendJson, readJson, badRequest } from '../http.js';
import { requireUser, validators, rateLimit } from '../auth.js';
import { videoView } from '../serialize.js';

const DAY = 86_400_000;
const MSK_OFFSET = 3 * 60 * 60 * 1000;
const THEMES = [
  'Покажи свой город одной фразой',
  '10 секунд, которые смешат тебя',
  'Покажи, что ты умеешь, не словами',
  'Признайся в том, что обычно скрываешь',
  'Твой самый странный талант',
  'С кем бы ты хотел сделать проект?',
  'Что бы ты сказал себе в 18?',
  'Твоя идеальная суббота',
  'За что тебе сказали спасибо в последний раз?',
  'Покажи любимую вещь и объясни, почему она твоя',
  'Как выглядит твой идеальный вечер?',
  'О чём ты можешь говорить час?',
];

db.exec(`
  CREATE TABLE IF NOT EXISTS screen_test_entries (
    id         TEXT PRIMARY KEY,
    user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    week_key   TEXT NOT NULL,
    punchline  TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL,
    UNIQUE (user_id, week_key)
  );
  CREATE INDEX IF NOT EXISTS idx_screen_tests_week ON screen_test_entries(week_key, created_at DESC);
  CREATE TABLE IF NOT EXISTS screen_test_votes (
    voter_id   TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    week_key   TEXT NOT NULL,
    entry_id   TEXT NOT NULL REFERENCES screen_test_entries(id) ON DELETE CASCADE,
    created_at INTEGER NOT NULL,
    PRIMARY KEY (voter_id, week_key)
  );
  CREATE INDEX IF NOT EXISTS idx_screen_test_votes_entry ON screen_test_votes(entry_id);
`);

export function currentScreenTest(at = now()) {
  const msk = new Date(at + MSK_OFFSET);
  const weekday = (msk.getUTCDay() + 6) % 7;
  const mondayUtc = Date.UTC(msk.getUTCFullYear(), msk.getUTCMonth(), msk.getUTCDate() - weekday);
  const start = mondayUtc - MSK_OFFSET;
  const end = start + 7 * DAY;
  const weekIndex = Math.floor(mondayUtc / (7 * DAY));
  return {
    weekKey: new Date(mondayUtc).toISOString().slice(0, 10),
    theme: THEMES[Math.abs(weekIndex) % THEMES.length],
    startsAt: start,
    endsAt: end,
    number: (Math.abs(weekIndex) % 52) + 1,
  };
}

function entryView(row, viewer, myVote = null) {
  return {
    id: row.id,
    punchline: row.punchline || '',
    createdAt: row.created_at,
    isOwn: Boolean(viewer && row.user_id === viewer.id),
    votes: row.votes_count || 0,
    voted: Boolean(myVote && myVote === row.id),
    user: { id: row.user_id, name: row.name, age: row.age, city: row.city || '' },
    video: { url: row.video_url, poster: row.video_poster || null, durationMs: row.duration_ms || 0 },
  };
}

export function registerScreenTestRoutes(router) {
  router.get('/api/screen-tests', async ({ res, user }) => {
    const week = currentScreenTest();
    const rows = db
      .prepare(
        `SELECT e.*, u.name, u.age, u.city, v.file, v.poster, v.duration_ms, v.created_at AS video_created_at,
                (SELECT COUNT(*) FROM screen_test_votes sv WHERE sv.entry_id = e.id) AS votes_count
           FROM screen_test_entries e
           JOIN users u ON u.id = e.user_id
           JOIN videos v ON v.user_id = u.id AND v.is_primary = 1 AND v.moderation_status = 'approved'
          WHERE e.week_key = ? AND u.is_demo = 0 AND u.moderation_status = 'approved'
          ORDER BY votes_count DESC, e.created_at DESC LIMIT 60`,
      )
      .all(week.weekKey);
    const myVote = user
      ? db.prepare('SELECT entry_id FROM screen_test_votes WHERE voter_id = ? AND week_key = ?').get(user.id, week.weekKey)
          ?.entry_id || null
      : null;
    const items = rows.map((row) => {
      const media = videoView({
        id: row.id,
        file: row.file,
        poster: row.poster,
        caption: '',
        duration_ms: row.duration_ms,
        created_at: row.video_created_at,
      });
      return entryView(
        { ...row, video_url: media.url, video_poster: media.poster, duration_ms: media.duration_ms },
        user,
        myVote,
      );
    });
    const leader = items.find((item) => item.votes > 0) || null;
    sendJson(res, 200, {
      ...week,
      entries: items.map((item) => ({ ...item, isLeading: Boolean(leader && item.id === leader.id) })),
      leaderId: leader?.id || null,
      total: items.length,
    });
  });

  router.post('/api/screen-tests/:id/vote', async ({ res, params, user }) => {
    const me = requireUser(user);
    rateLimit(`screen-test-vote:${me.id}`, { limit: 60, windowMs: 60 * 60_000 });
    const week = currentScreenTest();
    const entry = db
      .prepare('SELECT * FROM screen_test_entries WHERE id = ? AND week_key = ?')
      .get(params.id, week.weekKey);
    if (!entry) throw badRequest('Кинопроба не найдена или неделя уже закончилась');
    if (entry.user_id === me.id) throw badRequest('Нельзя голосовать за себя');
    const existing = db
      .prepare('SELECT entry_id FROM screen_test_votes WHERE voter_id = ? AND week_key = ?')
      .get(me.id, week.weekKey);
    let voted;
    if (existing?.entry_id === entry.id) {
      db.prepare('DELETE FROM screen_test_votes WHERE voter_id = ? AND week_key = ?').run(me.id, week.weekKey);
      voted = false;
    } else {
      db.prepare(
        `INSERT INTO screen_test_votes (voter_id, week_key, entry_id, created_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(voter_id, week_key) DO UPDATE SET entry_id = excluded.entry_id, created_at = excluded.created_at`,
      ).run(me.id, week.weekKey, entry.id, now());
      voted = true;
    }
    const votes = db.prepare('SELECT COUNT(*) AS c FROM screen_test_votes WHERE entry_id = ?').get(entry.id).c;
    sendJson(res, 200, { voted, entryId: entry.id, votes });
  });

  router.post('/api/screen-tests/enter', async ({ req, res, user }) => {
    const me = requireUser(user);
    rateLimit(`screen-test:${me.id}`, { limit: 20, windowMs: DAY });
    const body = await readJson(req);
    const punchline = String(body.punchline || '').replace(/\r\n/g, '\n').trim();
    if (punchline.length > 120) throw badRequest('Панчлайн: максимум 120 символов');
    const video = db
      .prepare("SELECT id FROM videos WHERE user_id = ? AND is_primary = 1 AND moderation_status = 'approved' LIMIT 1")
      .get(me.id);
    if (!video) throw badRequest('Сначала запишите и получите одобрение видео-визитки');
    const week = currentScreenTest();
    const id = db.prepare('SELECT id FROM screen_test_entries WHERE user_id = ? AND week_key = ?').get(me.id, week.weekKey)?.id || `st_${me.id}_${week.weekKey}`;
    db.prepare(
      `INSERT INTO screen_test_entries (id, user_id, week_key, punchline, created_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(user_id, week_key) DO UPDATE SET punchline = excluded.punchline, created_at = excluded.created_at`,
    ).run(id, me.id, week.weekKey, punchline, now());
    sendJson(res, 200, { ok: true, id, weekKey: week.weekKey });
  });

  router.delete('/api/screen-tests/entry', async ({ res, user }) => {
    const me = requireUser(user);
    const week = currentScreenTest();
    db.prepare('DELETE FROM screen_test_entries WHERE user_id = ? AND week_key = ?').run(me.id, week.weekKey);
    sendJson(res, 200, { ok: true });
  });
}
