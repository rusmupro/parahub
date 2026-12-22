import crypto from 'node:crypto';
import { db, now, token as randomToken } from './db.js';
import { HttpError, parseCookies, serializeCookie } from './http.js';
import { requireAdmin } from './auth.js';

/** Admin-only elevation. Deliberately much shorter than the 30-day app session. */
export const ADMIN_SESSION_TTL_MS = 30 * 60 * 1000;
export const ADMIN_SESSION_COOKIE = 'ph_admin_session';

const sha256 = (value) => crypto.createHash('sha256').update(value).digest('hex');
const cookieSecure = () => process.env.PARAHUB_COOKIE_SECURE === '1';

function appendSetCookie(res, cookie) {
  const previous = res.getHeader('Set-Cookie');
  if (!previous) res.setHeader('Set-Cookie', cookie);
  else res.setHeader('Set-Cookie', [...(Array.isArray(previous) ? previous : [String(previous)]), cookie]);
}

export function createAdminSession(res, userId) {
  const plain = randomToken();
  const createdAt = now();
  const expiresAt = createdAt + ADMIN_SESSION_TTL_MS;
  db.prepare('DELETE FROM admin_sessions WHERE expires_at <= ?').run(createdAt);
  db.prepare('INSERT INTO admin_sessions (token_hash, user_id, created_at, expires_at) VALUES (?,?,?,?)').run(
    sha256(plain),
    userId,
    createdAt,
    expiresAt,
  );
  appendSetCookie(
    res,
    serializeCookie(ADMIN_SESSION_COOKIE, plain, {
      maxAge: ADMIN_SESSION_TTL_MS / 1000,
      secure: cookieSecure(),
    }),
  );
  return expiresAt;
}

export function readAdminSession(req, userId) {
  const plain = parseCookies(req)[ADMIN_SESSION_COOKIE];
  if (!plain) return null;
  const session = db.prepare('SELECT * FROM admin_sessions WHERE token_hash = ?').get(sha256(plain));
  if (!session) return null;
  if (session.expires_at <= now()) {
    db.prepare('DELETE FROM admin_sessions WHERE token_hash = ?').run(session.token_hash);
    return null;
  }
  if (session.user_id !== userId) return null;
  return session;
}

export function clearAdminSession(req, res) {
  const plain = parseCookies(req)[ADMIN_SESSION_COOKIE];
  if (plain) db.prepare('DELETE FROM admin_sessions WHERE token_hash = ?').run(sha256(plain));
  appendSetCookie(
    res,
    serializeCookie(ADMIN_SESSION_COOKIE, '', { maxAge: 0, secure: cookieSecure() }),
  );
}

export function requireAdminUnlocked(req, user) {
  const admin = requireAdmin(user);
  const session = readAdminSession(req, admin.id);
  if (!session) {
    throw new HttpError(403, 'admin_locked', 'Подтвердите вход владельца паролем');
  }
  return { admin, adminExpiresAt: session.expires_at };
}
