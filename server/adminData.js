import { db, now, safeJson } from './db.js';
import { adminVideoUrl } from './videoReview.js';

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
    videoModeration: {
      pending: count("SELECT COUNT(*) AS c FROM videos WHERE moderation_status = 'pending'"),
      approved: count("SELECT COUNT(*) AS c FROM videos WHERE moderation_status = 'approved'"),
      rejected: count("SELECT COUNT(*) AS c FROM videos WHERE moderation_status = 'rejected'"),
    },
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

function analyticsFunnel(days) {
  const since = days ? now() - days * 24 * 60 * 60_000 : 0;
  const where = days ? 'u.is_demo = 0 AND u.created_at >= ?' : 'u.is_demo = 0';
  const params = days ? [since] : [];
  const one = (condition) =>
    count(`SELECT COUNT(*) AS c FROM users u WHERE ${where} AND ${condition}`, ...params);
  return {
    days,
    visitors: count(
      'SELECT COUNT(DISTINCT visitor_id) AS c FROM analytics_visits WHERE created_at >= ?',
      since,
    ),
    registered: count(`SELECT COUNT(*) AS c FROM users u WHERE ${where}`, ...params),
    withVideo: one('EXISTS (SELECT 1 FROM videos v WHERE v.user_id = u.id)'),
    profileCompleted: one('u.profile_completed_at IS NOT NULL'),
    liked: one('EXISTS (SELECT 1 FROM likes l WHERE l.liker_id = u.id)'),
    gotLike: one('EXISTS (SELECT 1 FROM likes l WHERE l.target_id = u.id)'),
    wrote: one('EXISTS (SELECT 1 FROM messages m WHERE m.sender_id = u.id)'),
    paid: one(
      `EXISTS (SELECT 1 FROM subscriptions s WHERE s.user_id = u.id
               AND (s.price > 0 OR s.provider NOT IN ('welcome','referral','promo')))`,
    ),
  };
}

export function adminAnalytics() {
  const funnels = {
    7: analyticsFunnel(7),
    30: analyticsFunnel(30),
    all: analyticsFunnel(0),
  };
  const sources = db
    .prepare(
      `SELECT CASE
                WHEN NULLIF(u.signup_source, '') IS NOT NULL THEN u.signup_source
                WHEN EXISTS (SELECT 1 FROM identities i WHERE i.user_id = u.id AND i.provider = 'telegram') THEN 'telegram'
                WHEN EXISTS (SELECT 1 FROM identities i WHERE i.user_id = u.id AND i.provider = 'yandex') THEN 'oauth:yandex'
                WHEN EXISTS (SELECT 1 FROM identities i WHERE i.user_id = u.id AND i.provider = 'vk') THEN 'oauth:vk'
                ELSE 'website'
              END AS source,
              COUNT(*) AS total
         FROM users u
        WHERE u.is_demo = 0
        GROUP BY source
        ORDER BY total DESC, source
        LIMIT 20`,
    )
    .all()
    .map((row) => ({ source: row.source, total: row.total }));
  return { funnels, sources };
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

function videoForAdmin(row) {
  if (!row) return null;
  return {
    id: row.video_id,
    userId: row.user_id,
    name: row.name,
    age: row.age,
    city: row.city,
    email: row.email,
    userModerationStatus: row.user_moderation_status || 'approved',
    url: adminVideoUrl(row.video_file, row.video_id),
    poster: row.video_poster ? `/media/posters/${row.video_poster}` : null,
    caption: row.video_caption || '',
    durationMs: row.video_duration_ms || 0,
    createdAt: row.video_created_at,
    moderationStatus: row.video_moderation_status || 'approved',
    moderatedAt: row.video_moderated_at || null,
    moderationNote: row.video_moderation_note || '',
    isPrimary: Boolean(row.video_is_primary),
  };
}

const VIDEO_SELECT = `
  SELECT v.id AS video_id, v.user_id AS user_id, v.file AS video_file, v.poster AS video_poster,
         v.caption AS video_caption, v.duration_ms AS video_duration_ms,
         v.created_at AS video_created_at, v.is_primary AS video_is_primary,
         v.moderation_status AS video_moderation_status, v.moderated_at AS video_moderated_at,
         v.moderation_note AS video_moderation_note,
         u.name AS name, u.age AS age, u.city AS city, u.email AS email,
         u.moderation_status AS user_moderation_status
    FROM videos v
    JOIN users u ON u.id = v.user_id
`;

export function moderationVideos(status, limit = 20, direction = 'ASC') {
  const dir = direction === 'DESC' ? 'DESC' : 'ASC';
  return db
    .prepare(`${VIDEO_SELECT} WHERE v.moderation_status = ? ORDER BY v.created_at ${dir} LIMIT ?`)
    .all(status, Math.max(1, Math.min(100, Number(limit) || 20)))
    .map(videoForAdmin);
}

export function recentVideos(limit = 20) {
  return db
    .prepare(`${VIDEO_SELECT} ORDER BY v.created_at DESC LIMIT ?`)
    .all(Math.max(1, Math.min(100, Number(limit) || 20)))
    .map(videoForAdmin);
}

export function videoForAdminById(id) {
  return videoForAdmin(db.prepare(`${VIDEO_SELECT} WHERE v.id = ?`).get(String(id)));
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

export { profileForAdmin, videoForAdmin };
