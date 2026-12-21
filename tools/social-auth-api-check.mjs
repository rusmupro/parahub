import { signTelegramInitData } from '../server/telegramAuth.js';
const base = 'http://127.0.0.1:4310';
const botToken = process.env.TELEGRAM_BOT_TOKEN;
const ok = (name, cond, extra='') => console.log((cond ? 'ok ' : 'FAIL ') + name + (extra ? ' | ' + extra : ''));
// providers
let r = await fetch(base + '/api/auth/providers'); let providers = await r.json();
console.log('providers:', providers.providers.map(p => p.id).join(', '), '| bot:', providers.telegramBot);
ok('providers list', providers.providers.some(p => p.id === 'yandex') && providers.providers.some(p => p.id === 'vk'));

const tgId = 700000000 + Math.floor(Math.random() * 90000000);
const nowSec = Math.floor(Date.now() / 1000);
const fields = { query_id: 'test-query', user: { id: tgId, first_name: 'Иван', last_name: 'Тест', username: 'ivan_test', language_code: 'ru' }, auth_date: nowSec, start_param: 'likes' };
const init = signTelegramInitData(fields, botToken);
r = await fetch(base + '/api/auth/telegram', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ initData: init }) });
let d = await r.json();
ok('telegram first login', r.status === 200 && d.user && d.telegramAuth?.created === true, `status ${r.status}; user ${d.user?.name}; id ${d.user?.id}`);
ok('telegram name/age/city defaults', d.user?.name === 'Иван Тест' && d.user?.age === null && d.user?.city === '', JSON.stringify({ name: d.user?.name, age: d.user?.age, city: d.user?.city }));
ok('telegram welcome gift', d.subscription?.active === true, JSON.stringify(d.subscription));
const cookie = (r.headers.get('set-cookie') || '').split(';')[0];
ok('telegram session cookie', cookie.startsWith('ph_session='));
r = await fetch(base + '/api/auth/me', { headers: { cookie } }); d = await r.json();
ok('telegram session works', d.user?.id && d.user.name === 'Иван Тест');
const firstId = d.user.id;
// second login -> same account
r = await fetch(base + '/api/auth/telegram', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ initData: init }) });
d = await r.json();
ok('telegram repeat login reuses account', r.status === 200 && d.user?.id === firstId && d.telegramAuth?.created === false, `same=${d.user?.id === firstId}`);
// bad signature
const badInit = init.replace(/hash=[a-f0-9]+/, 'hash=' + '0'.repeat(64));
r = await fetch(base + '/api/auth/telegram', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ initData: badInit }) });
ok('telegram bad signature rejected', r.status === 401, `status ${r.status}`);
// stale initData
const stale = signTelegramInitData({ ...fields, user: { id: tgId + 1, first_name: 'Старый' }, auth_date: nowSec - 2 * 86400 }, botToken);
r = await fetch(base + '/api/auth/telegram', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ initData: stale }) });
ok('telegram stale rejected', r.status === 401, `status ${r.status}`);

// OAuth start URLs (dummy credentials for UI/flow testing)
for (const id of ['yandex','vk']) {
  r = await fetch(base + `/api/auth/oauth/${id}/start?ref=TESTREF`, { redirect: 'manual' });
  const loc = r.headers.get('location') || '';
  const cookieHeader = r.headers.get('set-cookie') || '';
  const q = new URL(loc).searchParams;
  ok(`${id} start redirect`, r.status === 302 && loc.startsWith('https://'), `status ${r.status} host ${new URL(loc).host}`);
  ok(`${id} oauth state cookie`, /ph_oauth_state=/.test(cookieHeader), cookieHeader.split(';')[0].slice(0,40));
  ok(`${id} state in authorize URL`, !!q.get('state') && !!q.get('redirect_uri'));
  if (id === 'vk') ok('vk PKCE S256', q.get('code_challenge_method') === 'S256' && !!q.get('code_challenge'));
  // error callback with valid state must redirect into app
  r = await fetch(base + `/api/auth/oauth/${id}/callback?state=${encodeURIComponent(q.get('state'))}&error=access_denied`, { redirect: 'manual', headers: { cookie: cookieHeader.split(';')[0] } });
  ok(`${id} cancelled callback redirects to app`, r.status === 302 && (r.headers.get('location') || '').includes('oauth_error=') === false ? false : r.status === 302 && (r.headers.get('location') || '').includes('/app?auth=login'), r.headers.get('location'));
}
console.log('done');
