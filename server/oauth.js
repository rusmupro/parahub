import crypto from 'node:crypto';
import { createSession, rateLimit } from './auth.js';
import { HttpError, parseCookies, sendJson, serializeCookie } from './http.js';
import { findOrCreateExternalUser } from './socialUsers.js';
import { LEGAL_VERSION, recordLegalAcceptance } from './legal.js';

/**
 * Quick sign-in with Russian identity providers (authorization code flow).
 *
 * Credentials are read from the server environment only:
 *   YANDEX_CLIENT_ID, YANDEX_CLIENT_SECRET
 *   VK_CLIENT_ID, [VK_SERVICE_TOKEN]
 * Sber ID is intentionally not enabled until its partner credentials and
 * client certificate are provided — its OAuth endpoint requires them.
 *
 * Redirect URI to register at the provider:
 *   https://parahub.ru/api/auth/oauth/yandex/callback
 *   https://parahub.ru/api/auth/oauth/vk/callback
 */

const OAUTH_COOKIE = 'ph_oauth_state';
const STATE_TTL_MS = 15 * 60 * 1000;
const oauthStates = new Map();

const env = (name) => String(process.env[name] || '').trim();

export function oauthProviders() {
  const providers = [];
  if (env('YANDEX_CLIENT_ID') && env('YANDEX_CLIENT_SECRET')) {
    providers.push({ id: 'yandex', label: 'Яндекс', tone: 'yandex' });
  }
  if (env('VK_CLIENT_ID')) providers.push({ id: 'vk', label: 'VK ID', tone: 'vk' });
  return providers;
}

function publicOrigin(req) {
  const fixed = env('PARAHUB_PUBLIC_URL');
  if (fixed) return fixed.replace(/\/+$/, '');
  const proto =
    String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() ||
    (req.socket.encrypted ? 'https' : 'http');
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || 'parahub.ru')
    .split(',')[0]
    .trim();
  return `${proto}://${host}`;
}

function callbackUrl(req, provider) {
  return `${publicOrigin(req)}/api/auth/oauth/${provider}/callback`;
}

function randomState() {
  return crypto.randomBytes(24).toString('base64url');
}

function pkcePair() {
  const verifier = crypto.randomBytes(48).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  return { verifier, challenge };
}

function isHttps(req) {
  return publicOrigin(req).startsWith('https://');
}

function safeRedirect(res, location, extraCookie = null) {
  if (extraCookie) res.setHeader('Set-Cookie', extraCookie);
  res.writeHead(302, { Location: location, 'Cache-Control': 'no-store' });
  res.end();
}

function failRedirect(req, res, providerId, message) {
  let cookie = null;
  try {
    cookie = serializeCookie(OAUTH_COOKIE, '', { maxAge: 0, secure: isHttps(req) });
  } catch {
    /* ignore */
  }
  const params = new URLSearchParams({ auth: 'login', oauth_error: message, provider: providerId });
  safeRedirect(res, `/app?${params}#/feed`, cookie);
}

async function jsonOrThrow(response, context) {
  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    /* handled below */
  }
  if (!response.ok || !data) {
    const detail = data?.error_description || data?.error || data?.message || `${response.status}`;
    throw new Error(`${context}: ${detail}`);
  }
  return data;
}

const PROVIDERS = {
  yandex: {
    buildAuthUrl({ clientId, redirectUri, state }) {
      const params = new URLSearchParams({
        response_type: 'code',
        client_id: clientId,
        redirect_uri: redirectUri,
        state,
      });
      return `https://oauth.yandex.ru/authorize?${params.toString()}`;
    },

    async signIn({ code, redirectUri }) {
      const clientId = env('YANDEX_CLIENT_ID');
      const clientSecret = env('YANDEX_CLIENT_SECRET');
      const tokenResponse = await fetch('https://oauth.yandex.ru/token', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          code,
          client_id: clientId,
          client_secret: clientSecret,
          redirect_uri: redirectUri,
        }),
      });
      const token = await jsonOrThrow(tokenResponse, 'Yandex token');
      if (!token.access_token) throw new Error('Yandex token: no access_token');

      const infoResponse = await fetch('https://login.yandex.ru/info?format=json', {
        headers: { Authorization: `OAuth ${token.access_token}`, accept: 'application/json' },
      });
      const info = await jsonOrThrow(infoResponse, 'Yandex userinfo');
      if (!info.id) throw new Error('Yandex userinfo: no id');

      const name = [info.first_name, info.last_name].filter(Boolean).join(' ').trim()
        || info.display_name
        || info.real_name
        || info.login
        || '';
      const gender = info.sex === 'female' ? 'female' : info.sex === 'male' ? 'male' : 'other';
      return {
        providerUserId: String(info.id),
        name,
        email: info.default_email || (Array.isArray(info.emails) ? info.emails[0] : '') || '',
        avatarUrl: null,
        gender,
      };
    },
  },

  vk: {
    buildAuthUrl({ clientId, redirectUri, state, pkce }) {
      const params = new URLSearchParams({
        response_type: 'code',
        client_id: clientId,
        redirect_uri: redirectUri,
        state,
        code_challenge: pkce.challenge,
        code_challenge_method: 'S256',
      });
      return `https://id.vk.ru/authorize?${params.toString()}`;
    },

    async signIn({ code, redirectUri, state, deviceId, pkce }) {
      const clientId = env('VK_CLIENT_ID');
      const form = new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        code_verifier: pkce.verifier,
        client_id: clientId,
        device_id: deviceId || '',
        redirect_uri: redirectUri,
        state,
      });
      if (env('VK_SERVICE_TOKEN')) form.set('service_token', env('VK_SERVICE_TOKEN'));
      if (env('VK_CLIENT_SECRET')) form.set('client_secret', env('VK_CLIENT_SECRET'));

      const tokenResponse = await fetch('https://id.vk.ru/oauth2/auth', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
        body: form,
      });
      const token = await jsonOrThrow(tokenResponse, 'VK ID token');
      if (!token.access_token) throw new Error('VK ID token: no access_token');

      const infoResponse = await fetch('https://id.vk.ru/oauth2/user_info', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
        body: new URLSearchParams({ access_token: token.access_token, client_id: clientId }),
      });
      const info = await jsonOrThrow(infoResponse, 'VK ID userinfo');
      // Real response shape is { user: {...} }, but accept a flat object too.
      const user = info.user || info.response?.user || info;
      const userId = user.user_id || token.user_id;
      if (!userId) throw new Error('VK ID userinfo: no user_id');
      const gender = user.sex === 1 ? 'female' : user.sex === 2 ? 'male' : 'other';
      return {
        providerUserId: String(userId),
        name: [user.first_name, user.last_name].filter(Boolean).join(' ').trim(),
        email: user.email || '',
        avatarUrl: user.avatar || null,
        gender,
      };
    },
  },
};

function cleanupStates() {
  const cutoff = Date.now() - STATE_TTL_MS;
  for (const [key, value] of oauthStates) {
    if (value.createdAt < cutoff) oauthStates.delete(key);
  }
}

function callbackParams(url) {
  // VK ID can send flat query params (code/state/device_id) or JSON in `payload`.
  let payload = null;
  const rawPayload = url.searchParams.get('payload');
  if (rawPayload) {
    try {
      payload = JSON.parse(rawPayload);
    } catch {
      try {
        payload = JSON.parse(Buffer.from(rawPayload, 'base64url').toString('utf8'));
      } catch {
        /* ignore */
      }
    }
  }
  const get = (key) => url.searchParams.get(key) || (payload && payload[key]) || '';
  return {
    code: String(get('code') || ''),
    state: String(get('state') || ''),
    deviceId: String(get('device_id') || ''),
    error: String(get('error') || ''),
    errorDescription: String(get('error_description') || ''),
  };
}

export function registerOAuthRoutes(router) {
  router.get('/api/auth/providers', async ({ res }) => {
    sendJson(res, 200, {
      providers: oauthProviders(),
      telegramBot: env('TELEGRAM_BOT_USERNAME') || 'parahub_app',
    });
  });

  for (const providerId of Object.keys(PROVIDERS)) {
    router.get(`/api/auth/oauth/${providerId}/start`, async ({ req, res, url, ip }) => {
      rateLimit(`oauth-start:${ip}`, { limit: 40, windowMs: 10 * 60_000 });
      const enabled = oauthProviders().some((provider) => provider.id === providerId);
      if (!enabled) {
        throw new HttpError(404, 'oauth_not_configured', 'Этот способ входа пока не подключён');
      }
      if (url.searchParams.get('accept_legal') !== '1') {
        return failRedirect(req, res, providerId, 'Перед входом подтвердите согласия с документами PARAHUB.');
      }
      cleanupStates();

      const provider = PROVIDERS[providerId];
      const state = randomState();
      const pkce = providerId === 'vk' ? pkcePair() : null;
      const redirectUri = callbackUrl(req, providerId);
      const refCode = String(url.searchParams.get('ref') || '').trim().toUpperCase().slice(0, 32);
      oauthStates.set(state, {
        providerId,
        redirectUri,
        pkce,
        refCode,
        legalVersion: LEGAL_VERSION,
        legalAccepted: true,
        createdAt: Date.now(),
      });

      res.setHeader(
        'Set-Cookie',
        serializeCookie(OAUTH_COOKIE, state, { maxAge: STATE_TTL_MS / 1000, secure: isHttps(req) }),
      );
      const authUrl = provider.buildAuthUrl({
        clientId: providerId === 'vk' ? env('VK_CLIENT_ID') : env('YANDEX_CLIENT_ID'),
        redirectUri,
        state,
        pkce,
      });
      safeRedirect(res, authUrl);
    });

    router.get(`/api/auth/oauth/${providerId}/callback`, async ({ req, res, url, ip }) => {
      rateLimit(`oauth-callback:${ip}`, { limit: 60, windowMs: 10 * 60_000 });
      const provider = PROVIDERS[providerId];
      const params = callbackParams(url);
      const cookieState = parseCookies(req)[OAUTH_COOKIE] || '';
      const saved = params.state ? oauthStates.get(params.state) : null;

      if (params.error) {
        console.warn(`[oauth] ${providerId}: provider returned ${params.error}`);
        return failRedirect(req, res, providerId, 'Вы отменили вход через сервис. Можно попробовать ещё раз.');
      }

      if (
        !params.state ||
        cookieState !== params.state ||
        !saved ||
        saved.providerId !== providerId ||
        Date.now() - saved.createdAt > STATE_TTL_MS
      ) {
        return failRedirect(req, res, providerId, 'Срок входа истёк или запрос устарел. Попробуйте ещё раз.');
      }
      oauthStates.delete(params.state);

      if (!saved.legalAccepted || saved.legalVersion !== LEGAL_VERSION) {
        return failRedirect(req, res, providerId, 'Условия использования обновились. Подтвердите согласия ещё раз.');
      }

      if (!params.code) {
        return failRedirect(req, res, providerId, 'Сервис не передал код подтверждения. Попробуйте ещё раз.');
      }

      try {
        const profile = await provider.signIn({
          code: params.code,
          redirectUri: saved.redirectUri,
          state: params.state,
          deviceId: params.deviceId,
          pkce: saved.pkce,
        });
        const result = findOrCreateExternalUser({
          provider: providerId,
          providerUserId: profile.providerUserId,
          name: profile.name,
          email: profile.email,
          avatarUrl: profile.avatarUrl,
    gender: profile.gender,
    refCode: saved.refCode,
    source: `oauth:${providerId}`,
    });
        recordLegalAcceptance(result.user.id, {
          ip,
          userAgent: req.headers['user-agent'],
          source: `oauth:${providerId}`,
        });
        createSession(res, result.user.id, req.headers['user-agent']);
        const target = result.created
          ? `/app?auth=complete&provider=${providerId}#/me`
          : '/app#/feed';
        return safeRedirect(res, target);
      } catch (error) {
        console.error(`[oauth] ${providerId} callback failed:`, error?.message || error);
        return failRedirect(
          req,
          res,
          providerId,
          'Не удалось войти через выбранный сервис. Попробуйте ещё раз или войдите по e-mail.',
        );
      }
    });
  }
}
