import { createRequire } from 'node:module';
const requireFrom = createRequire(process.env.PLAYWRIGHT_ROOT + '/');
const { chromium } = requireFrom('playwright-core');
const BASE = 'https://parahub.ru';
const browser = await chromium.launch({ executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: true, args: ['--no-sandbox', '--no-proxy-server', '--host-resolver-rules=MAP parahub.ru 5.42.110.164, MAP www.parahub.ru 5.42.110.164'] });
const ctx = await browser.newContext({ viewport: { width: 430, height: 900 }, deviceScaleFactor: 2, locale: 'ru-RU' });
await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: BASE });
const page = await ctx.newPage();
const errs = []; page.on('pageerror', e => errs.push('pageerror: ' + e.message)); page.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
async function settleSplash() {
  await page.waitForSelector('.splash', { timeout: 10000 }).catch(() => {});
  await page.waitForSelector('.splash', { state: 'detached', timeout: 15000 });
}
await page.goto(BASE + '/app#/feed', { waitUntil: 'domcontentloaded' });
await settleSplash();
if (await page.locator('.intro [data-action=start]').count()) { await page.locator('.intro [data-action=start]').click(); await page.waitForTimeout(400); }
await page.waitForSelector('.card', { timeout: 15000 });
await page.waitForTimeout(700);
await page.locator('.card [data-action="share"]').first().click();
await page.waitForSelector('.sheet--share');
await page.waitForTimeout(400);
const box = await page.locator('.sheet--share').boundingBox();
console.log('sheet box', JSON.stringify(box));
const opts = await page.evaluate(() => [...document.querySelectorAll('.sheet--share .share-opt')].map((el) => ({ label: el.querySelector('.share-opt__label')?.textContent, href: el.getAttribute('href'), target: el.getAttribute('target') })));
console.log('options:', opts.map(o => o.label).join(', '));
for (const o of opts) console.log(' ', o.label, '=>', (o.href || '').slice(0,140), o.target || '');
const link = await page.inputValue('[data-role="share-link"]');
console.log('share link:', link);
await page.screenshot({ path: 'shots/live-share-sheet.png' });
await page.locator('[data-role="share-copy"]').click();
await page.waitForTimeout(250);
const clip = await page.evaluate(() => navigator.clipboard.readText());
console.log('clipboard matches:', clip === link, '| label:', (await page.textContent('[data-role="share-copy"]')).trim());
await page.keyboard.press('Escape');
await page.waitForTimeout(400);
// signed-in public profile share button
await page.evaluate(async () => { await fetch('/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, credentials: 'include', body: JSON.stringify({ email: 'plus@parahub.app', password: 'parahub123' }) }); sessionStorage.setItem('parahub.intro.session.v1', '1'); });
await page.reload({ waitUntil: 'domcontentloaded' });
await settleSplash();
await page.waitForSelector('.card', { timeout: 15000 });
await page.evaluate(() => { location.hash = '#/u/u_alisa'; });
await page.waitForSelector('.screen--user [data-action="share"]', { timeout: 10000 });
await page.waitForTimeout(700);
await page.locator('.screen--user [data-action="share"]').click();
await page.waitForSelector('.sheet--share');
await page.waitForTimeout(300);
console.log('profile share link:', await page.inputValue('[data-role="share-link"]'));
await page.screenshot({ path: 'shots/live-share-sheet-profile.png' });
await page.keyboard.press('Escape');
console.log('errors:', errs.length, errs.slice(0,3));
await browser.close();

