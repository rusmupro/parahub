// PARAHUB merch collection 01 «СКОРО». Prices are pre-order retail estimates
// for Moscow (apparel 2–3k tee, 5–8k hoodie; accessories/caps/souvenirs below).
// PRH in the merch store is the public-facing name for existing PHT loyalty
// points: 1 PRH = 1 PHT. Token prices are a separate loyalty price, not a peg
// to roubles; no new token or crypto asset is issued.
export const PRH_SYMBOL = 'PRH';
export const PRH_PHT_ALIAS = true;

export const MERCH_ITEMS = [
  {
    id: 'tee-live-frame',
    title: 'Футболка «Живой кадр»',
    category: 'Одежда',
    description:
      'Плотная хлопковая футболка прямого кроя. На груди — логотип PARAHUB и маленькая плашка «10 секунд». Для тех, кто предпочитает живой кадр идеальному рендеру.',
    material: 'Хлопок 100%, 190 г/м², унисекс',
    color: 'Мятная бирюза',
    image: '/img/merch/tee-live-frame.jpg',
    priceRub: 2490,
    pricePrh: 249,
    variants: ['S', 'M', 'L', 'XL', 'XXL'],
    status: 'soon',
  },
  {
    id: 'hoodie-real-thing',
    title: 'Худи «Настоящее»',
    category: 'Одежда',
    description:
      'Объёмное худи на флисе. Большой постерный принт на спине: «Настоящее не генерируется». На груди — маленькое сердце PARAHUB. Тёплый аргумент против нейрослопа.',
    material: 'Трёхнитка 320 г/м², начёс, унисекс',
    color: 'Коралловый закат',
    image: '/img/merch/hoodie-real-thing.jpg',
    priceRub: 5990,
    pricePrh: 599,
    variants: ['S', 'M', 'L', 'XL', 'XXL'],
    status: 'soon',
  },
  {
    id: 'sweatshirt-air',
    title: 'Свитшот «Эфир»',
    category: 'Одежда',
    description:
      'Свитшот без капюшона с контрастной надписью PARAHUB на груди и маленькой строчкой «в эфире с первой секунды». Городской кэжуал для съёмок и встреч.',
    material: 'Хлопок 80% / полиэстер 20%, 300 г/м²',
    color: 'Чернильный',
    image: '/img/merch/sweatshirt-air.jpg',
    priceRub: 4490,
    pricePrh: 449,
    variants: ['S', 'M', 'L', 'XL', 'XXL'],
    status: 'soon',
  },
  {
    id: 'cap-parahub',
    title: 'Кепка «PARAHUB»',
    category: 'Аксессуары',
    description:
      'Шестипанельная бейсболка с вышивкой логотипа. Застёжка с металлической пряжкой, изогнутый козырёк. Для прогулок, встреч и честных фото без фильтров.',
    material: 'Хлопковый твил, вышивка, регулируемый размер',
    color: 'Бирюзовый акцент',
    image: '/img/merch/cap-parahub.jpg',
    priceRub: 1990,
    pricePrh: 199,
    variants: ['ONE'],
    status: 'soon',
  },
  {
    id: 'beanie-ten-seconds',
    title: 'Шапка «10 секунд»',
    category: 'Аксессуары',
    description:
      'Двойная вязаная бини с широкой отворотной манжетой. Логотип PARAHUB и вышивка «10 секунд» — тёплый намёк, что на знакомство можно решиться быстро.',
    material: 'Акрил 50% / шерсть 50%, двойное вязание',
    color: 'Чернильный с жёлтым',
    image: '/img/merch/beanie-ten-seconds.jpg',
    priceRub: 1690,
    pricePrh: 169,
    variants: ['ONE'],
    status: 'soon',
  },
  {
    id: 'tote-not-ai',
    title: 'Шоппер «Я не ИИ»',
    category: 'Аксессуары',
    description:
      'Плотный хлопковый шоппер с длинными ручками. Крупная надпись «Я НЕ ИИ. Я НАТУРАЛЬНЫЙ» и логотип PARAHUB. Влезает ноутбук, книги и немного самоиронии.',
    material: 'Хлопок 100%, плотный саржевый, 38×41 см',
    color: 'Сливочный с чёрным',
    image: '/img/merch/tote-not-ai.jpg',
    priceRub: 1290,
    pricePrh: 129,
    variants: ['ONE'],
    status: 'soon',
  },
  {
    id: 'mug-live-people',
    title: 'Кружка «Живые люди»',
    category: 'Дом и офис',
    description:
      'Матовая керамическая кружка 330 мл. Логотип PARAHUB и фраза «Живые люди. Без анкет». Для утреннего кофе и разговора без автозамены.',
    material: 'Керамика, матовое покрытие, 330 мл',
    color: 'Коралловая',
    image: '/img/merch/mug-live-people.jpg',
    priceRub: 1190,
    pricePrh: 119,
    variants: ['330 мл'],
    status: 'soon',
  },
  {
    id: 'notebook-idea-one',
    title: 'Блокнот «Идея №1»',
    category: 'Дом и офис',
    description:
      'Блокнот A5 в твёрдой обложке на резинке. На обложке — логотип PARAHUB, сетка для идей и место для первой фразы, которую стоит сказать в кадре.',
    material: 'Твёрдая обложка, бумага 100 г/м², 160 страниц, A5',
    color: 'Чернильный с лаймом',
    image: '/img/merch/notebook-idea-one.jpg',
    priceRub: 890,
    pricePrh: 89,
    variants: ['A5'],
    status: 'soon',
  },
  {
    id: 'socks-love-pair',
    title: 'Носки «Пара по любви»',
    category: 'Одежда',
    description:
      'Одна пара высокой посадки: на левом носке «ПАРА», на правом — «ПО ЛЮБВИ». Сверху — логотип PARAHUB и сердечко. Можно носить вместе, а можно искать свою пару.',
    material: 'Хлопок 78% / полиамид 20% / эластан 2%',
    color: 'Бирюза и коралл',
    image: '/img/merch/socks-love-pair.jpg',
    priceRub: 790,
    pricePrh: 79,
    variants: ['36–40', '41–46'],
    status: 'soon',
  },
  {
    id: 'stickerpack-screen-tests',
    title: 'Стикерпак «Кинопробы»',
    category: 'Канцелярия',
    description:
      'Набор из 12 виниловых наклеек: сердце PARAHUB, «10 секунд», «Я не ИИ», «Ты в кадре», «Скоро», «Настоящее не генерируется» и другие. Для ноутбука, чехла и зеркала перед выходом в эфир.',
    material: 'Виниловая плёнка, матовая ламинация, 12 шт.',
    color: 'Коллекция «Кинопробы»',
    image: '/img/merch/stickerpack-screen-tests.jpg',
    priceRub: 490,
    pricePrh: 49,
    variants: ['12 шт.'],
    status: 'soon',
  },
];

export function merchItem(id) {
  return MERCH_ITEMS.find((item) => item.id === id) || null;
}
