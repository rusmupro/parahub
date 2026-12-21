import { createRequire } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';

const requireFrom = createRequire(process.env.PLAYWRIGHT_ROOT + '/');
const { chromium } = requireFrom('playwright-core');
const BASE = process.env.PARAHUB_BASE || 'http://127.0.0.1:4310';
const DB = 'data/parahub.db';
const email = `legal-${Date.now()}@parahub.test`;

const browser = await chromium.launch({
  executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  headless: true,
  args: ['--no-sandbox'],
});
const ctx = await browser.newContext({ viewport: { width: 430, height: 900 }, deviceScaleFactor: 2, locale: 'ru-RU' });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (error) => errors.push('pageerror: ' + error.message));
page.on('console', (message) => {
  if (message.type() === 'error') errors.push('console: ' + message.text());
});

let passed = 0;
const ok = (name, condition, detail = '') => {
  if (condition) passed += 1;
  console.log(`${condition ? '  ok  ' : '  FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
  if (!condition) process.exitCode = 1;
};

await page.goto(BASE + '/app?auth=register', { waitUntil: 'domcontentloaded' });
await page.waitForSelector('.sheet--auth', { timeout: 20000 });
await page.waitForSelector('.sheet--auth .legal-check input', { timeout: 8000 });
await page.waitForTimeout(300);

const boxes = page.locator('.sheet--auth input[data-legal-consent]');
ok('в форме регистрации три отдельные галочки', (await boxes.count()) === 3, String(await boxes.count()));
ok(
  'все галочки по умолчанию пустые',
  (await boxes.evaluateAll((nodes) => nodes.every((node) => !node.checked))) === true,
);
await page.screenshot({ path: 'shots/legal-consent-register.png' });

await page.locator('.sheet--auth input[name="name"]').fill('Анна Юрист');
await page.locator('.sheet--auth input[name="age"]').fill('27');
await page.locator('.sheet--auth input[name="city"]').fill('Москва');
await page.locator('.sheet--auth input[name="email"]').fill(email);
await page.locator('.sheet--auth input[name="password"]').fill('verysecret123');
await page.locator('.sheet--auth button[type="submit"]').click();
await page.waitForTimeout(250);
ok(
  'без согласий регистрация не отправляется',
  await page.locator('.sheet--auth [data-role="legal-error"]').isVisible(),
);
ok('аккаунт без согласий не создан', await page.locator('.sheet--auth').count() === 1);

await page.locator('.sheet--auth input[data-legal-consent="offer"]').check();
await page.locator('.sheet--auth input[data-legal-consent="pd"]').check();
await page.locator('.sheet--auth input[data-legal-consent="distribution"]').check();
await page.screenshot({ path: 'shots/legal-consent-register-checked.png' });
await page.locator('.sheet--auth button[type="submit"]').click();
await page.waitForSelector('.sheet--auth', { state: 'detached', timeout: 15000 });
await page.waitForTimeout(500);
const created = await page.evaluate(async () => await (await fetch('/api/auth/me')).json());
ok(
  'после трёх галочек аккаунт создан и согласия сохранены',
  created.user?.email === email && created.legal?.needsAcceptance === false && created.legal?.accepted?.pd === true,
  JSON.stringify(created.legal || {}).slice(0, 200),
);

// Emulate an account that agreed to an earlier document version / never consented.
const db = new DatabaseSync(DB);
db.prepare('DELETE FROM legal_acceptances WHERE user_id = ?').run(created.user.id);
db.close();

await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForSelector('.sheet--legal-gate', { timeout: 20000 });
await page.waitForTimeout(300);
ok('старый аккаунт получает обязательное окно согласий', await page.locator('.sheet--legal-gate').count() === 1);
await page.screenshot({ path: 'shots/legal-consent-gate.png' });
await page.keyboard.press('Escape');
await page.waitForTimeout(300);
ok('окно согласий нельзя закрыть клавишей Escape', await page.locator('.sheet--legal-gate').isVisible());

await page.locator('.sheet--legal-gate [data-action="legal-submit"]').click();
await page.waitForTimeout(200);
ok('без галочек продолжить нельзя', await page.locator('.sheet--legal-gate [data-role="error"]').isVisible());

for (const id of ['offer', 'pd', 'distribution']) {
  await page.locator(`.sheet--legal-gate input[data-legal-consent="${id}"]`).check();
}
await page.locator('.sheet--legal-gate [data-action="legal-submit"]').click();
await page.waitForSelector('.sheet--legal-gate', { state: 'detached', timeout: 15000 });
await page.waitForTimeout(500);
const afterAccept = await page.evaluate(async () => await (await fetch('/api/auth/me')).json());
ok('после подтверждения доступ разблокирован', afterAccept.legal?.needsAcceptance === false);

await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForTimeout(3200);
ok('после подтверждения окно больше не показывается', await page.locator('.sheet--legal-gate').count() === 0);

const legalPages = [
  ['offer', 'Пользовательское соглашение'],
  ['privacy', 'Политика в отношении обработки персональных данных'],
  ['consent', 'Согласие на обработку персональных данных'],
  ['distribution', 'Согласие на распространение персональных данных'],
  ['rules', 'Правила сообщества'],
  ['recommendations', 'Правила применения рекомендательных технологий'],
];
const docsPage = await ctx.newPage();
for (const [id, title] of legalPages) {
  const response = await docsPage.goto(`${BASE}/legal/${id}`, { waitUntil: 'domcontentloaded' });
  const heading = (await docsPage.locator('h1').innerText()).replace(/\s+/g, ' ');
  ok(`/legal/${id} — 200 и заголовок`, response.status() === 200 && heading.includes(title), heading.slice(0, 100));
}
await docsPage.goto(BASE + '/legal/offer', { waitUntil: 'domcontentloaded' });
await docsPage.screenshot({ path: 'shots/legal-offer-page.png' });

console.log('errors:', errors.length, errors.slice(0, 5));
console.log(`passed checks: ${passed}`);
await browser.close();
if (errors.length) process.exitCode = 1;
