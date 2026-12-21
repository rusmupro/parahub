import { createRequire } from 'node:module';
const requireFrom = createRequire(process.env.PLAYWRIGHT_ROOT + '/');
const { chromium } = requireFrom('playwright-core');
const browser = await chromium.launch({ executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: true, args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 430, height: 900 }, deviceScaleFactor: 2, locale: 'ru-RU' });
const page = await ctx.newPage();
const t0 = Date.now();
await page.goto('http://127.0.0.1:4310', { waitUntil: 'domcontentloaded' });
for (let i = 0; i < 24; i++) {
  const s = await page.evaluate(() => ({ splash: !!document.querySelector('.splash'), intro: !!document.querySelector('.intro'), card: !!document.querySelector('.card'), title: document.title }));
  console.log(Date.now() - t0, JSON.stringify(s));
  if (s.splash && i < 30) { await page.screenshot({ path: 'shots/logo-splash-live.png' }); console.log('shot splash at', Date.now() - t0); break; }
  await page.waitForTimeout(150);
}
await browser.close();
