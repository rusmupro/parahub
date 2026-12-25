import fs from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { db, uid, now } from '../db.js';
import { config } from '../../config.js';
import { sendJson, readJson, badRequest, notFound, HttpError } from '../http.js';
import { requireUser, validators } from '../auth.js';
import { meView, videoView } from '../serialize.js';
import { completeProfileIfReady } from '../referrals.js';
import { notifyTelegramVideoPending } from '../adminBot.js';
import { SHOWCASE_PURPOSES, SHOWCASE_CATEGORY_IDS, validBusinessLink } from '../showcase.js';

const VIDEO_TYPES = {
  // camera-only product: MediaRecorder produces WebM, files can't be uploaded from disk
  'video/webm': 'webm',
};

export function registerProfileRoutes(router) {
  router.patch('/api/me', async ({ req, res, user }) => {
    const me = requireUser(user);
    const body = await readJson(req);

    const fields = [];
    const values = [];
    if (body.name !== undefined) {
      fields.push('name = ?');
      values.push(validators.text(body.name, { min: 2, max: 40, field: 'Имя' }));
    }
    if (body.age !== undefined) {
      fields.push('age = ?');
      values.push(validators.age(body.age));
    }
    if (body.city !== undefined) {
      fields.push('city = ?');
      values.push(validators.text(body.city, { min: 2, max: 60, field: 'Город' }));
    }
    if (body.bio !== undefined) {
      fields.push('bio = ?');
      values.push(validators.text(body.bio, { max: 300, field: 'О себе' }));
    }
    if (body.job !== undefined) {
      fields.push('job = ?');
      values.push(validators.text(body.job, { max: 80, field: 'Работа' }));
    }
    if (body.purpose !== undefined) {
      const purpose = String(body.purpose || '').trim();
      if (!SHOWCASE_PURPOSES.includes(purpose)) throw badRequest('Некорректная цель анкеты');
      fields.push('purpose = ?');
      values.push(purpose);
    }
    if (body.businessTitle !== undefined) {
      fields.push('business_title = ?');
      values.push(validators.text(body.businessTitle, { max: 80, field: 'Дело или навык' }));
    }
    if (body.businessAbout !== undefined) {
      fields.push('business_about = ?');
      values.push(validators.text(body.businessAbout, { max: 300, field: 'О деле' }));
    }
    if (body.businessCategory !== undefined) {
      const category = String(body.businessCategory || '').trim();
      if (category && !SHOWCASE_CATEGORY_IDS.includes(category)) throw badRequest('Некорректная категория витрины');
      fields.push('business_category = ?');
      values.push(category || null);
    }
    if (body.businessLink !== undefined) {
      fields.push('business_link = ?');
      values.push(validBusinessLink(body.businessLink));
    }
    if (body.gender !== undefined) {
      if (!['female', 'male', 'other'].includes(body.gender)) throw badRequest('Некорректный пол');
      fields.push('gender = ?');
      values.push(body.gender);
    }
    if (body.lookingFor !== undefined) {
      fields.push('looking_for = ?');
      values.push(validators.text(body.lookingFor, { max: 40, field: 'Цель знакомства' }));
    }
    if (body.interests !== undefined) {
      if (!Array.isArray(body.interests) || body.interests.length > 8) {
        throw badRequest('Интересы: до 8 пунктов');
      }
      const interests = body.interests
        .map((item) => validators.text(item, { max: 24, field: 'Интерес' }))
        .filter(Boolean);
      fields.push('interests = ?');
      values.push(JSON.stringify(interests));
    }
    if (body.showInReels !== undefined) {
      if (typeof body.showInReels !== 'boolean') throw badRequest('Некорректная настройка показа на главной');
      fields.push('featured_reels = ?');
      values.push(body.showInReels ? 1 : 0);
    }

    if (fields.length) {
      db.prepare(`UPDATE users SET ${fields.join(', ')} WHERE id = ?`).run(...values, me.id);
    }
    const referralReward = completeProfileIfReady(me.id);
    sendJson(res, 200, {
      ...meView(db.prepare('SELECT * FROM users WHERE id = ?').get(me.id)),
      referralReward: referralReward?.rewarded ? referralReward : null,
    });
  });

  router.get('/api/me/video', async ({ res, user }) => {
    const me = requireUser(user);
    const video = db
      .prepare('SELECT * FROM videos WHERE user_id = ? ORDER BY is_primary DESC, created_at DESC LIMIT 1')
      .get(me.id);
    sendJson(res, 200, { video: videoView(video, me.id) });
  });

  /**
   * Camera capture endpoint: POST /api/me/video?duration=9.8 with Content-Type: video/webm
   * and X-PARAHUB-Source: camera. MP4 files and anything else are rejected — the feed is
   * supposed to contain only self-recorded videos.
   */
  router.post('/api/me/video', async ({ req, res, user, url }) => {
    const me = requireUser(user);
    const contentType = String(req.headers['content-type'] || '').split(';')[0].trim();
    const ext = VIDEO_TYPES[contentType];
    if (!ext) {
      throw new HttpError(
        415,
        'camera_only',
        'PARAHUB принимает только видео, записанные с камеры. Загрузка файлов недоступна.',
      );
    }
    if (String(req.headers['x-parahub-source'] || '').toLowerCase() !== 'camera') {
      throw new HttpError(415, 'camera_only', 'Видео должно быть записано с камеры');
    }

    const declared = Number(req.headers['content-length']);
    if (!Number.isFinite(declared) || declared <= 0) throw badRequest('Не указан размер файла');
    if (declared > config.limits.maxUploadBytes) {
      throw new HttpError(413, 'file_too_large', 'Файл больше 40 МБ');
    }

    const durationSec = Number(url.searchParams.get('duration')) || 0;
    if (durationSec > config.limits.maxVideoSeconds + 1) {
      throw badRequest(`Видео должно быть не длиннее ${config.limits.maxVideoSeconds} секунд`);
    }
    const caption = validators.text(url.searchParams.get('caption'), { max: 120, field: 'Подпись' });

    const videosDir = path.join(config.mediaDir, 'videos');
    fs.mkdirSync(videosDir, { recursive: true });
    const tmp = path.join(videosDir, `.upload-${uid()}.part`);
    const finalName = `${me.id}-${uid()}.${ext}`;
    const finalPath = path.join(videosDir, finalName);

    let written = 0;
    try {
      const out = fs.createWriteStream(tmp);
      await pipeline(
        req,
        async function* count(source) {
          for await (const chunk of source) {
            written += chunk.length;
            if (written > config.limits.maxUploadBytes) {
              throw new HttpError(413, 'file_too_large', 'Файл больше 120 МБ');
            }
            yield chunk;
          }
        },
        out,
      );
    } catch (error) {
      await fs.promises.rm(tmp, { force: true });
      throw error;
    }
    if (written < 1024) {
      await fs.promises.rm(tmp, { force: true });
      throw badRequest('Файл слишком мал или повреждён');
    }

    const head = Buffer.alloc(16);
    const fd = await fs.promises.open(tmp, 'r');
    try {
      await fd.read(head, 0, 16, 0);
    } finally {
      await fd.close();
    }
    const isMp4 = head.subarray(4, 8).toString('latin1') === 'ftyp';
    const isWebm = head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3;
    if ((ext === 'mp4' && !isMp4) || (ext === 'webm' && !isWebm)) {
      await fs.promises.rm(tmp, { force: true });
      throw badRequest('Содержимое файла не похоже на видео');
    }

    await fs.promises.rename(tmp, finalPath);

    const previous = db.prepare('SELECT * FROM videos WHERE user_id = ?').all(me.id);
    db.prepare('UPDATE videos SET is_primary = 0 WHERE user_id = ?').run(me.id);
  const id = uid();
  db.prepare(
    `INSERT INTO videos
       (id, user_id, file, poster, caption, duration_ms, is_primary, moderation_status, created_at)
     VALUES (?,?,?,?,?,?,1,'pending',?)`,
  ).run(id, me.id, finalName, null, caption, Math.round(durationSec * 1000), now());

    for (const row of previous) {
      db.prepare('DELETE FROM videos WHERE id = ?').run(row.id);
      fs.promises.rm(path.join(videosDir, row.file), { force: true }).catch(() => {});
    }

    const profileReward = completeProfileIfReady(me.id);
    sendJson(res, 201, {
      video: videoView(db.prepare('SELECT * FROM videos WHERE id = ?').get(id), me.id),
      referralReward: profileReward?.rewarded ? profileReward : null,
      profileCompleted: Boolean(
        db.prepare('SELECT profile_completed_at FROM users WHERE id = ?').get(me.id).profile_completed_at,
      ),
    });
    // New uploads wait for the owner’s decision and are pushed to a linked
    // Telegram admin immediately, in addition to the queue in the dashboard.
    notifyTelegramVideoPending(id).catch((error) =>
      console.warn(`[admin-bot] video notification: ${error.message}`),
    );
  });

  router.delete('/api/me/video', async ({ res, user }) => {
    const me = requireUser(user);
    const rows = db.prepare('SELECT * FROM videos WHERE user_id = ?').all(me.id);
    if (!rows.length) throw notFound('Видео нет');
    db.prepare('DELETE FROM videos WHERE user_id = ?').run(me.id);
    for (const row of rows) {
      fs.promises.rm(path.join(config.mediaDir, 'videos', row.file), { force: true }).catch(() => {});
    }
    sendJson(res, 200, { ok: true });
  });
}
