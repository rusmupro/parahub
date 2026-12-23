#!/usr/bin/env node
/**
 * Adds the 24 extra licensed-stock demo profiles to an existing database
 * without touching real users or reseeding existing demo profiles.
 *
 *   node seed/add-extra-demo.mjs
 *
 * Videos/posters must first exist in data/media/videos and data/media/posters.
 */
import fs from 'node:fs';
import path from 'node:path';
import { db, now, withTx } from '../server/db.js';
import { config } from '../config.js';
import { EXTRA_PROFILES } from './extra-demo-profiles.js';

const MINUTE = 60_000;
const HOUR = 3_600_000;

const missing = EXTRA_PROFILES.filter(
  (profile) =>
    !fs.existsSync(path.join(config.mediaDir, 'videos', `${profile.slug}.mp4`)) ||
    !fs.existsSync(path.join(config.mediaDir, 'posters', `${profile.slug}.jpg`)),
);
if (missing.length) {
  console.error(`Нет видео/постера для: ${missing.map((profile) => profile.slug).join(', ')}`);
  process.exit(1);
}

const passwordHash = db.prepare('SELECT password_hash FROM users WHERE is_demo = 1 LIMIT 1').get()?.password_hash;
if (!passwordHash) {
  console.error('В базе нет существующего демо-пользователя — сначала выполните штатный seed.');
  process.exit(1);
}

const base = now();
const result = { inserted: [], skipped: [] };

withTx(() => {
  for (const [index, profile] of EXTRA_PROFILES.entries()) {
    const id = `u_${profile.slug}`;
    const email = `${profile.slug}@demo.parahub.app`;
    if (db.prepare('SELECT 1 AS x FROM users WHERE id = ? OR email = ?').get(id, email)) {
      result.skipped.push(profile.slug);
      continue;
    }
    // New cards rise to the top for a bit; they never claim to be online:
    // last_seen_at is realistically several hours ago.
    const createdAt = base - (index * 27 + 10) * MINUTE;
    const lastSeenAt = base - (3 + ((index * 7) % 40)) * HOUR;
    db.prepare(
      `INSERT INTO users
        (id, email, password_hash, name, age, city, gender, bio, job, interests, looking_for,
         is_demo, created_at, last_seen_at, discoverable, ref_code, profile_completed_at,
         is_admin, moderation_status, moderated_at, moderated_by, signup_source)
       VALUES (?,?,?,?,?,?,?,?,?,?,?, 1, ?, ?, 1, ?, ?, 0, 'approved', ?, 'demo-stock-coverr', 'demo_stock')`,
    ).run(
      id,
      email,
      passwordHash,
      profile.name,
      profile.age,
      profile.city,
      profile.gender,
      profile.bio,
      profile.job,
      JSON.stringify(profile.interests),
      profile.lookingFor,
      createdAt,
      lastSeenAt,
      `EXTRA${profile.slug.toUpperCase()}`,
      createdAt,
      createdAt,
    );
    db.prepare(
      `INSERT INTO videos
        (id, user_id, file, poster, caption, duration_ms, is_primary, created_at,
         moderation_status, moderated_at, moderated_by)
       VALUES (?,?,?,?,?,?,1,?, 'approved', ?, 'demo-stock-coverr')`,
    ).run(
      `v_${profile.slug}`,
      id,
      `${profile.slug}.mp4`,
      `${profile.slug}.jpg`,
      profile.bio,
      8000,
      createdAt + MINUTE,
      createdAt + MINUTE,
    );
    result.inserted.push(profile.slug);
  }
});

console.log(JSON.stringify(result));
