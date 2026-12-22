import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';
import { db } from './db.js';

const TRANSLIT = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z',
  и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r',
  с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'shch',
  ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
};

const CITY_PREPOSITIONAL = {
  Москва: 'Москве',
  'Санкт-Петербург': 'Санкт-Петербурге',
  Казань: 'Казани',
  Сочи: 'Сочи',
  Владивосток: 'Владивостоке',
  Новосибирск: 'Новосибирске',
  Екатеринбург: 'Екатеринбурге',
  'Нижний Новгород': 'Нижнем Новгороде',
  Самара: 'Самаре',
  'Ростов-на-Дону': 'Ростове-на-Дону',
  Краснодар: 'Краснодаре',
  Омск: 'Омске',
  Уфа: 'Уфе',
  Челябинск: 'Челябинске',
  Красноярск: 'Красноярске',
  Пермь: 'Перми',
  Воронеж: 'Воронеже',
  Волгоград: 'Волгограде',
  Саратов: 'Саратове',
  Тюмень: 'Тюмени',
  Иркутск: 'Иркутске',
  Хабаровск: 'Хабаровске',
  Ярославль: 'Ярославле',
  Калининград: 'Калининграде',
  Севастополь: 'Севастополе',
};

function cityWhere(city) {
  return CITY_PREPOSITIONAL[city] ? `в ${CITY_PREPOSITIONAL[city]}` : `в городе ${city}`;
}

function plural(count, one, few, many) {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
}

export function citySlug(city) {
  return [...String(city || '').toLowerCase()]
    .map((letter) => TRANSLIT[letter] ?? letter)
    .join('')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function publicSiteUrl() {
  return String(process.env.PARAHUB_PUBLIC_URL || 'https://parahub.ru').replace(/\/+$/, '');
}

export function cityDirectory() {
  return db
    .prepare(
      `SELECT u.city AS city, COUNT(*) AS count
         FROM users u
         JOIN videos v ON v.user_id = u.id AND v.is_primary = 1
        WHERE u.discoverable = 1 AND u.moderation_status = 'approved'
          AND v.moderation_status = 'approved'
          AND u.city IS NOT NULL AND trim(u.city) != ''
        GROUP BY u.city
        ORDER BY count DESC, u.city`,
    )
    .all()
    .map((row) => ({ ...row, slug: citySlug(row.city) }))
    .filter((row) => row.slug);
}

export function findCityBySlug(slug) {
  return cityDirectory().find((entry) => entry.slug === String(slug || '').toLowerCase()) || null;
}

function cityLinksHtml(cities, currentSlug = '') {
  return cities
    .map((entry) => {
      const active = entry.slug === currentSlug ? ' aria-current="page"' : '';
      return `<a href="/city/${escapeHtml(entry.slug)}"${active}>${escapeHtml(entry.city)}</a>`;
    })
    .join('');
}

export function renderCityPage(city) {
  const directory = cityDirectory();
  const cityName = escapeHtml(city.city);
  const count = Number(city.count) || 0;
  const where = escapeHtml(cityWhere(city.city));
  const title = `Видео-знакомства ${where} — PARAHUB`;
  const description = `Живые видео-знакомства ${where}: ${count} ${plural(count, 'видео-анкета', 'видео-анкеты', 'видео-анкет')}, 10-секундные ролики с камеры, бесплатные лайки и общение.`;
  const canonical = `${publicSiteUrl()}/city/${encodeURIComponent(city.slug)}`;
  let html = fs.readFileSync(path.join(config.publicDir, 'landing.html'), 'utf8');
  html = html.replace(/<title>[^<]*<\/title>/, `<title>${escapeHtml(title)}</title>`);
  html = html.replace(
    /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/,
    `<meta name="description" content="${escapeHtml(description)}" />`,
  );
  html = html.replace(
    /<meta\s+property="og:title"\s+content="[^"]*"\s*\/?>/,
    `<meta property="og:title" content="${escapeHtml(title)}" />`,
  );
  html = html.replace(
    /<meta\s+property="og:description"\s+content="[^"]*"\s*\/?>/,
    `<meta property="og:description" content="${escapeHtml(description)}" />`,
  );
  const headExtra = [
    `<link rel="canonical" href="${escapeHtml(canonical)}" />`,
    `<meta property="og:url" content="${escapeHtml(canonical)}" />`,
    '<meta name="robots" content="index,follow" />',
    `<script type="application/ld+json">${JSON.stringify({
      '@context': 'https://schema.org',
      '@type': 'CollectionPage',
      name: title,
      description,
      url: canonical,
      inLanguage: 'ru-RU',
      about: 'Видео-знакомства',
    }).replace(/</g, '\\u003c')}</script>`,
  ].join('\n    ');
  html = html.replace('</head>', `    ${headExtra}\n  </head>`);

  const otherCities = directory.filter((entry) => entry.slug !== city.slug);
  const cityBlock = `
      <section class="city-seo wrap" aria-labelledby="city-seo-title">
        <p class="kicker">живые видео-знакомства · ${cityName}</p>
        <h1 class="city-seo__title" id="city-seo-title">Видео-знакомства ${where}</h1>
        <p class="city-seo__lead">${count} ${plural(count, 'живая видео-анкета', 'живые видео-анкеты', 'живых видео-анкет')} ${where}. Смотрите 10-секундные ролики с камеры, лайкайте бесплатно и знакомьтесь с настоящими людьми.</p>
        <div class="city-seo__actions">
          <a class="btn btn--ink" href="/app?city=${encodeURIComponent(city.city)}">Смотреть анкеты ${where} <span class="btn__arrow" aria-hidden="true">→</span></a>
          <a class="btn btn--line" href="https://t.me/parahub_app" target="_blank" rel="noopener">Открыть в Telegram</a>
        </div>
        ${otherCities.length ? `<nav class="city-seo__links" aria-label="Другие города"><b>Другие города:</b> ${cityLinksHtml(otherCities)}</nav>` : ''}
      </section>`;
  html = html.replace('<main id="content">', `<main id="content">${cityBlock}`);
  return html;
}

export function sitemapXml() {
  const base = publicSiteUrl();
  const urls = [
    `${base}/`,
    ...cityDirectory().map((city) => `${base}/city/${encodeURIComponent(city.slug)}`),
    `${base}/legal`,
  ];
  const body = urls
    .map((url) => `  <url><loc>${escapeHtml(url)}</loc><changefreq>weekly</changefreq><priority>${url.includes('/city/') ? '0.8' : '1.0'}</priority></url>`)
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`;
}
