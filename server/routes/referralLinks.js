import { db } from '../db.js';
import { sendJson, readJson } from '../http.js';
import { requireUser, rateLimit } from '../auth.js';
import { referralLinks, recordReferralEvent } from '../referrals.js';
import { renderReferralQr } from '../referralQr.js';

export function registerReferralLinkRoutes(router) {
  router.get('/api/referrals/qr.png', async ({ req, res, user, url }) => {
    const me = requireUser(user);
    const code = String(me.ref_code || '').toUpperCase();
    const format = url.searchParams.get('format') === 'card' ? 'card' : 'square';
    const size = url.searchParams.get('size') || 1200;
    const links = referralLinks(req, code);
    const buffer = await renderReferralQr({ url: links.qrUrl, code, format, size });
    const filename = `parahub-referral-${format}-${code}.png`;
    res.writeHead(200, {
      'Content-Type': 'image/png',
      'Content-Length': buffer.length,
      'Cache-Control': 'private, max-age=300',
      'Content-Disposition': `${url.searchParams.get('download') === '1' ? 'attachment' : 'inline'}; filename="${filename}"`,
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(req.method === 'HEAD' ? undefined : buffer);
  });

  router.post('/api/referrals/track', async ({ req, res, ip }) => {
    rateLimit(`referral-track:${ip}`, { limit: 120, windowMs: 60_000 });
    const body = await readJson(req);
    const result = recordReferralEvent(body.code, body.source === 'qr' ? 'qr' : 'link');
    sendJson(res, 200, result);
  });
}

/** /r/:code — short QR entry point. Always sends humans to the landing with ref preserved. */
export function handleShortReferral(req, res, url, pathname) {
  const match = /^\/r\/([A-Za-z0-9_-]{3,40})\/?$/.exec(pathname);
  if (!match) return false;
  const code = decodeURIComponent(match[1]).toUpperCase();
  const user = db.prepare('SELECT id FROM users WHERE ref_code = ?').get(code);
  const source = url.searchParams.get('src') === 'qr' ? 'qr' : 'link';
  if (user) recordReferralEvent(code, source);
  const location = user
    ? `/?ref=${encodeURIComponent(code)}&utm_source=${source === 'qr' ? 'qr' : 'referral'}`
    : '/';
  res.writeHead(302, { Location: location, 'Cache-Control': 'no-store' });
  res.end();
  return true;
}
