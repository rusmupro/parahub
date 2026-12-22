import fs from 'node:fs';

/**
 * The current Cloudflare quick-tunnel address (when the optional global entry
 * service is running). Used by clients as a last-resort fallback when their
 * VPN blocks the Russian origin IP.
 */
export function globalAppUrl() {
  try {
    const logFile = process.env.PARAHUB_GLOBAL_TUNNEL_LOG || '/var/log/parahub-global.log';
    const log = fs.readFileSync(logFile, 'utf8');
    const urls = log.match(/https:\/\/[a-z0-9.-]+\.(?:trycloudflare\.com|lhr\.life|ophl\.link)/g);
    if (urls?.length) return `${urls[urls.length - 1]}/app`;
  } catch {
    /* tunnel is optional */
  }
  return '';
}
