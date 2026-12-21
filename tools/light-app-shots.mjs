import { createRequire } from 'node:module';
const requireFrom = createRequire(process.env.PLAYWRIGHT_ROOT + '/');
const { chromium } = requireFrom('playwright-core');
const BASE = 'http://127.0.0.1:4310';
const browser = await chromium.launch({ executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: true, args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 430, height: 900 }, deviceScaleFactor: 2, locale: 'ru-RU' });
const page = await ctx.newPage();
const errs = [];
page.on('pageerror', e => errs.push('pageerror: ' + e.message));
page.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
const shot = (name) => page.screenshot({ path: 'shots/light-' + name + '.png' });
async function settleSplash() {
  await page.waitForSelector('.splash', { timeout: 8000 }).catch(() => {});
  await page.waitForSelector('.splash', { state: 'detached', timeout: 15000 });
}
async function login(email) {
  return page.evaluate(async (email) => {
    const r = await fetch('/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, credentials: 'include', body: JSON.stringify({ email, password: 'parahub123' }) });
    return r.status;
  }, email);
}
await page.goto(BASE + '/app?auth=login', { waitUntil: 'domcontentloaded' });
await page.waitForSelector('.splash', { timeout: 10000 });
await page.waitForSelector('.sheet--auth', { timeout: 15000 });
await page.waitForTimeout(500);
await shot('auth');
console.log('auth shot');
console.log('login plus', await login('plus@parahub.app'));
await page.evaluate(() => sessionStorage.setItem('parahub.intro.session.v1', '1'));
await page.reload({ waitUntil: 'domcontentloaded' });
await settleSplash();
await page.waitForSelector('.card', { timeout: 15000 });
await page.waitForTimeout(1200);
await shot('feed');
await page.evaluate(() => { location.hash = '#/me'; });
await page.waitForTimeout(1500);
await shot('profile');
await page.evaluate(() => { location.hash = '#/likes'; });
await page.waitForTimeout(1500);
await shot('likes');
await page.evaluate(() => { location.hash = '#/chats'; });
await page.waitForTimeout(1200);
await shot('chats');
if (await page.locator('.conv').count()) {
  await page.locator('.conv').first().click();
  await page.waitForTimeout(1000);
  await shot('chat');
  await page.evaluate(() => { location.hash = '#/chats'; });
  await page.waitForTimeout(800);
}
await page.evaluate(() => { location.hash = '#/u/u_alisa'; });
await page.waitForTimeout(1300);
await shot('user');
// free account -> paywall
console.log('login demo', await login('demo@parahub.app'));
await page.evaluate(() => { location.hash = '#/feed'; });
await page.reload({ waitUntil: 'domcontentloaded' });
await settleSplash();
await page.waitForSelector('.card', { timeout: 15000 });
await page.waitForTimeout(800);
await page.locator('.card [data-action="message"]').first().click({ force: true });
await page.waitForSelector('.sheet--paywall', { timeout: 8000 }).catch(async () => { console.log('no paywall sheet yet'); });
await page.waitForTimeout(700);
await shot('paywall');
// splash + intro
await page.evaluate(() => sessionStorage.removeItem('parahub.intro.session.v1'));
const sp = page.waitForSelector('.splash', { timeout: 10000 });
await page.reload({ waitUntil: 'domcontentloaded' });
await sp;
await page.evaluate(() => { const s = document.querySelector('.splash'); const c = s.cloneNode(true); s.remove(); document.body.appendChild(c); });
await page.waitForTimeout(1500);
await shot('splash');
await page.evaluate(() => document.querySelector('body > .splash')?.remove());
await page.waitForSelector('.intro', { timeout: 10000 });
await page.waitForTimeout(600);
await shot('intro');
console.log('errors', errs.length, errs.slice(0, 5));
await browser.close();
