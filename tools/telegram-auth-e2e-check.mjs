import { createRequire } from 'node:module';
import { signTelegramInitData } from '../server/telegramAuth.js';
const requireFrom = createRequire(process.env.PLAYWRIGHT_ROOT + '/');
const { chromium } = requireFrom('playwright-core');
const BASE = 'http://127.0.0.1:4310';
const botToken = process.env.TELEGRAM_BOT_TOKEN;
const tgId = 710000000 + Math.floor(Math.random() * 80000000);
const fields = { query_id: 'e2e-query', user: { id: tgId, first_name: 'Иван', last_name: 'Тест', username: 'e2e_test', language_code: 'ru' }, auth_date: Math.floor(Date.now()/1000) };
const initData = signTelegramInitData(fields, botToken);
const stub = `
  window.__tgCalls = [];
  window.Telegram = { WebApp: {
    initData: ${JSON.stringify(initData)},
    initDataUnsafe: { user: ${JSON.stringify(fields.user)} },
    viewportStableHeight: 844,
    ready() { window.__tgCalls.push('ready'); },
    expand() { window.__tgCalls.push('expand'); },
    setHeaderColor(v) { window.__tgCalls.push('header'); },
    setBackgroundColor(v) { window.__tgCalls.push('bg'); },
    setBottomBarColor(v) {},
    disableVerticalSwipes() {},
    onEvent() {},
    BackButton: { show() {}, hide() {}, onClick() {} },
  } };
`;
const browser = await chromium.launch({ executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: true, args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, locale: 'ru-RU' });
const page = await ctx.newPage();
const errs = []; page.on('pageerror', e => errs.push('pageerror: ' + e.message)); page.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
await page.route('https://telegram.org/js/telegram-web-app.js', route => route.fulfill({ status: 200, contentType: 'application/javascript', body: stub }));
const hash = '#tgWebAppData=' + encodeURIComponent(initData) + '&tgWebAppVersion=8.0&tgWebAppPlatform=ios';
await page.goto(BASE + '/app' + hash, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('.splash', { timeout: 10000 });
await page.waitForSelector('.sheet--legal-gate', { timeout: 20000 });
const beforeConsent = await page.evaluate(async () => await (await fetch('/api/auth/me')).json());
console.log('before consent: user=', beforeConsent.user, '| gate shown');
console.log('consent checkboxes:', await page.locator('.sheet--legal-gate input[data-legal-consent]').count());
for (const id of ['offer', 'pd', 'distribution']) {
  await page.locator(`.sheet--legal-gate input[data-legal-consent="${id}"]`).check();
}
await page.locator('.sheet--legal-gate [data-action="legal-submit"]').click();
await page.waitForSelector('.sheet--legal-gate', { state: 'detached', timeout: 10000 });
await page.waitForSelector('.sheet--oauth-complete', { timeout: 20000 });
await page.waitForTimeout(400);
console.log('new telegram account opened onboarding:', await page.locator('.sheet--oauth-complete').count(), '| url:', page.url());
console.log('prefilled name:', await page.locator('.sheet--oauth-complete input[name="name"]').inputValue());
await page.screenshot({ path: 'shots/telegram-auth-onboarding.png' });
await page.locator('.sheet--oauth-complete input[name="age"]').fill('27');
await page.locator('.sheet--oauth-complete input[name="city"]').fill('Москва');
await page.locator('.sheet--oauth-complete [data-role="gender"] [data-value="male"]').click();
await page.locator('.sheet--oauth-complete button[type="submit"]').click();
await page.waitForSelector('.sheet--oauth-complete', { state: 'detached', timeout: 10000 }).catch(() => {});
await page.waitForTimeout(700);
const me = await page.evaluate(async () => (await (await fetch('/api/auth/me')).json()));
console.log('after onboarding:', JSON.stringify({ name: me.user?.name, age: me.user?.age, city: me.user?.city, gender: me.user?.gender, active: me.subscription?.active }));
await page.evaluate(() => { location.hash = '#/me'; });
await page.waitForTimeout(1000);
console.log('profile heading:', (await page.locator('.screen--profile .profile-hero h2').textContent()).trim());
await page.screenshot({ path: 'shots/telegram-auth-profile.png' });
console.log('errors:', errs.length, errs.slice(0,4));
await browser.close();
