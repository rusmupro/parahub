import { randomInt } from 'node:crypto';
import { db, uid, now } from './db.js';
import { HttpError } from './http.js';

/** 9999-12-31T23:59:59Z — still a normal JS timestamp, but never expires in practice. */
export const LIFETIME_EXPIRES_AT = 253402300799000;
const DAY_MS = 86_400_000;
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export const PROMO_KINDS = {
  month: {
    id: 'month',
    label: '1 месяц',
    description: '30 дней PARAHUB+',
    prefix: 'PH-1M',
    planId: 'promo_month',
    days: 30,
  },
  quarter: {
    id: 'quarter',
    label: '3 месяца',
    description: '90 дней PARAHUB+',
    prefix: 'PH-3M',
    planId: 'promo_quarter',
    days: 90,
  },
  year: {
    id: 'year',
    label: '1 год',
    description: '365 дней PARAHUB+',
    prefix: 'PH-1Y',
    planId: 'promo_year',
    days: 365,
  },
  first: {
    id: 'first',
    label: 'PARAHUB FIRST',
    description: 'Бессрочная подписка',
    prefix: 'PH-FIRST',
    planId: 'first',
    days: null,
    lifetime: true,
  },
};

export function promoKind(kind) {
  return PROMO_KINDS[String(kind || '')] || null;
}

export function normalizePromoCode(value) {
  return String(value ?? '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '')
    .replace(/[–—]/g, '-');
}

function randomChunk(length) {
  let value = '';
  for (let i = 0; i < length; i += 1) value += ALPHABET[randomInt(ALPHABET.length)];
  return value;
}

function newPromoCode(kind) {
  const spec = promoKind(kind);
  if (!spec) throw new HttpError(400, 'promo_kind_invalid', 'Неизвестный тип промокода');
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const code = `${spec.prefix}-${randomChunk(4)}-${randomChunk(4)}`;
    if (!db.prepare('SELECT 1 AS x FROM promo_codes WHERE code = ?').get(code)) return code;
  }
  throw new HttpError(503, 'promo_code_exhausted', 'Не удалось создать уникальный код, попробуйте ещё раз');
}

export function promoView(row) {
  if (!row) return null;
  const spec = promoKind(row.kind);
  return {
    id: row.id,
    code: row.code,
    kind: row.kind,
    label: spec?.label || row.kind,
    description: spec?.description || '',
    createdAt: row.created_at,
    usedAt: row.used_at || null,
    usedBy: row.used_by || null,
    usedByName: row.used_by_name || '',
    usedByEmail: row.used_by_email || '',
    revokedAt: row.revoked_at || null,
    usedSubscriptionId: row.used_subscription_id || null,
    status: row.revoked_at ? 'revoked' : row.used_at ? 'used' : 'active',
  };
}

export function createPromoCode(kind, adminId) {
  const spec = promoKind(kind);
  if (!spec) throw new HttpError(400, 'promo_kind_invalid', 'Неизвестный тип промокода');
  const id = uid();
  const code = newPromoCode(kind);
  const at = now();
  db.prepare(
    'INSERT INTO promo_codes (id, code, kind, created_by, created_at) VALUES (?,?,?,?,?)',
  ).run(id, code, kind, adminId, at);
  return promoView(db.prepare('SELECT * FROM promo_codes WHERE id = ?').get(id));
}

export function listPromoCodes(limit = 100) {
  return db
    .prepare(
      `SELECT p.*, u.name AS used_by_name, u.email AS used_by_email
         FROM promo_codes p
         LEFT JOIN users u ON u.id = p.used_by
         ORDER BY p.created_at DESC LIMIT ?`,
    )
    .all(Math.max(1, Math.min(300, Number(limit) || 100)))
    .map(promoView);
}

export function revokePromoCode(id, adminId) {
  const row = db.prepare('SELECT * FROM promo_codes WHERE id = ?').get(String(id));
  if (!row) throw new HttpError(404, 'promo_not_found', 'Промокод не найден');
  if (row.used_at) {
    throw new HttpError(409, 'promo_already_used', 'Промокод уже использован — подписка выдана');
  }
  if (!row.revoked_at) {
    db.prepare('UPDATE promo_codes SET revoked_at = ?, revoked_by = ? WHERE id = ?').run(now(), adminId, row.id);
  }
  return promoView(db.prepare('SELECT * FROM promo_codes WHERE id = ?').get(row.id));
}

/**
 * Redeem a one-time code. Code claim, subscription grant and rollback happen in
 * one SQLite transaction, so two simultaneous redemptions cannot both succeed.
 */
export function redeemPromoCode(userId, rawCode) {
  const code = normalizePromoCode(rawCode);
  if (!code) throw new HttpError(400, 'promo_required', 'Введите промокод');
  const at = now();
  db.exec('BEGIN IMMEDIATE');
  try {
    const row = db.prepare('SELECT * FROM promo_codes WHERE code = ?').get(code);
    if (!row) throw new HttpError(404, 'promo_not_found', 'Такого промокода нет');
    if (row.revoked_at) throw new HttpError(410, 'promo_revoked', 'Промокод отозван');
    if (row.used_at) throw new HttpError(409, 'promo_used', 'Промокод уже использован');
    const spec = promoKind(row.kind);
    if (!spec) throw new HttpError(400, 'promo_invalid', 'Неизвестный тип промокода');

    const lifetime = db
      .prepare(
        "SELECT id FROM subscriptions WHERE user_id = ? AND status IN ('active','canceled') AND is_lifetime = 1 LIMIT 1",
      )
      .get(userId);
    if (lifetime) {
      throw new HttpError(409, 'lifetime_active', 'У вас уже PARAHUB FIRST — бессрочная подписка');
    }

    const current = db
      .prepare(
        `SELECT * FROM subscriptions
          WHERE user_id = ? AND status IN ('active','canceled')
            AND (is_lifetime = 1 OR expires_at > ?)
          ORDER BY is_lifetime DESC, expires_at DESC LIMIT 1`,
      )
      .get(userId, at);

    const subscriptionId = uid();
    const expiresAt = spec.lifetime
      ? LIFETIME_EXPIRES_AT
      : Math.max(at, current?.expires_at || 0) + spec.days * DAY_MS;

    if (current) {
      db.prepare("UPDATE subscriptions SET status = 'superseded' WHERE id = ?").run(current.id);
    }
    db.prepare(
      `INSERT INTO subscriptions
         (id, user_id, plan_id, price, currency, provider, status, is_lifetime, started_at, expires_at, created_at)
       VALUES (?,?,?,0,'RUB','promo','active',?,?,?,?)`,
    ).run(subscriptionId, userId, spec.planId, spec.lifetime ? 1 : 0, at, expiresAt, at);

    const claimed = db
      .prepare(
        `UPDATE promo_codes
            SET used_by = ?, used_at = ?, used_subscription_id = ?
          WHERE id = ? AND used_at IS NULL AND revoked_at IS NULL`,
      )
      .run(userId, at, subscriptionId, row.id);
    if (!claimed.changes) throw new HttpError(409, 'promo_used', 'Промокод уже использован');

    db.exec('COMMIT');
    return {
      code: promoView({
        ...row,
        used_by: userId,
        used_at: at,
        used_subscription_id: subscriptionId,
      }),
      subscription: db.prepare('SELECT * FROM subscriptions WHERE id = ?').get(subscriptionId),
    };
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
