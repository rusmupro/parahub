import { createRequire } from 'node:module';
const requireFrom = createRequire(process.env.PLAYWRIGHT_ROOT + '/');
const { chromium } = requireFrom('playwright-core');
const token = process.env.TELEGRAM_BOT_TOKEN;
if (!token) throw new Error('no token');
const browser = await chromium.launch({ executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: true, args: ['--no-sandbox'], proxy: { server: 'socks5://127.0.0.1:10808' } });
try {
  const ctx = await browser.newContext();
  const resp = await ctx.request.get('https://api.telegram.org/bot' + token + '/getMe');
  console.log('status', resp.status());
  const data = await resp.json();
  console.log(data.ok ? ('ok @' + data.result.username + ' | ' + data.result.first_name) : ('telegram error: ' + data.description));
} catch (e) {
  console.log('error:', e.message.split('\n')[0]);
} finally {
  await browser.close();
}
