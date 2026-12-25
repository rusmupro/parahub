import fs from 'node:fs';
import path from 'node:path';
import { db, publicUser, hasActiveSubscription } from './db.js';
import { referralStats, profileChecklist } from './referrals.js';
import { legalStatus } from './legal.js';
import { config } from '../config.js';

/**
 * Media URLs carry a version derived from the file itself, so a replaced video
 * never gets served from the browser cache under the old URL.
 */
function mediaVersion(kind, file) {
  try {
    const stat = fs.statSync(path.join(config.mediaDir, kind, file));
    return `${stat.size.toString(36)}${Math.floor(stat.mtimeMs).toString(36)}`;
  } catch {
    return '0';
  }
}

export function publicRules() {
  return {
    watchingIsFree: true,
    likesAreFree: config.monetization.likesAreFree,
    messagesRequireSubscription: config.monetization.messagesRequireSubscription,
    whoLikedMeIsPremium: config.monetization.whoLikedMeIsPremium,
    freeConversations: config.monetization.freeConversations,
    welcomeDays: config.monetization.welcomeDays,
    referralRewardDays: config.monetization.referralRewardDays,
    directSalesEnabled: config.monetization.directSalesEnabled,
  };
}

export function subscriptionView(sub) {
  if (!sub) return null;
  const plan = config.monetization.plans.find((p) => p.id === sub.plan_id) || null;
  const grantTitles = {
    welcome: 'Подарок за регистрацию',
    referral: 'Бонус за друга',
    promo_month: '1 месяц по промокоду',
    promo_quarter: '3 месяца по промокоду',
    promo_year: '1 год по промокоду',
    first: 'PARAHUB FIRST',
  };
  const lifetime = Boolean(sub.is_lifetime) || sub.plan_id === 'first';
  const daysLeft = lifetime ? null : Math.max(0, Math.ceil((sub.expires_at - Date.now()) / 86_400_000));
  return {
    id: sub.id,
    planId: sub.plan_id,
    planTitle: plan?.title || grantTitles[sub.plan_id] || sub.plan_id,
    status: sub.status,
    price: sub.price,
    currency: sub.currency,
    startedAt: sub.started_at,
    expiresAt: sub.expires_at,
    daysLeft,
    lifetime,
    active: sub.status === 'active' && (lifetime || sub.expires_at > Date.now()),
  };
}

export function meView(user) {
  const sub = hasActiveSubscription(user.id);
  const invitedBy = db
    .prepare(
      `SELECT r.reward_days, r.created_at, u.name AS referrer_name
         FROM referrals r JOIN users u ON u.id = r.referrer_id
        WHERE r.invitee_id = ?`,
    )
    .get(user.id);
  const videos = db
    .prepare('SELECT COUNT(*) AS c FROM videos WHERE user_id = ?')
    .get(user.id).c;
  const views = db
    .prepare('SELECT COUNT(*) AS c FROM views WHERE video_id IN (SELECT id FROM videos WHERE user_id = ?)')
    .get(user.id).c;
  return {
    user: {
      ...publicUser(user, null),
      email: user.email,
      lookingFor: user.looking_for,
      createdAt: user.created_at,
      profileCompleted: Boolean(user.profile_completed_at),
      isAdmin: Boolean(user.is_admin),
      showInReels: Boolean(user.featured_reels ?? 1),
      moderationStatus: user.moderation_status || 'approved',
    },
    subscription: subscriptionView(sub),
    stats: {
      likesReceived: db.prepare('SELECT COUNT(*) AS c FROM likes WHERE target_id = ?').get(user.id).c,
      likesGiven: db.prepare('SELECT COUNT(*) AS c FROM likes WHERE liker_id = ?').get(user.id).c,
      views,
      videos,
    },
    capabilities: {
      canWatch: true,
      canLike: true,
      canMessage: Boolean(sub),
      canSeeLikes: Boolean(sub),
    },
    referral: {
      code: user.ref_code,
      ...referralStats(user.id),
    },
    invitedBy: invitedBy
      ? {
          referrerName: invitedBy.referrer_name,
          rewardDays: config.monetization.referralRewardDays,
          rewarded: invitedBy.reward_days > 0,
          createdAt: invitedBy.created_at,
        }
      : null,
    profile: profileChecklist(user),
    identities: db
      .prepare('SELECT provider, email, name, avatar_url, created_at FROM identities WHERE user_id = ? ORDER BY created_at')
      .all(user.id)
      .map((row) => ({
        provider: row.provider,
        email: row.email || '',
        name: row.name || '',
        avatarUrl: row.avatar_url || null,
        createdAt: row.created_at,
      })),
    hasPassword: user.password_hash !== '!external-only',
    legal: legalStatus(user.id),
  };
}

export function videoView(row, viewerId) {
  if (!row) return null;
  const views = db.prepare('SELECT COUNT(*) AS c FROM views WHERE video_id = ?').get(row.id).c;
  return {
    id: row.id,
    url: `/media/videos/${row.file}?v=${mediaVersion('videos', row.file)}`,
    poster: row.poster
      ? `/media/posters/${row.poster}?v=${mediaVersion('posters', row.poster)}`
      : null,
    caption: row.caption,
    durationMs: row.duration_ms,
    createdAt: row.created_at,
    views,
    moderationStatus: row.moderation_status || 'approved',
    moderationNote: row.moderation_note || '',
  };
}

export function feedItemView(userRow, videoRow, viewerId) {
  const user = publicUser(userRow, viewerId);
  return {
    id: userRow.id,
    user,
    video: videoView(videoRow, viewerId),
    liked: Boolean(
      viewerId &&
        db.prepare('SELECT 1 AS x FROM likes WHERE liker_id = ? AND target_id = ?').get(viewerId, userRow.id),
    ),
  };
}

export function conversationView(row, viewerId) {
  const otherId = row.user_a === viewerId ? row.user_b : row.user_a;
  const other = db.prepare('SELECT * FROM users WHERE id = ?').get(otherId);
  const last = db
    .prepare('SELECT * FROM messages WHERE conversation_id = ? ORDER BY created_at DESC LIMIT 1')
    .get(row.id);
  const unread = db
    .prepare(
      'SELECT COUNT(*) AS c FROM messages WHERE conversation_id = ? AND sender_id != ? AND read_at IS NULL',
    )
    .get(row.id, viewerId).c;
  return {
    id: row.id,
    createdAt: row.created_at,
    lastMessageAt: row.last_message_at,
    partner: publicUser(other, viewerId),
    lastMessage: last
      ? {
          body: last.body,
          kind: last.kind || 'text',
          durationMs: last.duration_ms || 0,
          senderId: last.sender_id,
          createdAt: last.created_at,
          mine: last.sender_id === viewerId,
        }
      : null,
    unread,
  };
}

export function messageView(row, viewerId) {
  const kind = row.kind || 'text';
  const hasMedia = kind !== 'text' && Boolean(row.media_file);
  return {
    id: row.id,
    body: hasMedia ? '' : row.body,
    kind: hasMedia ? kind : 'text',
    mediaUrl: hasMedia ? `/api/messages/${row.id}/media` : null,
    durationMs: row.duration_ms || 0,
    senderId: row.sender_id,
    mine: row.sender_id === viewerId,
    createdAt: row.created_at,
    readAt: row.read_at,
  };
}
