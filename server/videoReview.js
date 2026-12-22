import crypto from 'node:crypto';

/** Review links go to Telegram and the admin dashboard; they are not public feed links. */
export const REVIEW_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;

function signingSecret() {
  return (
    process.env.PARAHUB_REVIEW_SECRET ||
    process.env.TELEGRAM_BOT_TOKEN ||
    'parahub-local-review-secret'
  );
}

export function makeReviewToken(videoId, ttlMs = REVIEW_TOKEN_TTL_MS) {
  const expiresAt = Date.now() + ttlMs;
  const payload = `${videoId}.${expiresAt}`;
  const signature = crypto.createHmac('sha256', signingSecret()).update(payload).digest('base64url');
  return `${expiresAt}.${signature}`;
}

export function verifyReviewToken(videoId, token) {
  try {
    const [expiresRaw, signature] = String(token || '').split('.');
    const expiresAt = Number(expiresRaw);
    if (!Number.isFinite(expiresAt) || expiresAt < Date.now() || !signature) return false;
    const expected = crypto
      .createHmac('sha256', signingSecret())
      .update(`${videoId}.${expiresRaw}`)
      .digest('base64url');
    const a = Buffer.from(signature);
    const b = Buffer.from(expected);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

export function adminVideoUrl(file, videoId) {
  return `/media/videos/${encodeURIComponent(file)}?review=${encodeURIComponent(makeReviewToken(videoId))}`;
}
