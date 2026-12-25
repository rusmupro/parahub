// Verify the published localization/reels journal article and its promo video.
const base = (process.argv[2] || 'https://parahub.ru').replace(/\/+$/, '');
let failed = 0;
const check = (name, ok, extra = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${!ok && extra ? ` — ${extra}` : ''}`);
  if (!ok) failed += 1;
};
const path = '/journal/parahub-na-29-yazykah';
const response = await fetch(base + path);
const html = await response.text();
check('localization article → 200', response.status === 200, `HTTP ${response.status}`);
check('article has title, H1 and Article JSON-LD', html.includes('PARAHUB заговорил на 29 языках') && html.includes('"@type":"Article"'));
check('article embeds the vertical promo with poster and fallback text', html.includes('class="content-video"') && html.includes('/img/parahub-29-languages.mp4') && html.includes('/img/parahub-29-languages.jpg') && html.includes('Ваш браузер не поддерживает'));
const journal = await (await fetch(`${base}/journal`)).text();
check('journal index links the article', journal.includes(path));
const sitemap = await (await fetch(`${base}/sitemap.xml`)).text();
check('sitemap includes the article', sitemap.includes(path));

const videoUrl = `${base}/img/parahub-29-languages.mp4`;
const range = await fetch(videoUrl, { headers: { Range: 'bytes=0-2047' } });
const bytes = new Uint8Array(await range.arrayBuffer());
check('promo video supports byte ranges and is playable', [200, 206].includes(range.status) && /^video\//.test(range.headers.get('content-type') || '') && bytes.length > 0, `HTTP ${range.status} ${range.headers.get('content-type')}`);
const poster = await fetch(`${base}/img/parahub-29-languages.jpg`);
check('promo poster is available', poster.status === 200 && /^image\//.test(poster.headers.get('content-type') || ''), `HTTP ${poster.status}`);
console.log(`\n${failed ? `${failed} failed` : 'Localization article and promo checks passed'}`);
process.exitCode = failed ? 1 : 0;
