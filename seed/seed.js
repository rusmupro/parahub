#!/usr/bin/env node
/**
 * PARAHUB demo data.
 *
 * Creates 38 participant profiles with licensed-stock videos/posters, two demo
 * accounts (free + premium), likes, views and a couple of live conversations.
 *
 *   node seed/seed.js            # reset demo data and reseed
 *   node seed/seed.js --keep-chat
 */

import fs from 'node:fs';
import path from 'node:path';
import { db, uid, now, withTx } from '../server/db.js';
import { hashPassword } from '../server/auth.js';
import { config } from '../config.js';
import { EXTRA_PROFILES } from './extra-demo-profiles.js';

const DEMO_PASSWORD = 'parahub123';
const HOUR = 3_600_000;
const DAY = 86_400_000;

const PROFILES = [
  {
    slug: 'alisa', name: 'Алиса', age: 24, city: 'Москва', gender: 'female', job: 'Дизайнер интерьеров',
    bio: 'Обожаю старые квартиры, кофе с собой и длинные прогулки без маршрута.',
    interests: ['интерьеры', 'винил', 'горы'], lookingFor: 'Серьёзные отношения',
  },
  {
    slug: 'mark', name: 'Марк', age: 27, city: 'Москва', gender: 'male', job: 'Продакт-менеджер',
    bio: 'Сноуборд зимой, велосипед летом. Ищу человека, с которым не страшно молчать.',
    interests: ['сноуборд', 'кофе', 'подкасты'], lookingFor: 'Отношения',
  },
  {
    slug: 'sonya', name: 'Соня', age: 23, city: 'Санкт-Петербург', gender: 'female', job: 'Фотограф',
    bio: 'Снимаю на плёнку. Покажу город таким, каким его никто не видит.',
    interests: ['плёнка', 'архитектура', 'кино'], lookingFor: 'Общение',
  },
  {
    slug: 'timur', name: 'Тимур', age: 29, city: 'Казань', gender: 'male', job: 'Инженер',
    bio: 'Собираю мебель без инструкции. Готовлю плов по рецепту бабушки.',
    interests: ['походы', 'плов', 'теннис'], lookingFor: 'Серьёзные отношения',
  },
  {
    slug: 'nika', name: 'Ника', age: 26, city: 'Москва', gender: 'female', job: 'Маркетолог',
    bio: 'Танцую на кухне, пою в душе. Плейлист — отдельный вид искусства.',
    interests: ['танцы', 'музыка', 'вино'], lookingFor: 'Общение',
  },
  {
    slug: 'lev', name: 'Лев', age: 31, city: 'Санкт-Петербург', gender: 'male', job: 'Архитектор',
    bio: 'Проектирую дома, в которых хочется остаться. Люблю джаз и тишину.',
    interests: ['джаз', 'архитектура', 'книги'], lookingFor: 'Отношения',
  },
  {
    slug: 'dasha', name: 'Даша', age: 22, city: 'Сочи', gender: 'female', job: 'Тренер по сёрфу',
    bio: 'Встаю в шесть утра ради волн. Научу, если не боишься воды.',
    interests: ['сёрф', 'йога', 'море'], lookingFor: 'Общение',
  },
  {
    slug: 'artem', name: 'Артём', age: 28, city: 'Новосибирск', gender: 'male', job: 'Разработчик',
    bio: 'Пишу код, чиню всё в доме. Ищу того, кто объяснит, зачем люди смотрят сериалы.',
    interests: ['код', 'гитара', 'лыжи'], lookingFor: 'Отношения',
  },
  {
    slug: 'mila', name: 'Мила', age: 25, city: 'Москва', gender: 'female', job: 'Продюсер',
    bio: 'Снимаю короткометражки. Влюбляюсь в голос и в чувство юмора.',
    interests: ['кино', 'театр', 'фотография'], lookingFor: 'Серьёзные отношения',
  },
  {
    slug: 'ivan', name: 'Иван', age: 33, city: 'Владивосток', gender: 'male', job: 'Шеф-повар',
    bio: 'Работаю с морем и огнём. Накормлю даже того, кто «не голоден».',
    interests: ['кулинария', 'рыбалка', 'море'], lookingFor: 'Отношения',
  },
  {
    slug: 'ksenia', name: 'Ксения', age: 30, city: 'Москва', gender: 'female', job: 'Врач',
    bio: 'Дежурю по ночам, спасаю людей, а выходные провожу в горах.',
    interests: ['горы', 'медицина', 'бег'], lookingFor: 'Серьёзные отношения',
  },
  {
    slug: 'dima', name: 'Дима', age: 26, city: 'Казань', gender: 'male', job: 'Музыкант',
    bio: 'Пишу песни. Играю в барах, мечтаю о большой сцене.',
    interests: ['музыка', 'гитара', 'поэзия'], lookingFor: 'Общение',
  },
  {
    slug: 'lera', name: 'Лера', age: 24, city: 'Санкт-Петербург', gender: 'female', job: 'Иллюстратор',
    bio: 'Рисую людей, которых ещё не встретила. Может, тебя.',
    interests: ['иллюстрация', 'книги', 'кофе'], lookingFor: 'Отношения',
  },
  {
    slug: 'ruslan', name: 'Руслан', age: 32, city: 'Сочи', gender: 'male', job: 'Яхтенный инструктор',
    bio: 'Живу у моря, хожу под парусом. Научу вязать узлы и не бояться ветра.',
    interests: ['яхты', 'дайвинг', 'море'], lookingFor: 'Общение',
  },
];

const DEMO_ACCOUNTS = [
  {
    id: 'u_demo', slug: 'demo', email: 'demo@parahub.app', name: 'Алекс', age: 25, city: 'Москва',
    gender: 'male', job: 'Демо-аккаунт · без подписки',
    bio: 'Первый день на PARAHUB. Смотрю ленту, ставлю лайки и проверяю пейволл.',
    interests: ['тест', 'лента', 'лайки'], lookingFor: 'Общение', premium: false,
  },
  {
    id: 'u_plus', slug: 'plus', email: 'plus@parahub.app', name: 'Даниэль', age: 28,
    city: 'Санкт-Петербург', gender: 'male', job: 'Демо-аккаунт · PARAHUB+',
    bio: 'Аккаунт с активной подпиской: сообщения открыты.',
    interests: ['подписка', 'чат', 'демо'], lookingFor: 'Общение', premium: true,
  },
];

function mulberry32(seed) {
  let a = seed >>> 0;
  return function random() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const random = mulberry32(2026);
const pick = (list) => list[Math.floor(random() * list.length)];

function videoFiles(slug) {
  return {
    file: `${slug}.mp4`,
    poster: `${slug}.jpg`,
    videoPath: path.join(config.mediaDir, 'videos', `${slug}.mp4`),
    posterPath: path.join(config.mediaDir, 'posters', `${slug}.jpg`),
  };
}

function insertUser({ id, email, name, age, city, gender, bio, job, interests, lookingFor, isDemo = true, discoverable = 1, refCode = null, createdAt = now() }) {
  const inviteCode = refCode || `PH${id.replace(/[^a-z0-9]/gi, '').slice(-6).toUpperCase()}`;
  db.prepare(
    `INSERT INTO users (id, email, password_hash, name, age, city, gender, bio, job, interests, looking_for, is_demo, discoverable, ref_code, created_at, last_seen_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
  ).run(
    id,
    email,
    hashPassword(DEMO_PASSWORD),
    name,
    age,
    city,
    gender,
    bio,
    job,
    JSON.stringify(interests),
    lookingFor,
    isDemo ? 1 : 0,
    discoverable,
    inviteCode,
    createdAt,
    now(),
  );
}

function insertVideo(userId, slug, caption, createdAt) {
  const files = videoFiles(slug);
  db.prepare(
    'INSERT INTO videos (id, user_id, file, poster, caption, duration_ms, is_primary, created_at) VALUES (?,?,?,?,?,?,1,?)',
  ).run(`v_${slug}`, userId, files.file, files.poster, caption, 6000, createdAt);
  return files;
}

function seedConversation(userA, userB, messages) {
  const [a, b] = [userA, userB].sort();
  const id = `c_${a}_${b}`;
  const first = messages[0];
  db.prepare('INSERT INTO conversations (id, user_a, user_b, created_at, last_message_at) VALUES (?,?,?,?,?)').run(
    id,
    a,
    b,
    first.at,
    messages[messages.length - 1].at,
  );
  for (const [index, message] of messages.entries()) {
    db.prepare(
      'INSERT INTO messages (id, conversation_id, sender_id, body, created_at, read_at) VALUES (?,?,?,?,?,?)',
    ).run(`m_${id}_${index}`, id, message.from, message.body, message.at, message.read ? message.at + 60_000 : null);
  }
  return id;
}

function main() {
  const startedAt = now();
  const missing = [];

  for (const profile of [...PROFILES, ...EXTRA_PROFILES, ...DEMO_ACCOUNTS]) {
    const { videoPath, posterPath } = videoFiles(profile.slug);
    if (!fs.existsSync(videoPath) || !fs.existsSync(posterPath)) missing.push(profile.slug);
  }
  if (missing.length) {
    console.warn(
      `\n  ! Видео не найдены для: ${missing.join(', ')}\n` +
        `    Запустите: python seed/generate_media.py\n    (нужен ffmpeg; см. README)\n`,
    );
  }

  withTx(() => {
    db.prepare('DELETE FROM users WHERE is_demo = 1').run();

    const people = [];
    const allProfiles = [...PROFILES, ...EXTRA_PROFILES];
    for (const [index, profile] of allProfiles.entries()) {
      const id = `u_${profile.slug}`;
      const createdAt = index < PROFILES.length
        ? startedAt - (3 + index * 4 + Math.floor(random() * 5)) * DAY
        : startedAt - (0.05 + (index - PROFILES.length) * 0.06 + random() * 0.03) * DAY;
      const email = index < PROFILES.length ? `${profile.slug}@parahub.app` : `${profile.slug}@demo.parahub.app`;
      insertUser({ id, email, ...profile, refCode: profile.slug.toUpperCase(), createdAt });
      insertVideo(id, profile.slug, profile.bio, createdAt + HOUR);
      people.push({ ...profile, id });
    }

    for (const account of DEMO_ACCOUNTS) {
      const createdAt = startedAt - 2 * DAY;
      // demo accounts are test identities, not cards in the public feed
      insertUser({ ...account, refCode: `${account.slug.toUpperCase()}2026`, createdAt, discoverable: 0 });
      insertVideo(account.id, account.slug, account.bio, createdAt + HOUR);
    }

    // ---- social proof: likes ----
    const everyone = [...people.map((p) => p.id), 'u_demo', 'u_plus'];
    const likeCounts = new Map(everyone.map((id) => [id, 0]));

    for (const liker of everyone) {
      for (const target of everyone) {
        if (liker === target) continue;
        if (random() < 0.16) {
          const at = startedAt - Math.floor(random() * 21 * DAY);
          db.prepare('INSERT OR IGNORE INTO likes (liker_id, target_id, created_at) VALUES (?,?,?)').run(liker, target, at);
          likeCounts.set(target, likeCounts.get(target) + 1);
        }
      }
    }

    // the free demo account is liked by three people — fuel for the "who liked me" paywall
    for (const slug of ['alisa', 'sonya', 'mila']) {
      const at = startedAt - Math.floor(random() * 3 * DAY);
      db.prepare('INSERT OR IGNORE INTO likes (liker_id, target_id, created_at) VALUES (?,?,?)').run(
        `u_${slug}`,
        'u_demo',
        at,
      );
      likeCounts.set('u_demo', likeCounts.get('u_demo') + 1);
    }
    for (const slug of ['nika', 'lera', 'dasha', 'mila', 'ksenia']) {
      const at = startedAt - Math.floor(random() * 5 * DAY);
      db.prepare('INSERT OR IGNORE INTO likes (liker_id, target_id, created_at) VALUES (?,?,?)').run(
        `u_${slug}`,
        'u_plus',
        at,
      );
      likeCounts.set('u_plus', likeCounts.get('u_plus') + 1);
    }

    // ---- views: enough to make counters feel alive ----
    const insertView = db.prepare(
      'INSERT INTO views (id, viewer_id, video_id, watched_ms, created_at) VALUES (?,?,?,?,?)',
    );
    for (const person of [...people, ...DEMO_ACCOUNTS.map((a) => ({ ...a, id: a.id }))]) {
      const videoId = `v_${person.slug}`;
      const base = 90 + Math.floor(random() * 260);
      const boost = likeCounts.get(person.id) ? likeCounts.get(person.id) * 12 : 0;
      for (let i = 0; i < base + boost; i += 1) {
        insertView.run(
          uid(),
          random() < 0.6 ? pick(everyone) : null,
          videoId,
          1200 + Math.floor(random() * 4800),
          startedAt - Math.floor(random() * 30 * DAY),
        );
      }
    }

    // ---- conversations ----
    // Free account: someone already wrote — replying is behind the paywall.
    seedConversation('u_demo', 'u_alisa', [
      { from: 'u_alisa', at: startedAt - 3 * HOUR, body: 'Привет! Твой профиль попал в мой топ недели 😄', read: true },
      { from: 'u_alisa', at: startedAt - 50 * 60_000, body: 'Как проходит день? У меня сплошные эскизы', read: false },
      { from: 'u_alisa', at: startedAt - 44 * 60_000, body: 'Кстати, что слушаешь в машине?', read: false },
    ]);

    // Premium account: full dialogue.
    seedConversation('u_plus', 'u_nika', [
      { from: 'u_nika', at: startedAt - 26 * HOUR, body: 'Ты правда был в Казани? Обожаю там набережную', read: true },
      { from: 'u_plus', at: startedAt - 25 * HOUR, body: 'Был, и даже пробовал эчпочмак. Вернусь ради него', read: true },
      { from: 'u_nika', at: startedAt - 24 * HOUR, body: 'Такой ответ меня устраивает 😅', read: true },
      { from: 'u_plus', at: startedAt - 2 * HOUR, body: 'Тогда в следующий раз покажешь свои места?', read: true },
      { from: 'u_nika', at: startedAt - 90 * 60_000, body: 'Договорились. Только без эчпочмака, он был не очень', read: true },
    ]);

    // ---- subscription for the premium demo account ----
    const started = startedAt - 6 * DAY;
    db.prepare(
      `INSERT INTO subscriptions (id, user_id, plan_id, price, currency, provider, status, started_at, expires_at, created_at)
       VALUES (?,?,?,?,'RUB','demo','active',?,?,?)`,
    ).run('s_demo_plus', 'u_plus', 'month', 899, started, started + 30 * DAY, started);
  });

  const totals = {
    users: db.prepare('SELECT COUNT(*) AS c FROM users').get().c,
    videos: db.prepare('SELECT COUNT(*) AS c FROM videos').get().c,
    likes: db.prepare('SELECT COUNT(*) AS c FROM likes').get().c,
    views: db.prepare('SELECT COUNT(*) AS c FROM views').get().c,
    feed: db.prepare('SELECT COUNT(*) AS c FROM users WHERE discoverable = 1').get().c,
  };

  console.log(`
  PARAHUB · демо-данные готовы
  ────────────────────────────────────────────
  Профилей: ${totals.users}  ·  в ленте: ${totals.feed}  ·  видео: ${totals.videos}  ·  лайков: ${totals.likes}  ·  просмотров: ${totals.views}

  Аккаунты для входа (пароль ${DEMO_PASSWORD}):
    demo@parahub.app   — свободный: лента и лайки бесплатно, сообщения закрыты
    plus@parahub.app   — с подпиской PARAHUB+: чат открыт

  Запуск: npm start → http://127.0.0.1:${config.port}
`);
}

main();
