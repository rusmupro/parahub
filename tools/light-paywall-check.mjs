import { createRequire } from 'node:module';
const requireFrom = createRequire(process.env.PLAYWRIGHT_ROOT + '/');
const { chromium } = requireFrom('playwright-core');
const BASE = 'http://127.0.0.1:4310';
const browser = await chromium.launch({ executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: true, args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 430, height: 900 }, deviceScaleFactor: 2, locale: 'ru-RU' });
const page = await ctx.newPage();
const errs = []; page.on('pageerror', e => errs.push(e.message)); page.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
await page.goto(BASE + '/app#/feed', { waitUntil: 'domcontentloaded' });
await page.waitForSelector('.splash', { timeout: 10000 });
await page.waitForSelector('.splash', { state: 'detached', timeout: 15000 });
if (await page.locator('.intro [data-action=start]').count()) { await page.locator('.intro [data-action=start]').click(); await page.waitForTimeout(300); }
const st = await page.evaluate(async () => { const r = await fetch('/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, credentials: 'include', body: JSON.stringify({ email: 'demo@parahub.app', password: 'parahub123' }) }); return r.status; });
console.log('login demo', st);
await page.evaluate(() => sessionStorage.setItem('parahub.intro.session.v1', '1'));
await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForSelector('.splash', { timeout: 10000 }).catch(() => {});
await page.waitForSelector('.splash', { state: 'detached', timeout: 15000 });
await page.waitForSelector('.card', { timeout: 15000 });
const me = await page.evaluate(async () => (await (await fetch('/api/auth/me')).json()).subscription);
console.log('demo subscription:', JSON.stringify(me));
await page.waitForTimeout(700);
await page.locator('.card [data-action="message"]').first().click({ force: true });
await page.waitForSelector('.sheet--paywall', { timeout: 8000 });
await page.waitForTimeout(600);
await page.screenshot({ path: 'shots/light-paywall.png' });
console.log('paywall shot');
// close sheet via backdrop, open filters
await page.locator('.sheet-backdrop').click({ position: { x: 5, y: 5 } }).catch(() => {});
await page.waitForTimeout(500);
if (!(await page.locator('.sheet-root.is-open').count())) {
  await page.locator('.topbar [data-action="filters"]').click({ force: true });
  await page.waitForTimeout(700);
  await page.screenshot({ path: 'shots/light-filters.png' });
  console.log('filters shot', await page.locator('.sheet-root.is-open').count());
} else { console.log('sheet still open after backdrop click'); }
console.log('errors', errs.length, errs.slice(0,3));
await browser.close();
