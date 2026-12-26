import { db, uid, now } from './db.js';
import { config } from '../config.js';
import { awardPht } from './pht.js';

const DAY_MS = 86_400_000;

/**
 * Adds free days to a user's PARAHUB+: extends the current subscription or
 * creates a fresh one. Used for the signup welcome gift and the referral
 * programme ("пригласи друга — неделя бесплатно").
 */
export function grantDays(userId, days, { planId = 'week', provider = 'referral', price = 0 } = {}) {
  const at = now();
  const lifetime = db
    .prepare(
      "SELECT * FROM subscriptions WHERE user_id = ? AND status IN ('active','canceled') AND is_lifetime = 1 ORDER BY created_at DESC LIMIT 1",
    )
    .get(userId);
  if (lifetime) return lifetime;
  const active = db
    .prepare(
      "SELECT * FROM subscriptions WHERE user_id = ? AND status IN ('active','canceled') AND is_lifetime = 0 AND expires_at > ? ORDER BY expires_at DESC LIMIT 1",
    )
    .get(userId, at);

  if (active) {
    db.prepare('UPDATE subscriptions SET expires_at = ?, status = ? WHERE id = ?').run(
      active.expires_at + days * DAY_MS,
      'active',
      active.id,
    );
    return db.prepare('SELECT * FROM subscriptions WHERE id = ?').get(active.id);
  }

  const id = uid();
  db.prepare(
    `INSERT INTO subscriptions (id, user_id, plan_id, price, currency, provider, status, started_at, expires_at, created_at)
     VALUES (?,?,?,?,'RUB',?,'active',?,?,?)`,
  ).run(id, userId, planId, price, provider, at, at + days * DAY_MS, at);
  return db.prepare('SELECT * FROM subscriptions WHERE id = ?').get(id);
}

/** Every new account gets the welcome gift — a free PARAHUB+ period. */
export function welcomeGift(userId) {
  return grantDays(userId, config.monetization.welcomeDays, { planId: 'welcome', provider: 'welcome' });
}

/**
 * A profile is considered complete when the person has a video visit card and
 * has written something about themselves ("О себе").
 */
export function profileChecklist(userOrId) {
  const user =
    typeof userOrId === 'object' && userOrId
      ? userOrId
      : db.prepare('SELECT * FROM users WHERE id = ?').get(userOrId);
  if (!user) return { video: false, bio: false, completed: false };
  const video = Boolean(db.prepare('SELECT 1 AS x FROM videos WHERE user_id = ? LIMIT 1').get(user.id));
  const bio = String(user.bio || '').trim().length > 0;
  return { video, bio, completed: Boolean(user.profile_completed_at) };
}

/**
 * Called after the profile changes (video upload or PATCH /api/me).
 * Marks the profile complete once both checklist items are present and pays
 * the inviter's referral bonus exactly once. Returns null if nothing changed,
 * otherwise { completed, rewarded, days?, referrer? }.
 */
export function completeProfileIfReady(userId) {
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
  if (!user || user.profile_completed_at) return null;

  const video = db.prepare('SELECT 1 AS x FROM videos WHERE user_id = ? LIMIT 1').get(userId);
  const bio = String(user.bio || '').trim().length > 0;
  if (!video || !bio) return null;

  const at = now();
  const changed = db
    .prepare('UPDATE users SET profile_completed_at = ? WHERE id = ? AND profile_completed_at IS NULL')
    .run(at, userId);
  if (!changed.changes) return null;

  // Referral bonus: one reward per invited account, only after the profile is done.
  const ref = db.prepare('SELECT * FROM referrals WHERE invitee_id = ?').get(userId);
  if (!ref || ref.reward_days > 0) return { completed: true, rewarded: false };

  const referrer = db.prepare('SELECT id, name FROM users WHERE id = ?').get(ref.referrer_id);
  if (!referrer) return { completed: true, rewarded: false };

  const days = config.monetization.referralRewardDays;
  db.prepare('UPDATE referrals SET reward_days = ?, rewarded_at = ? WHERE id = ?').run(days, at, ref.id);
  const sub = grantDays(referrer.id, days, { planId: 'referral', provider: 'referral' });
  let pht = 0;
  try {
    const reward = awardPht(referrer.id, 50, 'referral', `referral_friend:${userId}`, 'Друг заполнил анкету и записал видео', at);
    pht = reward.awarded ? reward.amount : 0;
  } catch (error) {
    console.warn('[pht] referral reward:', error.message);
  }
  try {
    awardPht(userId, 15, 'referral_welcome', `referral_welcome:${userId}`, 'Стартовый бонус: друг пригласил', at);
  } catch (error) {
    console.warn('[pht] referral welcome reward:', error.message);
  }
  return {
    completed: true,
    rewarded: true,
    days,
    referrer: referrer.name,
    referrerId: referrer.id,
    expiresAt: sub.expires_at,
    pht,
  };
}

/**
 * Remember who invited a newly created account. The referrer only receives
 * days later, once the invitee completes their profile.
 */
export function attributeReferral(inviteCode, inviteeId) {
  const code = String(inviteCode || '').trim().toUpperCase();
  if (!code || !inviteeId) return null;
  const referrer = db.prepare('SELECT * FROM users WHERE ref_code = ?').get(code);
  if (!referrer || referrer.id === inviteeId) return null;
  if (db.prepare('SELECT 1 AS x FROM referrals WHERE invitee_id = ?').get(inviteeId)) return null;
  const at = now();
  db.prepare('UPDATE users SET referred_by = ? WHERE id = ?').run(referrer.id, inviteeId);
  db.prepare(
    'INSERT INTO referrals (id, referrer_id, invitee_id, reward_days, created_at) VALUES (?,?,?,?,?)',
  ).run(uid(), referrer.id, inviteeId, 0, at);
  return {
    rewarded: false,
    pending: true,
    days: config.monetization.referralRewardDays,
    referrer: referrer.name,
  };
}

export function referralStats(userId) {
  const rows = db
    .prepare(
      `SELECT r.created_at, r.reward_days, u.name, u.city
         FROM referrals r JOIN users u ON u.id = r.invitee_id
        WHERE r.referrer_id = ?
        ORDER BY r.created_at DESC`,
    )
    .all(userId);
  return {
    invited: rows.length,
    completed: rows.filter((row) => row.reward_days > 0).length,
    pending: rows.filter((row) => !row.reward_days).length,
    daysEarned: rows.reduce((sum, row) => sum + row.reward_days, 0),
    rewardDays: config.monetization.referralRewardDays,
    items: rows.map((row) => ({
      name: row.name,
      city: row.city,
      createdAt: row.created_at,
      days: row.reward_days,
    })),
  };
}

db.exec(`
  CREATE TABLE IF NOT EXISTS referral_events (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    referrer_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    code        TEXT NOT NULL,
    source      TEXT NOT NULL DEFAULT 'link',
    created_at  INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_referral_events_referrer ON referral_events(referrer_id, created_at);
  CREATE INDEX IF NOT EXISTS idx_referral_events_code ON referral_events(code, created_at);
`);

/** Canonical origin for share links (reverse-proxy aware). */
export function requestOrigin(req) {
  const proto =
    String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() ||
    (req.socket.encrypted ? 'https' : 'http');
  const host =
    String(req.headers['x-forwarded-host'] || req.headers.host || 'parahub.ru')
      .split(',')[0]
      .trim();
  return `${proto}://${host}`.replace(/\/+$/, '');
}

export function referralLinks(req, code) {
  const origin = requestOrigin(req);
  const safeCode = encodeURIComponent(String(code || '').toUpperCase());
  return {
    inviteUrl: `${origin}/?ref=${safeCode}`,
    qrUrl: `${origin}/r/${safeCode}?src=qr`,
    qrImageUrl: '/api/referrals/qr.png?format=card',
    qrSquareUrl: '/api/referrals/qr.png?format=square',
  };
}

/**
 * Record a public landing click or QR scan. Unknown/invalid codes are ignored
 * silently so bots cannot probe codes and public trackers stay idempotent-ish.
 */
export function recordReferralEvent(inviteCode, source = 'link', at = now()) {
  const code = String(inviteCode || '').trim().toUpperCase();
  if (!/^[A-Z0-9_-]{3,40}$/.test(code)) return { tracked: false };
  const referrer = db.prepare('SELECT id FROM users WHERE ref_code = ?').get(code);
  if (!referrer) return { tracked: false };
  const cleanSource = ['qr', 'link'].includes(source) ? source : 'link';
  db.prepare('INSERT INTO referral_events (referrer_id, code, source, created_at) VALUES (?,?,?,?)').run(
    referrer.id,
    code,
    cleanSource,
    at,
  );
  return { tracked: true, source: cleanSource };
}

export function referralEventStats(userId) {
  const rows = db
    .prepare(
      `SELECT source, COUNT(*) AS count, MAX(created_at) AS last_at
         FROM referral_events WHERE referrer_id = ? GROUP BY source`,
    )
    .all(userId);
  const stats = { qrScans: 0, linkVisits: 0, lastEventAt: null };
  for (const row of rows) {
    if (row.source === 'qr') stats.qrScans = row.count;
    if (row.source === 'link') stats.linkVisits = row.count;
    if (!stats.lastEventAt || row.last_at > stats.lastEventAt) stats.lastEventAt = row.last_at;
  }
  return stats;
}
