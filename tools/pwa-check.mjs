import { createRequire } from 'node:module';
const requireFrom = createRequire(process.env.PLAYWRIGHT_ROOT + '/');
const { chromium } = requireFrom('playwright-core');
const BASE = 'http://127.0.0.1:4310';
const browser = await chromium.launch({ executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: true, args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ru-RU' });
const page = await ctx.newPage();
const errs = [];
page.on('pageerror', e => errs.push(e.message));
page.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
await page.goto(BASE + '/app?auth=login', { waitUntil: 'domcontentloaded' });
await page.waitForSelector('.splash', { timeout: 10000 });
await page.waitForSelector('.sheet--auth', { timeout: 15000 });
console.log('auth sheet via ?auth=login:', await page.locator('.sheet--auth').count(), '| query after:', new URL(page.url()).search || '(empty)');
const sw = await page.evaluate(async () => {
  try { const reg = await navigator.serviceWorker.ready; return { scope: reg.scope, active: !!reg.active, controller: !!navigator.serviceWorker.controller }; } catch (e) { return { error: e.message }; }
});
console.log('service worker:', JSON.stringify(sw));
const cdp = await ctx.newCDPSession(page);
const mf = await cdp.send('Page.getAppManifest').catch(e => ({ error: e.message }));
console.log('manifest url:', mf.url, '| errors:', JSON.stringify(mf.errors || []));
const inst = await cdp.send('Page.getInstallabilityErrors').catch(e => ({ error: e.message }));
console.log('installability:', JSON.stringify(inst));
console.log('errors:', errs.length, errs.slice(0, 4));
await browser.close();
