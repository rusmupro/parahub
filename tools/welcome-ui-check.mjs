import { createRequire } from 'node:module';
const requireFrom = createRequire(process.env.PLAYWRIGHT_ROOT + '/');
const { chromium } = requireFrom('playwright-core');
const BASE = 'http://127.0.0.1:4310';
const browser = await chromium.launch({ executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: true, args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 430, height: 900 }, deviceScaleFactor: 2, locale: 'ru-RU' });
const page = await ctx.newPage();
const errs = [];
page.on('pageerror', e => errs.push(e.message));
page.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
await page.goto(BASE + '/#/feed', { waitUntil: 'domcontentloaded' });
await page.waitForSelector('.splash', { timeout: 15000 });
await page.waitForSelector('.splash', { timeout: 8000 }).catch(()=>{});
await page.waitForSelector('.splash', { state: 'detached', timeout: 15000 });
if (await page.locator('.intro').count()) { await page.locator('.intro [data-action=start]').click(); await page.waitForTimeout(500); }
const email = 'uiwelcome' + Date.now() + '@parahub.test';
const reg = await page.evaluate(async (email) => {
  const r = await fetch('/api/auth/register', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: 'verysecret123', name: 'Тест Подарок', age: 25, city: 'Москва', gender: 'female' }) });
  return { status: r.status, data: await r.json() };
}, email);
console.log('register', reg.status, 'plan', reg.data.subscription?.planId, 'days', reg.data.subscription?.daysLeft, 'canMessage', reg.data.capabilities?.canMessage, 'ref', reg.data.referral?.code);
await page.evaluate(() => sessionStorage.setItem('parahub.intro.session.v1', '1'));
await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForSelector('.splash', { timeout: 8000 }).catch(()=>{});
await page.waitForSelector('.splash', { state: 'detached', timeout: 15000 });
await page.waitForSelector('.card', { timeout: 15000 });
await page.evaluate(() => { location.hash = '#/me'; });
await page.waitForSelector('.sub-card', { timeout: 15000 });
await page.waitForTimeout(700);
await page.screenshot({ path: 'shots/welcome-profile.png' });
await page.locator('.sub-card').screenshot({ path: 'shots/welcome-subcard.png' });
const info = await page.evaluate(() => ({ canMessage: !!window.__none, text: document.body.innerText.includes('Подарок за регистрацию'), referralText: document.body.innerText.match(/Пригласите друга[\s\S]{0,140}/)?.[0] }));
console.log('text has welcome title:', info.text);
console.log('errors:', errs.length, errs.slice(0, 3));
await browser.close();

