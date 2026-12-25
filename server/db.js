import fs from 'node:fs';
import path from 'node:path';
import { randomUUID, randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { config } from '../config.js';

fs.mkdirSync(config.dataDir, { recursive: true });
fs.mkdirSync(path.join(config.mediaDir, 'videos'), { recursive: true });
fs.mkdirSync(path.join(config.mediaDir, 'posters'), { recursive: true });
fs.mkdirSync(path.join(config.dataDir, 'chat-media', 'voice'), { recursive: true });
fs.mkdirSync(path.join(config.dataDir, 'chat-media', 'circle'), { recursive: true });

export const db = new DatabaseSync(path.join(config.dataDir, 'parahub.db'));

db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');
db.exec('PRAGMA busy_timeout = 5000;');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id            TEXT PRIMARY KEY,
  email         TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  name          TEXT NOT NULL,
  age           INTEGER,
  city          TEXT,
  gender        TEXT,
  bio           TEXT DEFAULT '',
  job           TEXT DEFAULT '',
  interests     TEXT DEFAULT '[]',
  looking_for   TEXT DEFAULT 'Общение',
  is_demo       INTEGER DEFAULT 0,
  is_admin      INTEGER NOT NULL DEFAULT 0,
  featured_reels INTEGER NOT NULL DEFAULT 1,
  moderation_status TEXT NOT NULL DEFAULT 'approved',
  moderated_at  INTEGER,
  moderated_by  TEXT,
  created_at    INTEGER NOT NULL,
  last_seen_at  INTEGER NOT NULL,
  signup_source TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  user_agent TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS videos (
  id          TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  file        TEXT NOT NULL,
  poster      TEXT,
  caption     TEXT DEFAULT '',
  duration_ms INTEGER DEFAULT 0,
  is_primary  INTEGER DEFAULT 1,
  moderation_status TEXT NOT NULL DEFAULT 'approved',
  moderated_at INTEGER,
  moderated_by TEXT,
  moderation_note TEXT DEFAULT '',
  created_at  INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS likes (
  liker_id   TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  target_id  TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (liker_id, target_id)
);

CREATE TABLE IF NOT EXISTS profile_skips (
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  target_id  TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, target_id)
);
CREATE INDEX IF NOT EXISTS idx_profile_skips_target ON profile_skips(target_id);

CREATE TABLE IF NOT EXISTS views (
  id         TEXT PRIMARY KEY,
  viewer_id  TEXT REFERENCES users(id) ON DELETE SET NULL,
  video_id   TEXT NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
  watched_ms INTEGER DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS conversations (
  id              TEXT PRIMARY KEY,
  user_a          TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_b          TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at      INTEGER NOT NULL,
  last_message_at INTEGER NOT NULL,
  UNIQUE (user_a, user_b)
);

CREATE TABLE IF NOT EXISTS messages (
  id              TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  sender_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body            TEXT NOT NULL,
  kind            TEXT NOT NULL DEFAULT 'text',
  media_file      TEXT,
  duration_ms     INTEGER NOT NULL DEFAULT 0,
  created_at      INTEGER NOT NULL,
  read_at         INTEGER
);

CREATE TABLE IF NOT EXISTS subscriptions (
  id         TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  plan_id    TEXT NOT NULL,
  price      INTEGER NOT NULL,
  currency   TEXT NOT NULL DEFAULT 'RUB',
  provider   TEXT NOT NULL DEFAULT 'demo',
  status     TEXT NOT NULL DEFAULT 'active',
  is_lifetime INTEGER NOT NULL DEFAULT 0,
  started_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_videos_user   ON videos(user_id);
CREATE INDEX IF NOT EXISTS idx_likes_target  ON likes(target_id);
CREATE INDEX IF NOT EXISTS idx_views_video   ON views(video_id);
CREATE INDEX IF NOT EXISTS idx_views_viewer  ON views(viewer_id);
CREATE INDEX IF NOT EXISTS idx_msg_conv      ON messages(conversation_id, created_at);
CREATE INDEX IF NOT EXISTS idx_conv_a        ON conversations(user_a);
CREATE INDEX IF NOT EXISTS idx_conv_b        ON conversations(user_b);
CREATE INDEX IF NOT EXISTS idx_subs_user     ON subscriptions(user_id, expires_at);
`);

export const now = () => Date.now();

// Small forward-only migrations keep existing demo databases usable.
const userColumns = db.prepare('PRAGMA table_info(users)').all().map((column) => column.name);
if (!userColumns.includes('discoverable')) {
  db.exec('ALTER TABLE users ADD COLUMN discoverable INTEGER NOT NULL DEFAULT 1');
}
if (!userColumns.includes('ref_code')) {
  db.exec('ALTER TABLE users ADD COLUMN ref_code TEXT');
}
if (!userColumns.includes('referred_by')) {
  db.exec('ALTER TABLE users ADD COLUMN referred_by TEXT');
}
if (!userColumns.includes('profile_completed_at')) {
  db.exec('ALTER TABLE users ADD COLUMN profile_completed_at INTEGER');
}
if (!userColumns.includes('is_admin')) {
  db.exec('ALTER TABLE users ADD COLUMN is_admin INTEGER NOT NULL DEFAULT 0');
}
if (!userColumns.includes('moderation_status')) {
  db.exec("ALTER TABLE users ADD COLUMN moderation_status TEXT NOT NULL DEFAULT 'approved'");
}
if (!userColumns.includes('moderated_at')) {
  db.exec('ALTER TABLE users ADD COLUMN moderated_at INTEGER');
}
if (!userColumns.includes('moderated_by')) {
  db.exec('ALTER TABLE users ADD COLUMN moderated_by TEXT');
}
if (!userColumns.includes('purpose')) {
  db.exec("ALTER TABLE users ADD COLUMN purpose TEXT NOT NULL DEFAULT 'dating'");
}
if (!userColumns.includes('business_title')) {
  db.exec('ALTER TABLE users ADD COLUMN business_title TEXT');
}
if (!userColumns.includes('business_about')) {
  db.exec('ALTER TABLE users ADD COLUMN business_about TEXT');
}
if (!userColumns.includes('business_category')) {
  db.exec('ALTER TABLE users ADD COLUMN business_category TEXT');
}
if (!userColumns.includes('business_link')) {
  db.exec('ALTER TABLE users ADD COLUMN business_link TEXT');
}
if (!userColumns.includes('featured_reels')) {
  // Existing and new users can appear in the landing "Живые кадры" rail;
  // they can switch this off in their profile at any time.
  db.exec('ALTER TABLE users ADD COLUMN featured_reels INTEGER NOT NULL DEFAULT 1');
}

const messageColumns = db.prepare('PRAGMA table_info(messages)').all().map((column) => column.name);
if (!messageColumns.includes('kind')) {
  db.exec("ALTER TABLE messages ADD COLUMN kind TEXT NOT NULL DEFAULT 'text'");
}
if (!messageColumns.includes('media_file')) {
  db.exec('ALTER TABLE messages ADD COLUMN media_file TEXT');
}
if (!messageColumns.includes('duration_ms')) {
  db.exec('ALTER TABLE messages ADD COLUMN duration_ms INTEGER NOT NULL DEFAULT 0');
}

const videoColumns = db.prepare('PRAGMA table_info(videos)').all().map((column) => column.name);
if (!videoColumns.includes('moderation_status')) {
  db.exec("ALTER TABLE videos ADD COLUMN moderation_status TEXT NOT NULL DEFAULT 'approved'");
}
if (!videoColumns.includes('moderated_at')) {
  db.exec('ALTER TABLE videos ADD COLUMN moderated_at INTEGER');
}
if (!videoColumns.includes('moderated_by')) {
  db.exec('ALTER TABLE videos ADD COLUMN moderated_by TEXT');
}
if (!videoColumns.includes('moderation_note')) {
  db.exec("ALTER TABLE videos ADD COLUMN moderation_note TEXT DEFAULT ''");
}

const subscriptionColumns = db.prepare('PRAGMA table_info(subscriptions)').all().map((column) => column.name);
if (!subscriptionColumns.includes('is_lifetime')) {
  db.exec('ALTER TABLE subscriptions ADD COLUMN is_lifetime INTEGER NOT NULL DEFAULT 0');
}

db.exec(`
CREATE TABLE IF NOT EXISTS referrals (
  id          TEXT PRIMARY KEY,
  referrer_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  invitee_id  TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  reward_days INTEGER NOT NULL DEFAULT 7,
  created_at  INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_ref ON users(ref_code);
CREATE INDEX IF NOT EXISTS idx_referrals_referrer ON referrals(referrer_id);
`);

const referralColumns = db.prepare('PRAGMA table_info(referrals)').all().map((column) => column.name);
if (!referralColumns.includes('rewarded_at')) {
  db.exec('ALTER TABLE referrals ADD COLUMN rewarded_at INTEGER');
}

if (!userColumns.includes('signup_source')) {
  db.exec("ALTER TABLE users ADD COLUMN signup_source TEXT NOT NULL DEFAULT ''");
}

db.exec(`
CREATE TABLE IF NOT EXISTS identities (
  id               TEXT PRIMARY KEY,
  user_id          TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider         TEXT NOT NULL,
  provider_user_id TEXT NOT NULL,
  email            TEXT,
  name             TEXT,
  avatar_url       TEXT,
  created_at       INTEGER NOT NULL,
  UNIQUE(provider, provider_user_id),
  UNIQUE(user_id, provider)
);
CREATE INDEX IF NOT EXISTS idx_identities_user ON identities(user_id);
`);

// Evidence of accepting the current legal documents. A new document version
// requires a fresh, separate acceptance from the user.
db.exec(`
CREATE TABLE IF NOT EXISTS legal_acceptances (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  document   TEXT NOT NULL,
  version    TEXT NOT NULL,
  accepted_at INTEGER NOT NULL,
  ip         TEXT NOT NULL DEFAULT '',
  user_agent TEXT NOT NULL DEFAULT '',
  source     TEXT NOT NULL DEFAULT '',
  UNIQUE(user_id, document, version)
);
CREATE INDEX IF NOT EXISTS idx_legal_user ON legal_acceptances(user_id);

CREATE TABLE IF NOT EXISTS admin_telegram (
  telegram_id TEXT NOT NULL,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  username    TEXT DEFAULT '',
  first_name  TEXT DEFAULT '',
  linked_at   INTEGER NOT NULL,
  PRIMARY KEY (telegram_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_admin_tg_user ON admin_telegram(user_id);

CREATE TABLE IF NOT EXISTS admin_link_codes (
  code       TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  used_at    INTEGER
);

CREATE TABLE IF NOT EXISTS admin_sessions (
  token_hash TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_admin_sessions_user ON admin_sessions(user_id);

CREATE TABLE IF NOT EXISTS support_messages (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  telegram_id TEXT NOT NULL,
  username    TEXT DEFAULT '',
  first_name  TEXT DEFAULT '',
  text        TEXT NOT NULL,
  created_at  INTEGER NOT NULL,
  read_at     INTEGER
);

CREATE TABLE IF NOT EXISTS moderation_log (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  admin_id   TEXT,
  action     TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_modlog_user ON moderation_log(user_id);

CREATE TABLE IF NOT EXISTS video_moderation_log (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  video_id   TEXT NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
  admin_id   TEXT,
  action     TEXT NOT NULL,
  note       TEXT DEFAULT '',
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_videomodlog_video ON video_moderation_log(video_id);

CREATE TABLE IF NOT EXISTS promo_codes (
  id         TEXT PRIMARY KEY,
  code       TEXT NOT NULL UNIQUE,
  kind       TEXT NOT NULL,
  created_by TEXT,
  created_at INTEGER NOT NULL,
  used_by    TEXT,
  used_at    INTEGER,
  used_subscription_id TEXT,
  revoked_at INTEGER,
  revoked_by TEXT
);
CREATE INDEX IF NOT EXISTS idx_promo_codes_created ON promo_codes(created_at);

CREATE TABLE IF NOT EXISTS admin_passkeys (
  credential_id TEXT PRIMARY KEY,
  user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  public_key_jwk TEXT NOT NULL,
  alg           INTEGER NOT NULL,
  sign_count    INTEGER NOT NULL DEFAULT 0,
  transports    TEXT DEFAULT '[]',
  name          TEXT DEFAULT '',
  created_at    INTEGER NOT NULL,
  last_used_at  INTEGER
);
CREATE INDEX IF NOT EXISTS idx_admin_passkeys_user ON admin_passkeys(user_id);

CREATE TABLE IF NOT EXISTS admin_passkey_challenges (
  id         TEXT PRIMARY KEY,
  challenge  TEXT NOT NULL,
  kind       TEXT NOT NULL,
  user_id    TEXT,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  used_at    INTEGER
);

CREATE TABLE IF NOT EXISTS account_merge_codes (
  code       TEXT PRIMARY KEY,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  used_at    INTEGER
);
CREATE INDEX IF NOT EXISTS idx_account_merge_user ON account_merge_codes(user_id);

CREATE TABLE IF NOT EXISTS admin_bot_state (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS push_subscriptions (
  id              TEXT PRIMARY KEY,
  user_id         TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  endpoint        TEXT NOT NULL UNIQUE,
  p256dh          TEXT NOT NULL,
  auth            TEXT NOT NULL,
  user_agent      TEXT DEFAULT '',
  created_at      INTEGER NOT NULL,
  updated_at      INTEGER NOT NULL,
  last_success_at INTEGER,
  last_failure_at INTEGER,
  failure_count   INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_push_subscriptions_user ON push_subscriptions(user_id);

CREATE TABLE IF NOT EXISTS telegram_digest_subscriptions (
  telegram_id  TEXT PRIMARY KEY,
  user_id      TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at   INTEGER NOT NULL,
  last_sent_at INTEGER
);

CREATE TABLE IF NOT EXISTS analytics_visits (
  visitor_id TEXT NOT NULL,
  day        TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  source     TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (visitor_id, day)
);
CREATE INDEX IF NOT EXISTS idx_analytics_visits_day ON analytics_visits(day);
`);

// The owner account is provisioned through deployment environment, not a
// demo login. The flag lives in the DB after the first boot.
const ownerEmails = String(process.env.PARAHUB_OWNER_EMAILS || '')
  .split(',')
  .map((email) => email.trim().toLowerCase())
  .filter(Boolean);
for (const email of ownerEmails) {
  db.prepare('UPDATE users SET is_admin = 1 WHERE lower(email) = ?').run(email);
}

/** Short, human-readable invite code, e.g. PH7K2M9Q. */
export function makeRefCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const bytes = randomBytes(8);
    let code = '';
    for (let i = 0; i < 8; i += 1) code += alphabet[bytes[i] % alphabet.length];
    if (!db.prepare('SELECT 1 AS x FROM users WHERE ref_code = ?').get(code)) return code;
  }
  return `PH${Date.now().toString(36).toUpperCase()}`;
}

/** Backfills invite codes for users created before the referral feature. */
for (const row of db.prepare("SELECT id FROM users WHERE ref_code IS NULL OR ref_code = ''").all()) {
  db.prepare('UPDATE users SET ref_code = ? WHERE id = ?').run(makeRefCode(), row.id);
}export const uid = () => randomUUID().replaceAll('-', '');
export const token = () => randomBytes(32).toString('base64url');

export function withTx(fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    try {
      db.exec('ROLLBACK');
    } catch {
      /* ignore */
    }
    throw error;
  }
}

export function hasActiveSubscription(userId) {
  if (!userId) return null;
  const row = db
    .prepare(
      // a canceled subscription keeps working until the paid period ends
      `SELECT * FROM subscriptions
       WHERE user_id = ? AND status IN ('active', 'canceled')
         AND (is_lifetime = 1 OR expires_at > ?)
       ORDER BY is_lifetime DESC, expires_at DESC LIMIT 1`,
    )
    .get(userId, now());
  return row || null;
}

export function publicUser(row, viewerId) {
  if (!row) return null;
  const liked = viewerId
    ? Boolean(
        db
          .prepare('SELECT 1 AS x FROM likes WHERE liker_id = ? AND target_id = ?')
          .get(viewerId, row.id),
      )
    : false;
  const likesYou = viewerId
    ? Boolean(
        db
          .prepare('SELECT 1 AS x FROM likes WHERE liker_id = ? AND target_id = ?')
          .get(row.id, viewerId),
      )
    : false;
  const lastSeenAt = Number(row.last_seen_at) || 0;
  let boostUntil = 0;
  try {
    boostUntil =
      db.prepare('SELECT MAX(expires_at) AS until FROM pht_boosts WHERE user_id = ? AND expires_at > ?').get(row.id, Date.now())
        ?.until || 0;
  } catch {
    /* PHT tables are created by server/pht.js when the server boots. */
  }
  return {
    id: row.id,
    name: row.name,
    age: row.age,
    city: row.city,
    gender: row.gender,
    bio: row.bio,
    job: row.job,
    purpose: row.purpose || 'dating',
    businessTitle: row.business_title || '',
    businessAbout: row.business_about || '',
    businessCategory: row.business_category || '',
    businessLink: row.business_link || '',
    interests: safeJson(row.interests, []),
    lookingFor: row.looking_for,
    isDemo: Boolean(row.is_demo),
    likesCount: countLikes(row.id),
    liked,
    likesYou,
    lastSeenAt,
    online: lastSeenAt > 0 && Date.now() - lastSeenAt <= 2 * 60_000,
    boostUntil,
    boostActive: boostUntil > Date.now(),
    cosmetics: {
      frame: row.pht_frame || null,
      badge: row.pht_badge || null,
      highlight: row.pht_highlight || null,
      cover: row.pht_cover || null,
    },
  };
}

export function safeJson(value, fallback) {
  try {
    const parsed = JSON.parse(value);
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

export function countLikes(userId) {
  return db.prepare('SELECT COUNT(*) AS c FROM likes WHERE target_id = ?').get(userId).c;
}
