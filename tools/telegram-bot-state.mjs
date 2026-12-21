import { createRequire } from 'node:module';
const requireFrom = createRequire(process.env.PLAYWRIGHT_ROOT + '/');
const { chromium } = requireFrom('playwright-core');
const token = process.env.TELEGRAM_BOT_TOKEN;
const browser = await chromium.launch({ executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: true, args: ['--no-sandbox'], proxy: { server: 'socks5://127.0.0.1:10808' } });
async function get(method) {
  const ctx = await browser.newContext();
  try {
    const resp = await ctx.request.get(`https://api.telegram.org/bot${token}/${method}`, { timeout: 45000, headers: { connection: 'close' } });
    const data = await resp.json();
    return data.ok ? data.result : { error: data.description };
  } catch (e) { return { requestError: e.message.split('\n')[0] }; } finally { await ctx.close(); }
}
try {
  const me = await get('getMe');
  console.log('name:', me.first_name, '| username:', me.username);
  console.log('menu:', JSON.stringify(await get('getChatMenuButton')));
  console.log('desc:', JSON.stringify(await get('getMyDescription')).slice(0,300));
  console.log('short:', JSON.stringify(await get('getMyShortDescription')));
} finally { await browser.close(); }
