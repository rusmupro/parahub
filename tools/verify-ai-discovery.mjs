// Verify AI-discovery endpoints. Usage: node tools/verify-ai-discovery.mjs [baseUrl]
const base = (process.argv[2] || 'https://parahub.ru').replace(/\/+$/, '');
let failed = 0;
const check = (name, ok, extra = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${!ok && extra ? ` — ${extra}` : ''}`);
  if (!ok) failed += 1;
};

const endpoints = [
  '/llms.txt',
  '/llms-full.txt',
  '/ai.txt',
  '/ai-profile.json',
  '/.well-known/llms.txt',
  '/.well-known/llms-full.txt',
  '/.well-known/ai.txt',
  '/.well-known/ai-profile.json',
  '/robots.txt',
  '/sitemap.xml',
];
const responses = new Map();
for (const path of endpoints) {
  const response = await fetch(base + path);
  responses.set(path, { response, text: await response.text() });
  check(`${path} → 200`, response.status === 200, `HTTP ${response.status}`);
}
const profileResponse = responses.get('/ai-profile.json').response;
const profile = JSON.parse(responses.get('/ai-profile.json').text);
check('JSON-профиль отдаётся как application/json', /application\/json/.test(profileResponse.headers.get('content-type') || ''));
check('AI-профиль: PARAHUB, варианты названия и позиционирование', profile.brand?.name === 'PARAHUB' && profile.brand?.alternateNames?.includes('ПАРАХАБ') && profile.brand?.positioning.includes('Не только про любовь'));
check('AI-профиль: Витрина, приложения и честный статус магазинов', profile.brand?.platforms?.android?.version === '1.0.0' && profile.brand?.platforms?.stores?.length === 3 && profile.brand?.platforms?.stores.every((store) => store.status.includes('скоро')));
check('AI-профиль: FAQ и краулеры', profile.faq?.length >= 8 && profile.crawlerAccess?.length === 3);

const full = responses.get('/llms-full.txt').text;
check('llms-full: актуальное позиционирование и «Витрина»', full.includes('Не только про любовь') && full.includes('Одно видео. Три смысла') && full.includes('business'));
check('llms-full: Android APK и статус iOS/магазинов', full.includes('parahub-android-1.0.0.apk') && full.includes('iOS') && full.includes('RuStore'));
check('llms-full: перечислены западные, китайские и российские краулеры', full.includes('ChatGPT') && full.includes('DeepSeek') && full.includes('GigaChat') && full.includes('YandexBot'));

const robots = responses.get('/robots.txt').text;
const requiredBots = ['OAI-SearchBot', 'Claude-SearchBot', 'Google-Extended', 'Bingbot', 'PerplexityBot', 'GrokBot', 'Bytespider', 'Baiduspider', 'DeepSeekBot', 'QwenBot', 'KimiBot', 'YandexBot', 'GigaChatBot', 'MailRuBot'];
check('robots.txt: ключевые ИИ-краулеры из всех трёх рынков разрешены', requiredBots.every((bot) => robots.includes(`User-agent: ${bot}`)));
check('robots.txt: public API открыт, служебный закрыт', robots.includes('Allow: /api/feed') && robots.includes('Allow: /api/meta') && robots.includes('Disallow: /api/'));
const sitemap = responses.get('/sitemap.xml').text;
check('sitemap.xml: добавлены /download/ и lastmod', sitemap.includes('/download/') && sitemap.includes('<lastmod>'));

for (const page of ['/', '/about', '/download/']) {
  const html = await (await fetch(base + page)).text();
  const scripts = [...html.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)];
  let valid = true;
  for (const script of scripts) {
    try { JSON.parse(script[1]); } catch { valid = false; }
  }
  check(`${page}: JSON-LD валиден (${scripts.length} блок(ов))`, valid && scripts.length > 0);
  if (page !== '/download/') check(`${page}: актуальное позиционирование «не только знакомства»`, html.includes('PARAHUB — только для знакомств'));
}
const downloadSchema = JSON.parse([...((await (await fetch(base + '/download/')).text()).matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g))][0][1]);
check('download JSON-LD: версия, файл и downloadUrl', downloadSchema.softwareVersion === '1.0.0' && downloadSchema.downloadUrl.endsWith('/download/parahub-android-1.0.0.apk'));

console.log(`\n${failed ? `${failed} failed` : 'All AI discovery checks passed'}`);
process.exitCode = failed ? 1 : 0;
