import { sendJson, readJson } from '../http.js';
import { requireUser, rateLimit, validators } from '../auth.js';
import {
  getPhtState,
  claimPhtQuest,
  savePhtAnswer,
  startPhtRhythm,
  finishPhtRhythm,
  buyPhtBoost,
  buyPhtCosmetic,
  equipPhtCosmetic,
  buyPhtSecondChance,
  sendPhtGift,
  phtAdminOverview,
} from '../pht.js';
import { requireAdminUnlocked } from '../adminAuth.js';

export function registerPhtRoutes(router) {
  router.get('/api/pht/state', async ({ res, user }) => {
    const me = requireUser(user);
    sendJson(res, 200, getPhtState(me.id));
  });

  router.post('/api/pht/claim', async ({ req, res, user }) => {
    const me = requireUser(user);
    rateLimit(`pht-claim:${me.id}`, { limit: 40, windowMs: 60_000 });
    const body = await readJson(req);
    sendJson(res, 200, claimPhtQuest(me.id, String(body.quest || '')));
  });

  router.post('/api/pht/answer', async ({ req, res, user }) => {
    const me = requireUser(user);
    rateLimit(`pht-answer:${me.id}`, { limit: 12, windowMs: 60_000 });
    const body = await readJson(req);
    sendJson(res, 200, savePhtAnswer(me.id, validators.text(body.text, { min: 2, max: 280, field: 'Ответ' })));
  });

  router.post('/api/pht/rhythm/start', async ({ res, user }) => {
    const me = requireUser(user);
    rateLimit(`pht-rhythm:${me.id}`, { limit: 20, windowMs: 60_000 });
    sendJson(res, 200, startPhtRhythm(me.id));
  });

  router.post('/api/pht/rhythm/finish', async ({ req, res, user }) => {
    const me = requireUser(user);
    rateLimit(`pht-rhythm-finish:${me.id}`, { limit: 20, windowMs: 60_000 });
    const body = await readJson(req);
    sendJson(res, 200, finishPhtRhythm(me.id, String(body.sessionId || ''), body.taps));
  });

  router.post('/api/pht/shop/boost', async ({ req, res, user }) => {
    const me = requireUser(user);
    rateLimit(`pht-shop:${me.id}`, { limit: 40, windowMs: 60_000 });
    const body = await readJson(req);
    sendJson(res, 200, buyPhtBoost(me.id, String(body.plan || '')));
  });

  router.post('/api/pht/shop/cosmetic', async ({ req, res, user }) => {
    const me = requireUser(user);
    rateLimit(`pht-shop:${me.id}`, { limit: 40, windowMs: 60_000 });
    const body = await readJson(req);
    sendJson(res, 200, buyPhtCosmetic(me.id, String(body.itemId || '')));
  });

  router.post('/api/pht/shop/equip', async ({ req, res, user }) => {
    const me = requireUser(user);
    rateLimit(`pht-shop:${me.id}`, { limit: 60, windowMs: 60_000 });
    const body = await readJson(req);
    const itemId = body.itemId ? String(body.itemId) : null;
    const slot = ['frame', 'badge', 'highlight'].includes(body.slot) ? body.slot : null;
    sendJson(res, 200, equipPhtCosmetic(me.id, itemId, slot));
  });

  router.post('/api/pht/shop/second-chance', async ({ res, user }) => {
    const me = requireUser(user);
    rateLimit(`pht-shop:${me.id}`, { limit: 40, windowMs: 60_000 });
    sendJson(res, 200, buyPhtSecondChance(me.id));
  });

  router.post('/api/pht/gifts/send', async ({ req, res, user }) => {
    const me = requireUser(user);
    rateLimit(`pht-gifts:${me.id}`, { limit: 20, windowMs: 60_000 });
    const body = await readJson(req);
    sendJson(res, 200, sendPhtGift(me.id, String(body.recipientId || ''), String(body.giftId || '')));
  });

  router.get('/api/admin/pht', async ({ req, res, user }) => {
    requireAdminUnlocked(req, user);
    sendJson(res, 200, phtAdminOverview());
  });
}
