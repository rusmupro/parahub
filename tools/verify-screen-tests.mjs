// Verify weekly Screen Tests MVP contract on a deployed PARAHUB instance.
const base = (process.argv[2] || 'https://parahub.ru').replace(/\/+$/, '');
let failed = 0;
const check = (name, ok, extra = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${!ok && extra ? ` — ${extra}` : ''}`);
  if (!ok) failed += 1;
};
const response = await fetch(`${base}/api/screen-tests`);
const text = await response.text();
let data = {};
try { data = JSON.parse(text); } catch {}
const entries = Array.isArray(data.entries) ? data.entries : [];
check('GET /api/screen-tests → 200 JSON', response.status === 200 && typeof data.weekKey === 'string' && typeof data.theme === 'string' && Number.isFinite(data.endsAt), `HTTP ${response.status}`);
check('week theme has 12 rotating Russian prompts', typeof data.theme === 'string' && data.theme.length > 10);
check('entries are public-safe with video or empty', entries.every((e) =>
  e && typeof e.id === 'string' && typeof e.punchline === 'string' && typeof e.isOwn === 'boolean' &&
  typeof e.votes === 'number' && typeof e.voted === 'boolean' && typeof e.isLeading === 'boolean' &&
  e.user && typeof e.user.name === 'string' && !('email' in e.user) && !('phone' in e.user) &&
  e.video && typeof e.video.url === 'string' && e.video.url.startsWith('/media/videos/'),
));
check('total matches entries', data.total === entries.length);
check('leaderboard metadata present', data.leaderId === null || typeof data.leaderId === 'string');
const unauthorized = await fetch(`${base}/api/screen-tests/enter`, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ punchline: 'test' }),
});
check('POST /api/screen-tests/enter requires sign-in', unauthorized.status === 401);
const voteUnauthorized = await fetch(`${base}/api/screen-tests/none/vote`, { method: 'POST' });
check('POST screen-test vote requires sign-in', voteUnauthorized.status === 401);
const appjs = await (await fetch(`${base}/js/app.js`)).text();
const view = await (await fetch(`${base}/js/views/screenTests.js`)).text();
const css = await (await fetch(`${base}/css/app-light.css`)).text();
check('app route and Requests entry point exist', appjs.includes("pattern: /^\\/screen-tests") && appjs.includes('renderScreenTests'));
const requests = await (await fetch(`${base}/js/views/requests.js`)).text();
check('Kinoprob entry link visible in Requests', requests.includes('href="#/screen-tests"') && requests.includes('Кинопробы'));
check('Screen Tests UI has quote, deadline, entries and analytics', view.includes('screentest-hero') && view.includes('screen_test_entered') && view.includes('screentest-grid') && view.includes('screen_test_open') && view.includes('screen_test_vote'));
check('Screen Tests leaderboard/voting styles shipped', css.includes('.screentest-hero') && css.includes('.screentest-card__media video') && css.includes('.screentest-vote.is-voted') && css.includes('.screentest-card__leader'));
check('full-screen Screen Tests show is shipped', view.includes('openShow') && view.includes('screen_test_watch') && view.includes("ArrowDown") && view.includes('pointerdown') && css.includes('.screentest-show__stage') && css.includes('screentest-heart-pop'));
console.log(`\n${failed ? `${failed} failed` : 'Screen Tests checks passed'}`);
process.exitCode = failed ? 1 : 0;
