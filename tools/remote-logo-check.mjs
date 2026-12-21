import { createRequire } from 'node:module';
const requireFrom = createRequire(process.env.PLAYWRIGHT_ROOT + '/');
const { chromium } = requireFrom('playwright-core');
const browser = await chromium.launch({ executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: true, args: ['--no-sandbox', '--no-proxy-server', '--host-resolver-rules=MAP parahub.ru 5.42.110.164, MAP www.parahub.ru 5.42.110.164'] });
const ctx = await browser.newContext({ viewport: { width: 430, height: 900 }, deviceScaleFactor: 2, locale: 'ru-RU' });
const page = await ctx.newPage();
page.on('console', m => console.log('console', m.type(), m.text().slice(0,200)));
page.on('pageerror', e => console.log('pageerror', e.message.slice(0,300)));
page.on('requestfailed', r => console.log('REQFAILED', r.url(), r.failure()?.errorText));
try {
  console.log('goto...');
  await page.goto('https://parahub.ru', { waitUntil: 'domcontentloaded', timeout: 30000 });
  console.log('url:', page.url(), 'title:', await page.title());
  await page.waitForSelector('.splash', { timeout: 15000 });
  console.log('splash seen');
  await page.waitForSelector('.intro', { timeout: 15000 });
  console.log('intro seen');
  await page.screenshot({ path: 'shots/remote-logo-intro.png' });
  await page.locator('.intro [data-action="start"]').click();
  await page.waitForSelector('.card', { timeout: 15000 });
  await page.waitForTimeout(1200);
  await page.locator('.topbar').screenshot({ path: 'shots/remote-logo-header.png' });
  console.log('done', JSON.stringify(await page.evaluate(() => [...document.images].filter(i => (i.getAttribute('src') || '').includes('logo')).map(i => ({ src: i.getAttribute('src'), w: i.clientWidth, h: i.clientHeight, nw: i.naturalWidth })))));
} catch (e) { console.log('ERR', e.message.slice(0,500)); await page.screenshot({ path: 'shots/remote-logo-error.png' }).catch(()=>{}); }
await browser.close();
