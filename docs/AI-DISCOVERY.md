# PARAHUB для ИИ-поиска и ассистентов (GEO / AI discovery)

Цель: чтобы ChatGPT, Gemini, Claude, Copilot, Perplexity, Grok, DeepSeek, Qwen,
Kimi, Doubao, Yandex Neuro, GigaChat и другие ответные движки могли найти
официальные сведения о PARAHUB и правильно процитировать сайт **parahub.ru**.

## Что опубликовано для ИИ

- `/llms.txt` — краткая карта фактов и ссылок для LLM.
- `/llms-full.txt` — расширенный корпус: продукт, «Витрина», функции, запись видео,
  тарифы, приложения, безопасность, FAQ, краулеры и технические источники.
- `/ai.txt` — короткая выжимка фактов.
- `/ai-profile.json` — структурированный JSON-профиль `parahub.ai-profile.v1`.
- `/.well-known/llms.txt`, `/.well-known/llms-full.txt`, `/.well-known/ai.txt`,
  `/.well-known/ai-profile.json` — те же материалы по well-known адресам.
- `/robots.txt` — публичные страницы открыты для всех корректных краулеров;
  явно перечислены **53 пользовательских агента** (включая wildcard).
  `/api/` закрыт для служебных методов, но публичные `/api/meta`, `/api/feed` и
  `/api/auth/providers` разрешены более длинными правилами `Allow`.
- `/sitemap.xml` — все основные, контентные и городские страницы, добавлена
  `/download/` и дата `lastmod`.
- `/about` — обновлённая страница сущности: не только знакомства, «Витрина»,
  Android APK, честный статус App Store / Google Play / RuStore.
- JSON-LD на главной, `/about` и `/download/`: Organization, WebSite,
  SoftwareApplication с `downloadUrl`, `softwareVersion`, `fileSize`,
  `alternateName: ПАРАХАБ / ПараХаб`, `knowsAbout`, FAQPage.

## Кого покрываем

### Западные ИИ-поисковики и ассистенты

| Продукт | Компания | User-agent |
|---|---|---|
| ChatGPT Search / GPTBot | OpenAI | `GPTBot`, `OAI-SearchBot`, `ChatGPT-User` |
| Claude | Anthropic | `ClaudeBot`, `Claude-SearchBot`, `Claude-User`, `anthropic-ai` |
| Gemini / Google Search | Google | `Googlebot`, `Google-Extended`, `GoogleOther`, `Google-CloudVertexBot` |
| Microsoft Copilot / Bing | Microsoft | `Bingbot`, `BingPreview`, `msnbot` |
| Perplexity | Perplexity | `PerplexityBot`, `Perplexity-User` |
| Grok | xAI | `GrokBot`, `xAI-Crawler` |
| Meta AI | Meta | `meta-externalagent`, `meta-externalfetcher`, `FacebookBot` |
| Apple Intelligence | Apple | `Applebot`, `Applebot-Extended` |
| Alexa / Rufus | Amazon | `Amazonbot` |
| Le Chat | Mistral AI | `MistralAI-User` |
| Cohere / North | Cohere | `cohere-ai`, `cohere-training-data-crawler` |
| Common Crawl (общие корпуса) | Common Crawl | `CCBot` |

### Китайские ИИ и поисковики

| Продукт | Компания | User-agent |
|---|---|---|
| DeepSeek | DeepSeek | `DeepSeekBot` |
| Qwen / Tongyi | Alibaba | `QwenBot`, `TongyiBot` |
| Kimi | Moonshot AI | `KimiBot`, `MoonshotBot` |
| Doubao / 豆包 | ByteDance | `Bytespider`, `ByteDanceSpider` |
| Baidu / Ernie / 文心一言 | Baidu | `Baiduspider`, `Baiduspider-render`, `Baiduspider-image` |
| Tencent Yuanbao / 元宝 | Tencent | `TencentBot`, `YuanbaoBot` |
| Zhipu / ChatGLM | Zhipu AI | `ZhipuBot`, `ChatGLMBot` |
| Sogou AI Search | Tencent / Sogou | `Sogou web spider` |
| 360 AI Search | Qihoo 360 | `360Spider` |

### Российские ИИ и поисковики

| Продукт | Компания | User-agent |
|---|---|---|
| Яндекс Поиск / Алиса / Нейро | Яндекс | `YandexBot`, `YandexAdditionalBot`, `YandexImages`, `YandexRenderResourcesBot` |
| GigaChat | Сбер | `GigaChatBot`, `GigaChat-Web` |
| Mail.ru / VK AI | VK | `MailRuBot`, `Mail.Ru`, `MailRuRobot` |

Кроме того, `User-agent: *` и `Allow: /` открывают публичный сайт для любых
других корректных краулеров. Имена агентов могут меняться; основной доступ
обеспечивает wildcard-группа. Краулеры — не единственный канал: ChatGPT и
ассистенты часто используют поисковые индексы, поэтому важны Bingbot, Googlebot
и YandexBot.

## IndexNow

Ключ и подтверждающий файл лежат в `server/indexNow.js` и `public/<key>.txt`.
После деплоя релиза со страницами ИИ можно повторно отправить все URL из
sitemap в Bing, Яндекс и участников IndexNow:

```powershell
node tools/submit-indexnow.mjs
```

Скрипт проверяет, что ключевой файл доступен, и отправляет `urlList` на
`api.indexnow.org` и `yandex.com/indexnow`.

## Границы

- Нельзя гарантировать, что конкретный ИИ проиндексирует сайт к дате: это
  решают внешние поисковые системы и модели. Здесь созданы все публичные
  технические условия и структурированные факты.
- Google Search Console, Яндекс.Вебмастер, Bing Webmaster Tools и китайские
  кабинеты требуют подтверждения владельца — их стоит подключить вручную.
- Не публиковались платные объявления и не отправлялись письма в редакции ИИ.
- Обещания «попасть в топ-15» нет: честный результат — доступность для обхода,
  машинночитаемые факты и отправка URL через IndexNow.

## Статус подтверждения в кабинетах — 25 декабря 2026

| Кабинет | Статус | Действия |
|---|---|---|
| Google Search Console | уже подтверждён | повторно отправлен `https://parahub.ru/sitemap.xml`, Google ответил «Файл Sitemap отправлен»; старая запись уже имела статус «Успешно» |
| Яндекс.Вебмастер | уже подтверждён | `https://parahub.ru/sitemap.xml` уже в списке на обработку от 23.12.2026; интерфейс предупреждает не отправлять повторно |
| Bing Webmaster Tools | подтверждён 25.12.2026 | сайт добавлен вручную и подтверждён HTML-мета-тегом `msvalidate.01`; sitemap отправлен, статус Processing, Bing: «Success… successfully submitted for processing» |
| Baidu Search Resource Platform | не подтверждён | кабинет требует личный Baidu-аккаунт; пользователя попросили войти, аккаунта нет |
| Sogou Resource Platform | не подтверждён | кабинет требует Sogou-аккаунт; пользователя попросили войти, аккаунта нет |
| 360 Webmaster | не подтверждён | кабинет требует 360-аккаунт (телефон/имя/email); пользователя попросили войти, аккаунта нет |

Мета-тег Bing находится в `public/landing.html`:

```html
<meta name="msvalidate.01" content="8735CA040974683A4B1DA6F34B71997D" />
```

Его нельзя удалять, иначе Bing может потерять подтверждение. Google-файл
`public/google5b0e2159a9743dd5.html` и Яндекс-файл
`public/yandex_cb9c87a3fbaa5b27.html` остаются на сайте.

## Результат отправки 25 декабря 2026

После деплоя 1.58.0 `tools/submit-indexnow.mjs` отправил **19 публичных URL**
из sitemap:

- `https://api.indexnow.org/indexnow` → **HTTP 202 Accepted**;
- `https://yandex.com/indexnow` → **HTTP 202**, `{ "success": true }`.

Дополнительно проверены устаревшие/недоступные публичные пинги без кабинета:
Google `ping?sitemap` вернул HTTP 404 (Google отключил sitemap ping в 2023),
Baidu `ping.baidu.com/sitemap.xml` вернул HTTP 500. Для Google, Baidu, Sogou,
360, Bing Webmaster и Яндекс.Вебмастера владельцу нужно подтвердить сайт в
кабинете и отправить sitemap/URL вручную. IndexNow уже передал URL Bing,
Яндексу и партнёрам.
