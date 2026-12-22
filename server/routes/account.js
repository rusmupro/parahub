import { sendJson, readJson } from '../http.js';
import { requireUser, rateLimit } from '../auth.js';
import { meView } from '../serialize.js';
import { createAccountMergeCode, mergeAccountsByCode } from '../accountMerge.js';

export function registerAccountRoutes(router) {
  router.post('/api/account/merge-code', async ({ res, user, ip }) => {
    const me = requireUser(user);
    rateLimit(`merge-code:ip:${ip}`, { limit: 30, windowMs: 10 * 60_000 });
    rateLimit(`merge-code:user:${me.id}`, { limit: 10, windowMs: 10 * 60_000 });
    sendJson(res, 200, createAccountMergeCode(me.id));
  });

  router.post('/api/account/merge', async ({ req, res, user, ip }) => {
    const me = requireUser(user);
    rateLimit(`merge-redeem:ip:${ip}`, { limit: 20, windowMs: 10 * 60_000 });
    rateLimit(`merge-redeem:user:${me.id}`, { limit: 8, windowMs: 10 * 60_000 });
    const body = await readJson(req);
    const primary = mergeAccountsByCode({ code: body.code, secondaryId: me.id });
    sendJson(res, 200, { ...meView(primary), merged: true });
  });
}
