import { createRequire } from 'node:module';
const requireFrom = createRequire(process.env.PLAYWRIGHT_ROOT + '/');
const { chromium } = requireFrom('playwright-core');
const BASE = 'https://parahub.ru';
const browser = await chromium.launch({ executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: true, args: ['--no-sandbox', '--no-proxy-server', '--host-resolver-rules=MAP parahub.ru 5.42.110.164, MAP www.parahub.ru 5.42.110.164'] });
const stub = `
  window.__tgCalls = [];
  window.Telegram = { WebApp: {
    initData: 'user=%7B%22id%22%3A123%7D&auth_date=1&hash=fake&start_param=u_alisa',
    initDataUnsafe: { start_param: 'u_alisa' },
    viewportStableHeight: 812,
    ready() { window.__tgCalls.push('ready'); },
    expand() { window.__tgCalls.push('expand'); },
    setHeaderColor(v) { window.__tgCalls.push('header:' + v); },
    setBackgroundColor(v) { window.__tgCalls.push('bg:' + v); },
    setBottomBarColor(v) { window.__tgCalls.push('bottom:' + v); },
    disableVerticalSwipes() { window.__tgCalls.push('no-swipes'); },
    onEvent(name, cb) { if (name === 'viewportChanged') window.__tgViewport = cb; },
    BackButton: {
      show() { window.__tgCalls.push('back.show'); },
      hide() { window.__tgCalls.push('back.hide'); },
      onClick(cb) { window.__tgBack = cb; window.__tgCalls.push('back.onClick'); },
    },
  } };
`;
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ru-RU' });
const page = await ctx.newPage();
const errs = []; page.on('pageerror', e => errs.push('pageerror: ' + e.message)); page.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
const tgRequests = [];
await page.route('https://telegram.org/js/telegram-web-app.js', async (route) => { tgRequests.push(route.request().url()); await route.fulfill({ status: 200, contentType: 'application/javascript', body: stub }); });
await page.addInitScript(() => { try { sessionStorage.setItem('parahub.intro.session.v1', '1'); } catch {} });
const hash = '#tgWebAppData=' + encodeURIComponent('user=%7B%22id%22%3A123%7D&auth_date=1&hash=fake&start_param=u_alisa') + '&tgWebAppVersion=8.0&tgWebAppPlatform=ios';
await page.goto(BASE + '/app?tgWebAppStartParam=u_alisa' + hash, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('.screen--user', { timeout: 15000 });
await page.waitForSelector('.splash', { timeout: 5000 }).catch(() => {});
await page.waitForSelector('.splash', { state: 'detached', timeout: 15000 });
await page.waitForTimeout(900);
console.log('url after init:', page.url());
console.log('html class:', await page.locator('html').getAttribute('class'));
console.log('tg calls:', await page.evaluate(() => window.__tgCalls));
console.log('stable css var:', await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--tg-viewport-stable-height')));
console.log('phone geometry:', await page.evaluate(() => { const p = document.querySelector('.phone').getBoundingClientRect(); const s = document.querySelector('.stage').getBoundingClientRect(); return { phone: [p.x,p.y,p.width,p.height], stage: [s.width,s.height], hint: getComputedStyle(document.querySelector('.stage__hint')).display, radius: getComputedStyle(document.querySelector('.phone')).borderRadius }; }));
console.log('tg script requests:', tgRequests.length);
await page.screenshot({ path: 'shots/live-telegram-miniapp-alisa.png' });
// Native back button should leave a profile opened from inside the app.
await page.evaluate(() => { location.hash = '#/feed'; });
await page.waitForSelector('.card', { timeout: 15000 });
await page.evaluate(() => { location.hash = '#/u/u_alisa'; });
await page.waitForSelector('.screen--user', { timeout: 10000 });
await page.waitForTimeout(300);
await page.evaluate(() => window.__tgBack && window.__tgBack());
await page.waitForTimeout(900);
console.log('after native back:', page.url(), '| feed:', await page.locator('.card').count());
// Plain browser must not request Telegram SDK.
const ctx2 = await browser.newContext({ viewport: { width: 430, height: 900 }, locale: 'ru-RU' });
const p2 = await ctx2.newPage();
let plainTg = 0; await p2.route('https://telegram.org/js/telegram-web-app.js', async route => { plainTg++; await route.abort(); });
await p2.addInitScript(() => { try { sessionStorage.setItem('parahub.intro.session.v1', '1'); } catch {} });
await p2.goto(BASE + '/app#/feed', { waitUntil: 'domcontentloaded' });
await p2.waitForSelector('.card', { timeout: 15000 });
console.log('plain mode is-telegram:', await p2.evaluate(() => document.documentElement.classList.contains('is-telegram')), '| SDK requests:', plainTg);
console.log('errors:', errs.length, errs.slice(0,5));
await browser.close();

