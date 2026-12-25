// Submit all public URLs from the live PARAHUB sitemap to IndexNow (Bing, Yandex
// and other participating engines). Run only after the release with the key file is deployed:
//   node tools/submit-indexnow.mjs
import { INDEXNOW_KEY, INDEXNOW_KEY_LOCATION } from '../server/indexNow.js';

const BASE = 'https://parahub.ru';
const sitemap = await (await fetch(`${BASE}/sitemap.xml`)).text();
const urls = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) =>
  match[1].replaceAll('&amp;', '&'),
);
if (!urls.length) throw new Error('Sitemap contains no URLs');

// Verify that the search engines can actually read the key file.
const keyResponse = await fetch(INDEXNOW_KEY_LOCATION);
const keyBody = (await keyResponse.text()).trim();
if (keyResponse.status !== 200 || keyBody !== INDEXNOW_KEY) {
  throw new Error(`IndexNow key verification failed: HTTP ${keyResponse.status}`);
}

const payload = { host: 'parahub.ru', key: INDEXNOW_KEY, keyLocation: INDEXNOW_KEY_LOCATION, urlList: urls };
const endpoints = ['https://api.indexnow.org/indexnow', 'https://yandex.com/indexnow'];
let accepted = 0;
for (const endpoint of endpoints) {
  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify(payload),
    });
    const body = (await response.text()).slice(0, 300);
    console.log(`${endpoint}: HTTP ${response.status}${body ? ` ${body}` : ''}`);
    if (response.ok) accepted += 1;
  } catch (error) {
    console.log(`${endpoint}: ${error.message}`);
  }
}
console.log(`Submitted ${urls.length} URLs; accepted by ${accepted} endpoint(s).`);
if (!accepted) process.exitCode = 1;
