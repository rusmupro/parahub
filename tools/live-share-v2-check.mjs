import { createRequire } from 'node:module';
const requireFrom = createRequire(process.env.PLAYWRIGHT_ROOT + '/');
const { chromium } = requireFrom('playwright-core');
const BASE = 'https://parahub.ru';
const browser = await chromium.launch({ executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: true, args: ['--no-sandbox', '--no-proxy-server', '--host-resolver-rules=MAP parahub.ru 5.42.110.164, MAP www.parahub.ru 5.42.110.164'] });
const ctx = await browser.newContext({ viewport: { width: 430, height: 900 }, deviceScaleFactor: 2, locale: 'ru-RU' });
await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: BASE });
const page = await ctx.newPage();
const errs = []; page.on('pageerror', e => errs.push('pageerror: ' + e.message)); page.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
async function settle() {
  await page.waitForSelector('.splash', { timeout: 10000 }).catch(() => {});
  await page.waitForSelector('.splash', { state: 'detached', timeout: 15000 });
}
async function openShare() {
  await page.waitForSelector('.card', { timeout: 15000 });
  await page.waitForTimeout(500);
  await page.locator('.card [data-action="share"]').first().click();
  await page.waitForSelector('.sheet--share');
  await page.waitForTimeout(300);
}
await page.goto(BASE + '/app#/feed', { waitUntil: 'domcontentloaded' });
await settle();
if (await page.locator('.intro [data-action=start]').count()) { await page.locator('.intro [data-action=start]').click(); await page.waitForTimeout(300); }
await openShare();
const opts = await page.evaluate(() => [...document.querySelectorAll('[data-share-key]')].map(el => ({ key: el.dataset.shareKey, href: el.getAttribute('href'), target: el.getAttribute('target') })));
for (const o of opts) console.log('desktop', o.key, '=>', o.href.slice(0, 150));
console.log('link:', await page.inputValue('[data-role="share-link"]'));
await page.screenshot({ path: 'shots/live-share-v2-desktop.png' });
const hiddenTip = await page.locator('.share-tip').count();
console.log('desktop tip present:', hiddenTip);
console.log('navigator.share:', await page.evaluate(() => typeof navigator.share));
// click Telegram via DOM (same-tab tg: deep link)
await page.evaluate(() => { document.querySelector('[data-share-key="telegram"]').click(); });
await page.waitForTimeout(700);
console.log('after tg click url:', page.url().slice(0, 160));
console.log('status:', await page.locator('[data-role="share-status"]').textContent());
console.log('clipboard has link:', (await page.evaluate(() => navigator.clipboard.readText())).includes('http://127.0.0.1:4310/u/'));
await page.screenshot({ path: 'shots/live-share-v2-status.png' });
// preview page
await page.goto(BASE + '/u/u_lev', { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => location.pathname.startsWith('/app') && location.hash.startsWith('#/u/'), null, { timeout: 8000 });
console.log('preview redirected to:', page.url());
await page.waitForSelector('.screen--user', { timeout: 10000 });
console.log('profile screen shown after redirect');
await page.waitForTimeout(500);
await page.screenshot({ path: 'shots/live-share-preview-redirect.png' });
console.log('desktop errors:', errs.length, errs.slice(0,4));
await ctx.close();
// mobile context
const mctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ru-RU', isMobile: true, hasTouch: true, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1' });
const mp = await mctx.newPage();
await mp.goto(BASE + '/app#/feed', { waitUntil: 'domcontentloaded' });
await mp.waitForSelector('.splash', { timeout: 10000 }).catch(() => {});
await mp.waitForSelector('.splash', { state: 'detached', timeout: 15000 });
if (await mp.locator('.intro [data-action=start]').count()) { await mp.locator('.intro [data-action=start]').click(); await mp.waitForTimeout(300); }
await mp.waitForSelector('.card', { timeout: 15000 });
await mp.waitForTimeout(500);
await mp.locator('.card [data-action="share"]').first().click();
await mp.waitForSelector('.sheet--share');
await mp.waitForTimeout(300);
const mopts = await mp.evaluate(() => [...document.querySelectorAll('[data-share-key]')].map(el => ({ key: el.dataset.shareKey, href: el.getAttribute('href') })));
for (const o of mopts.slice(0,2)) console.log('mobile', o.key, '=>', o.href.slice(0, 170));
console.log('mobile tip count:', await mp.locator('.share-tip').count());
await mp.screenshot({ path: 'shots/live-share-v2-mobile.png' });
await browser.close();

