// Verify the public real-reels API and its landing integration.
// Usage: node tools/verify-reels.mjs [baseUrl]
const base = (process.argv[2] || 'https://parahub.ru').replace(/\/+$/, '');
let failed = 0;
const check = (name, ok, extra = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${!ok && extra ? ` — ${extra}` : ''}`);
  if (!ok) failed += 1;
};

const response = await fetch(`${base}/api/reels?limit=8`);
const raw = await response.text();
let data = {};
try {
  data = JSON.parse(raw);
} catch {
  /* reported below */
}
const items = Array.isArray(data.items) ? data.items : [];
check('GET /api/reels → 200 JSON', response.status === 200 && /application\/json/.test(response.headers.get('content-type') || ''), `HTTP ${response.status}`);
check('real reels API returns available approved public videos (1–8)', items.length >= 1 && items.length <= 8, `got ${items.length}`);
check('public cache header is enabled', /public/.test(response.headers.get('cache-control') || ''), response.headers.get('cache-control') || 'missing');

const allowedItem = ['id', 'name', 'age', 'city', 'href', 'video'];
const allowedVideo = ['url', 'poster', 'durationMs'];
const shapeOk = items.every(
  (item) =>
    item &&
    typeof item.id === 'string' &&
    typeof item.name === 'string' &&
    isFiniteNumber(item.age) &&
    item.age >= 18 &&
    typeof item.city === 'string' &&
    item.href === `/app#/u/${encodeURIComponent(item.id)}` &&
    Object.keys(item).every((key) => allowedItem.includes(key)) &&
    item.video &&
    Object.keys(item.video).every((key) => allowedVideo.includes(key)) &&
    typeof item.video.url === 'string' &&
    item.video.url.startsWith('/media/videos/') &&
    (item.video.poster === null || item.video.poster.startsWith('/media/posters/')) &&
    isFiniteNumber(item.video.durationMs),
);
check('only public display fields and safe video projection are exposed', shapeOk);
check('no private profile fields leak into the public projection', !/"(bio|email|phone|businessAbout|interests|moderationNote|user)"/.test(raw));
check('real reel ids and videos are unique', new Set(items.map((item) => item.id)).size === items.length && new Set(items.map((item) => item.video?.url)).size === items.length);

if (items[0]?.video?.url) {
  const video = await fetch(`${base}${items[0].video.url}`, { headers: { Range: 'bytes=0-2047' } });
  const bytes = new Uint8Array(await video.arrayBuffer());
  check('first real reel is playable media', video.status === 206 && /^video\//.test(video.headers.get('content-type') || '') && bytes.length > 0, `HTTP ${video.status} ${video.headers.get('content-type')}`);
}

const html = await (await fetch(`${base}/`)).text();
check('landing has the data hook for real reels', html.includes('data-reels-grid') && html.includes('data-reels-controls') && html.includes('data-reels-note'));
const js = await (await fetch(`${base}/js/landing.js`)).text();
check('landing JavaScript loads /api/reels and builds safe anchors with textContent', js.includes('/api/reels?limit=8') && js.includes("link.href = href") && js.includes('textContent ='));
const css = await (await fetch(`${base}/css/landing.css`)).text();
check('landing CSS uses horizontal overflow and portrait 9:16 reels', css.includes('overflow-x: auto') && css.includes('aspect-ratio: 9 / 16') && css.includes('scroll-snap-align: start'));
const robots = await (await fetch(`${base}/robots.txt`)).text();
check('robots.txt allows the public reels API', robots.includes('Allow: /api/reels'));

console.log(`\n${failed ? `${failed} failed` : 'Real reels integration checks passed'}`);
process.exitCode = failed ? 1 : 0;

function isFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}
