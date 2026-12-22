import { db, uid, now, makeRefCode } from '../db.js';
import { welcomeGift, attributeReferral } from '../referrals.js';
import { config } from '../../config.js';
import { HttpError, sendJson, readJson, unauthorized, conflict } from '../http.js';
import {
  hashPassword,
  verifyPassword,
  createSession,
  destroySession,
  validators,
  rateLimit,
} from '../auth.js';
import { meView, publicRules } from '../serialize.js';
import { findOrCreateExternalUser } from '../socialUsers.js';
import { verifyTelegramInitData } from '../telegramAuth.js';
import { legalMeta, legalStatus, legalConsentGiven, recordLegalAcceptance } from '../legal.js';
import { clearAdminSession } from '../adminAuth.js';

export function registerAuthRoutes(router) {
  router.post('/api/auth/register', async ({ req, res, ip }) => {
    rateLimit(`register:${ip}`, { limit: 30, windowMs: 10 * 60_000 });
    const body = await readJson(req);
    const email = validators.email(body.email);
    const password = validators.password(body.password);
    const name = validators.text(body.name, { min: 2, max: 40, field: 'Имя' });
    const age = validators.age(body.age);
    const city = validators.text(body.city, { min: 2, max: 60, field: 'Город' });
    const gender = ['female', 'male', 'other'].includes(body.gender) ? body.gender : 'other';
    const bio = validators.text(body.bio, { max: 300, field: 'О себе' });
    const signupSource = String(body.signupSource || '')
      .replace(/[\u0000-\u001f]/g, '')
      .trim()
      .slice(0, 60) || 'website';

    if (!legalConsentGiven(body.legal)) {
      throw new HttpError(
        400,
        'legal_required',
        'Нужно отдельно принять Пользовательское соглашение и Политику, дать согласие на обработку ПД и согласие на распространение данных в публичной анкете.',
        { legal: legalMeta() },
      );
    }

    if (db.prepare('SELECT 1 AS x FROM users WHERE email = ?').get(email)) {
      throw conflict('Этот e-mail уже зарегистрирован');
    }

    const id = uid();
    const at = now();
    const refCode = makeRefCode();
    db.prepare(
      `INSERT INTO users (id, email, password_hash, name, age, city, gender, bio, job, interests, looking_for, ref_code, moderation_status, created_at, last_seen_at, signup_source)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    ).run(
      id,
      email,
      hashPassword(password),
      name,
      age,
      city,
      gender,
      bio,
      '',
      '[]',
      'Общение',
      refCode,
      'pending',
      at,
      at,
      signupSource,
    );

    // signup gift: every new account starts with a free PARAHUB+ period
    welcomeGift(id);

    // referral programme: the inviter is rewarded once the invitee completes
    // their profile (video + "О себе") — see completeProfileIfReady().
    const referral = attributeReferral(body.ref, id);
    recordLegalAcceptance(id, {
      ip,
      userAgent: req.headers['user-agent'],
      source: 'register',
    });

    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
    createSession(res, id, req.headers['user-agent']);
    sendJson(res, 201, { ...meView(user), referralApplied: referral });
  });

  router.post('/api/auth/login', async ({ req, res, ip }) => {
    const body = await readJson(req);
    const email = validators.email(body.email);
    const password = String(body.password || '');
    rateLimit(`login:${ip}:${email}`, { limit: 8, windowMs: 5 * 60_000 });

    const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
    if (!user || !verifyPassword(password, user.password_hash)) {
      throw new HttpError(401, 'invalid_credentials', 'Неверный e-mail или пароль');
    }
    db.prepare('UPDATE users SET last_seen_at = ? WHERE id = ?').run(now(), user.id);
    createSession(res, user.id, req.headers['user-agent']);
    sendJson(res, 200, meView(user));
  });

  router.post('/api/auth/logout', async ({ req, res }) => {
    destroySession(req, res);
    clearAdminSession(req, res);
    sendJson(res, 200, { ok: true });
  });

  router.post('/api/auth/telegram', async ({ req, res, ip }) => {
    rateLimit(`telegram-auth:${ip}`, { limit: 30, windowMs: 60_000 });
    const botToken = process.env.TELEGRAM_BOT_TOKEN;
    if (!botToken) {
      throw new HttpError(503, 'telegram_auth_unavailable', 'Вход через Telegram пока не настроен');
    }
    const body = await readJson(req);
    const verified = verifyTelegramInitData(body.initData, botToken);
    if (!verified) {
      throw new HttpError(
        401,
        'telegram_invalid',
        'Не удалось проверить данные Telegram — откройте приложение через кнопку бота ещё раз.',
      );
    }

    const telegramUser = verified.user;
    const fullName = [telegramUser.first_name, telegramUser.last_name].filter(Boolean).join(' ').trim();
    const name = fullName || telegramUser.username || 'Друг';
    const refCode = /^ref_/i.test(verified.startParam || '') ? verified.startParam.slice(4) : '';
    const consentGiven = legalConsentGiven(body.legal);
    const existingIdentity = db
      .prepare('SELECT user_id FROM identities WHERE provider = ? AND provider_user_id = ?')
      .get('telegram', String(telegramUser.id));
    if (!consentGiven) {
      if (!existingIdentity || legalStatus(existingIdentity.user_id).needsAcceptance) {
        throw new HttpError(
          409,
          'legal_required',
          'Чтобы продолжить, примите Пользовательское соглашение и отдельно подтвердите согласия на обработку и распространение персональных данных.',
          { legal: existingIdentity ? legalStatus(existingIdentity.user_id) : legalMeta() },
        );
      }
    }
    const result = findOrCreateExternalUser({
      provider: 'telegram',
      providerUserId: String(telegramUser.id),
      name,
      avatarUrl: telegramUser.photo_url || null,
      gender: 'other',
    refCode,
    source: 'telegram',
    });
    if (consentGiven) {
      recordLegalAcceptance(result.user.id, {
        ip,
        userAgent: req.headers['user-agent'],
        source: 'telegram',
      });
    }

    createSession(res, result.user.id, req.headers['user-agent']);
    const fresh = db.prepare('SELECT * FROM users WHERE id = ?').get(result.user.id);
    sendJson(res, 200, {
      ...meView(fresh),
      telegramAuth: { created: Boolean(result.created), referralApplied: result.referral || null },
    });
  });

  router.get('/api/auth/me', async ({ res, user }) => {
    sendJson(
      res,
      200,
      user
        ? meView(user)
        : { user: null, subscription: null, plans: config.monetization.plans, rules: publicRules(), legal: legalMeta() },
    );
  });

  router.post('/api/legal/accept', async ({ req, res, user, ip }) => {
    if (!user) throw unauthorized();
    const body = await readJson(req);
    if (!legalConsentGiven(body.legal)) {
      throw new HttpError(
        400,
        'legal_required',
        'Нужно принять Пользовательское соглашение и отдельно подтвердить оба согласия.',
        { legal: legalStatus(user.id) },
      );
    }
    recordLegalAcceptance(user.id, {
      ip,
      userAgent: req.headers['user-agent'],
      source: 'legal_gate',
    });
    const fresh = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id);
    sendJson(res, 200, meView(fresh));
  });

  router.get('/api/plans', async ({ res }) => {
    sendJson(res, 200, { plans: config.monetization.plans, rules: publicRules() });
  });

  router.get('/api/health', async ({ res }) => {
    sendJson(res, 200, { ok: true, service: 'parahub', time: now() });
  });
}

export { unauthorized };
