#!/usr/bin/env node
/**
 * Collects vertical stock clips of people from the Coverr public API.
 *
 *   node seed/fetch_stock.mjs --pages 24
 *
 * Writes data/.stock-candidates.json (metadata only) and downloads nothing.
 * Coverr footage is free for commercial use, no attribution required.
 */

import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const pagesArg = args.indexOf('--pages');
const PAGES = pagesArg >= 0 ? Number(args[pagesArg + 1]) : 24;
const OUT = 'data/.stock-candidates.json';
const UA = { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130 Safari/537.36' };

const PEOPLE =
  /woman|girl|man\b|boy|person|people|portrait|face|model|smil|laugh|danc|cook|surf|yoga|coffee|walk|look|selfie|vlog|talk|sit|stand|fashion|beauty|hair|makeup|gym|fitness|music|sing|artist|photo|barista|chef|student|friend|couple|date|happy|fun|style/i;

async function fetchJson(url, attempt = 1) {
  try {
    const response = await fetch(url, { headers: UA, signal: AbortSignal.timeout(12_000) });
    if (!response.ok) throw new Error(`http ${response.status}`);
    return await response.json();
  } catch (error) {
    if (attempt < 3) {
      await new Promise((resolve) => setTimeout(resolve, 400 * attempt));
      return fetchJson(url, attempt + 1);
    }
    throw error;
  }
}

async function main() {
  const seen = new Map();
  let failed = 0;

  const queue = Array.from({ length: PAGES }, (_, index) => index + 1);
  const workers = Array.from({ length: 3 }, async () => {
    while (queue.length) {
      const page = queue.shift();
      try {
        const data = await fetchJson(`https://coverr.co/api/videos?page=${page}`);
        for (const hit of data.hits) {
          if (!seen.has(hit.id)) seen.set(hit.id, hit);
        }
        if (page % 4 === 0) console.log(`  page ${page}: ${seen.size} clips so far`);
      } catch (error) {
        failed += 1;
        console.log(`  page ${page} failed: ${error.message}`);
      }
    }
  });
  await Promise.all(workers);

  const clips = [...seen.values()]
    .filter((hit) => PEOPLE.test(`${hit.title} ${(hit.tags || []).join(' ')} ${hit.description || ''}`))
    .map((hit) => ({
      id: hit.id,
      title: String(hit.title).trim(),
      base: hit.base_filename,
      duration: Number(hit.duration),
      ratio: hit.aspect_ratio,
      vertical: Boolean(hit.is_vertical),
      tags: (hit.tags || []).slice(0, 7),
      poster: hit.poster,
      video: `https://cdn.coverr.co/videos/${hit.base_filename}/720p.mp4`,
      license: 'Coverr License (free for commercial use, no attribution required)',
    }))
    .filter((clip) => clip.duration >= 3.5 && clip.duration <= 20)
    .sort((a, b) => Number(b.vertical) - Number(a.vertical));

  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify(clips, null, 1));
  console.log(`\nclips: ${seen.size} · people-ish: ${clips.length} · vertical among them: ${clips.filter((c) => c.vertical).length} · pages failed: ${failed}`);
  console.log(clips.slice(0, 15).map((c) => `  ${c.title} [${c.duration.toFixed(1)}s ${c.ratio}]`).join('\n'));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
