// Verify public Requests MVP contract on a deployed PARAHUB instance.
const base = (process.argv[2] || 'https://parahub.ru').replace(/\/+$/, '');
let failed = 0;
const check = (name, ok, extra = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${!ok && extra ? ` — ${extra}` : ''}`);
  if (!ok) failed += 1;
};
const response = await fetch(`${base}/api/requests?limit=5`);
const raw = await response.text();
let data = {};
try {
  data = JSON.parse(raw);
} catch {}
check('GET /api/requests → 200 JSON', response.status === 200 && Array.isArray(data.items) && typeof data.total === 'number', `HTTP ${response.status}`);
const items = Array.isArray(data.items) ? data.items : [];
check('public request items have safe display shape', items.every((item) =>
  item && typeof item.id === 'string' && typeof item.title === 'string' && typeof item.body === 'string' &&
  item.user && typeof item.user.name === 'string' && !('email' in item.user) && !('phone' in item.user) &&
  typeof item.responseCount === 'number' && typeof item.isOwn === 'boolean' && typeof item.responded === 'boolean',
));
const unauthorized = await fetch(`${base}/api/requests`, {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ title: 'test request', body: 'must require authentication', city: 'Москва' }),
});
check('POST /api/requests requires sign-in', unauthorized.status === 401);
const app = await (await fetch(`${base}/app`)).text();
const js = await (await fetch(`${base}/js/views/requests.js`)).text();
const appjs = await (await fetch(`${base}/js/app.js`)).text();
const css = await (await fetch(`${base}/css/app-light.css`)).text();
check('app routes include /requests and sixth tab label', appjs.includes("tab: 'requests'") && appjs.includes("label: 'Запросы'"));
check('Requests view has create/respond/report-safe escaping code', js.includes('openCreateSheet') && js.includes('openRespondSheet') && js.includes('data-i18n-skip'));
check('Requests styles exist', css.includes('.screen--requests') && css.includes('.request-card'));
check('app shell and Requests module served', app.includes('/js/app.js') && js.includes('renderRequests'));
console.log(`\n${failed ? `${failed} failed` : 'Requests MVP checks passed'}`);
process.exitCode = failed ? 1 : 0;
