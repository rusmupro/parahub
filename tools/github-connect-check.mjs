import { createRequire } from 'node:module';
const requireFrom = createRequire(process.env.PLAYWRIGHT_ROOT + '/');
const { chromium } = requireFrom('playwright-core');
const browser = await chromium.launch({ executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: true, args: ['--no-sandbox', '--no-proxy-server'] });
try {
  const ctx = await browser.newContext({ locale: 'ru-RU' });
  const page = await ctx.newPage();
  await page.goto('https://github.com/', { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(e => console.log('goto err', e.message.split('\n')[0]));
  await page.waitForTimeout(1500);
  console.log('url:', page.url(), '| title:', (await page.title()).slice(0,100));
  console.log('body:', (await page.locator('body').innerText()).replace(/\s+/g,' ').slice(0,200));
} finally { await browser.close(); }
