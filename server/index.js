import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';
import { createRouter, sendJson, sendFile, HttpError, notFound } from './http.js';
import { currentUser, assertSameOrigin } from './auth.js';
import { registerAuthRoutes } from './routes/auth.js';
import { registerOAuthRoutes } from './oauth.js';
import { registerFeedRoutes } from './routes/feed.js';
import { registerChatRoutes } from './routes/chat.js';
import { registerBillingRoutes } from './routes/billing.js';
import { registerProfileRoutes } from './routes/profile.js';
import { registerAdminRoutes } from './routes/admin.js';
import { registerAccountRoutes } from './routes/account.js';
import { registerPushRoutes } from './routes/push.js';
import { registerAnalyticsRoutes } from './routes/analytics.js';
import { registerPhtRoutes } from './routes/pht.js';
import { findCityBySlug, renderCityPage, renderCitiesIndex, sitemapXml } from './cityPages.js';
import { llmsTxt, llmsFullTxt, aiTxt, aiProfileJson } from './llms.js';
import { renderContentPage } from './contentPages.js';
import { db } from './db.js';
import { videoView } from './serialize.js';
import { startTelegramAdminBot } from './adminBot.js';
import { startPhtTelegramScheduler } from './pulseTelegram.js';
import { registerSafetyRoutes } from './routes/safety.js';
import { registerRequestRoutes } from './routes/requests.js';
import { registerScreenTestRoutes } from './routes/screenTests.js';
import { registerMerchRoutes } from './routes/merch.js';
import { registerReferralLinkRoutes, handleShortReferral } from './routes/referralLinks.js';
import { PAGE_LOCALE_CODES, localizedLandingHtml, localeRedirectTarget } from './i18n.js';
import { readAdminSession } from './adminAuth.js';
import { verifyReviewToken } from './videoReview.js';

const router = createRouter();
registerAuthRoutes(router);
registerOAuthRoutes(router);
registerFeedRoutes(router);
registerChatRoutes(router);
registerBillingRoutes(router);
registerProfileRoutes(router);
registerAdminRoutes(router);
registerAccountRoutes(router);
registerPushRoutes(router);
registerAnalyticsRoutes(router);
registerPhtRoutes(router);
  registerSafetyRoutes(router);
  registerRequestRoutes(router);
  registerScreenTestRoutes(router);
  registerMerchRoutes(router);
  registerReferralLinkRoutes(router);

const SAFE_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'same-origin',
};

function resolveInside(baseDir, urlPath) {
  const decoded = decodeURIComponent(urlPath);
  const target = path.resolve(baseDir, '.' + path.posix.normalize(decoded));
  const root = path.resolve(baseDir);
  if (target !== root && !target.startsWith(root + path.sep)) return null;
  return target;
}

const HTML_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => HTML_ESCAPES[character]);
}

function shareOrigin(req) {
  const proto =
    String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() ||
    (req.socket.encrypted ? 'https' : 'http');
  const host =
    String(req.headers['x-forwarded-host'] || req.headers.host || 'parahub.ru')
      .split(',')[0]
      .trim();
  return `${proto}://${host}`;
}

/**
 * Small Open Graph page for a shared profile. Messengers read the meta tags,
 * while humans are redirected to the SPA route /app#/u/:id.
 */
function sharePreviewPage(req, row, video) {
  const origin = shareOrigin(req);
  const appPath = `/app#/u/${encodeURIComponent(row.id)}`;
  const canonical = `${origin}/u/${encodeURIComponent(row.id)}`;
  const headline = `${row.name}, ${row.age}`;
  const title = `${headline} — живое видео-знакомство в PARAHUB`;
  const details = [row.city, row.job].filter(Boolean).join(' · ');
  const rawDescription = [details, row.bio?.trim()]
    .filter(Boolean)
    .join('. ')
    .replace(/[.\s]+$/, '');
  const description = `${rawDescription || headline}. Смотрите видео и знакомьтесь в PARAHUB.`.slice(0, 220);
  const image = new URL(video?.poster || '/img/logo.png', origin).href;
  const initial = [...String(row.name || '?')][0]?.toUpperCase() || '?';
  const jsTarget = JSON.stringify(appPath).replace(/</g, '\\u003c');

  return `<!doctype html>
<html lang="ru">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="theme-color" content="#f3eee3" />
    <title>${escapeHtml(title)}</title>
    <meta name="description" content="${escapeHtml(description)}" />
    <link rel="canonical" href="${escapeHtml(canonical)}" />
    <meta property="og:type" content="profile" />
    <meta property="og:site_name" content="PARAHUB" />
    <meta property="og:locale" content="ru_RU" />
    <meta property="og:title" content="${escapeHtml(title)}" />
    <meta property="og:description" content="${escapeHtml(description)}" />
    <meta property="og:url" content="${escapeHtml(canonical)}" />
    <meta property="og:image" content="${escapeHtml(image)}" />
    <meta property="og:image:alt" content="${escapeHtml(headline)} — анкета PARAHUB" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${escapeHtml(title)}" />
    <meta name="twitter:description" content="${escapeHtml(description)}" />
    <meta name="twitter:image" content="${escapeHtml(image)}" />
    <meta http-equiv="refresh" content="0; url=${escapeHtml(appPath)}" />
    <style>
      * { box-sizing: border-box; }
      body { margin: 0; min-height: 100vh; display: grid; place-items: center; padding: 20px;
        background: #f3eee3 radial-gradient(rgba(17,21,19,.1) .6px, transparent .8px) 0 0 / 5px 5px;
        color: #111513; font-family: "Segoe UI", system-ui, sans-serif; }
      .card { width: min(100%, 360px); padding: 16px; border: 2px solid #111513; border-radius: 20px;
        background: #fffdf7; box-shadow: 6px 6px 0 #111513; }
      .photo { width: 100%; aspect-ratio: 9 / 16; object-fit: cover; border: 2px solid #111513; border-radius: 14px; display: block; }
      .mono { width: 88px; height: 88px; margin: 12px auto; display: grid; place-items: center;
        border: 2px solid #111513; border-radius: 50%; background: #0bbdb7; font-size: 38px; font-weight: 800; }
      .brand { margin: 14px 0 10px; font-size: 10px; font-weight: 800; letter-spacing: .14em; text-transform: uppercase; }
      h1 { margin: 0 0 5px; font-size: 26px; line-height: 1.1; letter-spacing: -.04em; }
      p { margin: 0 0 8px; color: #5f6a64; line-height: 1.45; font-size: 14px; }
      a { display: inline-flex; margin-top: 6px; padding: 11px 17px; border-radius: 10px; border: 2px solid #111513;
        background: #111513; color: #fffdf7; text-decoration: none; font-weight: 700; }
    </style>
    <script>location.replace(${jsTarget});</script>
  </head>
  <body>
    <main class="card">
      ${video?.poster ? `<img class="photo" src="${escapeHtml(video.poster)}" alt="${escapeHtml(headline)}" />` : `<div class="mono">${escapeHtml(initial)}</div>`}
      <div class="brand">PARAHUB · живое видео</div>
      <h1>${escapeHtml(headline)}</h1>
      <p>${escapeHtml(details || 'Видео-знакомство')}</p>
      ${row.bio ? `<p>${escapeHtml(row.bio)}</p>` : ''}
      <a href="${escapeHtml(appPath)}">Открыть анкету →</a>
    </main>
  </body>
</html>`;
}

async function handle(req, res) {
  for (const [key, value] of Object.entries(SAFE_HEADERS)) res.setHeader(key, value);

  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = url.pathname;
  const localeMatch = new RegExp(`^/(${PAGE_LOCALE_CODES.filter((code) => code !== 'ru').join('|')})(?:/(.*))?$`).exec(pathname);
  if (localeMatch && (req.method === 'GET' || req.method === 'HEAD')) {
    const locale = localeMatch[1];
    const rest = localeMatch[2];
    if (rest === undefined) {
      res.writeHead(302, { Location: `/${locale}/${url.search}` });
      res.end();
      return;
    }
    if (rest === '') {
      const html = localizedLandingHtml(locale);
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Language': locale,
        'Cache-Control': 'no-cache',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'same-origin',
      });
      res.end(req.method === 'HEAD' ? undefined : html);
      return;
    }
    res.writeHead(302, { Location: localeRedirectTarget(locale, rest, url.search) });
    res.end();
    return;
  }
  const ip = req.socket.remoteAddress || 'local';

  if (pathname === '/admin' || pathname === '/admin/') {
    res.writeHead(302, { Location: '/app#/admin' });
    res.end();
    return;
  }

  if ((req.method === 'GET' || req.method === 'HEAD') && pathname.startsWith('/r/')) {
    if (handleShortReferral(req, res, url, pathname)) return;
  }

  if (pathname.startsWith('/api/')) {
    if (!['GET', 'HEAD', 'POST', 'PATCH', 'DELETE'].includes(req.method)) {
      throw new HttpError(405, 'method_not_allowed', 'Метод не поддерживается');
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') assertSameOrigin(req);

    const match = router.match(req.method, pathname);
    if (!match) {
      const allowed = router.methodsFor(pathname);
      if (allowed.length) {
        res.setHeader('Allow', allowed.map((m) => m.toUpperCase()).join(', '));
        throw new HttpError(405, 'method_not_allowed', 'Метод не поддерживается');
      }
      throw notFound('Такого метода API нет');
    }
    const user = currentUser(req);
    await match.handler({ req, res, url, params: match.params, user, ip });
    return;
  }

  if (pathname.startsWith('/media/')) {
    const filePath = resolveInside(config.mediaDir, pathname.slice('/media'.length));
    if (!filePath) throw notFound();
    if (pathname.startsWith('/media/videos/')) {
      let file;
      try {
        file = decodeURIComponent(pathname.slice('/media/videos/'.length));
      } catch {
        throw notFound();
      }
      const video = db.prepare('SELECT * FROM videos WHERE file = ?').get(file);
      if (!video) throw notFound();
      if (video.moderation_status !== 'approved') {
        const viewer = currentUser(req);
        const reviewToken = url.searchParams.get('review') || '';
        const allowedByReview = verifyReviewToken(video.id, reviewToken);
        const allowedByOwner = Boolean(viewer && viewer.id === video.user_id);
        const allowedByAdmin = Boolean(viewer?.is_admin && readAdminSession(req, viewer.id));
        if (!allowedByReview && !allowedByOwner && !allowedByAdmin) throw notFound();
      }
      // Only an approved video is a stable public asset. Pending/rejected files
      // are served to their owner/admin/review link without long-lived caching.
      await sendFile(req, res, filePath, {
        cacheControl:
          video.moderation_status === 'approved'
            ? 'public, max-age=31536000, immutable'
            : 'private, no-store',
      });
      return;
    }
    // media URLs are versioned in videoView(), so long caching is safe
    await sendFile(req, res, filePath, { cacheControl: 'public, max-age=31536000, immutable' });
    return;
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') throw notFound();

  const shareMatch = /^\/u\/([^/]+)\/?$/.exec(pathname);
  if (shareMatch) {
    let id;
    try {
      id = decodeURIComponent(shareMatch[1]);
    } catch {
      throw notFound('Профиль не найден');
    }
    const row = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
    if (!row || row.moderation_status !== 'approved') throw notFound('Профиль не найден');
    const videoRow = db
      .prepare(
        `SELECT * FROM videos WHERE user_id = ? AND moderation_status = 'approved'
          ORDER BY is_primary DESC, created_at DESC LIMIT 1`,
      )
      .get(row.id);
    if (!videoRow) throw notFound('Профиль не найден');
    const html = sharePreviewPage(req, row, videoView(videoRow));
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'same-origin',
    });
    res.end(req.method === 'HEAD' ? undefined : html);
    return;
  }

  if (pathname === '/cities' || pathname === '/cities/') {
    const html = renderCitiesIndex();
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'same-origin',
    });
    res.end(req.method === 'HEAD' ? undefined : html);
    return;
  }
  if (
    pathname === '/llms.txt' ||
    pathname === '/llms-full.txt' ||
    pathname === '/.well-known/llms.txt' ||
    pathname === '/.well-known/llms-full.txt' ||
    pathname === '/ai.txt' ||
    pathname === '/.well-known/ai.txt'
  ) {
    const full = pathname.includes('llms-full');
    const shortAi = pathname.includes('ai.txt');
    res.writeHead(200, {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, max-age=600',
      'Content-Language': 'ru-RU',
      'Access-Control-Allow-Origin': '*',
    });
    res.end(req.method === 'HEAD' ? undefined : full ? llmsFullTxt() : shortAi ? aiTxt() : llmsTxt());
    return;
  }
  if (pathname === '/ai-profile.json' || pathname === '/.well-known/ai-profile.json') {
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'public, max-age=600',
      'Content-Language': 'ru-RU',
      'Access-Control-Allow-Origin': '*',
    });
    res.end(req.method === 'HEAD' ? undefined : JSON.stringify(aiProfileJson(), null, 2));
    return;
  }
  {
    const contentHtml = renderContentPage(pathname);
    if (contentHtml) {
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-cache',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'same-origin',
      });
      res.end(req.method === 'HEAD' ? undefined : contentHtml);
      return;
    }
  }

  // City landing pages are server-rendered from the landing template, so
  // crawlers receive a unique title, H1, description and canonical URL.
  const cityMatch = /^\/city\/([a-z0-9-]+)\/?$/i.exec(pathname);
  if (cityMatch) {
    const city = findCityBySlug(cityMatch[1]);
    if (city) {
      const html = renderCityPage(city);
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-cache',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'same-origin',
      });
      res.end(req.method === 'HEAD' ? undefined : html);
      return;
    }
  }
  if (pathname === '/sitemap.xml') {
    const xml = sitemapXml();
    res.writeHead(200, {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': 'no-cache',
    });
    res.end(req.method === 'HEAD' ? undefined : xml);
    return;
  }

  // Public landing lives at /, the SPA itself lives at /app (hash routes inside).
  const isAppPath = pathname === '/app' || pathname === '/app/' || pathname.startsWith('/app/');
  if (pathname === '/download' || pathname === '/download/') {
    const downloadPage = path.join(config.publicDir, 'download', 'index.html');
    if (fs.existsSync(downloadPage)) {
      await sendFile(req, res, downloadPage, { cacheControl: 'no-cache' });
      return;
    }
  }
  if (pathname === '/promo/cringe' || pathname === '/promo/cringe/') {
    const campaignPage = path.join(config.publicDir, 'promo', 'cringe', 'index.html');
    if (fs.existsSync(campaignPage)) {
      await sendFile(req, res, campaignPage, { cacheControl: 'no-cache' });
      return;
    }
  }
  const staticPath = resolveInside(config.publicDir, pathname === '/' ? '/landing.html' : pathname);
  if (staticPath && fs.existsSync(staticPath) && fs.statSync(staticPath).isFile()) {
    // no-cache keeps the SPA honest while the prototype is being edited
    await sendFile(req, res, staticPath, { cacheControl: 'no-cache' });
    return;
  }

  // Pretty legal URLs: /legal/offer → public/legal/offer.html (same for the index).
  if (pathname === '/legal' || pathname === '/legal/') {
    const legalIndex = path.join(config.publicDir, 'legal', 'index.html');
    if (fs.existsSync(legalIndex)) {
      await sendFile(req, res, legalIndex, { cacheControl: 'no-cache' });
      return;
    }
  }
  if (/^\/legal\/[a-z0-9-]+\/?$/i.test(pathname)) {
    const legalHtml = resolveInside(config.publicDir, pathname.replace(/\/$/, '') + '.html');
    if (legalHtml && fs.existsSync(legalHtml) && fs.statSync(legalHtml).isFile()) {
      await sendFile(req, res, legalHtml, { cacheControl: 'no-cache' });
      return;
    }
  }

  // /app and its subpaths get the app shell; unknown URLs get the landing page.
  const index = path.join(config.publicDir, isAppPath ? 'index.html' : 'landing.html');
  await sendFile(req, res, index, { cacheControl: 'no-cache' });
}

const server = http.createServer((req, res) => {
  const started = Date.now();
  handle(req, res).catch((error) => {
    if (res.headersSent) {
      res.destroy();
      return;
    }
    if (error instanceof HttpError) {
      sendJson(res, error.status, { error: error.code, message: error.message, ...error.extra });
      return;
    }
    console.error('[parahub] unhandled error', error);
    sendJson(res, 500, { error: 'internal_error', message: 'Внутренняя ошибка сервера' });
  });
  res.on('finish', () => {
    if (process.env.PARAHUB_LOG === '0') return;
    const ms = Date.now() - started;
    if (ms > 400 || res.statusCode >= 400) {
      console.log(`${req.method} ${req.url} → ${res.statusCode} (${ms}ms)`);
    }
  });
});

server.listen(config.port, config.host, () => {
  const url = `http://${config.host}:${config.port}`;
  console.log(`\n  PARAHUB · лента бесплатно, сообщения по подписке`);
  console.log(`  → ${url}\n`);
  startTelegramAdminBot();
  startPhtTelegramScheduler();
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 1500).unref();
  });
}

export { server, router };
