import crypto from 'node:crypto';
import { db, now, safeJson, withTx } from './db.js';
import { HttpError } from './http.js';
import { completeProfileIfReady } from './referrals.js';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE_TTL_MS = 15 * 60 * 1000;

const hasText = (value) => typeof value === 'string' && value.trim().length > 0;

function normalizeMergeCode(value) {
  return String(value ?? '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

function formatMergeCode(normalized) {
  if (normalized.length !== 12 || !normalized.startsWith('PH')) return normalized;
  return `PH-${normalized.slice(2, 7)}-${normalized.slice(7, 12)}`;
}

function newMergeCode() {
  let code = 'PH';
  for (let i = 0; i < 10; i += 1) code += ALPHABET[crypto.randomInt(ALPHABET.length)];
  return code;
}

/**
 * A short-lived, one-time code proves ownership of the account that should
 * stay. The person then enters it while signed in to the duplicate account.
 */
export function createAccountMergeCode(userId) {
  const at = now();
  return withTx(() => {
    db.prepare('DELETE FROM account_merge_codes WHERE user_id = ?').run(userId);
    let code = newMergeCode();
    for (let attempt = 0; attempt < 10; attempt += 1) {
      if (!db.prepare('SELECT 1 AS x FROM account_merge_codes WHERE code = ?').get(code)) break;
      code = newMergeCode();
    }
    db.prepare(
      'INSERT INTO account_merge_codes (code, user_id, created_at, expires_at) VALUES (?,?,?,?)',
    ).run(code, userId, at, at + CODE_TTL_MS);
    return { code: formatMergeCode(code), expiresAt: at + CODE_TTL_MS };
  });
}

function mergeInterests(primary, secondary) {
  const own = safeJson(primary.interests, []);
  if (Array.isArray(own) && own.length) return primary.interests;
  const other = safeJson(secondary.interests, []);
  return Array.isArray(other) && other.length ? secondary.interests : '[]';
}

function mergeUserFields(primary, secondary) {
  const referredBy =
    primary.referred_by && primary.referred_by !== secondary.id
      ? primary.referred_by
      : secondary.referred_by === primary.id
        ? null
        : secondary.referred_by || null;
  db.prepare(
    `UPDATE users
        SET age = ?,
            city = ?,
            gender = ?,
            bio = ?,
            job = ?,
            interests = ?,
            looking_for = ?,
            discoverable = ?,
            profile_completed_at = ?,
            last_seen_at = ?,
            referred_by = ?
      WHERE id = ?`,
  ).run(
    primary.age ?? secondary.age ?? null,
    hasText(primary.city) ? primary.city : secondary.city || '',
    primary.gender && primary.gender !== 'other' ? primary.gender : secondary.gender || 'other',
    hasText(primary.bio) ? primary.bio : secondary.bio || '',
    hasText(primary.job) ? primary.job : secondary.job || '',
    mergeInterests(primary, secondary),
    primary.looking_for && primary.looking_for !== 'Общение'
      ? primary.looking_for
      : secondary.looking_for || primary.looking_for || 'Общение',
    primary.discoverable || secondary.discoverable ? 1 : 0,
    primary.profile_completed_at || secondary.profile_completed_at || null,
    Math.max(primary.last_seen_at || 0, secondary.last_seen_at || 0, now()),
    referredBy,
    primary.id,
  );
}

function mergeVideos(primaryId, secondaryId) {
  const primaryHasPrimary = Boolean(
    db.prepare('SELECT 1 AS x FROM videos WHERE user_id = ? AND is_primary = 1 LIMIT 1').get(primaryId),
  );
  const candidate = primaryHasPrimary
    ? null
    : db
        .prepare(
          'SELECT id FROM videos WHERE user_id = ? ORDER BY is_primary DESC, created_at DESC LIMIT 1',
        )
        .get(secondaryId);
  db.prepare('UPDATE videos SET user_id = ?, is_primary = 0 WHERE user_id = ?').run(primaryId, secondaryId);
  if (candidate) db.prepare('UPDATE videos SET is_primary = 1 WHERE id = ?').run(candidate.id);
}

function mergeSubscriptions(primaryId, secondaryId, at) {
  const active = db
    .prepare(
      `SELECT * FROM subscriptions
        WHERE user_id IN (?, ?) AND status IN ('active', 'canceled')
          AND (is_lifetime = 1 OR expires_at > ?)`,
    )
    .all(primaryId, secondaryId, at);
  const lifetime = active.filter((row) => row.is_lifetime || row.plan_id === 'first');
  if (lifetime.length) {
    // PARAHUB FIRST already covers everything; the other active periods are
    // kept in history but no longer compete with the lifetime access.
    for (const row of active) {
      if (!row.is_lifetime && row.plan_id !== 'first') {
        db.prepare("UPDATE subscriptions SET status = 'superseded' WHERE id = ?").run(row.id);
      }
    }
  } else if (active.length > 1) {
    const keeper = active.find((row) => row.user_id === primaryId) || active[0];
    const remaining = active.reduce((sum, row) => sum + Math.max(0, row.expires_at - at), 0);
    db.prepare("UPDATE subscriptions SET status = 'active', expires_at = ? WHERE id = ?").run(
      at + remaining,
      keeper.id,
    );
    for (const row of active) {
      if (row.id !== keeper.id) {
        db.prepare("UPDATE subscriptions SET status = 'superseded' WHERE id = ?").run(row.id);
      }
    }
  }
  db.prepare('UPDATE subscriptions SET user_id = ? WHERE user_id = ?').run(primaryId, secondaryId);
}

function mergeLikes(primaryId, secondaryId) {
  db.prepare(
    'DELETE FROM likes WHERE (liker_id = ? AND target_id = ?) OR (liker_id = ? AND target_id = ?)',
  ).run(secondaryId, primaryId, primaryId, secondaryId);
  db.prepare('UPDATE OR IGNORE likes SET liker_id = ? WHERE liker_id = ?').run(primaryId, secondaryId);
  db.prepare('DELETE FROM likes WHERE liker_id = ?').run(secondaryId);
  db.prepare('UPDATE OR IGNORE likes SET target_id = ? WHERE target_id = ?').run(primaryId, secondaryId);
  db.prepare('DELETE FROM likes WHERE target_id = ?').run(secondaryId);
}

function mergeViews(primaryId, secondaryId) {
  // Views made by either account on videos that after the merge belong to the
  // surviving account would become self-views; don't inflate the counters.
  db.prepare(
    `DELETE FROM views
      WHERE viewer_id IN (?, ?)
        AND video_id IN (SELECT id FROM videos WHERE user_id = ?)`,
  ).run(primaryId, secondaryId, primaryId);
  db.prepare('UPDATE views SET viewer_id = ? WHERE viewer_id = ?').run(primaryId, secondaryId);
}

function mergeConversations(primaryId, secondaryId) {
  const rows = db
    .prepare('SELECT * FROM conversations WHERE user_a = ? OR user_b = ?')
    .all(secondaryId, secondaryId);
  for (const row of rows) {
    const other = row.user_a === secondaryId ? row.user_b : row.user_a;
    if (other === primaryId) {
      // A dialogue between two accounts that turn out to be the same person
      // cannot survive as a normal conversation; its messages would be self-talk.
      db.prepare('DELETE FROM conversations WHERE id = ?').run(row.id);
      continue;
    }
    const existing = db
      .prepare(
        `SELECT * FROM conversations
          WHERE (user_a = ? AND user_b = ?) OR (user_a = ? AND user_b = ?)`,
      )
      .get(primaryId, other, other, primaryId);
    if (existing) {
      db.prepare('UPDATE messages SET conversation_id = ? WHERE conversation_id = ?').run(existing.id, row.id);
      db.prepare('UPDATE conversations SET last_message_at = MAX(last_message_at, ?) WHERE id = ?').run(
        row.last_message_at,
        existing.id,
      );
      db.prepare('DELETE FROM conversations WHERE id = ?').run(row.id);
    } else {
      const [a, b] = [primaryId, other].sort();
      db.prepare('UPDATE conversations SET user_a = ?, user_b = ? WHERE id = ?').run(a, b, row.id);
    }
  }
  db.prepare('UPDATE messages SET sender_id = ? WHERE sender_id = ?').run(primaryId, secondaryId);
}

function mergeReferrals(primaryId, secondaryId) {
  db.prepare(
    `DELETE FROM referrals
      WHERE (referrer_id = ? AND invitee_id = ?) OR (referrer_id = ? AND invitee_id = ?)`,
  ).run(secondaryId, primaryId, primaryId, secondaryId);
  const primaryInvite = db.prepare('SELECT 1 AS x FROM referrals WHERE invitee_id = ?').get(primaryId);
  if (primaryInvite) {
    db.prepare('DELETE FROM referrals WHERE invitee_id = ?').run(secondaryId);
  } else {
    db.prepare('UPDATE referrals SET invitee_id = ? WHERE invitee_id = ?').run(primaryId, secondaryId);
  }
  db.prepare('UPDATE referrals SET referrer_id = ? WHERE referrer_id = ?').run(primaryId, secondaryId);
}

/**
 * Merge every row owned by the duplicate into the primary account, then remove
 * the duplicate. Runs in one SQLite transaction; a validation error rolls all
 * changes back and leaves both accounts untouched.
 */
export function mergeAccountsByCode({ code, secondaryId }) {
  const normalized = normalizeMergeCode(code);
  if (!normalized) {
    throw new HttpError(400, 'merge_code_invalid', 'Введите код объединения из основного аккаунта');
  }
  return withTx(() => {
    const at = now();
    const codeRow = db.prepare('SELECT * FROM account_merge_codes WHERE code = ?').get(normalized);
    if (!codeRow || codeRow.used_at || codeRow.expires_at <= at) {
      throw new HttpError(400, 'merge_code_invalid', 'Код объединения не найден или уже истёк');
    }
    if (codeRow.user_id === secondaryId) {
      throw new HttpError(400, 'merge_self', 'Нельзя объединить аккаунт с самим собой');
    }
    const primary = db.prepare('SELECT * FROM users WHERE id = ?').get(codeRow.user_id);
    const secondary = db.prepare('SELECT * FROM users WHERE id = ?').get(secondaryId);
    if (!primary || !secondary) {
      throw new HttpError(400, 'merge_code_invalid', 'Аккаунт для объединения не найден');
    }
    if (secondary.password_hash !== '!external-only') {
      throw new HttpError(
        400,
        'merge_password_account',
        'Аккаунт с входом по e-mail и паролю нельзя присоединить как дубликат. Создайте код в нём и введите код в другом аккаунте.',
      );
    }
    if (secondary.is_admin && !primary.is_admin) {
      throw new HttpError(
        403,
        'merge_admin_target',
        'Аккаунт владельца нельзя присоединить к обычному аккаунту. Создайте код в аккаунте владельца.',
      );
    }
    const primaryProviders = new Set(
      db
        .prepare('SELECT provider FROM identities WHERE user_id = ?')
        .all(primary.id)
        .map((row) => row.provider),
    );
    const secondaryIdentities = db.prepare('SELECT * FROM identities WHERE user_id = ?').all(secondary.id);
    const conflict = secondaryIdentities.find((row) => primaryProviders.has(row.provider));
    if (conflict) {
      throw new HttpError(
        409,
        'merge_identity_conflict',
        'К обоим аккаунтам уже привязан один и тот же сервис — объединить их автоматически нельзя.',
      );
    }

    mergeUserFields(primary, secondary);
    db.prepare('UPDATE identities SET user_id = ? WHERE user_id = ?').run(primary.id, secondary.id);

    if (primary.is_admin) {
      db.prepare('UPDATE admin_sessions SET user_id = ? WHERE user_id = ?').run(primary.id, secondary.id);
      db.prepare('UPDATE admin_passkeys SET user_id = ? WHERE user_id = ?').run(primary.id, secondary.id);
      db.prepare('UPDATE OR IGNORE admin_telegram SET user_id = ? WHERE user_id = ?').run(primary.id, secondary.id);
      db.prepare('DELETE FROM admin_telegram WHERE user_id = ?').run(secondary.id);
    }
    db.prepare('DELETE FROM admin_link_codes WHERE user_id IN (?, ?)').run(primary.id, secondary.id);
    db.prepare('DELETE FROM admin_passkey_challenges WHERE user_id IN (?, ?)').run(primary.id, secondary.id);
    db.prepare('UPDATE moderation_log SET user_id = ? WHERE user_id = ?').run(primary.id, secondary.id);
    db.prepare('UPDATE moderation_log SET admin_id = ? WHERE admin_id = ?').run(primary.id, secondary.id);
    db.prepare('UPDATE video_moderation_log SET admin_id = ? WHERE admin_id = ?').run(primary.id, secondary.id);
    db.prepare('UPDATE promo_codes SET used_by = ? WHERE used_by = ?').run(primary.id, secondary.id);
    db.prepare('UPDATE promo_codes SET created_by = ? WHERE created_by = ?').run(primary.id, secondary.id);
    db.prepare('UPDATE promo_codes SET revoked_by = ? WHERE revoked_by = ?').run(primary.id, secondary.id);

    mergeVideos(primary.id, secondary.id);
    mergeSubscriptions(primary.id, secondary.id, at);
    mergeLikes(primary.id, secondary.id);
    mergeViews(primary.id, secondary.id);
    mergeConversations(primary.id, secondary.id);
    mergeReferrals(primary.id, secondary.id);
    db.prepare(
      `INSERT OR IGNORE INTO legal_acceptances (user_id, document, version, accepted_at, ip, user_agent, source)
       SELECT ?, document, version, accepted_at, ip, user_agent, source
         FROM legal_acceptances WHERE user_id = ?`,
    ).run(primary.id, secondary.id);
    db.prepare('UPDATE sessions SET user_id = ? WHERE user_id = ?').run(primary.id, secondary.id);
    db.prepare('UPDATE account_merge_codes SET used_at = ? WHERE code = ?').run(at, normalized);
    db.prepare('DELETE FROM users WHERE id = ?').run(secondary.id);

    // If the merged profile is now complete for the first time, pay the
    // inviter exactly once through the normal referral path.
    completeProfileIfReady(primary.id);
    return db.prepare('SELECT * FROM users WHERE id = ?').get(primary.id);
  });
}

export { normalizeMergeCode };
