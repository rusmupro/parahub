#!/usr/bin/env node
/** Print release notes for a tag from CHANGELOG.md (used by the GitHub Release workflow). */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const tag = String(process.argv[2] || '').trim();
const version = tag.replace(/^v/i, '');
if (!version) {
  console.error('Usage: node tools/release-notes.mjs vX.Y.Z');
  process.exit(1);
}

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const lines = fs.readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8').split(/\r?\n/);
const notes = [];
let active = false;

for (const line of lines) {
  if (line.startsWith('## ')) {
    if (active) break;
    const match = /^##\s+\[([^\]]+)\]/.exec(line);
    if (match && match[1] === version) {
      active = true;
      continue;
    }
  }
  if (active) notes.push(line);
}

const text = notes.join('\n').trim();
if (!text) {
  console.error(`CHANGELOG.md: no section for ${version}`);
  process.exit(1);
}
process.stdout.write(`${text}\n`);
