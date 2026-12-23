/**
 * PARAHUB Pulse (PHT) — closed-loop in-app loyalty points.
 *
 * PHT is not money, crypto or an investment: it cannot be bought, transferred
 * or withdrawn. Users earn it for useful actions and spend it on visibility,
 * cosmetics and small conveniences inside the app.
 */
import { randomInt } from 'node:crypto';
import { db, uid, now } from './db.js';
import { badRequest, notFound } from './http.js';

const MSK_OFFSET = 3 * 60 * 60 * 1000;
const DAY_MS = 86_400_000;
const WATCH_TARGET = 5;
const WATCH_MIN_MS = 2200;

db.exec(`
CREATE TABLE IF NOT EXISTS pht_accounts (
  user_id         TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  balance         INTEGER NOT NULL DEFAULT 0 CHECK(balance >= 0),
  lifetime_earned INTEGER NOT NULL DEFAULT 0,
  lifetime_spent  INTEGER NOT NULL DEFAULT 0,
  created_at      INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS pht_ledger (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  amount     INTEGER NOT NULL,
  reason     TEXT NOT NULL,
  ref_key    TEXT NOT NULL,
  note       TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  UNIQUE(user_id, ref_key)
);
CREATE INDEX IF NOT EXISTS idx_pht_ledger_user_created ON pht_ledger(user_id, created_at DESC);
CREATE TABLE IF NOT EXISTS pht_streaks (
  user_id        TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  current        INTEGER NOT NULL DEFAULT 0,
  longest        INTEGER NOT NULL DEFAULT 0,
  last_claim_day TEXT,
  updated_at     INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS pht_answers (
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day        TEXT NOT NULL,
  answer     TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY(user_id, day)
);
CREATE TABLE IF NOT EXISTS pht_rhythm (
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  day        TEXT NOT NULL,
  session_id TEXT NOT NULL UNIQUE,
  started_at INTEGER NOT NULL,
  pattern    TEXT NOT NULL,
  taps       TEXT NOT NULL DEFAULT '[]',
  hits       INTEGER NOT NULL DEFAULT 0,
  reward     INTEGER NOT NULL DEFAULT 0,
  finished_at INTEGER,
  PRIMARY KEY(user_id, day)
);
CREATE TABLE IF NOT EXISTS pht_inventory (
  user_id  TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  item_id  TEXT NOT NULL,
  acquired_at INTEGER NOT NULL,
  PRIMARY KEY(user_id, item_id)
);
CREATE TABLE IF NOT EXISTS pht_boosts (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  plan_id    TEXT NOT NULL,
  price      INTEGER NOT NULL,
  started_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_pht_boosts_active ON pht_boosts(user_id, expires_at DESC);
CREATE TABLE IF NOT EXISTS pht_gifts (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  sender_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  recipient_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  gift_id      TEXT NOT NULL,
  price        INTEGER NOT NULL,
  created_at   INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_pht_gifts_recipient ON pht_gifts(recipient_id, created_at DESC);
`);

const userColumns = db.prepare('PRAGMA table_info(users)').all().map((column) => column.name);
for (const column of ['pht_frame', 'pht_badge', 'pht_highlight']) {
  if (!userColumns.includes(column)) db.exec(`ALTER TABLE users ADD COLUMN ${column} TEXT`);
}

export const PHT_BOOSTS = [
  { id: '30m', title: '30 минут', price: 25, durationMs: 30 * 60_000 },
  { id: '3h', title: '3 часа', price: 70, durationMs: 3 * 60 * 60_000 },
  { id: '24h', title: '24 часа', price: 180, durationMs: 24 * 60 * 60_000 },
];

/** Permanent cosmetics. `frame_pulse` is an achievement, not a purchasable item. */
export const PHT_COSMETICS = [
  {
    id: 'frame_sunset',
    slot: 'frame',
    title: 'Рамка «Закат»',
    description: 'Тёплый контур вокруг видео на карточке и в анкете.',
    price: 120,
    rewardOnly: false,
  },
  {
    id: 'frame_neon',
    slot: 'frame',
    title: 'Рамка «Неон»',
    description: 'Яркий бирюзово-розовый контур для тех, кто любит заметнее.',
    price: 220,
    rewardOnly: false,
  },
  {
    id: 'frame_pulse',
    slot: 'frame',
    title: 'Рамка «Пульс»',
    description: 'Награда за серию из 7 дней подряд. Не продаётся.',
    price: 0,
    rewardOnly: true,
  },
  {
    id: 'badge_spark',
    slot: 'badge',
    title: 'Бейдж «Искра»',
    description: 'Маленькая искра рядом с именем.',
    price: 100,
    rewardOnly: false,
  },
  {
    id: 'badge_heart',
    slot: 'badge',
    title: 'Бейдж «Сердце»',
    description: 'Сердце PARAHUB рядом с именем в ленте и профиле.',
    price: 180,
    rewardOnly: false,
  },
  {
    id: 'highlight_gold',
    slot: 'highlight',
    title: 'Подсветка «Золото»',
    description: 'Тёплое свечение имени в карточках и анкете.',
    price: 160,
    rewardOnly: false,
  },
];

export const PHT_GIFTS = [
  { id: 'heart', title: 'Сердце', description: 'Простой знак симпатии.', price: 30 },
  { id: 'sparkles', title: 'Искры', description: 'Пусть день станет ярче.', price: 50 },
  { id: 'star', title: 'Звезда', description: 'Заметный комплимент.', price: 80 },
  { id: 'crown', title: 'Корона', description: 'Щедрый жест внимания.', price: 120 },
];

const QUESTIONS = [
  'Какой маленький ритуал делает твой день лучше?',
  'Что тебе хочется, чтобы новый человек понял о тебе за 10 секунд?',
  'За что ты был(а) благодарен(на) сегодня?',
  'Какая поездка последних лет запомнилась сильнее всего и почему?',
  'Какой фильм или сериал ты готов(а) пересматривать бесконечно?',
  'Что недавно тебя удивило или рассмешило?',
  'О чём ты мечтаешь, но редко говоришь вслух?',
  'Какое место в твоём городе тебе хочется показать близкому человеку?',
  'Какой совет ты бы дал(а) себе пять лет назад?',
  'Что для тебя выглядит как идеальное свидание?',
  'За какой момент вчерашнего дня ты бы поставил(а) сердечко?',
  'Какая песня сейчас чаще всего играет в твоей голове?',
];

const DAILY_REWARDS = { daily: 5, watch: 15, question: 10, video: 30 };
const STREAK_CHEST_REWARD = 40;
const RHYTHM_MAX_REWARD = 15;
const RHYTHM_TOLERANCE_MS = 280;
const SECOND_CHANCE_PRICE = 20;
const REFERRAL_PHT_REWARD = 50;

let savepointSeq = 0;

/** Savepoint-based transaction: safe both standalone and inside another PHT operation. */
function withPhtTx(fn) {
  const name = `pht_sp_${++savepointSeq}`;
  db.exec(`SAVEPOINT ${name}`);
  try {
    const result = fn();
    db.exec(`RELEASE ${name}`);
    return result;
  } catch (error) {
    try {
      db.exec(`ROLLBACK TO ${name}`);
      db.exec(`RELEASE ${name}`);
    } catch {
      /* ignore rollback cleanup */
    }
    throw error;
  }
}

export function mskDayKey(at = now()) {
  return new Date(at + MSK_OFFSET).toISOString().slice(0, 10);
}

function mskDayStart(at = now()) {
  const shifted = new Date(at + MSK_OFFSET);
  return Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate()) - MSK_OFFSET;
}

function previousDayKey(day) {
  return mskDayKey(new Date(`${day}T00:00:00+03:00`).getTime() - 1);
}

function ensureAccount(userId, at = now()) {
  db.prepare(
    'INSERT OR IGNORE INTO pht_accounts (user_id, balance, lifetime_earned, lifetime_spent, created_at) VALUES (?,0,0,0,?)',
  ).run(userId, at);
  return db.prepare('SELECT * FROM pht_accounts WHERE user_id = ?').get(userId);
}

function balanceOf(userId) {
  return db.prepare('SELECT balance FROM pht_accounts WHERE user_id = ?').get(userId)?.balance ?? 0;
}

function ledgerByRef(userId, refKey) {
  return db.prepare('SELECT * FROM pht_ledger WHERE user_id = ? AND ref_key = ?').get(userId, refKey);
}

/**
 * Credit PHT exactly once for a reference key. Returns the new balance either
 * way, so callers can render the UI after a duplicate click without surprises.
 */
export function awardPht(userId, amount, reason, refKey, note = '', at = now()) {
  if (!userId || !Number.isInteger(amount) || amount <= 0 || !refKey) throw badRequest('Некорректное начисление PHT');
  return withPhtTx(() => {
    const existing = ledgerByRef(userId, refKey);
    if (existing) {
      return { awarded: false, amount: 0, balance: balanceOf(userId), entryId: existing.id };
    }
    ensureAccount(userId, at);
    const changed = db
      .prepare(
        'UPDATE pht_accounts SET balance = balance + ?, lifetime_earned = lifetime_earned + ? WHERE user_id = ?',
      )
      .run(amount, amount, userId);
    if (!changed.changes) throw badRequest('Не удалось начислить PHT');
    const inserted = db
      .prepare(
        'INSERT INTO pht_ledger (user_id, amount, reason, ref_key, note, created_at) VALUES (?,?,?,?,?,?)',
      )
      .run(userId, amount, reason, refKey, note, at);
    return { awarded: true, amount, balance: balanceOf(userId), entryId: Number(inserted.lastInsertRowid) };
  });
}

function spendPht(userId, amount, reason, refKey, note, effect, at = now()) {
  if (!userId || !Number.isInteger(amount) || amount <= 0 || !refKey) throw badRequest('Некорректное списание PHT');
  return withPhtTx(() => {
    const account = ensureAccount(userId, at);
    if (account.balance < amount) {
      throw badRequest(`Недостаточно PHT: нужно ${amount}, на балансе ${account.balance}`, 'pht_insufficient');
    }
    db.prepare(
      'UPDATE pht_accounts SET balance = balance - ?, lifetime_spent = lifetime_spent + ? WHERE user_id = ?',
    ).run(amount, amount, userId);
    const inserted = db
      .prepare(
        'INSERT INTO pht_ledger (user_id, amount, reason, ref_key, note, created_at) VALUES (?,?,?,?,?,?)',
      )
      .run(userId, -amount, reason, refKey, note, at);
    const result = effect?.();
    return { ...result, spent: amount, balance: balanceOf(userId), entryId: Number(inserted.lastInsertRowid) };
  });
}

function dayStats(userId, at = now()) {
  const day = mskDayKey(at);
  const start = mskDayStart(at);
  const watched = db
    .prepare(
      `SELECT COUNT(DISTINCT w.video_id) AS c
         FROM views w JOIN videos v ON v.id = w.video_id
        WHERE w.viewer_id = ? AND w.created_at >= ? AND w.watched_ms >= ? AND v.user_id != ?`,
    )
    .get(userId, start, WATCH_MIN_MS, userId).c;
  const answered = Boolean(db.prepare('SELECT 1 AS x FROM pht_answers WHERE user_id = ? AND day = ?').get(userId, day));
  const video = Boolean(
    db
      .prepare(
        "SELECT 1 AS x FROM videos WHERE user_id = ? AND moderation_status = 'approved' AND created_at >= ? LIMIT 1",
      )
      .get(userId, start),
  );
  return { day, start, watched, answered, video };
}

function currentQuestion(day) {
  const digest = [...day].reduce((sum, char) => (sum * 31 + char.charCodeAt(0)) >>> 0, 7);
  return QUESTIONS[digest % QUESTIONS.length];
}

function streakView(userId, at = now()) {
  const day = mskDayKey(at);
  const row = db.prepare('SELECT * FROM pht_streaks WHERE user_id = ?').get(userId);
  const stored = row?.current || 0;
  const alive = row && (row.last_claim_day === day || row.last_claim_day === previousDayKey(day));
  const current = alive ? stored : 0;
  return {
    current,
    longest: Math.max(row?.longest || 0, current),
    lastClaimDay: row?.last_claim_day || null,
    nextChestAt: current > 0 ? Math.ceil((current + (current % 7 === 0 ? 1 : 0)) / 7) * 7 : 7,
    progress: current % 7 === 0 && current > 0 ? 7 : current % 7,
    chestReward: STREAK_CHEST_REWARD,
  };
}

function activeBoost(userId, at = now()) {
  const row = db
    .prepare('SELECT MAX(expires_at) AS expires_at FROM pht_boosts WHERE user_id = ? AND expires_at > ?')
    .get(userId, at);
  return row?.expires_at || null;
}

export function phtBalance(userId) {
  const account = db.prepare('SELECT * FROM pht_accounts WHERE user_id = ?').get(userId);
  return {
    balance: account?.balance || 0,
    lifetimeEarned: account?.lifetime_earned || 0,
    lifetimeSpent: account?.lifetime_spent || 0,
  };
}

function questsView(userId, at = now()) {
  const stats = dayStats(userId, at);
  const dailyDone = Boolean(ledgerByRef(userId, `daily_login:${stats.day}`));
  const watchDone = Boolean(ledgerByRef(userId, `daily_watch:${stats.day}`));
  const questionDone = Boolean(ledgerByRef(userId, `daily_question:${stats.day}`));
  const videoDone = Boolean(ledgerByRef(userId, `daily_video:${stats.day}`));
  const item = (id, title, description, reward, progress, target, claimed, action) => ({
    id,
    title,
    description,
    reward,
    progress: Math.min(target, progress),
    target,
    claimed,
    ready: !claimed && progress >= target,
    action,
  });
  return [
    item('daily', 'Зарядить пульс дня', 'Заходи каждый день и поддерживай серию.', DAILY_REWARDS.daily, dailyDone ? 1 : 0, 1, dailyDone, 'charge'),
    item('watch', 'Посмотреть 5 видео', 'Открой пять разных видео-анкет минимум на пару секунд.', DAILY_REWARDS.watch, stats.watched, WATCH_TARGET, watchDone, 'watch'),
    item('question', 'Ответить на вопрос дня', 'Небольшой повод узнать себя и рассказать о себе.', DAILY_REWARDS.question, stats.answered ? 1 : 0, 1, questionDone, 'question'),
    item('video', 'Записать или обновить видео', 'Новая одобренная видео-визитка — награда раз в день.', DAILY_REWARDS.video, stats.video ? 1 : 0, 1, videoDone, 'video'),
  ];
}

function rhythmView(userId, at = now()) {
  const day = mskDayKey(at);
  const row = db.prepare('SELECT * FROM pht_rhythm WHERE user_id = ? AND day = ?').get(userId, day);
  const total = row ? JSON.parse(row.pattern).length : 8;
  return {
    day,
    played: Boolean(row?.finished_at),
    reward: row?.reward || 0,
    hits: row?.hits || 0,
    total,
    maxReward: RHYTHM_MAX_REWARD,
  };
}

function cosmeticsView(user, userId, at = now()) {
  const owned = new Set(
    db.prepare('SELECT item_id FROM pht_inventory WHERE user_id = ?').all(userId).map((row) => row.item_id),
  );
  const active = { frame: user?.pht_frame || null, badge: user?.pht_badge || null, highlight: user?.pht_highlight || null };
  return PHT_COSMETICS.map((item) => ({
    id: item.id,
    slot: item.slot,
    title: item.title,
    description: item.description,
    price: item.price,
    rewardOnly: item.rewardOnly,
    owned: owned.has(item.id),
    active: active[item.slot] === item.id,
  }));
}

export function getPhtState(userId) {
  const at = now();
  ensureAccount(userId, at);
  const user = db.prepare('SELECT id, pht_frame, pht_badge, pht_highlight FROM users WHERE id = ?').get(userId);
  const stats = dayStats(userId, at);
  const account = phtBalance(userId);
  const rhythm = rhythmView(userId, at);
  const streak = streakView(userId, at);
  const ledger = db
    .prepare('SELECT id, amount, reason, note, created_at FROM pht_ledger WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT 40')
    .all(userId)
    .map((row) => ({ id: row.id, amount: row.amount, reason: row.reason, note: row.note, createdAt: row.created_at }));
  const skipped = db
    .prepare(
      `SELECT u.id, u.name, u.age, ps.created_at FROM profile_skips ps JOIN users u ON u.id = ps.target_id
        WHERE ps.user_id = ? ORDER BY ps.created_at DESC LIMIT 1`,
    )
    .get(userId);
  const giftRows = db
    .prepare(
      `SELECT g.id, g.gift_id, g.price, g.created_at, u.name AS sender_name
         FROM pht_gifts g JOIN users u ON u.id = g.sender_id
        WHERE g.recipient_id = ? ORDER BY g.created_at DESC LIMIT 12`,
    )
    .all(userId)
    .map((row) => ({
      id: row.id,
      gift: PHT_GIFTS.find((gift) => gift.id === row.gift_id) || null,
      giverName: row.sender_name,
      createdAt: row.created_at,
    }));
  const sentGifts = db.prepare('SELECT COUNT(*) AS c FROM pht_gifts WHERE sender_id = ?').get(userId).c;
  const completedReferrals = db
    .prepare('SELECT COUNT(*) AS c FROM referrals WHERE referrer_id = ? AND reward_days > 0')
    .get(userId).c;
  return {
    currency: 'PHT',
    note: 'PHT — внутренние баллы PARAHUB. Их нельзя купить, передать или вывести деньгами.',
    ...account,
    day: { key: stats.day, resetAt: stats.start + DAY_MS },
    streak,
    quests: questsView(userId, at),
    daily: { charged: Boolean(ledgerByRef(userId, `daily_login:${stats.day}`)) },
    question: {
      text: currentQuestion(stats.day),
      answer: db.prepare('SELECT answer FROM pht_answers WHERE user_id = ? AND day = ?').get(userId, stats.day)?.answer || '',
    },
    rhythm,
    shop: {
      boosts: PHT_BOOSTS.map((plan) => ({
        ...plan,
        activeUntil: activeBoost(userId, at),
        affordable: account.balance >= plan.price,
      })),
      cosmetics: cosmeticsView(user, userId, at),
      gifts: PHT_GIFTS,
      secondChance: {
        price: SECOND_CHANCE_PRICE,
        available: Boolean(skipped),
        target: skipped ? { id: skipped.id, name: skipped.name, age: skipped.age } : null,
        affordable: account.balance >= SECOND_CHANCE_PRICE,
      },
    },
    bonus: {
      referral: {
        title: 'Пригласить друга',
        description: 'Друг зарегистрируется по твоей ссылке, заполнит анкету и получит одобренное видео.',
        reward: REFERRAL_PHT_REWARD,
        completed: completedReferrals,
      },
    },
    gifts: {
      received: giftRows,
      sentCount: sentGifts,
      catalog: PHT_GIFTS,
      note: 'Подарок списывает PHT и остаётся получателю. PHT между людьми не передаются.',
    },
    boostUntil: activeBoost(userId, at),
    ledger,
  };
}

export function claimPhtQuest(userId, quest, at = now()) {
  const day = mskDayKey(at);
  if (!['daily', 'watch', 'question', 'video'].includes(quest)) throw badRequest('Неизвестное задание');
  return withPhtTx(() => {
    const stats = dayStats(userId, at);
    if (quest === 'daily') {
      const ref = `daily_login:${day}`;
      if (ledgerByRef(userId, ref)) throw badRequest('Пульс дня уже заряжен', 'pht_already_claimed');
      let streak = db.prepare('SELECT * FROM pht_streaks WHERE user_id = ?').get(userId);
      const previous = streak?.last_claim_day;
      let current;
      if (previous === day) current = streak.current;
      else if (previous === previousDayKey(day)) current = (streak?.current || 0) + 1;
      else current = 1;
      const longest = Math.max(streak?.longest || 0, current);
      db.prepare(
        `INSERT INTO pht_streaks (user_id, current, longest, last_claim_day, updated_at) VALUES (?,?,?,?,?)
         ON CONFLICT(user_id) DO UPDATE SET current=excluded.current, longest=excluded.longest,
           last_claim_day=excluded.last_claim_day, updated_at=excluded.updated_at`,
      ).run(userId, current, longest, day, at);
      const base = awardPht(userId, DAILY_REWARDS.daily, 'daily_login', ref, 'Пульс дня', at);
      let bonus = 0;
      let unlocked = null;
      if (current > 0 && current % 7 === 0) {
        const chest = awardPht(userId, STREAK_CHEST_REWARD, 'streak', `streak_chest:${day}`, `Сундук за серию ${current} дней`, at);
        bonus += chest.awarded ? chest.amount : 0;
      }
      if (current >= 7) {
        const owned = db.prepare("SELECT 1 AS x FROM pht_inventory WHERE user_id = ? AND item_id = 'frame_pulse'").get(userId);
        if (!owned) {
          db.prepare("INSERT INTO pht_inventory (user_id, item_id, acquired_at) VALUES (?, 'frame_pulse', ?)").run(userId, at);
          db.prepare("UPDATE users SET pht_frame = COALESCE(pht_frame, 'frame_pulse') WHERE id = ?").run(userId);
          unlocked = 'frame_pulse';
        }
      }
      return {
        awarded: true,
        amount: base.amount + bonus,
        base: base.amount,
        bonus,
        unlocked,
        streak: current,
        ...phtBalance(userId),
      };
    }
    const config = {
      watch: { ref: `daily_watch:${day}`, reward: DAILY_REWARDS.watch, ok: stats.watched >= WATCH_TARGET, note: 'Просмотр 5 видео' },
      question: { ref: `daily_question:${day}`, reward: DAILY_REWARDS.question, ok: stats.answered, note: 'Ответ на вопрос дня' },
      video: { ref: `daily_video:${day}`, reward: DAILY_REWARDS.video, ok: stats.video, note: 'Новое видео-визитка' },
    }[quest];
    if (!config.ok) {
      throw badRequest(
        quest === 'watch' ? 'Посмотри ещё видео — прогресс пока не достигнут' : 'Сначала выполни условие задания',
        'pht_quest_incomplete',
      );
    }
    if (ledgerByRef(userId, config.ref)) throw badRequest('Награда уже получена', 'pht_already_claimed');
    const result = awardPht(userId, config.reward, quest, config.ref, config.note, at);
    return { awarded: true, amount: result.amount, ...phtBalance(userId) };
  });
}

export function savePhtAnswer(userId, text, at = now()) {
  const day = mskDayKey(at);
  const value = String(text || '').trim();
  if (value.length < 2 || value.length > 280) throw badRequest('Ответ должен быть от 2 до 280 символов');
  db.prepare(
    `INSERT INTO pht_answers (user_id, day, answer, created_at) VALUES (?,?,?,?)
     ON CONFLICT(user_id, day) DO UPDATE SET answer=excluded.answer, created_at=excluded.created_at`,
  ).run(userId, day, value, at);
  return { saved: true, day, text: currentQuestion(day) };
}

export function startPhtRhythm(userId, at = now()) {
  const day = mskDayKey(at);
  return withPhtTx(() => {
    const existing = db.prepare('SELECT * FROM pht_rhythm WHERE user_id = ? AND day = ?').get(userId, day);
    if (existing?.finished_at) {
      return {
        alreadyPlayed: true,
        sessionId: existing.session_id,
        startedAt: existing.started_at,
        durationMs: 9000,
        beats: JSON.parse(existing.pattern),
        result: { hits: existing.hits, reward: existing.reward, total: JSON.parse(existing.pattern).length },
      };
    }
    // Eight beats roughly every 700 ms; small random jitter keeps every round fresh.
    const beats = [];
    let cursor = 720;
    for (let i = 0; i < 8; i += 1) {
      beats.push(cursor + randomInt(-45, 46));
      cursor += 700;
    }
    const sessionId = uid();
    if (existing) {
      db.prepare(
        'UPDATE pht_rhythm SET session_id = ?, started_at = ?, pattern = ?, taps = ?, hits = 0, reward = 0, finished_at = NULL WHERE user_id = ? AND day = ?',
      ).run(sessionId, at, JSON.stringify(beats), '[]', userId, day);
    } else {
      db.prepare(
        'INSERT INTO pht_rhythm (user_id, day, session_id, started_at, pattern, taps, hits, reward) VALUES (?,?,?,?,?,?,0,0)',
      ).run(userId, day, sessionId, at, JSON.stringify(beats), '[]');
    }
    return {
      alreadyPlayed: false,
      sessionId,
      startedAt: at,
      durationMs: beats[beats.length - 1] + 900,
      beats,
      toleranceMs: RHYTHM_TOLERANCE_MS,
    };
  });
}

export function finishPhtRhythm(userId, sessionId, taps, at = now()) {
  const day = mskDayKey(at);
  if (!Array.isArray(taps)) throw badRequest('Некорректный результат игры');
  const cleanTaps = taps
    .map((value) => Math.round(Number(value)))
    .filter((value) => Number.isFinite(value) && value >= 0 && value <= 20_000)
    .slice(0, 40)
    .sort((a, b) => a - b);
  return withPhtTx(() => {
    const row = db.prepare('SELECT * FROM pht_rhythm WHERE user_id = ? AND day = ?').get(userId, day);
    if (!row || row.session_id !== sessionId) throw badRequest('Сессия игры не найдена — начни заново');
    const beats = JSON.parse(row.pattern);
    if (row.finished_at) {
      return { alreadyPlayed: true, hits: row.hits, reward: row.reward, total: beats.length, ...phtBalance(userId) };
    }
    if (at - row.started_at < beats[beats.length - 1] - 250) throw badRequest('Раунд ещё не закончился');
    if (at - row.started_at > 120_000) throw badRequest('Сессия игры истекла — начни новый раунд');
    let hits = 0;
    let tapIndex = 0;
    for (const beat of beats) {
      while (tapIndex < cleanTaps.length && cleanTaps[tapIndex] < beat - RHYTHM_TOLERANCE_MS) tapIndex += 1;
      if (tapIndex < cleanTaps.length && Math.abs(cleanTaps[tapIndex] - beat) <= RHYTHM_TOLERANCE_MS) {
        hits += 1;
        tapIndex += 1;
      }
    }
    const reward = Math.min(RHYTHM_MAX_REWARD, hits * 2);
    db.prepare(
      'UPDATE pht_rhythm SET finished_at = ?, taps = ?, hits = ?, reward = ? WHERE user_id = ? AND day = ?',
    ).run(at, JSON.stringify(cleanTaps), hits, reward, userId, day);
    if (reward > 0) awardPht(userId, reward, 'rhythm', `rhythm:${day}`, 'Мини-игра «Ритм»', at);
    return { hits, reward, total: beats.length, ...phtBalance(userId) };
  });
}

export function buyPhtBoost(userId, planId, at = now()) {
  const plan = PHT_BOOSTS.find((entry) => entry.id === planId);
  if (!plan) throw badRequest('Неизвестный буст');
  const ref = `boost:${uid()}`;
  return spendPht(userId, plan.price, 'boost', ref, `Буст видимости: ${plan.title}`, () => {
    const current = activeBoost(userId, at);
    const base = Math.max(at, current || 0);
    const expiresAt = base + plan.durationMs;
    db.prepare(
      'INSERT INTO pht_boosts (user_id, plan_id, price, started_at, expires_at) VALUES (?,?,?,?,?)',
    ).run(userId, plan.id, plan.price, at, expiresAt);
    return { plan, expiresAt };
  }, at);
}

export function buyPhtCosmetic(userId, itemId, at = now()) {
  const item = PHT_COSMETICS.find((entry) => entry.id === itemId);
  if (!item) throw notFound('Косметика не найдена');
  if (item.rewardOnly) throw badRequest('Этот предмет нельзя купить — его получают за серию');
  return withPhtTx(() => {
    if (db.prepare('SELECT 1 AS x FROM pht_inventory WHERE user_id = ? AND item_id = ?').get(userId, itemId)) {
      throw badRequest('Этот предмет уже есть');
    }
    return spendPht(userId, item.price, 'cosmetic', `buy:${item.id}`, `Покупка: ${item.title}`, () => {
      db.prepare('INSERT INTO pht_inventory (user_id, item_id, acquired_at) VALUES (?,?,?)').run(userId, item.id, at);
      const column = item.slot === 'frame' ? 'pht_frame' : item.slot === 'badge' ? 'pht_badge' : 'pht_highlight';
      db.prepare(`UPDATE users SET ${column} = ? WHERE id = ?`).run(item.id, userId);
      return { item };
    }, at);
  });
}

export function equipPhtCosmetic(userId, itemId, slot = null, at = now()) {
  const item = itemId ? PHT_COSMETICS.find((entry) => entry.id === itemId) : null;
  if (itemId && !item) throw notFound('Косметика не найдена');
  if (item && !db.prepare('SELECT 1 AS x FROM pht_inventory WHERE user_id = ? AND item_id = ?').get(userId, item.id)) {
    throw badRequest('Сначала получи этот предмет');
  }
  if (item) {
    const column = item.slot === 'frame' ? 'pht_frame' : item.slot === 'badge' ? 'pht_badge' : 'pht_highlight';
    db.prepare(`UPDATE users SET ${column} = ? WHERE id = ?`).run(item.id, userId);
  } else {
    if (slot === 'frame' || slot === 'badge' || slot === 'highlight') {
      const column = slot === 'frame' ? 'pht_frame' : slot === 'badge' ? 'pht_badge' : 'pht_highlight';
      db.prepare(`UPDATE users SET ${column} = NULL WHERE id = ?`).run(userId);
    } else {
      db.prepare('UPDATE users SET pht_frame = NULL, pht_badge = NULL, pht_highlight = NULL WHERE id = ?').run(userId);
    }
  }
  void at;
  return { equipped: item?.id || null };
}

export function buyPhtSecondChance(userId, at = now()) {
  return withPhtTx(() => {
    const skipped = db
      .prepare(
        `SELECT ps.target_id, ps.created_at, u.name, u.age, u.is_demo
           FROM profile_skips ps JOIN users u ON u.id = ps.target_id
          WHERE ps.user_id = ? ORDER BY ps.created_at DESC LIMIT 1`,
      )
      .get(userId);
    if (!skipped) throw badRequest('Пропущенных анкет пока нет');
    return spendPht(userId, SECOND_CHANCE_PRICE, 'second_chance', `second_chance:${uid()}`, `Второй шанс: ${skipped.name}`, () => {
      db.prepare('DELETE FROM profile_skips WHERE user_id = ? AND target_id = ?').run(userId, skipped.target_id);
      return { target: { id: skipped.target_id, name: skipped.name, age: skipped.age } };
    }, at);
  });
}

export function sendPhtGift(senderId, recipientId, giftId, at = now()) {
  const gift = PHT_GIFTS.find((entry) => entry.id === giftId);
  if (!gift) throw badRequest('Такого подарка нет');
  if (!recipientId || recipientId === senderId) throw badRequest('Нельзя подарить подарок себе');
  const recipient = db
    .prepare("SELECT id, name, moderation_status, is_demo FROM users WHERE id = ?")
    .get(recipientId);
  if (!recipient || recipient.moderation_status !== 'approved') throw notFound('Анкета не найдена');
  if (recipient.is_demo) throw badRequest('Демо-анкеты не принимают подарки');
  return withPhtTx(() => {
    const result = spendPht(senderId, gift.price, 'gift', `gift:${uid()}`, `Подарок для ${recipient.name}: ${gift.title}`, () => {
      const inserted = db
        .prepare('INSERT INTO pht_gifts (sender_id, recipient_id, gift_id, price, created_at) VALUES (?,?,?,?,?)')
        .run(senderId, recipientId, gift.id, gift.price, at);
      return { giftId: Number(inserted.lastInsertRowid) };
    }, at);
    return { ...result, gift, recipient: { id: recipient.id, name: recipient.name } };
  });
}

export function phtAdminOverview() {
  const totals = db
    .prepare(
      `SELECT COUNT(*) AS accounts,
              COALESCE(SUM(a.balance),0) AS circulation,
              COALESCE(SUM(a.lifetime_earned),0) AS minted,
              COALESCE(SUM(a.lifetime_spent),0) AS spent
         FROM pht_accounts a JOIN users u ON u.id = a.user_id WHERE u.is_demo = 0`,
    )
    .get();
  const activeAccounts = db
    .prepare('SELECT COUNT(*) AS c FROM pht_accounts a JOIN users u ON u.id = a.user_id WHERE u.is_demo = 0 AND a.balance > 0')
    .get().c;
  const top = db
    .prepare(
      `SELECT u.id, u.name, a.balance, a.lifetime_earned, a.lifetime_spent
         FROM pht_accounts a JOIN users u ON u.id = a.user_id
        WHERE u.is_demo = 0 ORDER BY a.lifetime_earned DESC, a.balance DESC LIMIT 20`,
    )
    .all();
  const reasons = db
    .prepare(
      `SELECT l.reason, COUNT(*) AS operations, SUM(ABS(l.amount)) AS volume
         FROM pht_ledger l JOIN users u ON u.id = l.user_id WHERE u.is_demo = 0
        GROUP BY l.reason ORDER BY volume DESC`,
    )
    .all();
  const recent = db
    .prepare(
      `SELECT l.id, l.amount, l.reason, l.note, l.created_at, u.name AS user_name, u.id AS user_id
         FROM pht_ledger l JOIN users u ON u.id = l.user_id WHERE u.is_demo = 0
        ORDER BY l.created_at DESC, l.id DESC LIMIT 60`,
    )
    .all();
  return {
    totals: { ...totals, activeAccounts },
    top,
    reasons,
    recent,
    prices: { boosts: PHT_BOOSTS, cosmetics: PHT_COSMETICS, gifts: PHT_GIFTS, secondChance: SECOND_CHANCE_PRICE },
  };
}
