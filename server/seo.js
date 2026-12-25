export const FAQ_ITEMS = [
  {
    q: 'Что такое PARAHUB?',
    a: 'PARAHUB — это живые видео о тебе, твоём деле и чувствах. Вместо фотографий и длинных резюме — 10 секунд с камеры. Можно рассказать о себе, навыке, ремесле или таланте, а можно — о том, кого ищешь. Это не только знакомства: кадр помогает заявить о себе и своём деле. Ленту можно смотреть без регистрации, а лайкать — после бесплатной регистрации.',
  },
  {
    q: 'PARAHUB — только для знакомств и любви?',
    a: 'Нет. PARAHUB — это не только про любовь и романтику. Это витрина для самовыражения: за десять секунд можно рассказать о своём деле, профессии, навыке или таланте. Видео видят в публичной ленте, поэтому оно работает как канал продвижения и способ найти единомышленников, клиентов и свою аудиторию.',
  },
  {
    q: 'Сколько стоит PARAHUB?',
    a: 'Смотреть анкеты и ставить лайки — бесплатно. Новым аккаунтам на 7 дней открывается PARAHUB+: сообщения, голосовые и видео-кружки. Продлить доступ можно промокодом или приглашением друга.',
  },
  {
    q: 'Как записать видео-визитку?',
    a: 'В личной анкете нажмите «Записать видео», разрешите доступ к камере и микрофону и запишите до 10 секунд. Перед публикацией ролик можно посмотреть и перезаписать. Новые видео проходят проверку.',
  },
  {
    q: 'Нужно ли устанавливать приложение?',
    a: 'Для браузера устанавливать ничего не нужно: PARAHUB открывается на телефоне и компьютере, а на iPhone его можно добавить на экран «Домой» как PWA. Для Android уже есть отдельное приложение — скачать APK можно на https://parahub.ru/download/. После установки оно автоматически получает обновления сайта.',
  },
  {
    q: 'Есть ли PARAHUB в Telegram?',
    a: 'Да. Бот @parahub_app открывает приложение, присылает уведомления, показывает вашу анкету командой /profile и может присылать ежедневную подборку анкет командой /digest.',
  },
  {
    q: 'Можно ли смотреть анкеты без регистрации?',
    a: 'Да, публичную видео-ленту можно листать без аккаунта. Чтобы ставить лайки, нужен бесплатный аккаунт.',
  },
  {
    q: 'Кто может пользоваться сервисом?',
    a: 'Только пользователи 18+. Анкеты и видео проходят модерацию; правила сообщества опубликованы на сайте.',
  },
  {
    q: 'Где хранятся данные пользователей?',
    a: 'Данные пользователей хранятся в России. Условия обработки описаны в Политике и согласиях на сайте.',
  },
];

export function siteUrl() {
  return String(process.env.PARAHUB_PUBLIC_URL || 'https://parahub.ru').replace(/\/+$/, '');
}

function organization(base) {
  return {
    '@type': 'Organization',
    '@id': `${base}/#organization`,
    name: 'PARAHUB',
    alternateName: ['ПАРАХАБ', 'ПараХаб'],
    url: `${base}/`,
    description: 'Российский сервис живых видео о тебе, твоём деле и чувствах. Не только знакомства: «Витрина» помогает рассказать о профессии, навыке или таланте за 10 секунд. 18+.',
    logo: { '@type': 'ImageObject', url: `${base}/img/icon-512.png`, width: 512, height: 512 },
    knowsAbout: ['видео-знакомства', 'витрина талантов', 'видео-визитка', 'самопрезентация', 'знакомства онлайн', 'профессиональное портфолио'],
    sameAs: ['https://t.me/parahub_app', 'https://t.me/musinpro'],
  };
}

function webSite(base) {
  return {
    '@type': 'WebSite',
    '@id': `${base}/#website`,
    url: `${base}/`,
    alternateName: ['ПАРАХАБ', 'ПараХаб'],
    name: 'PARAHUB — живые видео о тебе, деле и чувствах',
    description: 'Живые 10-секундные видео о себе, своём деле и чувствах. Не только знакомства: «Витрина» для профессии, навыка, ремесла или таланта. 18+.',
    inLanguage: 'ru-RU',
    publisher: { '@id': `${base}/#organization` },
  };
}

function software(base) {
  return {
    '@type': 'SoftwareApplication',
    '@id': `${base}/#app`,
    name: 'PARAHUB — живые видео о тебе, деле и чувствах',
    alternateName: ['ПАРАХАБ', 'ПараХаб'],
    applicationCategory: 'SocialNetworkingApplication',
    applicationSubCategory: 'Video dating, self-expression and talent showcase',
    operatingSystem: 'Web, Android',
    browserRequirements: 'Requires JavaScript and camera/microphone access for recording.',
    url: `${base}/app`,
    installUrl: `${base}/download/`,
    downloadUrl: `${base}/download/parahub-android-1.0.0.apk`,
    softwareVersion: '1.0.0',
    fileSize: '122840',
    screenshot: `${base}/img/og-cover.jpg`,
    inLanguage: 'ru-RU',
    isAccessibleForFree: true,
    dateModified: new Date().toISOString().slice(0, 10),
    offers: {
      '@type': 'Offer',
      price: '0',
      priceCurrency: 'RUB',
      description: 'Просмотр анкет и лайки бесплатны.',
    },
    featureList: [
      'Видео-лента с 10-секундными живыми видео-анкетами',
      'Бесплатные лайки и взаимные симпатии',
      'Сообщения, голосовые заметки и видео-кружки в PARAHUB+',
      'Запись вертикальной видео-визитки с камеры телефона',
      'Витрина дела, профессии, навыка, ремесла или таланта: цель анкеты, категории и фильтр в ленте',
      'PWA, Telegram Mini App @parahub_app и Android APK 1.0.0',
      '«Пульс», баллы PHT, серии, подарки и тест «Совпадём?»',
      'Жалобы, блокировки и модерация анкет и видео',
    ],
    publisher: { '@id': `${base}/#organization` },
  };
}

function faq(base, idBase, items = FAQ_ITEMS) {
  const pageBase = String(idBase || base).replace(/\/+$/, '');
  if (!items.length) return null;
  return {
    '@type': 'FAQPage',
    '@id': `${pageBase}/#faq`,
    mainEntity: items.map((item) => ({
      '@type': 'Question',
      name: item.q,
      acceptedAnswer: { '@type': 'Answer', text: item.a },
    })),
  };
}

function breadcrumbs(base, items, idBase) {
  return {
    '@type': 'BreadcrumbList',
    '@id': `${idBase}/#breadcrumb`,
    itemListElement: items.map((item, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: item.name,
      ...(item.item ? { item: item.item } : {}),
    })),
  };
}

/**
 * JSON-LD graph for the landing, city pages and the cities directory.
 * Only facts present on the visible page are included (no invented ratings).
 */
export function buildSeoGraph({
  canonical,
  page = 'home',
  city = null,
  cities = [],
  title = '',
  description = '',
  article = null,
  faqs = FAQ_ITEMS,
  breadcrumbs: trail = null,
} = {}) {
  const base = siteUrl();
  const pageUrl = canonical || `${base}/`;
  const graph = [organization(base), webSite(base), software(base)];
  const meta = {
    '@type': 'WebPage',
    '@id': `${pageUrl}#webpage`,
    url: pageUrl,
    name: title || 'PARAHUB — живые видео-знакомства онлайн',
    description:
      description ||
      'Живые видео-знакомства: 10 секунд видео с камеры вместо фото. Смотрите анкеты бесплатно, лайкайте и знакомьтесь. 18+.',
    isPartOf: { '@id': `${base}/#website` },
    primaryImageOfPage: { '@type': 'ImageObject', url: `${base}/img/og-cover.jpg` },
    inLanguage: 'ru-RU',
  };
  if (page === 'city' && city) {
    const where = city.where || `в ${city.city}`;
    graph.push({
      ...meta,
      '@type': 'CollectionPage',
      '@id': `${pageUrl}#webpage`,
      name: `Видео-знакомства ${where} — PARAHUB`,
      description: `Живые видео-знакомства ${where}: ${city.count} видео-анкет, 10-секундные ролики с камеры, бесплатные лайки и общение.`,
      about: { '@type': 'Thing', name: `Видео-знакомства ${where}` },
      breadcrumb: { '@id': `${pageUrl}#breadcrumb` },
    });
    graph.push(
      breadcrumbs(
        base,
        [
          { name: 'PARAHUB', item: `${base}/` },
          { name: `Видео-знакомства ${where}` },
        ],
        pageUrl,
      ),
    );
  } else if (page === 'cities') {
    graph.push({
      ...meta,
      '@type': 'CollectionPage',
      '@id': `${pageUrl}#webpage`,
      name: 'Видео-знакомства по городам России — PARAHUB',
      description: 'Видео-знакомства PARAHUB в городах России: Москва, Санкт-Петербург, Казань, Сочи и другие.',
      breadcrumb: { '@id': `${pageUrl}#breadcrumb` },
      mainEntity: {
        '@type': 'ItemList',
        itemListElement: cities.map((entry, index) => ({
          '@type': 'ListItem',
          position: index + 1,
          name: `Видео-знакомства ${entry.where || `в ${entry.city}`}`,
          url: `${base}/city/${encodeURIComponent(entry.slug)}`,
        })),
      },
    });
    graph.push(
      breadcrumbs(
        base,
        [{ name: 'PARAHUB', item: `${base}/` }, { name: 'Города' }],
        pageUrl,
      ),
    );
  } else {
    if (article) {
      graph.push({
        '@type': 'Article',
        '@id': `${pageUrl}#article`,
        headline: title,
        description,
        image: `${base}/img/og-cover.jpg`,
        datePublished: article.datePublished || '2026-12-23',
        dateModified: article.dateModified || article.datePublished || '2026-12-23',
        inLanguage: 'ru-RU',
        articleSection: article.section || 'Знакомства и отношения',
        author: { '@id': `${base}/#organization` },
        publisher: { '@id': `${base}/#organization` },
        mainEntityOfPage: { '@id': `${pageUrl}#webpage` },
      });
    }
    graph.push(meta);
    if (Array.isArray(trail) && trail.length) {
      meta.breadcrumb = { '@id': `${pageUrl}#breadcrumb` };
      graph.push(breadcrumbs(base, trail, pageUrl));
    }
  }
  const faqNode = faq(base, pageUrl, faqs);
  if (faqNode) graph.push(faqNode);
  return { '@context': 'https://schema.org', '@graph': graph };
}

export function structuredDataHtml(options) {
  const json = JSON.stringify(buildSeoGraph(options)).replace(/</g, '\\u003c');
  return `<script type="application/ld+json" id="seo-jsonld">${json}</script>`;
}
