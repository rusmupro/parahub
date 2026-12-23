/**
 * Telegram companion for «Пульс PARAHUB»: opt-in reminders, bot commands and
 * Mini App deep links. Messages are only sent to a linked Telegram identity
 * and only when the user explicitly enabled reminders in the app or via /pulse_on.
 */
import { db, now } from './db.js';
import { botToken, softCall } from './telegramApi.js';
import { getDuoState, mskDayKey } from './pht.js';
import { badRequest } from './http.js';

db.exec(`
CREATE TABLE IF NOT EXISTS pht_tg_prefs (
  user_id    TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  enabled    INTEGER NOT NULL DEFAULT 0,
  hour       INTEGER NOT NULL DEFAULT 10,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS pht_tg_deliveries (
  user_id  TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind     TEXT NOT NULL,
  day_key  TEXT NOT NULL,
  sent_at  INTEGER NOT NULL,
  PRIMARY KEY(user_id, kind, day_key)
);
`);

const HOUR = 3_600_000;
const MSK_OFFSET = 3 * HOUR;

function publicBase() {
  return String(process.env.PARAHUB_PUBLIC_URL || 'https://parahub.ru').replace(/\/+$/, '');
}

export function pulsePageUrl() {
  return `${publicBase()}/app#/pulse`;
}

function botUsername() {
  return process.env.TELEGRAM_BOT_USERNAME || 'parahub_app';
}

function linkedTelegram(userId) {
  return db.prepare("SELECT provider_user_id FROM identities WHERE user_id = ? AND provider = 'telegram'").get(userId)?.provider_user_id || null;
}

export function telegramPulseSettings(userId) {
  const prefs = db.prepare('SELECT * FROM pht_tg_prefs WHERE user_id = ?').get(userId);
  return {
    linked: Boolean(linkedTelegram(userId)),
    enabled: Boolean(prefs?.enabled),
    hour: prefs?.hour ?? 10,
    botUsername: botUsername(),
    botLink: `https://t.me/${botUsername()}?start=pulse`,
    note: 'Напоминания приходят в Telegram-бот PARAHUB. Включая их, вы соглашаетесь получать сообщения о пульсе дня и серии; отключить можно здесь или командой /pulse_off.',
  };
}

export function setTelegramPulseSettings(userId, { enabled, hour }) {
  const nextHour = Number(hour);
  if (!Number.isInteger(nextHour) || nextHour < 0 || nextHour > 23) {
    throw badRequest('Час напоминания должен быть от 0 до 23', 'telegram_invalid_hour');
  }
  if (enabled && !linkedTelegram(userId)) {
    throw badRequest('Telegram ещё не привязан. Войдите в PARAHUB через Telegram или откройте бота командой /start.', 'telegram_not_linked');
  }
  const at = now();
  db.prepare(
    `INSERT INTO pht_tg_prefs (user_id, enabled, hour, created_at, updated_at) VALUES (?,?,?,?,?)
     ON CONFLICT(user_id) DO UPDATE SET enabled=excluded.enabled, hour=excluded.hour, updated_at=excluded.updated_at`,
  ).run(userId, enabled ? 1 : 0, nextHour, at, at);
  return telegramPulseSettings(userId);
}

function openPulseKeyboard() {
  return { inline_keyboard: [[{ text: 'Открыть свежий выпуск →', web_app: { url: pulsePageUrl() } }]] };
}

async function sendPulseMessage(chatId, text, keyboard = openPulseKeyboard()) {
  return softCall('sendMessage', { chat_id: chatId, text, reply_markup: keyboard });
}

/** Called by the existing bot poller before admin/support routing. */
export async function handlePulseBotCommand({ command, tokens = [], telegramUser, chatId }) {
  if (!telegramUser || !chatId) return false;
  const telegramId = String(telegramUser.id);
  const linked = db.prepare("SELECT user_id FROM identities WHERE provider = 'telegram' AND provider_user_id = ? LIMIT 1").get(telegramId)?.user_id || null;
  const startPulse = command === '/start' && tokens[1] === 'pulse';
  if (command === '/pulse' || startPulse) {
    const prefs = linked ? db.prepare('SELECT enabled, hour FROM pht_tg_prefs WHERE user_id = ?').get(linked) : null;
    await sendPulseMessage(
      chatId,
      linked
        ? `Свежий выпуск «Пульса PARAHUB» уже на столе.\n\nПусть дня: твоя серия, задания и ритм.\n${prefs?.enabled ? `Напоминания включены на ${String(prefs.hour).padStart(2, '0')}:00 МСК.` : 'Напоминания пока выключены. Включить: /pulse_on'}\n\nОтключить: /pulse_off`
        : '«Пульс PARAHUB» — твой ежедневный комикс-журнал за PHT.\n\nОткрой свежий выпуск и заряди пульс дня. Напоминания доступны пользователям, вошедшим в PARAHUB через Telegram.',
    );
    return true;
  }
  const on = command === '/pulse_on' || command === '/pulseon';
  const off = command === '/pulse_off' || command === '/pulseoff';
  if (on || off) {
    if (!linked) {
      await sendPulseMessage(chatId, 'Сначала откройте PARAHUB через Telegram, чтобы бот узнал вашу анкету. Потом снова отправьте /pulse_on.', { inline_keyboard: [[{ text: 'Открыть PARAHUB', web_app: { url: `${publicBase()}/app#/feed` } }]] });
      return true;
    }
    const existing = db.prepare('SELECT hour FROM pht_tg_prefs WHERE user_id = ?').get(linked);
    const at = now();
    db.prepare(
      `INSERT INTO pht_tg_prefs (user_id, enabled, hour, created_at, updated_at) VALUES (?,?,?,?,?)
       ON CONFLICT(user_id) DO UPDATE SET enabled=excluded.enabled, updated_at=excluded.updated_at`,
    ).run(linked, on ? 1 : 0, existing?.hour ?? 10, at, at);
    await sendPulseMessage(
      chatId,
      on
        ? `☀ Напоминания о «Пульсе» включены.\n\nОдин короткий выпуск в день, около ${String(existing?.hour ?? 10).padStart(2, '0')}:00 МСК. Время можно изменить в приложении на вкладке «Пульс».\n\nОтключить: /pulse_off`
        : 'Напоминания о «Пульсе» выключены. Включить снова: /pulse_on',
      on ? openPulseKeyboard() : undefined,
    );
    return true;
  }
  if (command === '/duo') {
    const duo = linked ? getDuoState(linked) : null;
    let text = '«Парный пульс» — семь дней по 15 PHT вдвоём. Пригласи друга в приложении: вкладка «Пульс» → «Парный пульс».';
    if (duo?.status === 'active') text = `Парный пульс с ${duo.partner?.name || 'другом'}:\nсегодня ${duo.today?.mine || 0}/${duo.target} PHT, у партнёра ${duo.today?.partner || 0}/${duo.target}.\nЗакрыто дней: ${duo.successfulDays} из ${duo.requiredDays}.`;
    if (duo?.status === 'pending') text = 'Твоё приглашение в «Парный пульс» уже готово. Открой «Пульс» и отправь ссылку другу.';
    await sendPulseMessage(chatId, text);
    return true;
  }
  return false;
}

function delivered(userId, kind, day) {
  return Boolean(db.prepare('SELECT 1 AS x FROM pht_tg_deliveries WHERE user_id = ? AND kind = ? AND day_key = ?').get(userId, kind, day));
}

function markDelivered(userId, kind, day, at) {
  db.prepare('INSERT OR IGNORE INTO pht_tg_deliveries (user_id, kind, day_key, sent_at) VALUES (?,?,?,?)').run(userId, kind, day, at);
}

/**
 * Minute tick: each user gets at most a morning nudge and (when a live streak
 * is at risk) an evening warning. Delivery records make restarts safe.
 */
export async function tickPhtTelegramReminders(at = now()) {
  if (!botToken()) return { checked: 0, sent: 0 };
  const day = mskDayKey(at);
  const hour = new Date(at + MSK_OFFSET).getUTCHours();
  const rows = db.prepare(
    `SELECT p.user_id, p.hour, p.enabled, i.provider_user_id AS telegram_id
       FROM pht_tg_prefs p JOIN identities i ON i.user_id = p.user_id AND i.provider = 'telegram'
      WHERE p.enabled = 1`,
  ).all();
  let sent = 0;
  for (const row of rows) {
    const charged = Boolean(db.prepare("SELECT 1 AS x FROM pht_ledger WHERE user_id = ? AND ref_key = ?").get(row.user_id, `daily_login:${day}`));
    if (charged) continue;
    let kind = null;
    let text = '';
    if (hour === row.hour && !delivered(row.user_id, 'daily', day)) {
      kind = 'daily';
      text = '☀ Новый выпуск «Пульса PARAHUB» уже вышел.\n\nЗабери пульс дня, посмотри задания и поймай ритм. Один заход — и серия растёт.';
    } else if (hour >= 20 && !delivered(row.user_id, 'streak_warn', day)) {
      const streak = db.prepare('SELECT * FROM pht_streaks WHERE user_id = ?').get(row.user_id);
      const yesterday = mskDayKey(at - 86_400_000);
      if (streak && streak.current >= 2 && streak.last_claim_day === yesterday) {
        kind = 'streak_warn';
        text = `⏳ Твоя серия ${streak.current} дней ещё жива.\n\nЗаряди пульс дня до полуночи по Москве — и завтра откроется новый день серии.`;
      }
    }
    if (!kind) continue;
    const result = await sendPulseMessage(row.telegram_id, text);
    if (result) {
      markDelivered(row.user_id, kind, day, at);
      sent += 1;
    }
  }
  return { checked: rows.length, sent };
}

let started = false;
let interval = null;

export function startPhtTelegramScheduler() {
  if (started || !botToken()) return false;
  started = true;
  interval = setInterval(() => {
    void tickPhtTelegramReminders().catch((error) => console.warn(`[pulse-bot] tick: ${error.message}`));
  }, 60_000);
  interval.unref?.();
  return true;
}
