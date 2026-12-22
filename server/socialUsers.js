import { db, uid, now, makeRefCode } from './db.js';
import { welcomeGift, attributeReferral } from './referrals.js';

const cleanText = (value) => String(value ?? '').replace(/\s+/g, ' ').trim();
const cleanEmail = (value) => {
  const email = String(value ?? '').trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(email) && email.length <= 160 ? email : '';
};

function cleanName(value) {
  const name = cleanText(value).slice(0, 40);
  return name.length >= 2 ? name : 'Друг';
}

function placeholderEmail(provider, providerUserId) {
  const slug = String(providerUserId).replace(/[^a-z0-9]/gi, '_').slice(0, 40) || uid().slice(0, 16);
  const base = `${provider}_${slug}@login.parahub.ru`;
  let email = base;
  let counter = 1;
  while (db.prepare('SELECT 1 AS x FROM users WHERE email = ?').get(email)) {
    counter += 1;
    email = `${provider}_${slug}_${counter}@login.parahub.ru`;
  }
  return email;
}

/**
 * Sign in with an external account (Yandex / VK / Sber / Telegram).
 *
 * Identity is looked up by (provider, provider_user_id). A brand new user is
 * created with the welcome gift and the welcome period starts immediately.
 * If the provider gave an e-mail already used by an existing PARAHUB account,
 * that account is linked to the provider (the provider has verified it).
 * The returned user has age = null and city = "" for a new external account;
 * the app asks for those fields on the profile screen afterwards.
 */
export function findOrCreateExternalUser({
  provider,
  providerUserId,
  name,
  email,
  avatarUrl = null,
  gender = 'other',
  refCode = '',
  source = '',
} = {}) {
  const providerId = String(providerUserId || '').trim();
  if (!provider || !providerId) throw new Error('External account id is missing');

  const identity = db
    .prepare('SELECT * FROM identities WHERE provider = ? AND provider_user_id = ?')
    .get(provider, providerId);
  if (identity) {
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(identity.user_id);
    if (user) {
      db.prepare('UPDATE users SET last_seen_at = ? WHERE id = ?').run(now(), user.id);
      return { user, created: false, referral: null };
    }
    // Orphaned identity (cascade should prevent this, but keep it tidy).
    db.prepare('DELETE FROM identities WHERE id = ?').run(identity.id);
  }

  const at = now();
  const providerEmail = cleanEmail(email);
  let user = providerEmail ? db.prepare('SELECT * FROM users WHERE email = ?').get(providerEmail) : null;

  if (user) {
    const alreadyLinked = db
      .prepare('SELECT 1 AS x FROM identities WHERE user_id = ? AND provider = ?')
      .get(user.id, provider);
    if (!alreadyLinked) {
      db.prepare(
        'INSERT INTO identities (id, user_id, provider, provider_user_id, email, name, avatar_url, created_at) VALUES (?,?,?,?,?,?,?,?)',
      ).run(uid(), user.id, provider, providerId, providerEmail, cleanName(name), avatarUrl, at);
      db.prepare('UPDATE users SET last_seen_at = ? WHERE id = ?').run(at, user.id);
      return { user: db.prepare('SELECT * FROM users WHERE id = ?').get(user.id), created: false, linked: true, referral: null };
    }
    // That provider is already attached to another account: don't merge accounts.
    user = null;
  }

  const id = uid();
  const accountEmail = providerEmail && !db.prepare('SELECT 1 AS x FROM users WHERE email = ?').get(providerEmail)
    ? providerEmail
    : placeholderEmail(provider, providerId);
  const displayName = cleanName(name);
  const refCodeOwn = makeRefCode();

  db.prepare(
    `INSERT INTO users (id, email, password_hash, name, age, city, gender, bio, job, interests, looking_for, ref_code, moderation_status, created_at, last_seen_at, signup_source)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
  ).run(
    id,
    accountEmail,
    '!external-only',
    displayName,
    null,
    '',
    ['female', 'male', 'other'].includes(gender) ? gender : 'other',
    '',
    '',
    '[]',
    'Общение',
    refCodeOwn,
    'pending',
    at,
    at,
    String(source || provider || 'oauth').slice(0, 60),
  );

  db.prepare(
    'INSERT INTO identities (id, user_id, provider, provider_user_id, email, name, avatar_url, created_at) VALUES (?,?,?,?,?,?,?,?)',
  ).run(uid(), id, provider, providerId, providerEmail || null, displayName, avatarUrl, at);

  welcomeGift(id);
  const referral = attributeReferral(refCode, id);
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  return { user: row, created: true, referral };
}
