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
  invitePhtDuo,
  acceptPhtDuo,
  cancelPhtDuo,
  setPhtFeaturedCover,
} from '../pht.js';
import { requireAdminUnlocked } from '../adminAuth.js';
import { telegramPulseSettings, setTelegramPulseSettings } from '../pulseTelegram.js';
import { renderPhtShareCard } from '../pulseCard.js';
import { getPhtMatchState, getMyPhtMatch, savePhtMatch, PHT_MATCH_QUESTIONS } from '../pulseMatch.js';

export function registerPhtRoutes(router) {
  router.get('/api/pht/state', async ({ res, user }) => {
    const me = requireUser(user);
    sendJson(res, 200, { ...getPhtState(me.id), telegram: telegramPulseSettings(me.id), match: getMyPhtMatch(me.id) });
  });

  router.get('/api/pht/match/new', async ({ res, user }) => {
    requireUser(user);
    sendJson(res, 200, { code: null, isCreator: false, creator: null, questions: PHT_MATCH_QUESTIONS, myAnswers: null, result: null, responses: [] });
  });

  router.get('/api/pht/match/:code', async ({ res, params, user }) => {
    const me = requireUser(user);
    sendJson(res, 200, getPhtMatchState(me.id, params.code));
  });

  router.post('/api/pht/match/:code/answer', async ({ req, res, params, user }) => {
    const me = requireUser(user);
    rateLimit(`pht-match:${me.id}`, { limit: 30, windowMs: 60_000 });
    const body = await readJson(req);
    sendJson(res, 200, savePhtMatch(me.id, params.code === 'new' ? null : params.code, body.answers));
  });

  router.get('/api/pht/share-card.png', async ({ res, url }) => {
    const buffer = renderPhtShareCard({
      type: url.searchParams.get('type') || 'rhythm',
      hits: url.searchParams.get('hits'),
      total: url.searchParams.get('total'),
      reward: url.searchParams.get('reward'),
      streak: url.searchParams.get('streak'),
      percent: url.searchParams.get('percent'),
      matches: url.searchParams.get('matches'),
      total: url.searchParams.get('total'),
      days: url.searchParams.get('days'),
      name: url.searchParams.get('name'),
      issue: url.searchParams.get('issue'),
      title: url.searchParams.get('title'),
      description: url.searchParams.get('description'),
    });
    res.writeHead(200, {
      'Content-Type': 'image/png',
      'Content-Length': buffer.length,
      'Cache-Control': 'public, max-age=3600',
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(buffer);
  });

  router.post('/api/pht/telegram', async ({ req, res, user }) => {
    const me = requireUser(user);
    rateLimit(`pht-tg:${me.id}`, { limit: 30, windowMs: 60_000 });
    const body = await readJson(req);
    const current = telegramPulseSettings(me.id);
    sendJson(res, 200, setTelegramPulseSettings(me.id, { enabled: body.enabled === true, hour: body.hour ?? current.hour }));
  });

  router.post('/api/pht/duo/invite', async ({ res, user }) => {
    const me = requireUser(user);
    rateLimit(`pht-duo:${me.id}`, { limit: 20, windowMs: 60_000 });
    sendJson(res, 200, invitePhtDuo(me.id));
  });

  router.post('/api/pht/duo/accept', async ({ req, res, user }) => {
    const me = requireUser(user);
    rateLimit(`pht-duo:${me.id}`, { limit: 20, windowMs: 60_000 });
    const body = await readJson(req);
    const duo = acceptPhtDuo(me.id, body.code);
    sendJson(res, 200, { duo, state: { ...getPhtState(me.id), telegram: telegramPulseSettings(me.id) } });
  });

  router.post('/api/pht/duo/cancel', async ({ res, user }) => {
    const me = requireUser(user);
    rateLimit(`pht-duo:${me.id}`, { limit: 20, windowMs: 60_000 });
    sendJson(res, 200, cancelPhtDuo(me.id));
  });

  router.post('/api/pht/trophies/feature', async ({ req, res, user }) => {
    const me = requireUser(user);
    rateLimit(`pht-trophy:${me.id}`, { limit: 30, windowMs: 60_000 });
    const body = await readJson(req);
    const itemId = body.itemId ? String(body.itemId) : null;
    const result = setPhtFeaturedCover(me.id, itemId);
    sendJson(res, 200, result);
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
