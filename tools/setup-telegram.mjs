/**
 * Enable the PARAHUB Mini App for a Telegram bot via Bot API.
 *
 *   $env:TELEGRAM_BOT_TOKEN = "<token from @BotFather>"
 *   $env:TELEGRAM_WEB_APP_URL = "https://parahub.ru/app"   # default
 *   node tools/setup-telegram.mjs
 *
 * This sets the persistent chat menu button ("Открыть PARAHUB") for the bot's
 * private chats and fills its description. A named direct-link Mini App
 * (t.me/<bot>/<shortname>) still has to be created once via @BotFather /newapp.
 */

const token = String(process.env.TELEGRAM_BOT_TOKEN || '').trim();
const webAppUrl = String(process.env.TELEGRAM_WEB_APP_URL || 'https://parahub.ru/app').trim();

if (!token) {
  console.error('Нужен TELEGRAM_BOT_TOKEN — токен бота от @BotFather (не храните его в репозитории).');
  process.exit(1);
}
if (!/^https:\/\//.test(webAppUrl)) {
  console.error('TELEGRAM_WEB_APP_URL должен начинаться с https://');
  process.exit(1);
}

const apiBase = `https://api.telegram.org/bot${token}/`;

async function call(method, payload = {}) {
  const response = await fetch(apiBase + method, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  });
  let data;
  try {
    data = await response.json();
  } catch {
    throw new Error(`${method}: Telegram вернул не JSON (${response.status})`);
  }
  if (!data.ok) throw new Error(`${method}: ${data.description || 'ошибка Telegram'}`);
  return data.result;
}

console.log('Проверяю токен…');
const me = await call('getMe');
console.log(`Бот: @${me.username} (${me.first_name || 'без имени'})`);

await call('setChatMenuButton', {
  menu_button: {
    type: 'web_app',
    text: 'Открыть PARAHUB',
    web_app: { url: webAppUrl },
  },
});
console.log('✓ Кнопка меню «Открыть PARAHUB» включена');

await call('setMyShortDescription', {
  short_description: 'Живые видео-знакомства. Настоящее не генерируется.',
});
await call('setMyDescription', {
  description:
    'PARAHUB — видео-знакомства, в которых всё по-настоящему. Смотрите 10-секундные видео с камеры и лайкайте бесплатно. Нажмите «Открыть PARAHUB» в меню чата, чтобы запустить приложение.',
});
console.log('✓ Описание бота обновлено');

console.log('');
console.log(`Откройте чат: https://t.me/${me.username}`);
console.log('Нажмите кнопку «Открыть PARAHUB» слева от поля ввода.');
console.log('Для прямой ссылки t.me/<bot>/<shortname> создайте Mini App через @BotFather /newapp.');
