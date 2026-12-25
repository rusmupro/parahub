// Verify the intentionally cringe PARAHUB sticker campaign page and its assets.
const base = (process.argv[2] || 'https://parahub.ru').replace(/\/+$/, '');
let failed = 0;
const check = (name, ok, extra = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${!ok && extra ? ` — ${extra}` : ''}`);
  if (!ok) failed += 1;
};
const url = `${base}/promo/cringe/`;
const response = await fetch(url);
const html = await response.text();
check('cringe kit page → 200', response.status === 200, `HTTP ${response.status}`);
check('page has brand-safe 18+ framing and CTA', html.includes('18+') && html.includes('href="/app"') && html.includes('Не смеёмся над внешностью'));
const files = ['ya-ne-ii.jpg', 'tvoya-anketa-slishkom-idealna.jpg', 'mama-ya-zhivoy.jpg', 'nastoyashchee-ne-generiruetsya.jpg'];
for (const file of files) {
  const image = await fetch(`${base}/img/cringe/${file}`);
  check(`${file} available`, image.status === 200 && /^image\//.test(image.headers.get('content-type') || ''), `HTTP ${image.status}`);
  check(`${file} linked with download`, html.includes(`/img/cringe/${file}`) && html.includes('download'));
}
const sitemap = await (await fetch(`${base}/sitemap.xml`)).text();
check('sitemap includes the cringe campaign', sitemap.includes('/promo/cringe/'));
console.log(`\n${failed ? `${failed} failed` : 'Cringe kit checks passed'}`);
process.exitCode = failed ? 1 : 0;
