import { createRequire } from 'node:module';
const requireFrom = createRequire(process.env.PLAYWRIGHT_ROOT + '/');
const { chromium } = requireFrom('playwright-core');
const token = process.env.TELEGRAM_BOT_TOKEN;
const webAppUrl = process.env.TELEGRAM_WEB_APP_URL || 'https://parahub.ru/app';
if (!token) throw new Error('no token');
const browser = await chromium.launch({ executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', headless: true, args: ['--no-sandbox'], proxy: { server: 'socks5://127.0.0.1:10808' } });
const ctx = await browser.newContext();
async function call(method, payload = {}) {
  const resp = await ctx.request.post(`https://api.telegram.org/bot${token}/${method}`, { data: payload, timeout: 90000 });
  const data = await resp.json().catch(() => ({ ok: false, description: 'non-json ' + resp.status() }));
  if (!data.ok) throw new Error(`${method}: ${data.description}`);
  return data.result;
}
try {
  const me = await call('getMe');
  console.log('bot @' + me.username);
  await call('setMyName', { name: 'PARAHUB' });
  console.log('name set');
  await call('setChatMenuButton', { menu_button: { type: 'web_app', text: 'Открыть PARAHUB', web_app: { url: webAppUrl } } });
  console.log('menu button set to', webAppUrl);
  await call('setMyShortDescription', { short_description: 'Живые видео-знакомства. Настоящее не генерируется.' });
  await call('setMyDescription', { description: 'PARAHUB — видео-знакомства, в которых всё по-настоящему. Смотрите 10-секундные видео с камеры и лайкайте бесплатно. Нажмите «Открыть PARAHUB» в меню чата, чтобы запустить приложение.' });
  console.log('description set');
  // verify menu button
  const info = await call('getMe');
  console.log('me name:', info.first_name, '| username:', info.username);
} catch (e) {
  console.log('ERROR:', e.message);
} finally {
  await browser.close();
}

