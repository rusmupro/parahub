#!/usr/bin/env node
/** Contract tests for the PHT loyalty-points economy. */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const PORT = Number(process.env.PARAHUB_PHT_TEST_PORT || 4398);
const BASE = `http://127.0.0.1:${PORT}`;
const dataDir = path.join(root, 'data', '.test-pht');
const dbPath = path.join(dataDir, 'parahub.db');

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
  async request(method, url, body) {
    const headers = {};
    if (this.cookies.size) headers.cookie = [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; ');
    if (body !== undefined) headers['content-type'] = 'application/json';
    const response = await fetch(BASE + url, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    for (const setCookie of response.headers.getSetCookie?.() || []) {
      const pair = setCookie.split(';')[0];
      const i = pair.indexOf('=');
      if (i > 0) this.cookies.set(pair.slice(0, i), pair.slice(i + 1));
    }
    const text = await response.text();
    let data = text;
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      /* keep text */
    }
    return { status: response.status, data };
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

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function registration(index) {
  return {
    email: `pht${index}@parahub.test`,
    password: 'verysecret123',
    name: `PHT Тест ${index}`,
    age: 25 + index,
    city: 'Москва',
    gender: index % 2 ? 'male' : 'female',
    bio: 'Тестовая анкета для PHT',
    legal: { offer: true, pd: true, distribution: true },
  };
}

function dbRead() {
  return new DatabaseSync(dbPath);
}

function seedTarget() {
  const db = dbRead();
  const at = Date.now();
  db.prepare(
    `INSERT INTO users (id,email,password_hash,name,age,city,gender,bio,job,interests,looking_for,is_demo,discoverable,moderation_status,created_at,last_seen_at)
     VALUES ('u_pht_target','pht-target@parahub.test','x','Цель PHT',29,'Москва','male','Тестовая цель','Работа','[]','Общение',0,1,'approved',?,?)`,
  ).run(at, at);
  for (let i = 1; i <= 5; i += 1) {
    db.prepare(
      `INSERT INTO videos (id,user_id,file,poster,caption,duration_ms,is_primary,moderation_status,created_at)
       VALUES (?,?,?,?,?,?, ?, 'approved', ?)`,
    ).run(`v_pht_target_${i}`, 'u_pht_target', `pht-target-${i}.mp4`, null, '', 8000, i === 1 ? 1 : 0, at);
  }
  db.close();
}

async function waitForServer() {
  const started = Date.now();
  while (Date.now() - started < 15000) {
    try {
      const response = await fetch(`${BASE}/api/health`);
      if (response.ok) return true;
    } catch {
      /* not ready */
    }
    await sleep(120);
  }
  return false;
}

async function main() {
  fs.rmSync(dataDir, { recursive: true, force: true });
  fs.mkdirSync(dataDir, { recursive: true });
  const server = spawn(process.execPath, [path.join(root, 'server', 'index.js')], {
    env: { ...process.env, PORT: String(PORT), PARAHUB_DATA_DIR: dataDir, PARAHUB_LOG: '0', PARAHUB_DIRECT_SALES: '1' },
    stdio: ['ignore', 'inherit', 'inherit'],
  });
  const stop = () => server.kill();
  process.on('exit', stop);
  try {
    if (!(await waitForServer())) throw new Error('PHT test server did not start');
    seedTarget();
    const alice = new Client('alice');
    const bob = new Client('bob');
    const guest = new Client('guest');

    const guestState = await guest.get('/api/pht/state');
    check('PHT: гость не получает баланс (401)', guestState.status === 401);

    const a = await alice.post('/api/auth/register', registration(1));
    const b = await bob.post('/api/auth/register', registration(2));
    check('PHT: тестовые аккаунты зарегистрированы', a.status === 201 && b.status === 201);
    const aliceId = a.data.user.id;
    const bobId = b.data.user.id;
    // Approve them so they can participate in feed/gifts like normal users.
    {
      const db = dbRead();
      db.prepare("UPDATE users SET moderation_status='approved' WHERE id IN (?,?)").run(aliceId, bobId);
      const at = Date.now();
      db.prepare(
        "INSERT INTO videos (id,user_id,file,poster,caption,duration_ms,is_primary,moderation_status,created_at) VALUES ('v_pht_alice',?, 'pht-alice.mp4', NULL, '', 8000, 1, 'approved', ?)",
      ).run(aliceId, at);
      db.close();
    }

    const initial = await alice.get('/api/pht/state');
    check('PHT: новый аккаунт начинается с нуля и получает задания', initial.status === 200 && initial.data.balance === 0 && initial.data.quests.length === 4, JSON.stringify(initial.data).slice(0, 200));
    check('PHT: в магазине есть бусты, косметика и «Второй шанс»', initial.data.shop.boosts.length === 3 && initial.data.shop.cosmetics.length === 7 && initial.data.shop.secondChance.price === 20);

    const day = initial.data.day.key;
    const first = await alice.post('/api/pht/claim', { quest: 'daily' });
    check('PHT: «Зарядить пульс дня» даёт +5 и streak 1', first.status === 200 && first.data.amount === 5 && first.data.streak === 1 && first.data.balance === 5, JSON.stringify(first.data));
    const repeated = await alice.post('/api/pht/claim', { quest: 'daily' });
    check('PHT: повторно пульс дня не начисляется', repeated.status === 400 && repeated.data.error === 'pht_already_claimed');

    // Simulate the next days without waiting: shift the daily ledger reference and
    // make yesterday the last claimed day. The real claim endpoint does the rest.
    const yesterday = new Date(new Date(`${day}T00:00:00+03:00`).getTime() - 86400000 + 3 * 3600000).toISOString().slice(0, 10);
    let lastDaily = first.data;
    for (let dayNumber = 2; dayNumber <= 14; dayNumber += 1) {
      const db = dbRead();
      db.prepare("UPDATE pht_ledger SET ref_key = ref_key || ':sim:' || id WHERE user_id = ? AND ref_key = ?").run(aliceId, `daily_login:${day}`);
      if (dayNumber === 8) {
        db.prepare("UPDATE pht_ledger SET ref_key = ref_key || ':sim:' || id WHERE user_id = ? AND ref_key = ?").run(aliceId, `streak_chest:${day}`);
      }
      db.prepare('UPDATE pht_streaks SET last_claim_day = ? WHERE user_id = ?').run(yesterday, aliceId);
      db.close();
      const claimed = await alice.post('/api/pht/claim', { quest: 'daily' });
      if (claimed.status !== 200) {
        check(`PHT: симуляция дня ${dayNumber}`, false, JSON.stringify(claimed.data));
        break;
      }
      lastDaily = claimed.data;
    }
    check('PHT: серия 14 дней начислена, сундуки +40 на 7 и 14 день', lastDaily.streak === 14 && lastDaily.bonus === 40 && lastDaily.balance === 150, JSON.stringify(lastDaily));
    const afterStreak = await alice.get('/api/pht/state');
    check('PHT: за серию 7 дней открыта рамка «Пульс»', afterStreak.data.shop.cosmetics.find((item) => item.id === 'frame_pulse')?.owned === true);

    for (let i = 1; i <= 5; i += 1) await alice.post(`/api/videos/v_pht_target_${i}/view`, { watchedMs: 2200 });
    const watch = await alice.post('/api/pht/claim', { quest: 'watch' });
    check('PHT: пять разных просмотров дают +15', watch.status === 200 && watch.data.amount === 15, JSON.stringify(watch.data));
    const watchAgain = await alice.post('/api/pht/claim', { quest: 'watch' });
    check('PHT: награда за просмотр не дублируется', watchAgain.status === 400 && watchAgain.data.error === 'pht_already_claimed');

    const answer = await alice.post('/api/pht/answer', { text: 'Мой ритуал — чашка чая у окна.' });
    const question = await alice.post('/api/pht/claim', { quest: 'question' });
    check('PHT: ответ на вопрос дня сохраняется и даёт +10', answer.status === 200 && question.status === 200 && question.data.amount === 10, JSON.stringify({ answer: answer.data, question: question.data }));

    const video = await alice.post('/api/pht/claim', { quest: 'video' });
    check('PHT: новая одобренная видео-анкета даёт +30', video.status === 200 && video.data.amount === 30, JSON.stringify(video.data));
    check('PHT: после заданий и сезонного бонуса баланс 225', video.data.balance === 225, String(video.data.balance));

    const started = await alice.post('/api/pht/rhythm/start', {});
    check('PHT: «Ритм» выдаёт 8 ударов', started.status === 200 && started.data.beats.length === 8 && started.data.durationMs > 5000);
    const early = await alice.post('/api/pht/rhythm/finish', { sessionId: started.data.sessionId, taps: [] });
    check('PHT: раньше времени раунд не засчитывается', early.status === 400);
    await sleep(Math.max(0, started.data.startedAt + started.data.durationMs + 80 - Date.now()));
    const finished = await alice.post('/api/pht/rhythm/finish', { sessionId: started.data.sessionId, taps: started.data.beats });
    check('PHT: «Ритм» засчитывает попадания и начисляет до 15', finished.status === 200 && finished.data.hits === 8 && finished.data.reward === 15 && finished.data.balance === 240, JSON.stringify(finished.data));
    const replay = await alice.post('/api/pht/rhythm/finish', { sessionId: started.data.sessionId, taps: started.data.beats });
    check('PHT: повторное завершение игры не начисляет второй раз', replay.status === 200 && replay.data.alreadyPlayed === true && replay.data.balance === 240, JSON.stringify(replay.data));

    const badgeBuy = await alice.post('/api/pht/shop/cosmetic', { itemId: 'badge_spark' });
    check('PHT: покупка бейджа списывает 100 и надевает его', badgeBuy.status === 200 && badgeBuy.data.balance === 140 && badgeBuy.data.item.id === 'badge_spark', JSON.stringify(badgeBuy.data));
    const badgeAgain = await alice.post('/api/pht/shop/cosmetic', { itemId: 'badge_spark' });
    check('PHT: повторная покупка косметики не списывает PHT', badgeAgain.status === 400 && badgeAgain.data.error === 'bad_request');

    const boost = await alice.post('/api/pht/shop/boost', { plan: '30m' });
    check('PHT: буст 30 минут стоит 25 PHT', boost.status === 200 && boost.data.balance === 115 && boost.data.expiresAt > Date.now() + 20 * 60000, JSON.stringify(boost.data));
    const feed = await bob.get('/api/feed?sort=new');
    check('PHT: купленный буст поднимает анкету на первое место в ленте', feed.status === 200 && feed.data.items[0]?.user?.id === aliceId && feed.data.items[0]?.user?.boostActive === true, JSON.stringify(feed.data.items.slice(0, 2).map((item) => ({ id: item.user.id, boost: item.user.boostActive }))));
    const profile = await bob.get(`/api/profiles/${aliceId}`);
    check('PHT: купленный бейдж виден другим пользователям', profile.data.user?.cosmetics?.badge === 'badge_spark' && profile.data.user?.boostActive === true);

    await alice.post('/api/skips/u_pht_target');
    const beforeSecond = await alice.get('/api/pht/state');
    check('PHT: пропущенная анкета доступна для «Второго шанса»', beforeSecond.data.shop.secondChance.available === true && beforeSecond.data.shop.secondChance.target.id === 'u_pht_target');
    const second = await alice.post('/api/pht/shop/second-chance', {});
    check('PHT: «Второй шанс» стоит 20 PHT и возвращает анкету', second.status === 200 && second.data.balance === 95 && second.data.target.id === 'u_pht_target', JSON.stringify(second.data));
    const afterSecond = await alice.get('/api/pht/state');
    check('PHT: после возврата пропуск исчез', afterSecond.data.shop.secondChance.available === false);

    const gift = await alice.post('/api/pht/gifts/send', { recipientId: bobId, giftId: 'heart' });
    check('PHT: подарок «Сердце» стоит 30 PHT и остаётся получателю', gift.status === 200 && gift.data.balance === 65 && gift.data.gift.id === 'heart', JSON.stringify(gift.data));
    const bobState = await bob.get('/api/pht/state');
    check('PHT: получатель видит подарок', bobState.data.gifts.received.length === 1 && bobState.data.gifts.received[0].gift.id === 'heart' && bobState.data.gifts.received[0].giverName === `${registration(1).name}`, JSON.stringify(bobState.data.gifts.received));
    const giftSelf = await alice.post('/api/pht/gifts/send', { recipientId: aliceId, giftId: 'heart' });
    check('PHT: подарить подарок себе нельзя', giftSelf.status === 400);
    const notEnough = await alice.post('/api/pht/shop/cosmetic', { itemId: 'frame_sunset' });
    check('PHT: при нехватке PHT покупка отклоняется и баланс не меняется', notEnough.status === 400 && notEnough.data.error === 'pht_insufficient');
    const finalState = await alice.get('/api/pht/state');
    check('PHT: баланс и журнал согласованы после всех операций', finalState.data.balance === 65 && finalState.data.ledger[0].amount === -30 && finalState.data.ledger.reduce((sum, row) => sum + row.amount, 0) === 65, `balance=${finalState.data.balance}, sum=${finalState.data.ledger.reduce((sum, row) => sum + row.amount, 0)}`);

    // ---- Telegram share card and reminder opt-in ----
    const cardResponse = await fetch(`${BASE}/api/pht/share-card.png?type=rhythm&hits=8&total=8&reward=15`);
    const cardBytes = Buffer.from(await cardResponse.arrayBuffer());
    check('PHT: серверная карточка результата — настоящий PNG', cardResponse.status === 200 && cardResponse.headers.get('content-type') === 'image/png' && cardBytes.length > 10000 && cardBytes.subarray(1, 4).toString() === 'PNG');
    for (const query of ['type=issue&streak=7&name=Alice', 'type=duo&days=4&name=Bob', 'type=trophy&issue=01&title=First&description=Cover', 'type=match&percent=80&matches=4&total=5&name=Alice']) {
      const r = await fetch(`${BASE}/api/pht/share-card.png?${query}`);
      check(`PHT: карточка делится — ${query.split('&')[0]}`, r.status === 200 && r.headers.get('content-type') === 'image/png');
    }
    const questions = await alice.get('/api/pht/match/new');
    check('PHT: тест «Совпадём?» содержит пять вопросов', questions.status === 200 && questions.data.questions.length === 5);
    const createdMatch = await alice.post('/api/pht/match/new/answer', { answers: [0, 1, 2, 3, 0] });
    check('PHT: создатель получает ссылку на тест', createdMatch.status === 200 && createdMatch.data.code && createdMatch.data.isCreator && createdMatch.data.link.includes('/match/'), JSON.stringify(createdMatch.data).slice(0, 200));
    const openedMatch = await bob.get(`/api/pht/match/${createdMatch.data.code}`);
    check('PHT: друг открывает приглашение и видит имя создателя', openedMatch.status === 200 && openedMatch.data.creator.name === registration(1).name);
    const answeredMatch = await bob.post(`/api/pht/match/${createdMatch.data.code}/answer`, { answers: [0, 1, 2, 3, 1] });
    check('PHT: ответы друга дают процент совпадения', answeredMatch.status === 200 && answeredMatch.data.result.percent === 80 && answeredMatch.data.result.matches === 4, JSON.stringify(answeredMatch.data.result));
    const creatorMatch = await alice.get('/api/pht/match/new').catch(() => null);
    const afterMatch = await alice.get('/api/pht/state');
    const room = await alice.get(`/api/pht/match/${createdMatch.data.code}`);
    check('PHT: создатель видит результат друга и получает обложку «Совпадём»', room.status === 200 && room.data.responses.length === 1 && room.data.responses[0].percent === 80 && afterMatch.data.trophies.items.find((x) => x.id === 'match_spark')?.unlocked === true, JSON.stringify({ room: room.data.responses, match: creatorMatch?.status }));
    check('PHT: недельный челлендж «10 секунд» отдаётся в состоянии', Boolean(afterMatch.data.challenge?.prompt) && typeof afterMatch.data.challenge.submitted === 'boolean', JSON.stringify(afterMatch.data.challenge));
    const tgDenied = await alice.post('/api/pht/telegram', { enabled: true, hour: 9 });
    check('PHT: напоминания нельзя включить без привязки Telegram', tgDenied.status === 400 && tgDenied.data.error === 'telegram_not_linked');
    {
      const db = dbRead();
      db.prepare(`INSERT INTO identities (id,user_id,provider,provider_user_id,created_at) VALUES ('test-tg-ident',?,'telegram','777001',?)`).run(aliceId, Date.now());
      db.close();
    }
    const tgOn = await alice.post('/api/pht/telegram', { enabled: true, hour: 9 });
    check('PHT: привязанный Telegram включает opt-in и сохраняет час', tgOn.status === 200 && tgOn.data.linked === true && tgOn.data.enabled === true && tgOn.data.hour === 9, JSON.stringify(tgOn.data));
    const tgBad = await alice.post('/api/pht/telegram', { enabled: true, hour: 25 });
    check('PHT: некорректный час напоминания отклоняется', tgBad.status === 400 && tgBad.data.error === 'telegram_invalid_hour');
    const tgOff = await alice.post('/api/pht/telegram', { enabled: false, hour: 9 });
    check('PHT: напоминания отключаются', tgOff.status === 200 && tgOff.data.enabled === false);

    // ---- collection covers ----
    check('PHT: коллекция содержит открытые обложки и закрытые слоты', finalState.data.trophies.items.some((x) => x.id === 'first_beat' && x.unlocked) && finalState.data.trophies.items.some((x) => !x.unlocked));
    const feature = await alice.post('/api/pht/trophies/feature', { itemId: 'first_beat' });
    const withCover = await bob.get(`/api/profiles/${aliceId}`);
    check('PHT: коллекционную обложку можно поставить на анкету', feature.status === 200 && withCover.data.user?.cosmetics?.cover === 'first_beat', JSON.stringify(withCover.data.user?.cosmetics));
    const featureLocked = await alice.post('/api/pht/trophies/feature', { itemId: 'duo_pulse' });
    check('PHT: закрытую обложку нельзя поставить', featureLocked.status === 400);

    // ---- duo pulse ----
    const invite = await alice.post('/api/pht/duo/invite', {});
    check('PHT: приглашение в «Парный пульс» создаётся с кодом и ссылкой', invite.status === 200 && invite.data.status === 'pending' && invite.data.inviteCode && invite.data.link.includes('duo='), JSON.stringify(invite.data));
    const accept = await bob.post('/api/pht/duo/accept', { code: invite.data.inviteCode });
    check('PHT: партнёр принимает приглашение, пара активна', accept.status === 200 && accept.data.duo.status === 'active' && accept.data.duo.partner.name === registration(1).name, JSON.stringify(accept.data.duo));
    await bob.post('/api/pht/claim', { quest: 'daily' });
    await bob.post('/api/pht/answer', { text: 'Второй участник пары тоже пишет ответ.' });
    await bob.post('/api/pht/claim', { quest: 'question' });
    const afterDuoToday = await alice.get('/api/pht/state');
    check('PHT: день пары засчитан, когда оба набрали 15 PHT', afterDuoToday.data.duo.successfulDays >= 1 && afterDuoToday.data.duo.today.both === true, JSON.stringify(afterDuoToday.data.duo.today));
    {
      const db = dbRead();
      const at = Date.now();
      const dayStart = Math.floor((at + 3 * 3600000) / 86400000) * 86400000 - 3 * 3600000;
      for (let i = 1; i <= 6; i += 1) {
        for (const [uidValue, suffix] of [[aliceId, 'a'], [bobId, 'b']]) {
          db.prepare('INSERT OR IGNORE INTO pht_ledger (user_id, amount, reason, ref_key, note, created_at) VALUES (?,20,?,?,?,?)').run(uidValue, 'duo_test_seed', `duo_seed_${suffix}_${i}`, 'Тестовый день пары', dayStart - i * 86400000 + 12 * 3600000);
        }
      }
      db.prepare('UPDATE pht_duos SET started_at = ?, expires_at = ? WHERE id = ?').run(dayStart - 7 * 86400000, at + 3 * 86400000, invite.data.id);
      db.close();
    }
    const afterDuoWeek = await alice.get('/api/pht/state');
    check('PHT: семь совместных дней завершают «Парный пульс»', afterDuoWeek.data.duo.status === 'completed' && afterDuoWeek.data.duo.successfulDays >= 7, JSON.stringify({ status: afterDuoWeek.data.duo.status, days: afterDuoWeek.data.duo.successfulDays }));
    check('PHT: за пару выданы рамка и обложка', afterDuoWeek.data.shop.cosmetics.find((x) => x.id === 'frame_duo').owned === true && afterDuoWeek.data.trophies.items.find((x) => x.id === 'duo_pulse')?.unlocked === true);

    // ---- vitrine fields, feed mode and trust & safety ----
    const businessPatch = await alice.patch('/api/me', {
      purpose: 'business', businessTitle: 'Дизайн интерьеров', businessCategory: 'design',
      businessAbout: 'Создаю уютные пространства под задачу и настроение.', businessLink: 'https://example.com/studio',
    });
    check('Витрина: цель анкеты и блок о деле сохраняются', businessPatch.status === 200 && businessPatch.data.user.purpose === 'business' && businessPatch.data.user.businessTitle === 'Дизайн интерьеров' && businessPatch.data.user.businessCategory === 'design', JSON.stringify(businessPatch.data.user).slice(0, 220));
    const badLink = await alice.patch('/api/me', { businessLink: 'javascript:alert(1)' });
    check('Витрина: опасная ссылка отклоняется', badLink.status === 400);
    const businessFeed = await bob.get('/api/feed?mode=business&category=design');
    const datingFeed = await bob.get('/api/feed?mode=dating');
    check('Витрина: режим business показывает дело, режим dating — нет', businessFeed.status === 200 && businessFeed.data.items.some((x) => x.user.id === aliceId) && !datingFeed.data.items.some((x) => x.user.id === aliceId), JSON.stringify({ business: businessFeed.data.items.map(x=>x.user.id), dating: datingFeed.data.items.map(x=>x.user.id) }));

    const report = await bob.post(`/api/users/${aliceId}/report`, { reason: 'spam', comment: 'Тестовая жалоба' });
    check('Безопасность: жалоба на анкету принимается', report.status === 200 && report.data.reported === true);
    const adminDeniedReport = await bob.get('/api/admin/reports');
    check('Безопасность: очередь жалоб закрыта от обычных пользователей', adminDeniedReport.status === 403 || adminDeniedReport.status === 401);
    const block = await bob.post(`/api/users/${aliceId}/block`, {});
    check('Безопасность: пользователь блокируется', block.status === 200 && block.data.blocked === true);
    const blockedFeed = await bob.get('/api/feed?mode=business&category=design');
    const blockedProfile = await bob.get(`/api/profiles/${aliceId}`);
    check('Безопасность: заблокированная анкета исчезает из ленты и закрывается', !blockedFeed.data.items.some((x) => x.user.id === aliceId) && blockedProfile.status === 404);
    const unblock = await bob.post(`/api/users/${aliceId}/block`, {});
    check('Безопасность: блокировку можно снять', unblock.status === 200 && unblock.data.blocked === false);

    const adminDenied = await alice.get('/api/admin/pht');
    check('PHT: обычный пользователь не видит админскую экономику', adminDenied.status === 403 || adminDenied.status === 401);
  } finally {
    server.kill();
    await sleep(250);
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
  console.log(`\n  ${passed} passed, ${failures} failed\n`);
  process.exit(failures ? 1 : 0);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
