import { createRequire } from 'node:module';
const requireFrom = createRequire(process.env.PLAYWRIGHT_ROOT + '/');
const { chromium } = requireFrom('playwright-core');
const token = process.env.TELEGRAM_BOT_TOKEN;
const browser = await chromium.launch({ executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: true, args: ['--no-sandbox'], proxy: { server: 'socks5://127.0.0.1:10808' } });
try {
  for (let i = 1; i <= 5; i++) {
    const ctx = await browser.newContext();
    const started = Date.now();
    try {
      const r = await ctx.request.get('https://api.telegram.org/bot' + token + '/getMe', { timeout: 20000 });
      const d = await r.json();
      console.log('try', i, 'OK', r.status(), d.ok ? d.result.username : d.description, (Date.now()-started)+'ms');
      if (d.ok) break;
    } catch (e) { console.log('try', i, 'failed', (Date.now()-started)+'ms', e.message.split('\n')[0]); }
    await ctx.close();
    await new Promise(r => setTimeout(r, 1500));
  }
} finally { await browser.close(); }
