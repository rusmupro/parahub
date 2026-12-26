import { db, uid, now } from '../db.js';
import { config, getPlan } from '../../config.js';
import { sendJson, readJson, badRequest, notFound, HttpError } from '../http.js';
import { requireUser, rateLimit } from '../auth.js';
import { subscriptionView } from '../serialize.js';
import { hasActiveSubscription } from '../db.js';
import { referralStats, referralLinks, referralEventStats } from '../referrals.js';
import { redeemPromoCode } from '../promoCodes.js';

export function registerBillingRoutes(router) {
  router.post('/api/billing/checkout', async ({ req, res, user }) => {
    const me = requireUser(user);
    rateLimit(`checkout:${me.id}`, { limit: 10, windowMs: 60_000 });
    if (!config.monetization.directSalesEnabled) {
      throw new HttpError(
        403,
        'direct_sales_disabled',
        'Прямая оплата сейчас недоступна — откройте PARAHUB+ по промокоду или пригласите друга.',
      );
    }
    const body = await readJson(req);
    const plan = getPlan(body.planId);
    if (!plan) throw badRequest('Неизвестный тариф', 'unknown_plan');

    const existing = hasActiveSubscription(me.id);
    if (existing && existing.is_lifetime) {
      throw new HttpError(409, 'lifetime_active', 'У вас уже PARAHUB FIRST — бессрочная подписка');
    }
    const startedAt = now();
    // Buying while active stacks the remaining time instead of resetting it.
    const base = existing && existing.expires_at > startedAt ? existing.expires_at : startedAt;
    const expiresAt = base + plan.days * 86_400_000;

    if (existing) {
      db.prepare("UPDATE subscriptions SET status = 'superseded' WHERE id = ?").run(existing.id);
    }
    const id = uid();
    db.prepare(
      `INSERT INTO subscriptions (id, user_id, plan_id, price, currency, provider, status, started_at, expires_at, created_at)
       VALUES (?,?,?,?,'RUB','demo','active',?,?,?)`,
    ).run(id, me.id, plan.id, plan.price, startedAt, expiresAt, startedAt);

    sendJson(res, 201, {
      subscription: subscriptionView(db.prepare('SELECT * FROM subscriptions WHERE id = ?').get(id)),
      receipt: {
        id: `ph_${id.slice(0, 12)}`,
        planId: plan.id,
        amount: plan.price,
        currency: 'RUB',
        status: 'paid',
        provider: 'demo',
        paidAt: startedAt,
      },
      capabilities: { canMessage: true, canSeeLikes: true },
    });
  });

  router.post('/api/billing/cancel', async ({ res, user }) => {
    const me = requireUser(user);
    const sub = hasActiveSubscription(me.id);
    if (!sub) throw notFound('Активной подписки нет');
    if (sub.is_lifetime) {
      throw new HttpError(400, 'lifetime_not_cancelable', 'PARAHUB FIRST — бессрочная подписка, её нельзя отменить');
    }
    db.prepare("UPDATE subscriptions SET status = 'canceled' WHERE id = ?").run(sub.id);
    sendJson(res, 200, {
      subscription: subscriptionView({ ...sub, status: 'canceled' }),
      note: 'Доступ сохранится до конца оплаченного периода',
    });
  });

  router.get('/api/billing/plans', async ({ res }) => {
    sendJson(res, 200, {
      plans: config.monetization.plans,
      currency: 'RUB',
      directSalesEnabled: config.monetization.directSalesEnabled,
    });
  });

  router.post('/api/billing/promo', async ({ req, res, user }) => {
    const me = requireUser(user);
    rateLimit(`promo:${me.id}`, { limit: 12, windowMs: 600_000 });
    const body = await readJson(req);
    const result = redeemPromoCode(me.id, body.code);
    sendJson(res, 200, {
      subscription: subscriptionView(result.subscription),
      promo: { code: result.code.code, kind: result.code.kind, label: result.code.label },
      capabilities: { canMessage: true, canSeeLikes: true },
    });
  });

  router.get('/api/referrals', async ({ req, res, user }) => {
    const me = requireUser(user);
    sendJson(res, 200, {
      code: me.ref_code,
      ...referralLinks(req, me.ref_code),
      ...referralEventStats(me.id),
      ...referralStats(me.id),
    });
  });

  router.get('/api/billing/receipts', async ({ res, user }) => {
    const me = requireUser(user);
    const rows = db
      .prepare('SELECT * FROM subscriptions WHERE user_id = ? ORDER BY created_at DESC LIMIT 20')
      .all(me.id);
    sendJson(res, 200, {
      items: rows.map((row) => ({
        id: row.id,
        planId: row.plan_id,
        amount: row.price,
        currency: row.currency,
        isLifetime: Boolean(row.is_lifetime),
        status: row.status,
        createdAt: row.created_at,
        expiresAt: row.expires_at,
      })),
    });
  });
}

export { HttpError };
