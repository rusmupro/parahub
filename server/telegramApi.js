import https from 'node:https';

export function botToken() {
  return String(process.env.TELEGRAM_BOT_TOKEN || '').trim();
}

export function telegramApiBase() {
  return String(process.env.PARAHUB_TELEGRAM_API_BASE || 'https://api.telegram.org').replace(/\/+$/, '');
}

/** Shared Bot API transport with optional pinned Telegram IP for the Russian server. */
export async function call(method, payload = {}, timeoutMs = 12_000) {
  const token = botToken();
  if (!token) throw new Error('TELEGRAM_BOT_TOKEN is not configured');
  const pinnedIp = String(process.env.PARAHUB_TELEGRAM_API_IP || '').trim();
  if (pinnedIp && !process.env.PARAHUB_TELEGRAM_API_BASE) {
    return new Promise((resolve, reject) => {
      let target;
      try {
        target = new URL(`${telegramApiBase()}/bot${token}/${method}`);
      } catch (error) {
        reject(error);
        return;
      }
      const body = JSON.stringify(payload);
      const request = https.request(
        target,
        {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'content-length': Buffer.byteLength(body),
          },
          // Node 24 may ask the lookup for all addresses because happy-eyeballs
          // is on by default. Return the shape dns.lookup would return in both
          // modes, otherwise net.connect sees an undefined address.
          lookup: (hostname, options, callback) => {
            if (options?.all) callback(null, [{ address: pinnedIp, family: 4 }]);
            else callback(null, pinnedIp, 4);
          },
          autoSelectFamily: false,
          timeout: timeoutMs,
        },
        (response) => {
          let text = '';
          response.setEncoding('utf8');
          response.on('data', (chunk) => (text += chunk));
          response.on('end', () => {
            let data;
            try {
              data = JSON.parse(text);
            } catch {
              reject(new Error(`Telegram ${method}: non-JSON response (${response.statusCode})`));
              return;
            }
            if (!data.ok) {
              reject(new Error(`Telegram ${method}: ${data.description || data.error_code || 'error'}`));
              return;
            }
            resolve(data.result);
          });
        },
      );
      request.on('timeout', () => request.destroy(new Error(`Telegram ${method}: timeout`)));
      request.on('error', reject);
      request.end(body);
    });
  }
  const response = await fetch(`${telegramApiBase()}/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(timeoutMs),
  });
  let data;
  try {
    data = await response.json();
  } catch {
    throw new Error(`Telegram ${method}: non-JSON response (${response.status})`);
  }
  if (!data.ok) throw new Error(`Telegram ${method}: ${data.description || data.error_code || 'error'}`);
  return data.result;
}

export async function softCall(method, payload = {}, timeoutMs = 12_000) {
  try {
    return await call(method, payload, timeoutMs);
  } catch (error) {
    console.warn(`[telegram] ${method}: ${error.message}`);
    return null;
  }
}
