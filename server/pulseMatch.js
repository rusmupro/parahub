/** «Совпадём?» — five-question two-person icebreaker for PARAHUB Pulse. */
import { db, uid, now } from './db.js';
import { badRequest, notFound } from './http.js';

db.exec(`
CREATE TABLE IF NOT EXISTS pht_match_challenges (
  code       TEXT PRIMARY KEY,
  creator_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_pht_match_creator ON pht_match_challenges(creator_id, created_at DESC);
CREATE TABLE IF NOT EXISTS pht_match_answers (
  code       TEXT NOT NULL REFERENCES pht_match_challenges(code) ON DELETE CASCADE,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  answers    TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY(code, user_id)
);
`);

export const PHT_MATCH_QUESTIONS = [
  { id: 'evening', title: 'Идеальный вечер — это…', options: ['Ужин при свечах', 'Прогулка до рассвета', 'Фильм под пледом', 'Новая поездка без плана'] },
  { id: 'talk', title: 'О чём ты можешь говорить часами?', options: ['О путешествиях', 'О музыке и кино', 'О мечтах и страхах', 'О всякой ерунде и смешном'] },
  { id: 'first', title: 'Первым делом при знакомстве…', options: ['Улыбаюсь и шучу', 'Слушаю и запоминаю детали', 'Стесняюсь, но пишу первым(ой)', 'Задаю сто вопросов'] },
  { id: 'weekend', title: 'Твои выходные — это…', options: ['Горы, палатка, рюкзак', 'Новый город и билет', 'Диван, книги и кофе', 'Друзья и спонтанные планы'] },
  { id: 'superpower', title: 'Если бы у тебя была суперсила…', options: ['Читать мысли', 'Останавливать время', 'Телепортироваться', 'Заставлять всех смеяться'] },
];
const MATCH_TTL = 30 * 86_400_000;

function makeCode() {
  for (let i = 0; i < 20; i += 1) {
    const code = uid().replace(/[^a-z0-9]/gi, '').slice(0, 7).toUpperCase();
    if (!db.prepare('SELECT 1 AS x FROM pht_match_challenges WHERE code = ?').get(code)) return code;
  }
  return uid().slice(0, 12).toUpperCase();
}

function cleanAnswers(input) {
  if (!Array.isArray(input) || input.length !== PHT_MATCH_QUESTIONS.length) throw badRequest('Ответь на все пять вопросов');
  return input.map((value, index) => {
    const option = Number(value);
    if (!Number.isInteger(option) || option < 0 || option >= PHT_MATCH_QUESTIONS[index].options.length) {
      throw badRequest('Некорректный вариант ответа');
    }
    return option;
  });
}

function same(a, b) {
  return a.filter((value, index) => value === b[index]).length;
}

function safeAnswers(row) {
  try {
    const value = JSON.parse(row?.answers || '[]');
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}

function challengeRow(code) {
  return db.prepare('SELECT * FROM pht_match_challenges WHERE code = ?').get(String(code || '').trim().toUpperCase());
}

export function getPhtMatchState(userId, code, at = now()) {
  const row = challengeRow(code);
  if (!row || row.expires_at <= at) throw notFound('Тест не найден или срок приглашения истёк');
  const creator = db.prepare('SELECT id,name,age,city FROM users WHERE id = ?').get(row.creator_id);
  const isCreator = row.creator_id === userId;
  const mine = db.prepare('SELECT * FROM pht_match_answers WHERE code = ? AND user_id = ?').get(row.code, userId);
  const creatorAnswer = db.prepare('SELECT * FROM pht_match_answers WHERE code = ? AND user_id = ?').get(row.code, row.creator_id);
  const myAnswers = mine ? safeAnswers(mine) : null;
  let result = null;
  if (mine && creatorAnswer && !isCreator) {
    const matches = same(myAnswers, safeAnswers(creatorAnswer));
    result = { matches, total: PHT_MATCH_QUESTIONS.length, percent: Math.round((matches / PHT_MATCH_QUESTIONS.length) * 100) };
  }
  let responses = [];
  if (isCreator) {
    const cAnswers = safeAnswers(creatorAnswer);
    responses = db.prepare(
      `SELECT a.answers, a.created_at, u.name FROM pht_match_answers a JOIN users u ON u.id = a.user_id
        WHERE a.code = ? AND a.user_id != ? ORDER BY a.created_at DESC`,
    ).all(row.code, row.creator_id).map((answer) => ({
      name: answer.name,
      matches: same(cAnswers, safeAnswers(answer)),
      percent: Math.round((same(cAnswers, safeAnswers(answer)) / PHT_MATCH_QUESTIONS.length) * 100),
      createdAt: answer.created_at,
    }));
    if (responses.length) db.prepare('INSERT OR IGNORE INTO pht_trophies (user_id,item_id,unlocked_at) VALUES (?,?,?)').run(row.creator_id, 'match_spark', at);
  }
  return {
    code: row.code,
    creator: isCreator ? null : creator,
    isCreator,
    questions: PHT_MATCH_QUESTIONS,
    myAnswers,
    result,
    responses,
    expiresAt: row.expires_at,
    link: `https://parahub.ru/app#/match/${row.code}`,
    telegramLink: `https://t.me/parahub_app?startapp=match_${row.code}`,
    canCreate: !isCreator,
  };
}

export function getMyPhtMatch(userId) {
  const row = db.prepare('SELECT * FROM pht_match_challenges WHERE creator_id = ? AND expires_at > ? ORDER BY created_at DESC LIMIT 1').get(userId, now());
  return row ? getPhtMatchState(userId, row.code) : null;
}

export function savePhtMatch(userId, code, input, at = now()) {
  const answers = cleanAnswers(input);
  let row = challengeRow(code);
  if (!row) {
    if (code) throw notFound('Тест не найден');
    const newCode = makeCode();
    db.prepare('INSERT INTO pht_match_challenges (code, creator_id, created_at, expires_at) VALUES (?,?,?,?)').run(newCode, userId, at, at + MATCH_TTL);
    row = challengeRow(newCode);
  }
  if (row.expires_at <= at) throw badRequest('Срок приглашения истёк — создай новый тест');
  db.prepare(
    `INSERT INTO pht_match_answers (code,user_id,answers,created_at) VALUES (?,?,?,?)
     ON CONFLICT(code,user_id) DO UPDATE SET answers=excluded.answers, created_at=excluded.created_at`,
  ).run(row.code, userId, JSON.stringify(answers), at);
  if (row.creator_id !== userId) db.prepare('INSERT OR IGNORE INTO pht_trophies (user_id,item_id,unlocked_at) VALUES (?,?,?)').run(row.creator_id, 'match_spark', at);
  return getPhtMatchState(userId, row.code, at);
}
