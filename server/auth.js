import crypto from 'node:crypto';
import { db, now, token as randomToken, hasActiveSubscription } from './db.js';
import { config } from '../config.js';
import { HttpError, unauthorized, parseCookies, serializeCookie } from './http.js';

const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 64 };

export function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const derived = crypto.scryptSync(password, salt, SCRYPT.keylen, {
    N: SCRYPT.N,
    r: SCRYPT.r,
    p: SCRYPT.p,
    maxmem: 64 * 1024 * 1024,
  });
  return `scrypt$${SCRYPT.N}$${SCRYPT.r}$${SCRYPT.p}$${salt.toString('base64')}$${derived.toString('base64')}`;
}

export function verifyPassword(password, stored) {
  try {
    const [scheme, N, r, p, saltB64, hashB64] = String(stored).split('$');
    if (scheme !== 'scrypt') return false;
    const salt = Buffer.from(saltB64, 'base64');
    const expected = Buffer.from(hashB64, 'base64');
    const derived = crypto.scryptSync(password, salt, expected.length, {
      N: Number(N),
      r: Number(r),
      p: Number(p),
      maxmem: 64 * 1024 * 1024,
    });
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

const sha256 = (value) => crypto.createHash('sha256').update(value).digest('hex');

export function createSession(res, userId, userAgent = '') {
  const plain = randomToken();
  const createdAt = now();
  const expiresAt = createdAt + config.session.ttlMs;
  db.prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at, user_agent) VALUES (?,?,?,?,?)').run(
    sha256(plain),
    userId,
    createdAt,
    expiresAt,
    String(userAgent).slice(0, 300),
  );
  res.setHeader(
    'Set-Cookie',
    serializeCookie(config.session.cookieName, plain, {
      maxAge: config.session.ttlMs / 1000,
      secure: process.env.PARAHUB_COOKIE_SECURE === '1',
    }),
  );
  return plain;
}

export function destroySession(req, res) {
  const cookies = parseCookies(req);
  const plain = cookies[config.session.cookieName];
  if (plain) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha256(plain));
  }
  res.setHeader('Set-Cookie', serializeCookie(config.session.cookieName, '', { maxAge: 0 }));
}

export function currentUser(req) {
  const cookies = parseCookies(req);
  const plain = cookies[config.session.cookieName];
  if (!plain) return null;
  const session = db.prepare('SELECT * FROM sessions WHERE token_hash = ?').get(sha256(plain));
  if (!session) return null;
  if (session.expires_at < now()) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(session.token_hash);
    return null;
  }
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(session.user_id);
  if (!user) return null;
  return user;
}

export function requireUser(user) {
  if (!user) throw unauthorized();
  return user;
}

export function requireSubscription(user) {
  const subscription = hasActiveSubscription(user.id);
  if (!subscription) {
    throw new HttpError(402, 'subscription_required', 'Сообщения доступны по подписке PARAHUB+', {
      plans: config.monetization.plans,
    });
  }
  return subscription;
}

export function requireAdmin(user) {
  const me = requireUser(user);
  if (!me.is_admin) throw new HttpError(403, 'admin_only', 'Доступ только для администратора PARAHUB');
  return me;
}

/** Rejects state-changing requests coming from another origin. */
export function assertSameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return; // same-origin navigations / curl
  try {
    const host = new URL(origin).host;
    if (host !== req.headers.host) {
      throw new HttpError(403, 'bad_origin', 'Запрос с чужого источника');
    }
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(403, 'bad_origin', 'Некорректный Origin');
  }
}

/** Very small fixed-window limiter, enough to make brute force boring. */
const buckets = new Map();
export function rateLimit(key, { limit = 20, windowMs = 60_000 } = {}) {
  const at = now();
  const bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= at) {
    buckets.set(key, { count: 1, resetAt: at + windowMs });
    return;
  }
  bucket.count += 1;
  if (bucket.count > limit) {
    const retryAfter = Math.ceil((bucket.resetAt - at) / 1000);
    throw new HttpError(429, 'rate_limited', `Слишком много попыток. Повторите через ${retryAfter} с.`, {
      retryAfter,
    });
  }
}

setInterval(() => {
  const at = now();
  for (const [key, bucket] of buckets) {
    if (bucket.resetAt <= at) buckets.delete(key);
  }
}, 60_000).unref();

export const validators = {
  email(value) {
    const email = String(value || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(email) || email.length > 160) {
      throw new HttpError(400, 'invalid_email', 'Укажите корректный e-mail');
    }
    return email;
  },
  password(value) {
    const password = String(value || '');
    if (password.length < 8 || password.length > 200) {
      throw new HttpError(400, 'invalid_password', 'Пароль должен быть от 8 символов');
    }
    return password;
  },
  text(value, { min = 0, max = 500, field = 'Поле' } = {}) {
    const text = String(value ?? '').replace(/\r\n/g, '\n').trim();
    if (text.length < min) throw new HttpError(400, 'invalid_text', `${field}: минимум ${min} символов`);
    if (text.length > max) throw new HttpError(400, 'invalid_text', `${field}: максимум ${max} символов`);
    return text;
  },
  age(value) {
    const age = Number(value);
    if (!Number.isInteger(age) || age < 18 || age > 99) {
      throw new HttpError(400, 'invalid_age', 'Возраст должен быть от 18 до 99');
    }
    return age;
  },
};
