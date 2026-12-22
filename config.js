/**
 * PARAHUB — product rules in one place.
 *
 * Core principle of the product:
 *   - watching the video feed is free and unlimited
 *   - liking is free and unlimited
 *   - writing messages requires an active subscription
 */

import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));

export const config = {
  root,
  dataDir: process.env.PARAHUB_DATA_DIR || path.join(root, 'data'),
  mediaDir: path.join(process.env.PARAHUB_DATA_DIR || path.join(root, 'data'), 'media'),
  publicDir: path.join(root, 'public'),
  port: Number(process.env.PORT || 4310),
  host: process.env.HOST || '127.0.0.1',

  session: {
    cookieName: 'ph_session',
    ttlMs: 1000 * 60 * 60 * 24 * 30,
  },

  limits: {
    // camera recordings only: 10 seconds of WebM at ~2.5 Mbit/s
    maxUploadBytes: 40 * 1024 * 1024,
    maxVideoSeconds: 10,
    maxVoiceSeconds: 60,
    maxCircleSeconds: 60,
    maxVoiceBytes: 16 * 1024 * 1024,
    maxCircleBytes: 48 * 1024 * 1024,
    maxMessageLength: 1000,
    feedPageSize: 6,
    maxFeedPageSize: 20,
  },

  /** Monetization. Everything below is editable without touching the API layer. */
  monetization: {
    // Message sending is strictly subscription-only. Kept as a knob for A/B tests.
    messagesRequireSubscription: true,
    // Likes are free for every registered user, including without a subscription.
    likesAreFree: true,
    // Seeing who liked you is a subscription perk.
    whoLikedMeIsPremium: true,
    // A free user can start this many conversations before the paywall kicks in
    // (0 = the composer is always locked).
    freeConversations: 0,
    // Direct ruble checkout/renewal is hidden and refused. PARAHUB+ is opened
    // by promo codes or referral rewards; set PARAHUB_DIRECT_SALES=1 to restore
    // the preserved demo checkout without touching the API layer.
    directSalesEnabled: process.env.PARAHUB_DIRECT_SALES === '1',
    // Welcome gift: every newly registered account gets PARAHUB+ free for this
    // many days. It stacks with paid plans and referral bonuses.
    welcomeDays: 7,
    // Referral bonus: the inviter gets a free week once the invitee completes
    // the profile (adds a video visit card and writes "О себе").
    referralRewardDays: 7,
    plans: [
      {
        id: 'week',
        title: 'Неделя',
        price: 299,
        oldPrice: 399,
        days: 7,
        perMonth: '299 ₽ / нед',
        badge: null,
        perks: ['Неограниченные сообщения', 'Кто меня лайкнул'],
      },
      {
        id: 'month',
        title: 'Месяц',
        price: 899,
        oldPrice: 1490,
        days: 30,
        perMonth: '899 ₽ / мес',
        badge: 'Выбор 78%',
        perks: [
          'Неограниченные сообщения',
          'Кто меня лайкнул',
          'Приоритет в ленте',
          'Бейдж PARAHUB+',
        ],
      },
      {
        id: 'year',
        title: 'Год',
        price: 4990,
        oldPrice: 10788,
        days: 365,
        perMonth: '416 ₽ / мес',
        badge: '−54%',
        perks: [
          'Неограниченные сообщения',
          'Кто меня лайкнул',
          'Приоритет в ленте',
          'Бейдж PARAHUB+',
          'Невидимый режим',
        ],
      },
    ],
  },
};

export function getPlan(planId) {
  return config.monetization.plans.find((p) => p.id === planId) || null;
}
