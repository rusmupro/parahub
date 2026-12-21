import { createRequire } from 'node:module';
const requireFrom = createRequire(process.env.PLAYWRIGHT_ROOT + '/');
const { chromium } = requireFrom('playwright-core');
const browser = await chromium.launch({ executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: true, args: ['--no-sandbox', '--no-proxy-server', '--host-resolver-rules=MAP parahub.ru 5.42.110.164, MAP www.parahub.ru 5.42.110.164'] });
try {
  const ctx = await browser.newContext();
  const B = 'https://parahub.ru';
  let r = await ctx.request.get(B + '/api/auth/providers');
  console.log('providers:', JSON.stringify(await r.json()));
  r = await ctx.request.post(B + '/api/auth/telegram', { data: { initData: 'user=%7B%22id%22%3A1%7D&auth_date=1&hash=deadbeef' } });
  console.log('invalid initData status:', r.status(), '|', (await r.json()).message?.slice(0,80));
  r = await ctx.request.get(B + '/js/telegram.js');
  console.log('telegram.js:', r.status(), (await r.text()).includes('initTelegram'));
  r = await ctx.request.get(B + '/api/auth/me');
  console.log('me endpoint:', r.status());
} finally { await browser.close(); }
