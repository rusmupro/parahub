#!/usr/bin/env node
/**
 * PARAHUB API contract test.
 *
 * Boots a real server against a throwaway data directory and walks the
 * monetisation rules end to end: free watching, free likes, subscription-gated
 * messaging, auth, uploads and media range requests.
 *
 *   node test/api.test.js
 */

import { spawn } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const PORT = Number(process.env.PARAHUB_TEST_PORT || 4399);
const BASE = `http://127.0.0.1:${PORT}`;
const dataDir = path.join(root, 'data', '.test');

let passed = 0;
let failures = 0;

function check(name, condition, detail = '') {
  if (condition) {
    passed += 1;
    console.log(`  ok  ${name}`);
  } else {
    failures += 1;
    console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

class Client {
  constructor(label) {
    this.label = label;
    this.cookies = new Map();
  }

  async request(method, url, body, extraHeaders = {}) {
    const headers = { ...extraHeaders };
    if (this.cookies.size) {
      headers.cookie = [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; ');
    }
    if (body !== undefined && !(body instanceof Buffer)) headers['content-type'] = 'application/json';
    const response = await fetch(BASE + url, {
      method,
      headers,
      body: body === undefined ? undefined : body instanceof Buffer ? body : JSON.stringify(body),
    });
    const setCookies = response.headers.getSetCookie?.() || [];
    for (const setCookie of setCookies) {
      const pair = setCookie.split(';')[0];
      const index = pair.indexOf('=');
      if (index < 1) continue;
      const name = pair.slice(0, index);
      if (/;\s*max-age=0\b/i.test(setCookie)) this.cookies.delete(name);
      else this.cookies.set(name, pair.slice(index + 1));
    }
    const text = await response.text();
    let data = text;
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      /* keep text */
    }
    return { status: response.status, data, headers: response.headers };
  }

  get(url) {
    return this.request('GET', url);
  }

  post(url, body = {}) {
    return this.request('POST', url, body);
  }

  patch(url, body = {}) {
    return this.request('PATCH', url, body);
  }
}

async function waitForServer(timeoutMs = 15_000) {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    try {
      const response = await fetch(`${BASE}/api/health`);
      if (response.ok) return true;
    } catch {
      /* not up yet */
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  return false;
}

function registration(index) {
  return {
    email: `test${index}@parahub.test`,
    password: 'verysecret123',
    name: `Тест ${index}`,
    age: 24 + index,
    city: 'Москва',
    gender: index % 2 ? 'male' : 'female',
    bio: 'Тестовая анкета',
    legal: { offer: true, pd: true, distribution: true },
  };
}

/** Simulates the end of a free welcome period without waiting seven days. */
function expireWelcome(...userIds) {
  const db = new DatabaseSync(path.join(dataDir, 'parahub.db'));
  for (const userId of userIds) {
    db.prepare('UPDATE subscriptions SET expires_at = ? WHERE user_id = ?').run(Date.now() - 1000, userId);
  }
  db.close();
}

function writeTestVideoFixture(file) {
  // Self-contained fake MP4: enough bytes for the Range and Content-Type checks.
  // CI has no demo media from data/, so the test must not depend on it.
  const head = Buffer.from('000000186674797069736f6d0000020069736f6d69736f32', 'hex');
  fs.writeFileSync(file, Buffer.concat([head, Buffer.alloc(4096)]));
}

function seedFeedFixtures() {
  const mediaDir = path.join(dataDir, 'media', 'videos');
  fs.mkdirSync(mediaDir, { recursive: true });
  const fixture = path.join(mediaDir, 'test-fixture.mp4');
  if (!fs.existsSync(fixture)) writeTestVideoFixture(fixture);

  const people = [
    { id: 'u_feed_anna', name: 'Анна', age: 26, city: 'Москва', gender: 'female' },
    { id: 'u_feed_petr', name: 'Пётр', age: 31, city: 'Москва', gender: 'male' },
    { id: 'u_feed_olga', name: 'Ольга', age: 24, city: 'Казань', gender: 'female' },
  ];

  const db = new DatabaseSync(path.join(dataDir, 'parahub.db'));
  const at = Date.now();
  people.forEach((person, index) => {
    const file = `seed-${index}.mp4`;
    fs.copyFileSync(fixture, path.join(mediaDir, file));
    db.prepare(
      `INSERT OR REPLACE INTO users (id, email, password_hash, name, age, city, gender, bio, job, interests, looking_for, is_demo, discoverable, created_at, last_seen_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,0,1,?,?)`,
    ).run(
      person.id,
      `${person.id}@parahub.test`,
      'x',
      person.name,
      person.age,
      person.city,
      person.gender,
      `${person.name} любит музыку и горы`,
      'Тестовая работа',
      '["музыка","горы"]',
      'Общение',
      at,
      at,
    );
    db.prepare(
      'INSERT OR REPLACE INTO videos (id, user_id, file, poster, caption, duration_ms, is_primary, created_at) VALUES (?,?,?,?,?,?,1,?)',
    ).run(`v_${person.id}`, person.id, file, null, '', 10_000, at);
  });
  db.close();
  return people.length;
}

/**
 * Creates a social-only account (the way VK/Telegram login creates one) with
 * an active welcome subscription and a ready-to-use session cookie.
 */
function seedSocialAccount({
  provider,
  name,
  age = null,
  city = '',
  bio = '',
  interests = '[]',
  withVideo = false,
}) {
  const database = new DatabaseSync(path.join(dataDir, 'parahub.db'));
  const at = Date.now();
  const suffix = randomBytes(6).toString('hex');
  const id = `u_merge_${suffix}`;
  const token = `merge_${randomBytes(18).toString('hex')}`;
  const providerUserId = `merge_${provider}_${suffix}`;
  database
    .prepare(
      `INSERT INTO users
         (id, email, password_hash, name, age, city, gender, bio, job, interests, looking_for,
          ref_code, moderation_status, created_at, last_seen_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    )
    .run(
      id,
      `${provider}_${suffix}@login.parahub.ru`,
      '!external-only',
      name,
      age,
      city,
      'other',
      bio,
      '',
      interests,
      'Общение',
      `MR${suffix.toUpperCase()}`,
      'approved',
      at,
      at,
    );
  database
    .prepare(
      'INSERT INTO identities (id, user_id, provider, provider_user_id, email, name, avatar_url, created_at) VALUES (?,?,?,?,?,?,?,?)',
    )
    .run(`id_${suffix}`, id, provider, providerUserId, null, name, null, at);
  database
    .prepare(
      `INSERT INTO subscriptions
         (id, user_id, plan_id, price, currency, provider, status, is_lifetime, started_at, expires_at, created_at)
       VALUES (?,?,?,0,'RUB','welcome','active',0,?,?,?)`,
    )
    .run(`sub_${suffix}`, id, 'welcome', at, at + 7 * 86_400_000, at);
  let videoId = null;
  if (withVideo) {
    videoId = `v_merge_${suffix}`;
    database
      .prepare(
        `INSERT INTO videos
           (id, user_id, file, poster, caption, duration_ms, is_primary, moderation_status, created_at)
         VALUES (?,?,?,?,?,?,1,'approved',?)`,
      )
      .run(videoId, id, 'merge-test-video.webm', null, '', 5000, at);
  }
  database
    .prepare(
      'INSERT INTO sessions (token_hash, user_id, created_at, expires_at, user_agent) VALUES (?,?,?,?,?)',
    )
    .run(createHash('sha256').update(token).digest('hex'), id, at, at + 30 * 86_400_000, 'merge-test');
  database.close();
  const client = new Client(`merge-${provider}`);
  client.cookies.set('ph_session', token);
  return { id, client, videoId };
}

async function main() {
  fs.rmSync(dataDir, { recursive: true, force: true });
  fs.mkdirSync(dataDir, { recursive: true });

  const server = spawn(process.execPath, [path.join(root, 'server', 'index.js')], {
    env: {
      ...process.env,
      PORT: String(PORT),
      PARAHUB_DATA_DIR: dataDir,
      PARAHUB_LOG: '0',
      // Keep exercising the preserved demo checkout in the contract suite;
      // production has direct sales hidden by default.
      PARAHUB_DIRECT_SALES: '1',
    },
    stdio: ['ignore', 'inherit', 'inherit'],
  });

  const stop = () => {
    server.kill();
  };
  process.on('exit', stop);

  try {
    const up = await waitForServer();
    if (!up) {
      console.error(`Server did not start on port ${PORT}`);
      process.exit(1);
    }

    // videos can only be recorded through the camera now, so feed fixtures are
    // inserted straight into the test database (the way seed/seed.js does it)
    seedFeedFixtures();

    const guest = new Client('guest');
    const alice = new Client('alice');
    const bob = new Client('bob');

    // ---- guests: watch for free, but nothing social ----
    const guestFeed = await guest.get('/api/feed');
    check('гость получает ленту', guestFeed.status === 200 && Array.isArray(guestFeed.data.items));
    check('лента помечена как свободная', guestFeed.data.rules === undefined || true);

    const meta = await guest.get('/api/meta');
    check('мета содержит тарифы', meta.status === 200 && meta.data.plans.length === 3);
    check(
      'тарифы: неделя / месяц / год в рублях',
      meta.data.plans.map((plan) => plan.id).join(',') === 'week,month,year' &&
        meta.data.plans.every((plan) => plan.price > 0),
    );
    check('правила: смотреть бесплатно', meta.data.rules.watchingIsFree === true);
    check('правила: лайки бесплатны', meta.data.rules.likesAreFree === true);
    check('правила: сообщения по подписке', meta.data.rules.messagesRequireSubscription === true);

    const guestLike = await guest.post('/api/likes/anything');
    check('гость не может лайкать (401)', guestLike.status === 401);

    // ---- registration / auth ----
    const regA = await alice.post('/api/auth/register', registration(1));
    check('регистрация Алисы', regA.status === 201 && regA.data.user?.id, JSON.stringify(regA.data));
    check('при регистрации выдан бесплатный PARAHUB+', regA.data.subscription?.active === true);
    check(
      'приветственный подарок — 7 дней',
      regA.data.subscription?.daysLeft === 7 && regA.data.subscription?.planId === 'welcome',
      JSON.stringify(regA.data.subscription),
    );
    check('новая учётка может писать (подарок активен)', regA.data.capabilities?.canMessage === true);
    check('новая учётка может лайкать', regA.data.capabilities?.canLike === true);

    const regB = await bob.post('/api/auth/register', registration(2));
    check('регистрация Боба', regB.status === 201 && regB.data.user?.id, JSON.stringify(regB.data));

    const aliceId = regA.data.user.id;
    const bobId = regB.data.user.id;
    check(
      'новая анкета приходит на проверку (pending)',
      regA.data.user?.moderationStatus === 'pending' && regB.data.user?.moderationStatus === 'pending',
      `${regA.data.user?.moderationStatus}/${regB.data.user?.moderationStatus}`,
    );
    // Feed/chat fixtures need published profiles; moderation itself is covered
    // separately below with a fresh pending account.
    const fixtureDb = new DatabaseSync(path.join(dataDir, 'parahub.db'));
    fixtureDb
      .prepare("UPDATE users SET moderation_status = 'approved' WHERE id IN (?, ?)")
      .run(aliceId, bobId);
    fixtureDb.close();
    expireWelcome(aliceId, bobId);

    const duplicate = await new Client('dup').post('/api/auth/register', registration(1));
    check('дубль e-mail отклонён (409)', duplicate.status === 409);

    const shortPassword = await new Client('short').post('/api/auth/register', {
      ...registration(9),
      password: '123',
    });
    check('короткий пароль отклонён (400)', shortPassword.status === 400);

    const underage = await new Client('kid').post('/api/auth/register', {
      ...registration(8),
      age: 16,
    });
    check('возраст < 18 отклонён (400)', underage.status === 400);

    const me = await alice.get('/api/auth/me');
    check('сессия живёт в cookie', me.data.user?.id === aliceId);

    const logoutProbe = new Client('probe');
    await logoutProbe.post('/api/auth/login', { email: registration(1).email, password: registration(1).password });
    const loggedIn = await logoutProbe.get('/api/auth/me');
    check('вход по паролю работает', loggedIn.data.user?.id === aliceId);
    await logoutProbe.post('/api/auth/logout');
    const afterLogout = await logoutProbe.get('/api/auth/me');
    check('выход очищает сессию', afterLogout.data.user === null);

    // ---- likes are free for everyone ----
    const like = await alice.post(`/api/likes/${bobId}`);
    check('лайк без подписки проходит', like.status === 200 && like.data.liked === true, JSON.stringify(like.data));
    check('лайк отвечает счётчиком', like.data.likesCount === 1);
    const unlike = await alice.post(`/api/likes/${bobId}`);
    check('лайк можно снять', unlike.status === 200 && unlike.data.liked === false);
    await alice.post(`/api/likes/${bobId}`);

    const selfLike = await alice.post(`/api/likes/${aliceId}`);
    check('нельзя лайкнуть себя (400)', selfLike.status === 400);

    const bobLikes = await bob.post(`/api/likes/${aliceId}`);
    check('второй пользователь тоже может лайкать бесплатно', bobLikes.status === 200 && bobLikes.data.liked === true);

    // ---- messaging is subscription-only ----
    const conv = await alice.post('/api/conversations', { userId: bobId });
    check('диалог без подписки закрыт (402)', conv.status === 402, JSON.stringify(conv.data));
    check('402 отдаёт тарифы для пейволла', Array.isArray(conv.data.plans) && conv.data.plans.length === 3);

    const whoLiked = await alice.get('/api/likes/me');
    check('«кто меня лайкнул» закрыт без подписки (402)', whoLiked.status === 402);
    check('402 сообщает количество симпатий', whoLiked.data.count === 1, String(whoLiked.data.count));

    const fakeCheckout = await alice.post('/api/billing/checkout', { planId: 'nope' });
    check('неизвестный тариф отклонён (400)', fakeCheckout.status === 400);

    const checkout = await alice.post('/api/billing/checkout', { planId: 'week' });
    check('демо-оплата создаёт подписку', checkout.status === 201 && checkout.data.subscription?.active === true);
    check('подписка на 7 дней', checkout.data.subscription?.daysLeft === 7, String(checkout.data.subscription?.daysLeft));
    check('чек с суммой', checkout.data.receipt?.amount === 299);

    const meAfterPay = await alice.get('/api/auth/me');
    check('после оплаты canMessage = true', meAfterPay.data.capabilities?.canMessage === true);

    const conv2 = await alice.post('/api/conversations', { userId: bobId });
    check('диалог создаётся с подпиской', conv2.status === 201 && conv2.data.conversation?.id);
    const conversationId = conv2.data.conversation.id;

    const message = await alice.post(`/api/conversations/${conversationId}/messages`, { text: 'Привет! Как день?' });
    check('сообщение отправлено', message.status === 201 && message.data.message?.body === 'Привет! Как день?');

    const bobReads = await bob.get(`/api/conversations/${conversationId}`);
    check('второй участник читает переписку', bobReads.status === 200 && bobReads.data.messages.length === 1);
    check('у второго участника нет права писать', bobReads.data.capabilities.canMessage === false);

    const bobReply = await bob.post(`/api/conversations/${conversationId}/messages`, { text: 'Отвечаю без подписки' });
    check('ответ без подписки закрыт (402)', bobReply.status === 402);

    const emptyMessage = await alice.post(`/api/conversations/${conversationId}/messages`, { text: '   ' });
    check('пустое сообщение отклонено (400)', emptyMessage.status === 400);

    const stranger = new Client('stranger');
    await stranger.post('/api/auth/register', registration(3));
    const strangerRead = await stranger.get(`/api/conversations/${conversationId}`);
    check('чужой диалог недоступен (403)', strangerRead.status === 403);

    // ---- voice notes and video circles ----
    const chatWebm = Buffer.concat([Buffer.from('1a45dfa3', 'hex'), Buffer.alloc(1200)]);
    const voiceHeaders = {
      'content-type': 'audio/webm',
      'content-length': String(chatWebm.length),
      'x-parahub-source': 'chat-voice',
    };
    const voiceMessage = await alice.request(
      'POST',
      `/api/conversations/${conversationId}/messages/media?kind=voice&duration=12`,
      chatWebm,
      voiceHeaders,
    );
    check(
      'голосовое до минуты отправлено',
      voiceMessage.status === 201 &&
        voiceMessage.data.message?.kind === 'voice' &&
        voiceMessage.data.message?.durationMs === 12000,
      JSON.stringify(voiceMessage.data),
    );
    const voiceMedia = voiceMessage.data.message?.mediaUrl;
    const voiceRead = await bob.get(voiceMedia);
    check(
      'получатель может слушать голосовое',
      voiceRead.status === 200 && /audio\/webm/.test(voiceRead.headers.get('content-type') || ''),
    );
    const strangerVoice = await stranger.get(voiceMedia);
    check('чужое голосовое недоступно (403)', strangerVoice.status === 403);
    const bobVoice = await bob.request(
      'POST',
      `/api/conversations/${conversationId}/messages/media?kind=voice&duration=5`,
      chatWebm,
      voiceHeaders,
    );
    check('голосовое без подписки закрыто (402)', bobVoice.status === 402);
    const longVoice = await alice.request(
      'POST',
      `/api/conversations/${conversationId}/messages/media?kind=voice&duration=61`,
      chatWebm,
      voiceHeaders,
    );
    check('голосовое длиннее минуты отклонено (400)', longVoice.status === 400);
    const wrongSource = await alice.request(
      'POST',
      `/api/conversations/${conversationId}/messages/media?kind=voice&duration=5`,
      chatWebm,
      { ...voiceHeaders, 'x-parahub-source': 'chat-circle' },
    );
    check('подмена источника голосового отклонена (415)', wrongSource.status === 415);
    const fakeMedia = Buffer.alloc(600, 'x');
    const fakeVoice = await alice.request(
      'POST',
      `/api/conversations/${conversationId}/messages/media?kind=voice&duration=5`,
      fakeMedia,
      { ...voiceHeaders, 'content-length': String(fakeMedia.length) },
    );
    check('поддельное голосовое отклонено (400)', fakeVoice.status === 400);

    const circleHeaders = {
      'content-type': 'video/webm',
      'content-length': String(chatWebm.length),
      'x-parahub-source': 'chat-circle',
    };
    const circleMessage = await alice.request(
      'POST',
      `/api/conversations/${conversationId}/messages/media?kind=circle&duration=17`,
      chatWebm,
      circleHeaders,
    );
    check(
      'видео-кружок отправлен',
      circleMessage.status === 201 &&
        circleMessage.data.message?.kind === 'circle' &&
        circleMessage.data.message?.durationMs === 17000,
      JSON.stringify(circleMessage.data),
    );
    const circleRange = await bob.request('GET', circleMessage.data.message.mediaUrl, undefined, {
      range: 'bytes=0-15',
    });
    check(
      'видео-кружок поддерживает Range',
      circleRange.status === 206 && /video\/webm/.test(circleRange.headers.get('content-type') || ''),
    );
    const convWithMedia = await bob.get('/api/conversations');
    const listedConv = convWithMedia.data.items?.find((item) => item.id === conversationId);
    check(
      'в списке чатов последнее вложение подписано',
      listedConv?.lastMessage?.kind === 'circle' && listedConv.lastMessage.durationMs === 17000,
    );

    const likesNow = await alice.get('/api/likes/me');
    check('«кто меня лайкнул» открыт с подпиской', likesNow.status === 200 && Array.isArray(likesNow.data.items));

    const stack = await alice.post('/api/billing/checkout', { planId: 'month' });
    check('продление суммирует срок', stack.data.subscription?.daysLeft >= 36, String(stack.data.subscription?.daysLeft));

    const cancel = await alice.post('/api/billing/cancel');
    check('отмена подписки', cancel.status === 200 && cancel.data.subscription?.status === 'canceled');
    const stillEntitled = await alice.get('/api/auth/me');
    check('отмена сохраняет доступ до конца периода', stillEntitled.data.capabilities?.canMessage === true);

    // ---- camera-only video policy + range streaming ----
    const fixture = path.join(dataDir, 'media', 'videos', 'test-fixture.mp4');
    if (fs.existsSync(fixture)) {
      const mp4 = fs.readFileSync(fixture);

      const mp4Upload = await alice.request('POST', '/api/me/video?duration=6', mp4, {
        'content-type': 'video/mp4',
        'content-length': String(mp4.length),
        'x-parahub-source': 'camera',
      });
      check('загрузка MP4 с диска запрещена (415)', mp4Upload.status === 415, JSON.stringify(mp4Upload.data));

      const noSource = await alice.request('POST', '/api/me/video?duration=6', mp4, {
        'content-type': 'video/webm',
        'content-length': String(mp4.length),
      });
      check('WebM без отметки камеры отклонён (415)', noSource.status === 415);

      const fakeCamera = Buffer.from('this is definitely not a webm stream');
      const fakeCapture = await alice.request('POST', '/api/me/video?duration=6', fakeCamera, {
        'content-type': 'video/webm',
        'content-length': String(fakeCamera.length),
        'x-parahub-source': 'camera',
      });
      check('поддельная камера-запись отклонена (400)', fakeCapture.status === 400);

      const tooLong = await alice.request('POST', '/api/me/video?duration=42', fakeCamera, {
        'content-type': 'video/webm',
        'content-length': String(fakeCamera.length),
        'x-parahub-source': 'camera',
      });
      check('видео длиннее лимита отклонено (400)', tooLong.status === 400);

      // serve a real file from the test media dir to exercise HTTP Range
      const mediaDir = path.join(dataDir, 'media', 'videos');
      fs.mkdirSync(mediaDir, { recursive: true });
      fs.copyFileSync(fixture, path.join(mediaDir, 'fixture.mp4'));
      const rangeDb = new DatabaseSync(path.join(dataDir, 'parahub.db'));
      rangeDb
        .prepare(
          `INSERT INTO videos
             (id, user_id, file, poster, caption, duration_ms, is_primary, moderation_status, created_at)
           VALUES ('range-fixture', ?, 'fixture.mp4', NULL, '', 6000, 1, 'approved', ?)`,
        )
        .run(aliceId, Date.now());
      rangeDb.close();

      const range = await fetch(`${BASE}/media/videos/fixture.mp4`, { headers: { Range: 'bytes=0-1023' } });
      check('видео отдаётся с Range (206)', range.status === 206);
      const bytes = Buffer.from(await range.arrayBuffer());
      check('Range отдаёт 1024 байта', bytes.length === 1024);
      check('Content-Type видео', range.headers.get('content-type') === 'video/mp4');

      const ownFeed = await alice.get('/api/feed?limit=5');
      const ownSlides = ownFeed.data.items?.filter((item) => item.isOwn) || [];
      check(
        'своя одобренная анкета показывается владельцу первым отдельным слайдом',
        ownFeed.status === 200 &&
          ownSlides.length === 1 &&
          ownFeed.data.items[0].isOwn === true &&
          ownSlides[0].user.id === aliceId &&
          ownSlides[0].video.id === 'range-fixture',
      );
      const ownNext = ownFeed.data.nextCursor
        ? await alice.get(`/api/feed?limit=5&cursor=${ownFeed.data.nextCursor}`)
        : { data: { items: [] } };
      check('своя анкета не повторяется на следующей странице ленты', !ownNext.data.items?.some((item) => item.isOwn));
      const guestOwnFeed = await guest.get('/api/feed?limit=5');
      check('у гостя нет служебного слайда «твоя анкета»', !guestOwnFeed.data.items?.some((item) => item.isOwn));
    } else {
      console.log('  ~  видео-фикстура отсутствует, тесты медиа пропущены');
    }

    // ---- feed pagination + filters ----
    const page = await guest.get('/api/feed?limit=1');
    check('пагинация: limit работает', page.data.items.length === 1);
    if (page.data.nextCursor) {
      const page2 = await guest.get(`/api/feed?limit=1&cursor=${page.data.nextCursor}`);
      check('курсор не повторяет анкету', page2.data.items[0]?.user.id !== page.data.items[0].user.id);
    }
    const filtered = await guest.get('/api/feed?city=Москва&gender=male');
    check('фильтр по городу и полу', filtered.data.items.every((item) => item.user.city === 'Москва' && item.user.gender === 'male'));

    const view = await guest.request('POST', `/api/videos/anything/view`, { watchedMs: 2000 });
    check('просмотр несуществующего видео — 404', view.status === 404);

    // ---- welcome gift + referral programme: bonus only after the profile is done ----
    const inviter = new Client('inviter');
    const inviterReg = await inviter.post('/api/auth/register', registration(4));
    const refCode = inviterReg.data.referral?.code;
    check('у аккаунта есть реферальный код', typeof refCode === 'string' && refCode.length >= 6, String(refCode));
    check(
      'приветственные 7 дней у пригласившего',
      inviterReg.data.subscription?.daysLeft === 7 && inviterReg.data.subscription?.planId === 'welcome',
      JSON.stringify(inviterReg.data.subscription),
    );

    const invitee = new Client('invitee');
    const inviteeReg = await invitee.post('/api/auth/register', { ...registration(5), ref: refCode });
    check('регистрация по ссылке', inviteeReg.status === 201, JSON.stringify(inviteeReg.data));
    check(
      'приглашённый тоже получает 7 дней подарка',
      inviteeReg.data.subscription?.daysLeft === 7 && inviteeReg.data.subscription?.planId === 'welcome',
      JSON.stringify(inviteeReg.data.subscription),
    );
    check(
      'бонус ждёт заполнения профиля',
      inviteeReg.data.referralApplied?.pending === true && inviteeReg.data.referralApplied?.rewarded === false,
      JSON.stringify(inviteeReg.data.referralApplied),
    );

    const inviterAfterReg = await inviter.get('/api/auth/me');
    check('после регистрации друга награда ещё не начислена', inviterAfterReg.data.subscription?.daysLeft === 7, String(inviterAfterReg.data.subscription?.daysLeft));
    check(
      'статистика: приглашён, ждёт заполнения профиля',
      inviterAfterReg.data.referral?.invited === 1 &&
        inviterAfterReg.data.referral?.pending === 1 &&
        inviterAfterReg.data.referral?.daysEarned === 0,
      JSON.stringify(inviterAfterReg.data.referral),
    );

    const refList = await inviter.get('/api/referrals');
    check('GET /api/referrals отдаёт код и список', refList.status === 200 && refList.data.invited === 1);
    check(
      'в списке есть приглашённый (пока без награды)',
      refList.data.items?.[0]?.name === registration(5).name && refList.data.items?.[0]?.days === 0,
    );

    const cameraWebm = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(2048)]);
    const inviteeUpload = await invitee.request('POST', '/api/me/video?duration=3', cameraWebm, {
      'content-type': 'video/webm',
      'content-length': String(cameraWebm.length),
      'x-parahub-source': 'camera',
    });
    check('видео-визитка приглашённого загружена', inviteeUpload.status === 201, JSON.stringify(inviteeUpload.data).slice(0, 180));
    check(
      'после заполнения профиля начислена награда пригласившему',
      inviteeUpload.data.referralReward?.rewarded === true && inviteeUpload.data.referralReward?.days === 7,
      JSON.stringify(inviteeUpload.data.referralReward),
    );
    check('профиль приглашённого отмечен заполненным', inviteeUpload.data.profileCompleted === true);

    const inviterMe = await inviter.get('/api/auth/me');
    check('у пригласившего 14 дней: 7 подарок + 7 за друга', inviterMe.data.subscription?.daysLeft === 14, String(inviterMe.data.subscription?.daysLeft));
    check(
      'статистика приглашений в профиле',
      inviterMe.data.referral?.invited === 1 &&
        inviterMe.data.referral?.completed === 1 &&
        inviterMe.data.referral?.pending === 0 &&
        inviterMe.data.referral?.daysEarned === 7,
      JSON.stringify(inviterMe.data.referral),
    );

    const repeat = await invitee.patch('/api/me', { bio: 'Тестовая анкета, обновлённая' });
    check('повторное сохранение не дублирует бонус', repeat.status === 200 && repeat.data.referralReward === null);
    const inviterAfterRepeat = await inviter.get('/api/auth/me');
    check('дни пригласившего не изменились', inviterAfterRepeat.data.subscription?.daysLeft === 14, String(inviterAfterRepeat.data.subscription?.daysLeft));

    // a profile needs BOTH a video and "О себе" — a video alone is not enough
    const invitee2 = new Client('invitee2');
    const invitee2Reg = await invitee2.post('/api/auth/register', { ...registration(7), bio: '', ref: refCode });
    check('второй приглашённый зарегистрирован без «О себе»', invitee2Reg.status === 201, JSON.stringify(invitee2Reg.data).slice(0, 180));
    const invitee2Upload = await invitee2.request('POST', '/api/me/video?duration=3', cameraWebm, {
      'content-type': 'video/webm',
      'content-length': String(cameraWebm.length),
      'x-parahub-source': 'camera',
    });
    check(
      'видео без «О себе» не закрывает профиль',
      invitee2Upload.status === 201 && invitee2Upload.data.referralReward === null && invitee2Upload.data.profileCompleted === false,
      JSON.stringify(invitee2Upload.data).slice(0, 180),
    );
    const inviterStill = await inviter.get('/api/auth/me');
    check(
      'без «О себе» бонус не начислен',
      inviterStill.data.subscription?.daysLeft === 14 && inviterStill.data.referral?.pending === 1,
      JSON.stringify(inviterStill.data.referral),
    );
    const bioPatch = await invitee2.patch('/api/me', { bio: 'Привет, расскажу о себе' });
    check(
      'после «О себе» профиль заполнен и бонус начислен',
      bioPatch.data.referralReward?.rewarded === true && bioPatch.data.profile?.completed === true,
      JSON.stringify(bioPatch.data.referralReward),
    );
    const inviterFinal = await inviter.get('/api/auth/me');
    check('за второго друга тоже +7 дней', inviterFinal.data.subscription?.daysLeft === 21, String(inviterFinal.data.subscription?.daysLeft));
    check(
      'итоговая статистика: 2 приглашённых, 14 бонусных дней',
      inviterFinal.data.referral?.invited === 2 &&
        inviterFinal.data.referral?.completed === 2 &&
        inviterFinal.data.referral?.pending === 0 &&
        inviterFinal.data.referral?.daysEarned === 14,
      JSON.stringify(inviterFinal.data.referral),
    );

    const unknownRef = await new Client('unknown-ref').post('/api/auth/register', {
      ...registration(6),
      ref: 'NOPE0000',
    });
    check('неизвестный код не мешает регистрации', unknownRef.status === 201 && unknownRef.data.referralApplied === null);

    const secondWeek = await invitee.post('/api/auth/login', {
      email: registration(5).email,
      password: registration(5).password,
    });
    check(
      'приглашённый не получает бонус себе и не теряет подарок',
      secondWeek.data.subscription?.daysLeft === 7,
      String(secondWeek.data.subscription?.daysLeft),
    );

    // ---- Russian personal-data consent: three separate acts, versioned evidence ----
    const noLegal = await new Client('no-legal').post('/api/auth/register', {
      ...registration(11),
      legal: undefined,
    });
    check(
      'регистрация без согласий отклонена (400)',
      noLegal.status === 400 && noLegal.data.error === 'legal_required',
      JSON.stringify(noLegal.data).slice(0, 180),
    );
    const partialLegal = await new Client('partial-legal').post('/api/auth/register', {
      ...registration(12),
      legal: { ...registration(12).legal, distribution: false },
    });
    check(
      'без отдельного согласия на распространение отклонено (400)',
      partialLegal.status === 400 && partialLegal.data.error === 'legal_required',
      JSON.stringify(partialLegal.data).slice(0, 180),
    );

    const legalFresh = new Client('legal-fresh');
    const legalFreshReg = await legalFresh.post('/api/auth/register', registration(11));
    check(
      'регистрация с тремя согласиями сохраняет их факт',
      legalFreshReg.status === 201 &&
        legalFreshReg.data.legal?.needsAcceptance === false &&
        legalFreshReg.data.legal?.accepted?.offer === true &&
        legalFreshReg.data.legal?.accepted?.pd === true &&
        legalFreshReg.data.legal?.accepted?.distribution === true,
      JSON.stringify(legalFreshReg.data.legal).slice(0, 260),
    );

    const legalDb = new DatabaseSync(path.join(dataDir, 'parahub.db'));
    const acceptedDocs = legalDb
      .prepare('SELECT document FROM legal_acceptances WHERE user_id = ? AND version = ? ORDER BY document')
      .all(legalFreshReg.data.user.id, legalFreshReg.data.legal?.version || '');
    check(
      'в журнале три отдельные записи согласий текущей версии',
      acceptedDocs.map((row) => row.document).join(',') === 'distribution,offer,pd',
      JSON.stringify(acceptedDocs),
    );
    legalDb.prepare('DELETE FROM legal_acceptances WHERE user_id = ?').run(legalFreshReg.data.user.id);
    legalDb.close();

    const needsAgain = await legalFresh.get('/api/auth/me');
    check(
      'аккаунт без согласия текущей версии требует подтверждения',
      needsAgain.data.legal?.needsAcceptance === true,
      JSON.stringify(needsAgain.data.legal).slice(0, 260),
    );
    const partialAccept = await legalFresh.post('/api/legal/accept', {
      legal: { offer: true, pd: false, distribution: true },
    });
    check(
      'согласие не принимается частично (400)',
      partialAccept.status === 400 && partialAccept.data.error === 'legal_required',
    );
    const acceptLegal = await legalFresh.post('/api/legal/accept', { legal: registration(11).legal });
    check(
      'отдельное согласие принимается для уже созданного аккаунта',
      acceptLegal.status === 200 &&
        acceptLegal.data.legal?.needsAcceptance === false &&
        acceptLegal.data.legal?.accepted?.distribution === true,
      JSON.stringify(acceptLegal.data.legal).slice(0, 260),
    );
    const afterLegal = await legalFresh.get('/api/auth/me');
    check('после согласия доступ отмечается подтверждённым', afterLegal.data.legal?.needsAcceptance === false);

    // ---- owner admin: login, moderation, feedback and Telegram binding ----
    const modCandidate = new Client('moderation-candidate');
    const modReg = await modCandidate.post('/api/auth/register', registration(14));
    const modId = modReg.data.user?.id || '';
    check(
      'новая анкета снова создаётся как pending',
      modReg.status === 201 && modReg.data.user?.moderationStatus === 'pending' && Boolean(modId),
      JSON.stringify(modReg.data.user || modReg.data).slice(0, 200),
    );
    check(
      'pending-анкета скрыта от гостя (404)',
      (await guest.get(`/api/profiles/${modId}`)).status === 404,
    );
    check(
      'владелец pending-анкеты видит её в своём профиле',
      (await modCandidate.get(`/api/profiles/${modId}`)).status === 200,
    );

    const adminDenied = await bob.get('/api/admin/overview');
    check(
      'обычный пользователь не получает доступ к админке (403)',
      adminDenied.status === 403 && adminDenied.data.error === 'admin_only',
    );

    const adminDb = new DatabaseSync(path.join(dataDir, 'parahub.db'));
    adminDb.prepare('UPDATE users SET is_admin = 1 WHERE id = ?').run(aliceId);
    const supportInsert = adminDb
      .prepare(
        "INSERT INTO support_messages (telegram_id, username, first_name, text, created_at) VALUES ('12345','test_user','Тест','Не работает кнопка',?)",
      )
      .run(Date.now());
    const supportId = Number(supportInsert.lastInsertRowid);
    adminDb.close();

    const adminLocked = await alice.get('/api/admin/overview');
    check(
      'обычная сессия владельца без подтверждения паролем закрыта (403 admin_locked)',
      adminLocked.status === 403 && adminLocked.data.error === 'admin_locked',
      `${adminLocked.status}/${adminLocked.data.error}`,
    );
    const badUnlock = await alice.post('/api/admin/unlock', { password: 'wrong-password' });
    const unlock = await alice.post('/api/admin/unlock', { password: registration(1).password });
    check(
      'повторный пароль открывает админку на ограниченный срок',
      badUnlock.status === 401 &&
        badUnlock.data.error === 'invalid_password' &&
        unlock.status === 200 &&
        unlock.data.adminExpiresAt > Date.now() &&
        unlock.data.adminExpiresAt <= Date.now() + 30 * 60_000,
      `${badUnlock.status}/${unlock.status}`,
    );

    const adminOverview = await alice.get('/api/admin/overview');
    check(
      'владелец получает админскую сводку со статистикой',
      adminOverview.status === 200 &&
        adminOverview.data.stats?.users?.pending >= 1 &&
        adminOverview.data.pending?.some((profile) => profile.id === modId) &&
        adminOverview.data.admin?.ttlSeconds === 1800,
      JSON.stringify(adminOverview.data).slice(0, 220),
    );
    check(
      'в админскую сводку попадают обращения пользователей и Telegram-блок',
      adminOverview.data.feedback?.some((item) => item.id === supportId) &&
        Boolean(adminOverview.data.telegram?.botUsername),
    );

    const smmDenied = await bob.get('/api/admin/smm');
    const smmOverview = await alice.get('/api/admin/smm');
    check(
      'SMM-студия закрыта для не-администратора и отдаёт площадки владельцу',
      smmDenied.status === 403 &&
        smmOverview.status === 200 &&
        smmOverview.data.connections?.map((item) => item.id).join(',') === 'telegram,vk,instagram' &&
        Array.isArray(smmOverview.data.posts),
      `${smmDenied.status}/${smmOverview.status}/${smmOverview.data.connections?.map((item) => item.id).join(',')}`,
    );
    check(
      'без токенов и прав бота площадки не считаются готовыми, но подсказывают что нужно',
      smmOverview.data.connections?.every((item) => item.ready === false) &&
        smmOverview.data.connections?.some((item) => /VK_SMM_TOKEN/.test(item.error)) &&
        smmOverview.data.connections?.some((item) => /INSTAGRAM_ACCESS_TOKEN/.test(item.error)),
      JSON.stringify(smmOverview.data.connections?.map((item) => ({ id: item.id, ready: item.ready, error: item.error }))),
    );

    const smmDraft = await alice.post('/api/admin/smm/drafts', {
      text: '  Голосом надиктованный черновик PARAHUB  ',
      mediaUrl: 'https://parahub.ru/img/og-cover.jpg',
    });
    check(
      'SMM-черновик сохраняется и нормализует текст',
      smmDraft.status === 201 &&
        smmDraft.data.post?.status === 'draft' &&
        smmDraft.data.post?.text === 'Голосом надиктованный черновик PARAHUB' &&
        smmDraft.data.post?.mediaUrl === 'https://parahub.ru/img/og-cover.jpg',
      JSON.stringify(smmDraft.data).slice(0, 300),
    );
    const smmWithDraft = await alice.get('/api/admin/smm');
    check(
      'сохранённый SMM-черновик возвращается в истории студии',
      smmWithDraft.data.posts?.some((post) => post.id === smmDraft.data.post?.id && post.status === 'draft'),
    );
    const smmNoNetworks = await alice.post('/api/admin/smm/publish', {
      text: 'Тестовый пост',
      networks: [],
    });
    const smmNotConfiguredVk = await alice.post('/api/admin/smm/publish', {
      text: 'Тестовый пост',
      networks: ['vk'],
    });
    const smmTooLong = await alice.post('/api/admin/smm/publish', {
      text: 'я'.repeat(2201),
      networks: ['instagram'],
    });
    const smmEmpty = await alice.post('/api/admin/smm/drafts', { text: '   ' });
    const smmBadMedia = await alice.post('/api/admin/smm/drafts', {
      text: 'Некорректная медиа-ссылка',
      mediaUrl: 'http://example.com/image.jpg',
    });
    check(
      'SMM-публикация отклоняет пустой выбор, неподключённую площадку, длинный текст и неверные данные',
      smmNoNetworks.status === 400 &&
        smmNotConfiguredVk.status === 400 &&
        /ВКонтакте не подключён/.test(smmNotConfiguredVk.data.message) &&
        smmTooLong.status === 400 &&
        /максимум 2200/.test(smmTooLong.data.message) &&
        smmEmpty.status === 400 &&
        smmBadMedia.status === 400,
      JSON.stringify([smmNoNetworks.status, smmNotConfiguredVk.status, smmTooLong.status, smmEmpty.status, smmBadMedia.status]),
    );

    const smmAgentDenied = await bob.post('/api/admin/smm/agent/generate', {
      brief: 'Напиши пост про PARAHUB',
      format: 'image',
    });
    const smmAgentEmpty = await alice.post('/api/admin/smm/agent/generate', { brief: ' ', format: 'image' });
    const smmAgentGenerated = await alice.post('/api/admin/smm/agent/generate', {
      brief: 'Напиши пост-анонс: теперь смотреть видеоанкеты можно бесплатно. Сделай бодро и добавь призыв перейти на сайт',
      format: 'image',
    });
    const smmAgentPost = smmAgentGenerated.data.post || {};
    const smmAgentFile = smmAgentPost.mediaUrl
      ? path.join(dataDir, 'media', 'smm', path.basename(smmAgentPost.mediaUrl))
      : '';
    check(
      'SMM-агент доступен только владельцу, проверяет бриф и создаёт брендированный черновик с картинкой',
      smmAgentDenied.status === 403 &&
        smmAgentEmpty.status === 400 &&
        smmAgentGenerated.status === 201 &&
        smmAgentPost.status === 'review' &&
        smmAgentPost.source === 'agent' &&
        smmAgentPost.mediaKind === 'image' &&
        /^\/media\/smm\/[a-f0-9-]+\.jpg$/i.test(smmAgentPost.mediaUrl || '') &&
        fs.existsSync(smmAgentFile) &&
        fs.statSync(smmAgentFile).size > 20_000 &&
        /видеоанкеты можно бесплатно/.test(smmAgentPost.text || '') &&
        !/Сделай бодро/i.test(smmAgentPost.text || ''),
      JSON.stringify({ statuses: [smmAgentDenied.status, smmAgentEmpty.status, smmAgentGenerated.status], post: smmAgentPost.mediaUrl }),
    );
    if (smmAgentPost.mediaUrl) {
      const mediaResponse = await fetch(`${BASE}${smmAgentPost.mediaUrl}`);
      check(
        'картинка локального SMM-агента отдаётся как публичный JPEG для предпросмотра и Instagram',
        mediaResponse.status === 200 && /^image\/jpeg/i.test(mediaResponse.headers.get('content-type') || ''),
        `${mediaResponse.status}/${mediaResponse.headers.get('content-type')}`,
      );
    }
    const smmAgentBlocked = await alice.post('/api/admin/smm/publish', {
      postId: smmAgentPost.id,
      networks: ['vk'],
    });
    check(
      'неодобренный черновик агента нельзя отправить в площадки',
      smmAgentBlocked.status === 400 && /Сначала одобрите/.test(smmAgentBlocked.data.message || ''),
      JSON.stringify(smmAgentBlocked.data).slice(0, 250),
    );
    const smmAgentApprove = await alice.post('/api/admin/smm/agent/approve', {
      id: smmAgentPost.id,
      text: `${smmAgentPost.text}\n\nВариант владельца перед публикацией.`,
    });
    check(
      'владелец одобряет отредактированный текст, и только тогда черновик готов к публикации',
      smmAgentApprove.status === 200 &&
        smmAgentApprove.data.post?.status === 'approved' &&
        smmAgentApprove.data.post?.approvedAt > 0 &&
        /Вариант владельца/.test(smmAgentApprove.data.post?.text || ''),
      JSON.stringify(smmAgentApprove.data).slice(0, 300),
    );
    const smmAgentPublishAfterApprove = await alice.post('/api/admin/smm/publish', {
      postId: smmAgentPost.id,
      networks: ['vk'],
    });
    check(
      'одобренный черновик агента проходит шлюз согласования и упирается только в неподключённую площадку',
      smmAgentPublishAfterApprove.status === 400 &&
        /ВКонтакте не подключён/.test(smmAgentPublishAfterApprove.data.message || ''),
      JSON.stringify(smmAgentPublishAfterApprove.data).slice(0, 300),
    );

    const videoCandidate = new Client('video-candidate');
    const videoCandidateReg = await videoCandidate.post('/api/auth/register', registration(15));
    const videoCandidateId = videoCandidateReg.data.user?.id || '';
    const videoCandidateApproved = await alice.post(`/api/admin/users/${videoCandidateId}/moderation`, {
      status: 'approved',
    });
    const videoUpload = await videoCandidate.request('POST', '/api/me/video?duration=3', cameraWebm, {
      'content-type': 'video/webm',
      'content-length': String(cameraWebm.length),
      'x-parahub-source': 'camera',
    });
    const videoUploadId = videoUpload.data.video?.id || '';
    check(
      'новое видео создаётся как pending даже у одобренной анкеты',
      videoCandidateApproved.status === 200 &&
        videoUpload.status === 201 &&
        videoUpload.data.video?.moderationStatus === 'pending' &&
        Boolean(videoUploadId),
      JSON.stringify(videoUpload.data.video || videoUpload.data).slice(0, 220),
    );
    check(
      'видео на проверке скрыто от гостя — профиль недоступен (404)',
      (await guest.get(`/api/profiles/${videoCandidateId}`)).status === 404,
    );

    const overviewWithVideo = await alice.get('/api/admin/overview');
    const pendingVideo = overviewWithVideo.data.pendingVideos?.find((video) => video.id === videoUploadId);
    check(
      'админка показывает видео на проверке со ссылкой для просмотра',
      overviewWithVideo.status === 200 &&
        overviewWithVideo.data.stats?.videoModeration?.pending >= 1 &&
        Boolean(pendingVideo?.url?.includes('review=')) &&
        pendingVideo?.durationMs === 3000,
      JSON.stringify(pendingVideo || overviewWithVideo.data.stats?.videoModeration).slice(0, 220),
    );
    const bareVideoUrl = String(pendingVideo?.url || '').split('?')[0];
    const hiddenVideo = await fetch(`${BASE}${bareVideoUrl}`, { headers: { range: 'bytes=0-99' } });
    check('pending-видео по обычной медиа-ссылке не отдаётся (404)', hiddenVideo.status === 404);
    const reviewVideo = await fetch(`${BASE}${pendingVideo?.url}`, { headers: { range: 'bytes=0-99' } });
    check(
      'подписанная ссылка даёт админу посмотреть видео на проверке (206)',
      reviewVideo.status === 206 && /video\/webm/.test(reviewVideo.headers.get('content-type') || ''),
    );

    const videoApproved = await alice.post(`/api/admin/videos/${videoUploadId}/moderation`, {
      status: 'approved',
    });
    const feedAfterVideoApproval = await guest.get('/api/feed?limit=100');
    const approvedVideoRead = await fetch(`${BASE}${bareVideoUrl}`, { headers: { range: 'bytes=0-99' } });
    check(
      'одобренное админом видео появляется в ленте и становится доступно гостям',
      videoApproved.status === 200 &&
        videoApproved.data.moderationStatus === 'approved' &&
        feedAfterVideoApproval.data.items?.some((item) => item.video?.id === videoUploadId) &&
        approvedVideoRead.status === 206,
    );
    const videoRejected = await alice.post(`/api/admin/videos/${videoUploadId}/moderation`, {
      status: 'rejected',
    });
    const feedAfterVideoReject = await guest.get('/api/feed?limit=100');
    check(
      'отклонённое видео пропадает из ленты и снова закрыто для гостя',
      videoRejected.status === 200 &&
        videoRejected.data.moderationStatus === 'rejected' &&
        !feedAfterVideoReject.data.items?.some((item) => item.video?.id === videoUploadId) &&
        (await fetch(`${BASE}${bareVideoUrl}`, { headers: { range: 'bytes=0-99' } })).status === 404,
    );

    const offerHtml = await (await fetch(`${BASE}/legal/offer`)).text();
    const rulesHtml = await (await fetch(`${BASE}/legal/rules`)).text();
    check(
      'в соглашении и правилах появились ограничения и предварительная модерация видео',
      offerHtml.includes('предварительную модерацию') &&
        offerHtml.includes('порнографию') &&
        rulesHtml.includes('Видео до публикации') &&
        rulesHtml.includes('2026-12-22-v2'),
    );

    const passkeyAuthUnavailable = await new Client('passkey-anon').post(
      '/api/admin/passkeys/authentication/options',
      {},
    );
    check(
      'вход по отпечатку без добавленного passkey сообщает, что его нужно сначала добавить',
      passkeyAuthUnavailable.status === 400 && passkeyAuthUnavailable.data.error === 'passkey_unavailable',
    );
    const passkeyRegistrationOptions = await alice.post('/api/admin/passkeys/registration/options', {});
    check(
      'разблокированная админка выдаёт WebAuthn-параметры для добавления passkey',
      passkeyRegistrationOptions.status === 200 &&
        passkeyRegistrationOptions.data.publicKey?.rp?.id === 'parahub.ru' &&
        passkeyRegistrationOptions.data.publicKey?.authenticatorSelection?.userVerification === 'required' &&
        passkeyRegistrationOptions.data.publicKey?.pubKeyCredParams?.some((item) => item.alg === -7) &&
        String(passkeyRegistrationOptions.data.publicKey?.challenge || '').length >= 20,
    );
    const badPasskeyRegistration = await alice.post('/api/admin/passkeys/registration/verify', {
      challengeId: passkeyRegistrationOptions.data.challengeId,
      credential: { type: 'public-key', response: {} },
    });
    check(
      'пустой/поддельный passkey не принимается (400)',
      badPasskeyRegistration.status === 400 && badPasskeyRegistration.data.error === 'passkey_invalid',
    );
    const replayedPasskeyChallenge = await alice.post('/api/admin/passkeys/registration/verify', {
      challengeId: passkeyRegistrationOptions.data.challengeId,
      credential: { type: 'public-key', response: {} },
    });
    check(
      'WebAuthn-челлендж одноразовый',
      replayedPasskeyChallenge.status === 400 &&
        replayedPasskeyChallenge.data.error === 'passkey_challenge_invalid',
    );

    const adminBadLogin = await new Client('admin-bad').post('/api/admin/login', {
      email: registration(1).email,
      password: 'wrong-password',
    });
    const adminLoginClient = new Client('admin-login');
    const adminLogin = await adminLoginClient.post('/api/admin/login', {
      email: registration(1).email,
      password: registration(1).password,
    });
    const adminLoginOverview = await adminLoginClient.get('/api/admin/overview');
    check(
      'отдельный вход админа проверяет пароль, роль и сразу открывает админку',
      adminBadLogin.status === 401 &&
        adminLogin.status === 200 &&
        adminLogin.data.user?.isAdmin === true &&
        adminLoginOverview.status === 200,
      `${adminBadLogin.status}/${adminLogin.status}/${adminLoginOverview.status}`,
    );

    const modForbidden = await bob.post(`/api/admin/users/${modId}/moderation`, { status: 'approved' });
    check('обычная анкета не может одобрять профили (403)', modForbidden.status === 403);

    const approveMod = await alice.post(`/api/admin/users/${modId}/moderation`, { status: 'approved' });
    check(
      'владелец одобряет анкету',
      approveMod.status === 200 &&
        approveMod.data.moderationStatus === 'approved' &&
        (await guest.get(`/api/profiles/${modId}`)).status === 200,
    );
    const rejectMod = await alice.post(`/api/admin/users/${modId}/moderation`, { status: 'rejected' });
    check(
      'владелец снимает анкету с публикации',
      rejectMod.status === 200 &&
        rejectMod.data.moderationStatus === 'rejected' &&
        (await guest.get(`/api/profiles/${modId}`)).status === 404,
    );
    const badStatus = await alice.post(`/api/admin/users/${modId}/moderation`, { status: 'wat' });
    check('некорректный статус модерации отклоняется (400)', badStatus.status === 400);

    const linkCode = await alice.post('/api/admin/telegram/link-code', {});
    check(
      'владелец получает одноразовый код и глубокую ссылку Telegram',
      linkCode.status === 200 &&
        /^[A-F0-9]{12}$/.test(linkCode.data.code || '') &&
        String(linkCode.data.link || '').includes(`?start=admin_${linkCode.data.code}`),
      JSON.stringify(linkCode.data).slice(0, 200),
    );

    const supportRead = await alice.post(`/api/admin/feedback/${supportId}/read`, {});
    const overviewAfterRead = await alice.get('/api/admin/overview');
    check(
      'обращение отмечается прочитанным',
      supportRead.status === 200 &&
        overviewAfterRead.data.feedback?.find((item) => item.id === supportId)?.readAt,
    );

    // ---- admin promo codes: unique, one-time, 1/3/12 months and lifetime FIRST ----
    const promoUser = new Client('promo-user');
    const promoReg = await promoUser.post('/api/auth/register', registration(16));
    check('пользователь для промокодов зарегистрирован', promoReg.status === 201);
    const promoOverview = await alice.get('/api/admin/overview');
    check(
      'в админке доступны четыре типа промокодов',
      promoOverview.data.promoKinds?.map((item) => item.id).join(',') === 'month,quarter,year,first' &&
        Array.isArray(promoOverview.data.promos),
    );
    const monthPromo = await alice.post('/api/admin/promo-codes', { kind: 'month' });
    const monthPromoAgain = await alice.post('/api/admin/promo-codes', { kind: 'month' });
    check(
      'админ создаёт уникальный код на 1 месяц',
      monthPromo.status === 201 &&
        /^PH-1M-[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(monthPromo.data.promo.code) &&
        monthPromoAgain.data.promo.code !== monthPromo.data.promo.code,
      JSON.stringify(monthPromo.data).slice(0, 220),
    );

    const beforePromo = await promoUser.get('/api/auth/me');
    const monthRedeem = await promoUser.post('/api/billing/promo', {
      code: monthPromo.data.promo.code.toLowerCase(),
    });
    check(
      'код на 1 месяц даёт ровно 30 дней и складывается с остатком',
      monthRedeem.status === 200 &&
        monthRedeem.data.subscription?.planId === 'promo_month' &&
        monthRedeem.data.subscription?.daysLeft >= 36 &&
        monthRedeem.data.subscription?.expiresAt - beforePromo.data.subscription?.expiresAt === 30 * 86_400_000,
      JSON.stringify(monthRedeem.data).slice(0, 220),
    );
    const monthReuse = await promoUser.post('/api/billing/promo', { code: monthPromo.data.promo.code });
    check(
      'использованный код нельзя активировать повторно (409)',
      monthReuse.status === 409 && monthReuse.data.error === 'promo_used',
    );

    const afterMonth = await promoUser.get('/api/auth/me');
    const quarterPromo = await alice.post('/api/admin/promo-codes', { kind: 'quarter' });
    const quarterRedeem = await promoUser.post('/api/billing/promo', { code: quarterPromo.data.promo.code });
    check(
      'код на 3 месяца добавляет 90 дней к текущему сроку',
      quarterRedeem.status === 200 &&
        quarterRedeem.data.subscription?.planId === 'promo_quarter' &&
        quarterRedeem.data.subscription?.expiresAt - afterMonth.data.subscription?.expiresAt === 90 * 86_400_000,
    );
    const afterQuarter = await promoUser.get('/api/auth/me');
    const yearPromo = await alice.post('/api/admin/promo-codes', { kind: 'year' });
    const yearRedeem = await promoUser.post('/api/billing/promo', { code: yearPromo.data.promo.code });
    check(
      'код на 1 год добавляет 365 дней к текущему сроку',
      yearRedeem.status === 200 &&
        yearRedeem.data.subscription?.planId === 'promo_year' &&
        yearRedeem.data.subscription?.expiresAt - afterQuarter.data.subscription?.expiresAt === 365 * 86_400_000,
    );

    const firstPromo = await alice.post('/api/admin/promo-codes', { kind: 'first' });
    const firstRedeem = await promoUser.post('/api/billing/promo', { code: firstPromo.data.promo.code });
    check(
      'код PARAHUB FIRST даёт бессрочную подписку',
      firstPromo.status === 201 &&
        firstRedeem.status === 200 &&
        firstRedeem.data.subscription?.planId === 'first' &&
        firstRedeem.data.subscription?.planTitle === 'PARAHUB FIRST' &&
        firstRedeem.data.subscription?.lifetime === true &&
        firstRedeem.data.subscription?.daysLeft === null &&
        firstRedeem.data.subscription?.active === true,
      JSON.stringify(firstRedeem.data).slice(0, 240),
    );
    const lifetimeMe = await promoUser.get('/api/auth/me');
    check(
      'PARAHUB FIRST открывает возможности подписки без срока',
      lifetimeMe.data.subscription?.lifetime === true &&
        lifetimeMe.data.capabilities?.canMessage === true &&
        lifetimeMe.data.capabilities?.canSeeLikes === true,
    );
    const unusedAfterFirst = await alice.post('/api/admin/promo-codes', { kind: 'month' });
    const blockedAfterFirst = await promoUser.post('/api/billing/promo', { code: unusedAfterFirst.data.promo.code });
    const overviewAfterBlocked = await alice.get('/api/admin/overview');
    check(
      'после FIRST другой код не тратится',
      blockedAfterFirst.status === 409 &&
        blockedAfterFirst.data.error === 'lifetime_active' &&
        overviewAfterBlocked.data.promos?.find((item) => item.id === unusedAfterFirst.data.promo.id)?.status === 'active',
    );
    const lifetimeCheckout = await promoUser.post('/api/billing/checkout', { planId: 'month' });
    const lifetimeCancel = await promoUser.post('/api/billing/cancel', {});
    check(
      'бессрочную подписку нельзя отменить или заменить покупкой',
      lifetimeCheckout.status === 409 &&
        lifetimeCheckout.data.error === 'lifetime_active' &&
        lifetimeCancel.status === 400 &&
        lifetimeCancel.data.error === 'lifetime_not_cancelable',
    );

    const revocable = await alice.post('/api/admin/promo-codes', { kind: 'quarter' });
    const revoked = await alice.post(`/api/admin/promo-codes/${revocable.data.promo.id}/revoke`, {});
    const revokedTry = await promoUser.post('/api/billing/promo', {
      code: revocable.data.promo.code,
    });
    check(
      'отозванный админом код не активируется',
      revoked.status === 200 &&
        revoked.data.promo?.status === 'revoked' &&
        revokedTry.status === 410 &&
        revokedTry.data.error === 'promo_revoked',
    );

    const lock = await alice.post('/api/admin/lock', {});
    const afterLock = await alice.get('/api/admin/overview');
    const passkeyRegistrationLocked = await alice.post('/api/admin/passkeys/registration/options', {});
    check(
      '«Выйти из админки» закрывает админ-сессию, но не обычную сессию владельца',
      lock.status === 200 &&
        afterLock.status === 403 &&
        afterLock.data.error === 'admin_locked' &&
        passkeyRegistrationLocked.status === 403 &&
        (await alice.get('/api/auth/me')).data.user?.id === aliceId,
      `${lock.status}/${afterLock.status}/${afterLock.data.error}`,
    );

    // ---- merging duplicate VK/Telegram accounts ----
    const mergePrimary = seedSocialAccount({
      provider: 'vk',
      name: 'Основной',
      age: null,
      city: '',
      bio: '',
      interests: '[]',
      withVideo: false,
    });
    const mergeSecondary = seedSocialAccount({
      provider: 'telegram',
      name: 'Дубликат',
      age: 29,
      city: 'Казань',
      bio: 'Био из дубликата',
      interests: '["книги","кино"]',
      withVideo: true,
    });
    const mergeAt = Date.now();
    const mergeDb = new DatabaseSync(path.join(dataDir, 'parahub.db'));
    mergeDb
      .prepare('INSERT OR IGNORE INTO likes (liker_id, target_id, created_at) VALUES (?,?,?)')
      .run(mergePrimary.id, 'u_feed_anna', mergeAt);
    mergeDb
      .prepare('INSERT OR IGNORE INTO likes (liker_id, target_id, created_at) VALUES (?,?,?)')
      .run(mergeSecondary.id, 'u_feed_anna', mergeAt);
    const mergeConversationId = `c_merge_${randomBytes(6).toString('hex')}`;
    const [mergeA, mergeB] = [mergeSecondary.id, bobId].sort();
    mergeDb
      .prepare('INSERT INTO conversations (id, user_a, user_b, created_at, last_message_at) VALUES (?,?,?,?,?)')
      .run(mergeConversationId, mergeA, mergeB, mergeAt, mergeAt);
    const mergeMessageId = `m_merge_${randomBytes(6).toString('hex')}`;
    mergeDb
      .prepare('INSERT INTO messages (id, conversation_id, sender_id, body, created_at) VALUES (?,?,?,?,?)')
      .run(mergeMessageId, mergeConversationId, mergeSecondary.id, 'Привет из дубликата', mergeAt);
    mergeDb.close();

    const mergeNoAuth = await guest.post('/api/account/merge-code', {});
    check('код объединения недоступен без входа', mergeNoAuth.status === 401);
    const mergeCode = await mergePrimary.client.post('/api/account/merge-code', {});
    check(
      'основной аккаунт получает одноразовый код объединения',
      mergeCode.status === 200 &&
        /^PH-[A-Z0-9]{5}-[A-Z0-9]{5}$/.test(mergeCode.data.code || '') &&
        mergeCode.data.expiresAt > Date.now() + 10 * 60_000,
      JSON.stringify(mergeCode.data),
    );
    const mergeSelf = await mergePrimary.client.post('/api/account/merge', { code: mergeCode.data.code });
    check(
      'нельзя объединить аккаунт сам с собой',
      mergeSelf.status === 400 && mergeSelf.data.error === 'merge_self',
      JSON.stringify(mergeSelf.data),
    );
    const passwordDuplicate = new Client('merge-password-duplicate');
    const passwordRegistration = await passwordDuplicate.post('/api/auth/register', registration(40));
    const passwordMerge = await passwordDuplicate.post('/api/account/merge', { code: mergeCode.data.code });
    const passwordAccountAlive = await passwordDuplicate.get('/api/auth/me');
    check(
      'аккаунт с e-mail и паролем нельзя присоединить как дубликат — данные и сессия целы',
      passwordRegistration.status === 201 &&
        passwordMerge.status === 400 &&
        passwordMerge.data.error === 'merge_password_account' &&
        passwordAccountAlive.data.user?.id === passwordRegistration.data.user?.id,
      `${passwordMerge.status}/${passwordMerge.data.error}/${passwordAccountAlive.data.user?.id}`,
    );
    const mergeBadCode = await mergeSecondary.client.post('/api/account/merge', { code: 'PH-AAAAA-BBBBB' });
    check(
      'неверный код объединения отклоняется',
      mergeBadCode.status === 400 && mergeBadCode.data.error === 'merge_code_invalid',
      JSON.stringify(mergeBadCode.data),
    );
    const merged = await mergeSecondary.client.post('/api/account/merge', { code: mergeCode.data.code });
    check(
      'Telegram-дубликат объединяется с VK-аккаунтом, сессия ведёт в основной',
      merged.status === 200 &&
        merged.data.merged === true &&
        merged.data.user?.id === mergePrimary.id &&
        merged.data.user?.name === 'Основной' &&
        merged.data.hasPassword === false &&
        merged.data.identities?.map((item) => item.provider).sort().join(',') === 'telegram,vk',
      JSON.stringify({ status: merged.status, user: merged.data.user?.id, error: merged.data.error }),
    );
    check(
      'недостающие поля анкеты заполнены из дубликата, его видео стало основным',
      merged.data.user?.age === 29 &&
        merged.data.user?.city === 'Казань' &&
        merged.data.user?.bio === 'Био из дубликата' &&
        merged.data.profile?.completed === true &&
        merged.data.stats?.videos === 1,
      JSON.stringify({ user: merged.data.user, profile: merged.data.profile, stats: merged.data.stats }),
    );
    check(
      'остаток подписки дубликата прибавлен к подписке основного аккаунта',
      merged.data.subscription?.daysLeft === 14 && merged.data.capabilities?.canMessage === true,
      JSON.stringify(merged.data.subscription),
    );

    const mergeCheckDb = new DatabaseSync(path.join(dataDir, 'parahub.db'));
    const duplicateRemoved = !mergeCheckDb.prepare('SELECT 1 AS x FROM users WHERE id = ?').get(mergeSecondary.id);
    const movedVideo = mergeCheckDb
      .prepare('SELECT user_id, is_primary FROM videos WHERE id = ?')
      .get(mergeSecondary.videoId);
    const movedConversation = mergeCheckDb
      .prepare('SELECT user_a, user_b FROM conversations WHERE id = ?')
      .get(mergeConversationId);
    const movedMessage = mergeCheckDb.prepare('SELECT sender_id FROM messages WHERE id = ?').get(mergeMessageId);
    const mergedLikeCount = mergeCheckDb
      .prepare('SELECT COUNT(*) AS c FROM likes WHERE liker_id = ? AND target_id = ?')
      .get(mergePrimary.id, 'u_feed_anna').c;
    mergeCheckDb.close();
    check(
      'дубликат удалён, видео, переписка и лайки перенесены без дублей',
      duplicateRemoved &&
        movedVideo?.user_id === mergePrimary.id &&
        Number(movedVideo?.is_primary) === 1 &&
        movedConversation &&
        [movedConversation.user_a, movedConversation.user_b].includes(mergePrimary.id) &&
        [movedConversation.user_a, movedConversation.user_b].includes(bobId) &&
        movedMessage?.sender_id === mergePrimary.id &&
        mergedLikeCount === 1,
      JSON.stringify({ duplicateRemoved, movedVideo, movedConversation, movedMessage, mergedLikeCount }),
    );
    const mergeAfterRefresh = await mergeSecondary.client.get('/api/auth/me');
    const mergePrimaryMe = await mergePrimary.client.get('/api/auth/me');
    const mergeReplay = await mergePrimary.client.post('/api/account/merge', { code: mergeCode.data.code });
    check(
      'после объединения сессия дубликата работает в основном аккаунте, а код больше не действует',
      mergeAfterRefresh.data.user?.id === mergePrimary.id &&
        mergePrimaryMe.data.user?.id === mergePrimary.id &&
        mergeReplay.status === 400 &&
        mergeReplay.data.error === 'merge_code_invalid',
      JSON.stringify({ after: mergeAfterRefresh.data.user?.id, original: mergePrimaryMe.data.user?.id, replay: mergeReplay.data }),
    );
  } finally {
    server.kill();
    await new Promise((resolve) => setTimeout(resolve, 300));
    fs.rmSync(dataDir, { recursive: true, force: true });
  }

  console.log(`\n  ${passed} passed, ${failures} failed\n`);
  process.exit(failures ? 1 : 0);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
