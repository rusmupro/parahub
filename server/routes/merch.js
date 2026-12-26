import { db, uid, now } from '../db.js';
import { sendJson, readJson, badRequest, notFound, HttpError } from '../http.js';
import { requireUser, rateLimit } from '../auth.js';
import { phtBalance, spendPht, awardPht } from '../pht.js';
import { MERCH_ITEMS, merchItem, PRH_SYMBOL } from '../merch.js';

db.exec(`
  CREATE TABLE IF NOT EXISTS merch_orders (
    id             TEXT PRIMARY KEY,
    user_id        TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    item_id        TEXT NOT NULL,
    variant        TEXT NOT NULL DEFAULT '',
    payment_method TEXT NOT NULL CHECK(payment_method IN ('rub','prh')),
    price_rub      INTEGER NOT NULL,
    price_prh      INTEGER NOT NULL,
    status         TEXT NOT NULL DEFAULT 'reserved',
    payment_status TEXT NOT NULL DEFAULT 'unpaid',
    created_at     INTEGER NOT NULL,
    canceled_at    INTEGER
  );
  CREATE INDEX IF NOT EXISTS idx_merch_orders_user ON merch_orders(user_id, created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_merch_orders_status ON merch_orders(status, created_at DESC);
`);

function orderView(row) {
  const item = merchItem(row.item_id);
  return {
    id: row.id,
    number: `PH-M-${row.id.slice(0, 6).toUpperCase()}`,
    itemId: row.item_id,
    title: item?.title || row.item_id,
    image: item?.image || null,
    variant: row.variant,
    paymentMethod: row.payment_method,
    priceRub: row.price_rub,
    pricePrh: row.price_prh,
    status: row.status,
    paymentStatus: row.payment_status,
    createdAt: row.created_at,
    canceledAt: row.canceled_at || null,
    cancellable: row.status === 'reserved',
  };
}

function tokenWallet(userId) {
  if (!userId) return { symbol: PRH_SYMBOL, balance: null, internalUnit: 'PHT', rate: 1 };
  return { symbol: PRH_SYMBOL, balance: phtBalance(userId).balance, internalUnit: 'PHT', rate: 1 };
}

export function registerMerchRoutes(router) {
  router.get('/api/merch', async ({ res, user }) => {
    sendJson(res, 200, {
      collection: 'PARAHUB MERCH · Коллекция 01',
      status: 'soon',
      items: MERCH_ITEMS,
      token: tokenWallet(user?.id),
      note: 'PRH в магазине мерча — публичное имя внутренних баллов PHT. 1 PRH = 1 PHT. Это не криптовалюта и не деньги; токенная цена — отдельная лояльная цена, не курс к рублю.',
    });
  });

  router.get('/api/merch/orders', async ({ res, user }) => {
    const me = requireUser(user);
    const rows = db.prepare('SELECT * FROM merch_orders WHERE user_id = ? ORDER BY created_at DESC').all(me.id);
    sendJson(res, 200, { items: rows.map(orderView), token: tokenWallet(me.id) });
  });

  router.post('/api/merch/orders', async ({ req, res, user }) => {
    const me = requireUser(user);
    rateLimit(`merch-order:${me.id}`, { limit: 20, windowMs: 60 * 60_000 });
    const body = await readJson(req);
    const item = merchItem(body.itemId);
    if (!item) throw badRequest('Позиция мерча не найдена', 'merch_item_unknown');
    const variant = String(body.variant || '');
    if (!item.variants.includes(variant)) throw badRequest('Выберите доступный вариант', 'merch_variant_invalid');
    const paymentMethod = body.paymentMethod;
    if (!['rub', 'prh'].includes(paymentMethod)) throw badRequest('Выберите способ оплаты', 'merch_payment_invalid');
    const id = uid();
    const createdAt = now();
    const existing = db
      .prepare("SELECT id FROM merch_orders WHERE user_id = ? AND item_id = ? AND variant = ? AND status = 'reserved'")
      .get(me.id, item.id, variant);
    if (existing) {
      throw new HttpError(409, 'merch_already_reserved', 'Эта позиция уже есть в твоих бронях');
    }
    if (paymentMethod === 'prh') {
      const balance = phtBalance(me.id).balance;
      if (balance < item.pricePrh) {
        throw new HttpError(
          400,
          'prh_insufficient',
          `Недостаточно PRH: нужно ${item.pricePrh}, на балансе ${balance}`,
        );
      }
      spendPht(
        me.id,
        item.pricePrh,
        'merch',
        `merch:${id}`,
        `Мерч: ${item.title} (${variant})`,
        () => {
          db.prepare(
            `INSERT INTO merch_orders
               (id, user_id, item_id, variant, payment_method, price_rub, price_prh, status, payment_status, created_at)
             VALUES (?,?,?,?,'prh',?,?,'reserved','paid',?)`,
          ).run(id, me.id, item.id, variant, item.priceRub, item.pricePrh, createdAt);
          return { orderId: id };
        },
        createdAt,
      );
    } else {
      db.prepare(
        `INSERT INTO merch_orders
           (id, user_id, item_id, variant, payment_method, price_rub, price_prh, status, payment_status, created_at)
         VALUES (?,?,?,?,'rub',?,?,'reserved','unpaid',?)`,
      ).run(id, me.id, item.id, variant, item.priceRub, item.pricePrh, createdAt);
    }
    const order = orderView(db.prepare('SELECT * FROM merch_orders WHERE id = ?').get(id));
    sendJson(res, 201, {
      order,
      token: tokenWallet(me.id),
      message:
        paymentMethod === 'prh'
          ? 'Оплачено токенами PRH. Заказ ждёт запуска коллекции.'
          : 'Бронь оформлена. Оплата в рублях — при запуске коллекции.',
    });
  });

  router.delete('/api/merch/orders/:id', async ({ res, params, user }) => {
    const me = requireUser(user);
    const row = db.prepare('SELECT * FROM merch_orders WHERE id = ?').get(params.id);
    if (!row || row.user_id !== me.id) throw notFound('Заказ не найден');
    if (row.status !== 'reserved') throw new HttpError(409, 'merch_order_not_cancellable', 'Заказ уже отменён');
    const at = now();
    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare("UPDATE merch_orders SET status = 'canceled', payment_status = ?, canceled_at = ? WHERE id = ?").run(
        row.payment_method === 'prh' ? 'refunded' : 'canceled',
        at,
        row.id,
      );
      if (row.payment_method === 'prh') {
        awardPht(
          me.id,
          row.price_prh,
          'merch_refund',
          `merch-refund:${row.id}`,
          `Возврат PRH за отменённый мерч: ${row.item_id}`,
          at,
        );
      }
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
    sendJson(res, 200, {
      ok: true,
      refunded: row.payment_method === 'prh' ? row.price_prh : 0,
      token: tokenWallet(me.id),
    });
  });
}
