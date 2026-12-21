import crypto from 'node:crypto';

/**
 * Validate Telegram Mini App initData per the Telegram Web Apps specification.
 * https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
 *
 * secret_key = HMAC_SHA256(key="WebAppData", data=bot_token)
 * hash       = HEX(HMAC_SHA256(key=secret_key, data=data_check_string))
 */
export function verifyTelegramInitData(initData, botToken, { maxAgeMs = 24 * 60 * 60 * 1000 } = {}) {
  if (!initData || !botToken) return null;

  let params;
  try {
    params = new URLSearchParams(String(initData));
  } catch {
    return null;
  }

  const hash = params.get('hash');
  if (!hash || !/^[a-f0-9]{64}$/i.test(hash)) return null;

  const pairs = [...params.entries()].filter(([key]) => key !== 'hash');
  const dataCheckString = pairs
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([key, value]) => `${key}=${value}`)
    .join('\n');

  const secretKey = crypto.createHmac('sha256', 'WebAppData').update(botToken).digest();
  const calculated = crypto.createHmac('sha256', secretKey).update(dataCheckString).digest('hex');
  const left = Buffer.from(calculated, 'hex');
  const right = Buffer.from(hash.toLowerCase(), 'hex');
  if (left.length !== right.length || !crypto.timingSafeEqual(left, right)) return null;

  const authDate = Number(params.get('auth_date'));
  if (!Number.isFinite(authDate) || authDate <= 0) return null;
  const ageMs = Date.now() - authDate * 1000;
  if (ageMs > maxAgeMs || ageMs < -5 * 60 * 1000) return null;

  let user = null;
  try {
    user = JSON.parse(params.get('user') || 'null');
  } catch {
    return null;
  }
  if (!user || typeof user !== 'object' || !Number.isFinite(Number(user.id))) return null;

  return {
    user,
    authDate,
    queryId: params.get('query_id') || '',
    startParam: params.get('start_param') || '',
  };
}

/**
 * Compute a valid Telegram WebApp initData string for tests.
 * Not used in production request handling.
 */
export function signTelegramInitData(fields, botToken) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(fields)) {
    if (value === undefined || value === null || key === 'hash') continue;
    params.set(key, typeof value === 'string' ? value : JSON.stringify(value));
  }
  params.sort();
  const dataCheckString = [...params.entries()].map(([key, value]) => `${key}=${value}`).join('\n');
  const secretKey = crypto.createHmac('sha256', 'WebAppData').update(botToken).digest();
  const hash = crypto.createHmac('sha256', secretKey).update(dataCheckString).digest('hex');
  params.set('hash', hash);
  return params.toString();
}
