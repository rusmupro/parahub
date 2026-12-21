import { createRequire } from 'node:module';
const requireFrom = createRequire(process.env.PLAYWRIGHT_ROOT + '/');
const { chromium } = requireFrom('playwright-core');
const browser = await chromium.launch({ executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: true, args: ['--no-sandbox', '--no-proxy-server', '--host-resolver-rules=MAP parahub.ru 5.42.110.164, MAP www.parahub.ru 5.42.110.164'] });
for (const id of ['yandex','vk']) {
  const ctx = await browser.newContext({ locale: 'ru-RU', viewport: { width: 1200, height: 800 } });
  const page = await ctx.newPage();
  await page.goto('https://parahub.ru/api/auth/oauth/' + id + '/start', { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(e => console.log(id, 'goto err', e.message.split('\n')[0]));
  await page.waitForTimeout(2500);
  console.log(id, 'landed:', page.url().slice(0,180));
  const title = await page.title().catch(()=> '');
  console.log(id, 'title:', title.slice(0,100));
  const body = await page.locator('body').innerText().catch(()=> '');
  console.log(id, 'body:', body.replace(/\s+/g,' ').slice(0,160));
  await page.screenshot({ path: 'shots/live-oauth-' + id + '-authorize.png' });
  await ctx.close();
}
await browser.close();
