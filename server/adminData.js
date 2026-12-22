import { db, now, safeJson } from './db.js';

function count(sql, ...params) {
  return Number(db.prepare(sql).get(...params)?.c || 0);
}

export function adminStats() {
  const since = now() - 24 * 60 * 60 * 1000;
  return {
    users: {
      total: count('SELECT COUNT(*) AS c FROM users'),
      new24h: count('SELECT COUNT(*) AS c FROM users WHERE created_at >= ?', since),
      pending: count("SELECT COUNT(*) AS c FROM users WHERE moderation_status = 'pending'"),
      approved: count("SELECT COUNT(*) AS c FROM users WHERE moderation_status = 'approved'"),
      rejected: count("SELECT COUNT(*) AS c FROM users WHERE moderation_status = 'rejected'"),
    },
    videos: count('SELECT COUNT(*) AS c FROM videos'),
    views: count('SELECT COUNT(*) AS c FROM views'),
    likes: count('SELECT COUNT(*) AS c FROM likes'),
    messages: {
      total: count('SELECT COUNT(*) AS c FROM messages'),
      media: count("SELECT COUNT(*) AS c FROM messages WHERE kind != 'text'"),
      new24h: count('SELECT COUNT(*) AS c FROM messages WHERE created_at >= ?', since),
    },
    subscriptions: {
      active: count("SELECT COUNT(*) AS c FROM subscriptions WHERE status = 'active' AND expires_at > ?", now()),
    },
    feedback: {
      total: count('SELECT COUNT(*) AS c FROM support_messages'),
      unread: count('SELECT COUNT(*) AS c FROM support_messages WHERE read_at IS NULL'),
    },
    admins: count('SELECT COUNT(*) AS c FROM users WHERE is_admin = 1'),
  };
}

function profileForAdmin(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    age: row.age,
    city: row.city,
    job: row.job || '',
    email: row.email,
    bio: row.bio || '',
    interests: safeJson(row.interests, []),
    createdAt: row.created_at,
    isDemo: Boolean(row.is_demo),
    profileCompleted: Boolean(row.profile_completed_at),
    moderationStatus: row.moderation_status || 'approved',
    moderatedAt: row.moderated_at || null,
    video: row.video_id
      ? {
          id: row.video_id,
          poster: row.poster ? `/media/posters/${row.poster}` : null,
          durationMs: row.video_duration_ms || 0,
        }
      : null,
  };
}

const PROFILE_SELECT = `
  SELECT u.*, v.id AS video_id, v.poster AS poster, v.duration_ms AS video_duration_ms
    FROM users u
    LEFT JOIN videos v ON v.id = (
      SELECT id FROM videos WHERE user_id = u.id AND is_primary = 1
       ORDER BY created_at DESC LIMIT 1
    )
`;

export function moderationProfiles(status, limit = 20, direction = 'ASC') {
  const dir = direction === 'DESC' ? 'DESC' : 'ASC';
  return db
    .prepare(`${PROFILE_SELECT} WHERE u.moderation_status = ? ORDER BY u.created_at ${dir} LIMIT ?`)
    .all(status, Math.max(1, Math.min(100, Number(limit) || 20)))
    .map(profileForAdmin);
}

export function recentProfiles(limit = 30) {
  return db
    .prepare(`${PROFILE_SELECT} ORDER BY u.created_at DESC LIMIT ?`)
    .all(Math.max(1, Math.min(100, Number(limit) || 30)))
    .map(profileForAdmin);
}

export function supportMessages(limit = 20) {
  return db
    .prepare('SELECT * FROM support_messages ORDER BY created_at DESC LIMIT ?')
    .all(Math.max(1, Math.min(100, Number(limit) || 20)))
    .map((row) => ({
      id: row.id,
      telegramId: row.telegram_id,
      username: row.username || '',
      firstName: row.first_name || '',
      text: row.text,
      createdAt: row.created_at,
      readAt: row.read_at || null,
    }));
}

export function linkedTelegramAdmins() {
  return db
    .prepare(
      `SELECT a.telegram_id, a.username, a.first_name, a.linked_at, u.id AS user_id, u.name, u.email
         FROM admin_telegram a
         JOIN users u ON u.id = a.user_id
        WHERE u.is_admin = 1
        ORDER BY a.linked_at ASC`,
    )
    .all()
    .map((row) => ({
      telegramId: row.telegram_id,
      username: row.username || '',
      firstName: row.first_name || '',
      linkedAt: row.linked_at,
      userId: row.user_id,
      name: row.name,
      email: row.email,
    }));
}

export { profileForAdmin };
