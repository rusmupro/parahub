// Verify PARAHUB MERCH collection 01 «СКОРО» storefront contract in production.
const base = (process.argv[2] || 'https://parahub.ru').replace(/\/+$/, '');
let failed = 0;
const check = (name, ok, extra = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${!ok && extra ? ` — ${extra}` : ''}`);
  if (!ok) failed += 1;
};
const response = await fetch(`${base}/api/merch`);
const raw = await response.text();
let data = {};
try { data = JSON.parse(raw); } catch {}
const items = Array.isArray(data.items) ? data.items : [];
check('GET /api/merch → 200 JSON', response.status === 200 && Array.isArray(data.items));
check('exactly 10 unique merch positions', items.length === 10 && new Set(items.map((item) => item.id)).size === 10);
check('every position is СКОРО with RUB + PRH price and variants', items.every((item) =>
  item.status === 'soon' && Number.isInteger(item.priceRub) && item.priceRub > 0 &&
  Number.isInteger(item.pricePrh) && item.pricePrh > 0 && Array.isArray(item.variants) && item.variants.length > 0 &&
  typeof item.title === 'string' && typeof item.description === 'string' && typeof item.image === 'string',
));
check('prices match Moscow market anchors and loyalty scale', items.find((i) => i.id === 'tee-live-frame')?.priceRub === 2490 &&
  items.find((i) => i.id === 'hoodie-real-thing')?.priceRub === 5990 &&
  items.find((i) => i.id === 'stickerpack-screen-tests')?.priceRub === 490 &&
  items.every((i) => i.pricePrh >= 10 && i.pricePrh < i.priceRub &&
    Math.abs(i.pricePrh - Math.round(i.priceRub / 10)) <= 1));
check('token wallet uses PRH alias over PHT', data.token?.symbol === 'PRH' && data.token?.internalUnit === 'PHT' && data.token?.rate === 1 && data.token?.balance === null);
check('public note discloses PRH is not crypto and rub preorder is unpaid', /не криптовалюта/i.test(data.note || '') && /лояльная цена/i.test(data.note || ''));
for (const item of items) {
  const image = await fetch(`${base}${item.image}`);
  const bytes = (await image.arrayBuffer()).byteLength;
  check(`${item.id} artwork served`, image.status === 200 && /^image\/jpeg/.test(image.headers.get('content-type') || '') && bytes > 50_000);
}
for (const method of ['POST']) {
  const res = await fetch(`${base}/api/merch/orders`, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ itemId: 'tee-live-frame', variant: 'M', paymentMethod: 'rub' }) });
  check('POST /api/merch/orders requires sign-in', res.status === 401);
}
check('GET /api/merch/orders requires sign-in', (await fetch(`${base}/api/merch/orders`)).status === 401);
const view = await (await fetch(`${base}/js/views/merch.js`)).text();
const appjs = await (await fetch(`${base}/js/app.js`)).text();
const profile = await (await fetch(`${base}/js/views/profile.js`)).text();
const css = await (await fetch(`${base}/css/app-light.css`)).text();
check('app routes and profile entry link exist', appjs.includes("pattern: /^\\/merch") && profile.includes('href="#/merch"') && profile.includes('Мерч PARAHUB'));
check('storefront wires both payments, cancel/refund and analytics', view.includes('openProduct') && view.includes('paymentMethod') && view.includes('/api/merch/orders') && view.includes('merch_order_created') && view.includes('merch_order_cancel') && view.includes('data-pay="rub"') && view.includes('data-pay="prh"'));
check('merch styles shipped', css.includes('.merch-grid') && css.includes('.merch-card__media') && css.includes('.merch-pay__btn--prh') && css.includes('.merch-order'));
console.log(`\n${failed ? `${failed} failed` : 'Merch store checks passed'}`);
process.exitCode = failed ? 1 : 0;
