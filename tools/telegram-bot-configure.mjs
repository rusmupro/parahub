/**
 * One-off PARAHUB bot setup through Telegram Bot API.
 * Reads TELEGRAM_BOT_TOKEN from the environment; never prints the token.
 * Uses a fresh Playwright request context per call because the local SOCKS
 * proxy is flaky when connections are reused.
 */
import { createRequire } from 'node:module';

const requireFrom = createRequire(process.env.PLAYWRIGHT_ROOT + '/');
const { chromium } = requireFrom('playwright-core');
const token = process.env.TELEGRAM_BOT_TOKEN;
const webAppUrl = process.env.TELEGRAM_WEB_APP_URL || 'https://parahub.ru/app';
if (!token) throw new Error('TELEGRAM_BOT_TOKEN is required');

const browser = await chromium.launch({
  executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  headless: true,
  args: ['--no-sandbox'],
  proxy: { server: 'socks5://127.0.0.1:10808' },
});

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function call(method, payload) {
  let lastError = 'timeout';
  for (let attempt = 1; attempt <= 7; attempt++) {
    const ctx = await browser.newContext();
    try {
      const options = { timeout: 25000, headers: { connection: 'close' } };
      const base = 'https://api.telegram.org/bot' + token + '/' + method;
      const response = payload === undefined
        ? await ctx.request.get(base, options)
        : await ctx.request.post(base, { ...options, data: payload });
      const data = await response.json();
      if (data.ok) return data.result;
      lastError = data.description || 'Telegram error ' + data.error_code;
      if (data.error_code === 429) await sleep((data.parameters?.retry_after || 2) * 1000);
      if (data.error_code && data.error_code < 500 && data.error_code !== 429) {
        throw new Error(method + ': ' + lastError);
      }
    } catch (error) {
      if (String(error.message).startsWith(method + ':')) throw error;
      lastError = 'request failed';
    } finally {
      await ctx.close().catch(() => {});
    }
    console.log(`${method}: attempt ${attempt} did not complete (${lastError}); retrying…`);
    await sleep(1000);
  }
  throw new Error(`${method}: ${lastError}`);
}

async function critical(method, payload) {
  try {
    return await call(method, payload);
  } catch (error) {
    console.log(`${method} failed: ${error.message}`);
    return null;
  }
}

try {
  const me = await critical('getMe');
  if (!me) throw new Error('getMe unavailable');
  console.log(`Bot: @${me.username} | current name: ${me.first_name}`);

  if (me.first_name !== 'PARAHUB') {
    const renamed = await critical('setMyName', { name: 'PARAHUB' });
    console.log('setMyName:', renamed === true ? 'ok' : 'not confirmed');
  }

  const menu = await critical('setChatMenuButton', {
    menu_button: {
      type: 'web_app',
      text: 'Открыть PARAHUB',
      web_app: { url: webAppUrl },
    },
  });
  console.log('setChatMenuButton:', menu === true ? 'ok' : 'not confirmed');

  const short = await critical('setMyShortDescription', {
    short_description: 'Живые видео-знакомства. Настоящее не генерируется.',
  });
  console.log('setMyShortDescription:', short === true ? 'ok' : 'not confirmed');

  const desc = await critical('setMyDescription', {
    description:
      'PARAHUB — видео-знакомства, в которых всё по-настоящему. Смотрите 10-секундные видео с камеры и лайкайте бесплатно. Нажмите «Открыть PARAHUB» в меню чата, чтобы запустить приложение.',
  });
  console.log('setMyDescription:', desc === true ? 'ok' : 'not confirmed');

  const checkMenu = await critical('getChatMenuButton');
  if (checkMenu) {
    const button = checkMenu;
    console.log('Current menu button:', JSON.stringify({
      type: button.type,
      text: button.text,
      url: button.web_app?.url,
    }));
  }
} finally {
  await browser.close();
}
