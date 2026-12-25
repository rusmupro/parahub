import { db, uid, now, publicUser, hasActiveSubscription } from '../db.js';
import { config } from '../../config.js';
import { sendJson, readJson, notFound, badRequest, forbidden, HttpError } from '../http.js';
import { requireUser } from '../auth.js';
import { feedItemView, videoView, subscriptionView, publicRules } from '../serialize.js';
import { legalMeta } from '../legal.js';
import { globalAppUrl } from '../globalEntry.js';
import { notifyLikeReceived } from '../notifications.js';
import { citySlug } from '../cityPages.js';
import { SHOWCASE_CATEGORIES, SHOWCASE_CATEGORY_IDS } from '../showcase.js';
import { isBlockedBetween, hasBlocked } from '../safety.js';

export function registerFeedRoutes(router) {
  router.get('/api/meta', async ({ res, user }) => {
    const cities = db
      .prepare(
        `SELECT city, COUNT(*) AS c FROM users
          WHERE city IS NOT NULL AND city != '' AND moderation_status = 'approved'
          GROUP BY city ORDER BY c DESC, city`,
      )
      .all();
    sendJson(res, 200, {
      cities: cities.map((row) => ({ city: row.city, count: row.c, slug: citySlug(row.city) })),
      plans: config.monetization.plans,
      showcaseCategories: SHOWCASE_CATEGORIES,
      rules: publicRules(),
      legal: legalMeta(),
      fallbackUrl: globalAppUrl(),
      viewer: user ? { id: user.id, city: user.city } : null,
    });
  });

  router.get('/api/feed', async ({ res, url, user }) => {
    const limit = Math.min(
      config.limits.maxFeedPageSize,
      Math.max(1, Number(url.searchParams.get('limit')) || config.limits.feedPageSize),
    );
    const offset = Math.max(0, Number(url.searchParams.get('cursor')) || 0);
    const city = (url.searchParams.get('city') || '').trim();
    const gender = (url.searchParams.get('gender') || '').trim();
    const ageMin = Number(url.searchParams.get('ageMin')) || 18;
    const ageMax = Number(url.searchParams.get('ageMax')) || 99;
    const sort = url.searchParams.get('sort') || 'for-you';
    const activeToday = url.searchParams.get('activeToday') === '1';
    const mode = ['all', 'dating', 'business'].includes(url.searchParams.get('mode')) ? url.searchParams.get('mode') : 'all';
    const category = url.searchParams.get('category') || '';

    const where = [
      'u.age >= ?',
      'u.age <= ?',
      'u.discoverable = 1',
      "u.moderation_status = 'approved'",
      "v.moderation_status = 'approved'",
    ];
    const whereParams = [ageMin, ageMax];
    if (city) {
      where.push('u.city = ?');
      whereParams.push(city);
    }
    if (['male', 'female', 'other'].includes(gender)) {
      where.push('u.gender = ?');
      whereParams.push(gender);
    }
    if (activeToday) {
      where.push('u.last_seen_at >= ?');
      whereParams.push(Date.now() - 24 * 60 * 60 * 1000);
    }
    if (mode === 'dating') where.push("u.purpose IN ('dating','both')");
    if (mode === 'business') where.push("u.purpose IN ('business','both')");
    if (category && SHOWCASE_CATEGORY_IDS.includes(category)) {
      where.push('u.business_category = ?');
      whereParams.push(category);
    }
    if (user) {
      where.push('u.id != ?');
      whereParams.push(user.id);
      where.push(
        'NOT EXISTS (SELECT 1 FROM user_blocks ub WHERE (ub.blocker_id = ? AND ub.blocked_id = u.id) OR (ub.blocker_id = u.id AND ub.blocked_id = ?))',
      );
      whereParams.push(user.id, user.id);
      where.push(
        'NOT EXISTS (SELECT 1 FROM profile_skips ps WHERE ps.user_id = ? AND ps.target_id = u.id)',
      );
      whereParams.push(user.id);
    }

    // PHT visibility boosts go above the regular order but never bypass the
    // audience filters or moderation. After the boost expires the card simply
    // returns to its organic position.
    const boostedFirst = `CASE WHEN EXISTS (
      SELECT 1 FROM pht_boosts pb WHERE pb.user_id = u.id AND pb.expires_at > ?
    ) THEN 0 ELSE 1 END`;
    const orderParams = [Date.now()];
    let order;
    if (sort === 'new') {
      order = `${boostedFirst}, v.created_at DESC`;
    } else if (sort === 'popular') {
      order = `${boostedFirst}, likes_count DESC, views_count DESC`;
    } else {
      // likes weigh most, views less, freshness is a decaying bonus (up to ~120 for a new card)
      order = `${boostedFirst}, (likes_count * 3 + views_count * 0.05
                + 120.0 / (1.0 + (? - v.created_at) / 86400000.0)
                + CASE WHEN ? IS NOT NULL AND u.city = ? THEN 6 ELSE 0 END) DESC`;
      orderParams.push(Date.now(), user?.city ?? null, user?.city ?? null);
    }

    const rows = db
      .prepare(
        `SELECT u.*, v.id AS video_id, v.file, v.poster, v.caption, v.duration_ms, v.created_at AS video_created_at,
                (SELECT COUNT(*) FROM likes l WHERE l.target_id = u.id) AS likes_count,
                (SELECT COUNT(*) FROM views w WHERE w.video_id = v.id) AS views_count
           FROM users u
           JOIN videos v ON v.user_id = u.id AND v.is_primary = 1
          WHERE ${where.join(' AND ')}
          ORDER BY ${order}, u.id
          LIMIT ? OFFSET ?`,
      )
      .all(...whereParams, ...orderParams, limit, offset);

    const items = rows.map((row) =>
      feedItemView(
        row,
        {
          id: row.video_id,
          file: row.file,
          poster: row.poster,
          caption: row.caption,
          duration_ms: row.duration_ms,
          created_at: row.video_created_at,
        },
        user?.id,
      ),
    );

    // The viewer's own published profile is a separate first slide, labelled
    // «твоя анкета» in the interface. It is not part of the regular pagination
    // and is never used to recommend the person to themselves.
    if (offset === 0 && user) {
      const ownUser = db
        .prepare("SELECT * FROM users WHERE id = ? AND moderation_status = 'approved' AND discoverable = 1")
        .get(user.id);
      if (ownUser) {
        const ownVideo = db
          .prepare(
            `SELECT * FROM videos
              WHERE user_id = ? AND is_primary = 1 AND moderation_status = 'approved'
              ORDER BY created_at DESC LIMIT 1`,
          )
          .get(user.id);
        if (ownVideo) items.unshift({ ...feedItemView(ownUser, ownVideo, user.id), isOwn: true });
      }
    }

    sendJson(res, 200, {
      items,
      nextCursor: rows.length === limit ? String(offset + limit) : null,
      sort,
      mode,
      category,
      activeToday,
      total: countFeed(where, whereParams),
    });
  });

  // Small, public, PII-light projection of the real feed for the landing reel
  // rail. Only approved adult profiles with a primary moderated video appear;
  // bios, contacts, interests and viewer-specific state are intentionally omitted.
  router.get('/api/reels', async ({ res, url }) => {
    const limit = Math.min(12, Math.max(1, Math.floor(Number(url.searchParams.get('limit')) || 8)));
    const rows = db
      .prepare(
        `SELECT u.id AS profile_id, u.name AS profile_name, u.age AS profile_age, u.city AS profile_city,
                v.*
           FROM users u
           JOIN videos v ON v.user_id = u.id AND v.is_primary = 1
          WHERE u.age >= 18
            AND u.discoverable = 1
            AND u.moderation_status = 'approved'
            AND u.is_demo = 0
            AND u.featured_reels = 1
            AND u.name NOT LIKE 'Видео%Бот%'
            AND v.moderation_status = 'approved'
          ORDER BY v.created_at DESC
          LIMIT ?`,
      )
      .all(limit);
    const items = rows.map((row) => {
      const media = videoView(row);
      return {
        id: row.profile_id,
        name: row.profile_name,
        age: row.profile_age,
        city: row.profile_city || '',
        href: `/app#/u/${encodeURIComponent(row.profile_id)}`,
        video: { url: media.url, poster: media.poster || null, durationMs: media.durationMs || 0 },
      };
    });
    sendJson(res, 200, { items }, { 'Cache-Control': 'public, max-age=60, stale-while-revalidate=300' });
  });

  router.get('/api/profiles/:id', async ({ res, params, user }) => {
    const row = db.prepare('SELECT * FROM users WHERE id = ?').get(params.id);
    if (!row) throw notFound('Профиль не найден');
    if (user && user.id !== row.id && !user.is_admin && isBlockedBetween(user.id, row.id)) {
      throw notFound('Профиль не найден');
    }
    if (row.moderation_status !== 'approved' && user?.id !== row.id && !user?.is_admin) {
      throw notFound('Профиль не найден');
    }
    const video = db
      .prepare('SELECT * FROM videos WHERE user_id = ? ORDER BY is_primary DESC, created_at DESC LIMIT 1')
      .get(row.id);
    if (video && video.moderation_status !== 'approved' && user?.id !== row.id && !user?.is_admin) {
      throw notFound('Профиль не найден');
    }
    const liked = user
      ? Boolean(db.prepare('SELECT 1 AS x FROM likes WHERE liker_id = ? AND target_id = ?').get(user.id, row.id))
      : false;
    const likesYou = user
      ? Boolean(db.prepare('SELECT 1 AS x FROM likes WHERE liker_id = ? AND target_id = ?').get(row.id, user.id))
      : false;
    sendJson(res, 200, {
      user: publicUser(row, user?.id),
      video: videoView(video, user?.id),
      isSelf: user?.id === row.id,
      liked,
      likesYou,
      blocked: user ? hasBlocked(user.id, row.id) : false,
      capabilities: {
        canLike: Boolean(user),
        canMessage: Boolean(user) && Boolean(hasActiveSubscription(user.id)),
      },
    });
  });

  router.post('/api/likes/:id', async ({ res, params, user }) => {
    const me = requireUser(user);
    if (me.id === params.id) throw badRequest('Нельзя лайкнуть себя');
    const target = db.prepare('SELECT id, moderation_status FROM users WHERE id = ?').get(params.id);
    if (!target) throw notFound('Профиль не найден');
    if (target.moderation_status !== 'approved') throw notFound('Профиль не найден');
    if (isBlockedBetween(me.id, params.id)) throw forbidden('Пользователь недоступен');

    const existing = db
      .prepare('SELECT 1 AS x FROM likes WHERE liker_id = ? AND target_id = ?')
      .get(me.id, params.id);
    if (existing) {
      db.prepare('DELETE FROM likes WHERE liker_id = ? AND target_id = ?').run(me.id, params.id);
    } else {
      db.prepare('INSERT INTO likes (liker_id, target_id, created_at) VALUES (?,?,?)').run(
        me.id,
        params.id,
        now(),
      );
      void notifyLikeReceived(params.id, me);
    }
    sendJson(res, 200, {
      liked: !existing,
      likesCount: db.prepare('SELECT COUNT(*) AS c FROM likes WHERE target_id = ?').get(params.id).c,
      likesYou: Boolean(
        db.prepare('SELECT 1 AS x FROM likes WHERE liker_id = ? AND target_id = ?').get(params.id, me.id),
      ),
      free: config.monetization.likesAreFree,
    });
  });

  router.post('/api/presence', async ({ res, user }) => {
    const me = requireUser(user);
    const at = now();
    db.prepare('UPDATE users SET last_seen_at = ? WHERE id = ?').run(at, me.id);
    sendJson(res, 200, { online: true, lastSeenAt: at });
  });

  router.post('/api/skips/:id', async ({ res, params, user }) => {
    const me = requireUser(user);
    if (me.id === params.id) throw badRequest('Нельзя пропустить себя');
    const target = db.prepare('SELECT id, moderation_status FROM users WHERE id = ?').get(params.id);
    if (!target || target.moderation_status !== 'approved') throw notFound('Профиль не найден');
    if (isBlockedBetween(me.id, params.id)) throw forbidden('Пользователь недоступен');
    db.prepare('INSERT OR IGNORE INTO profile_skips (user_id, target_id, created_at) VALUES (?,?,?)').run(
      me.id,
      params.id,
      now(),
    );
    sendJson(res, 200, { skipped: true });
  });

  router.get('/api/likes/me', async ({ res, user }) => {
    const me = requireUser(user);
    if (config.monetization.whoLikedMeIsPremium && !hasActiveSubscription(me.id)) {
      // the paywall still shows *how many* people liked you — only not who
      const count = db.prepare('SELECT COUNT(*) AS c FROM likes WHERE target_id = ?').get(me.id).c;
      throw new HttpError(402, 'subscription_required', 'Список симпатий доступен по подписке PARAHUB+', {
        plans: config.monetization.plans,
        count,
      });
    }
    const rows = db
      .prepare(
        `SELECT u.*, l.created_at AS liked_at
           FROM likes l JOIN users u ON u.id = l.liker_id
          WHERE l.target_id = ? AND u.moderation_status = 'approved' ORDER BY l.created_at DESC`,
      )
      .all(me.id);
    sendJson(res, 200, {
      items: rows.map((row) => ({
        ...publicUser(row, me.id),
        likedAt: row.liked_at,
        likedBack: Boolean(row.liked),
      })),
    });
  });

  router.post('/api/videos/:id/view', async ({ req, res, params, user }) => {
    const video = db.prepare('SELECT * FROM videos WHERE id = ?').get(params.id);
    if (!video) throw notFound('Видео не найдено');
    if (video.moderation_status !== 'approved' && user?.id !== video.user_id && !user?.is_admin) {
      throw notFound('Видео не найдено');
    }
    const body = await readJson(req).catch(() => ({}));
    const watchedMs = Math.max(0, Math.min(600_000, Number(body.watchedMs) || 0));
    if (user) {
      const recent = db
        .prepare('SELECT 1 AS x FROM views WHERE viewer_id = ? AND video_id = ? AND created_at > ?')
        .get(user.id, video.id, now() - 30 * 60_000);
      if (!recent) {
        db.prepare('INSERT INTO views (id, viewer_id, video_id, watched_ms, created_at) VALUES (?,?,?,?,?)').run(
          uid(),
          user.id,
          video.id,
          watchedMs,
          now(),
        );
      }
    } else {
      db.prepare('INSERT INTO views (id, viewer_id, video_id, watched_ms, created_at) VALUES (?,?,?,?,?)').run(
        uid(),
        null,
        video.id,
        watchedMs,
        now(),
      );
    }
    sendJson(res, 200, {
      views: db.prepare('SELECT COUNT(*) AS c FROM views WHERE video_id = ?').get(video.id).c,
    });
  });

  router.get('/api/subscription', async ({ res, user }) => {
    const me = requireUser(user);
    sendJson(res, 200, { subscription: subscriptionView(hasActiveSubscription(me.id)) });
  });
}

function countFeed(where, params) {
  const row = db
    .prepare(
      `SELECT COUNT(*) AS c FROM users u
         JOIN videos v ON v.user_id = u.id AND v.is_primary = 1
        WHERE ${where.join(' AND ')}`,
    )
    .get(...params);
  return row.c;
}
