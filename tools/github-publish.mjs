#!/usr/bin/env node
/**
 * Publish the current PARAHUB tree to GitHub without requiring a local git install.
 *
 *   $env:GITHUB_TOKEN = "<token with repo + workflow>"
 *   node tools/github-publish.mjs
 *   node tools/github-publish.mjs --bump patch
 *
 * It creates a full blob/tree/commit through the GitHub Git Data API, moves
 * `main`, creates tag `v<package version>`, publishes a GitHub Release from
 * CHANGELOG.md and syncs the repository description.
 *
 * A push to main is then tested and deployed by .github/workflows/ci-deploy.yml;
 * a tag v* is published by .github/workflows/release.yml.
 *
 * Secrets and local data are excluded by collectFiles(). Never commit an
 * environment file or a personal token.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const API = 'https://api.github.com';
const args = process.argv.slice(2);

const readToken = () => {
  if (process.env.GITHUB_TOKEN) return process.env.GITHUB_TOKEN.trim();
  for (const candidate of [
    path.join(os.tmpdir(), 'parahub-github-token.json'),
    path.join(os.homedir(), '.parahub-github-token.json'),
  ]) {
    try {
      const file = JSON.parse(fs.readFileSync(candidate, 'utf8'));
      if (file.access_token) return file.access_token;
    } catch {
      /* try next */
    }
  }
  throw new Error('Set GITHUB_TOKEN (repo + workflow) or run the GitHub device flow first.');
};

const token = readToken();
const pkgPath = path.join(ROOT, 'package.json');
const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
const repoMatch = /github\.com[/:]([^/]+)\/([^/.]+?)(?:\.git)?$/.exec(pkg.repository?.url || '');
if (!repoMatch) throw new Error('package.json repository.url must point to github.com/owner/repo');
const [, owner, repo] = repoMatch;

const option = (name) => {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : null;
};

function bumpVersion(version, part) {
  const parts = version.split('.').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) throw new Error('Bad semver: ' + version);
  if (part === 'major') return `${parts[0] + 1}.0.0`;
  if (part === 'minor') return `${parts[0]}.${parts[1] + 1}.0`;
  if (part === 'patch') return `${parts[0]}.${parts[1]}.${parts[2] + 1}`;
  throw new Error('--bump must be patch, minor or major');
}

async function api(method, route, body, okStatuses = [200, 201, 204]) {
  const response = await fetch(API + route, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      accept: 'application/vnd.github+json',
      'x-github-api-version': '2022-11-28',
      'user-agent': 'parahub-release-script',
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  let data = text;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    /* keep text */
  }
  if (!okStatuses.includes(response.status)) {
    const message = typeof data === 'object' && data ? data.message || JSON.stringify(data).slice(0, 300) : String(data).slice(0, 300);
    const error = new Error(`${method} ${route} → ${response.status}: ${message}`);
    error.status = response.status;
    throw error;
  }
  return data;
}

const bump = option('--bump');
if (bump) {
  const next = bumpVersion(pkg.version, bump);
  pkg.version = next;
  fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n');
  console.log(`package.json version → ${next}`);
}
const version = pkg.version;
const tag = `v${version}`;

function changelogFor(ver) {
  const lines = fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8').split(/\r?\n/);
  const notes = [];
  let active = false;
  for (const line of lines) {
    if (line.startsWith('## ')) {
      if (active) break;
      const match = /^##\s+\[([^\]]+)\]/.exec(line);
      if (match && match[1] === ver) {
        active = true;
        continue;
      }
    }
    if (active) notes.push(line);
  }
  return notes.join('\n').trim();
}

const notes = changelogFor(version);
if (!notes) throw new Error(`CHANGELOG.md has no section for ${version}. Add it first.`);

function collectFiles() {
  const files = [];
  const skipDirs = new Set(['.git', 'node_modules', 'data', 'shots']);
  const skipNames = new Set(['ffmpeg.exe', 'seed/generate.log', 'parahub.env', '.env']);
  const skipPrefixes = ['tools/pw/'];
  const walk = (dir, rel = '') => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const childRel = rel ? `${rel}/${entry.name}` : entry.name;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (skipDirs.has(entry.name) || skipPrefixes.some((prefix) => `${childRel}/`.startsWith(prefix))) continue;
        walk(full, childRel);
      } else if (entry.isFile()) {
        if (skipNames.has(entry.name) || skipNames.has(childRel)) continue;
        if (entry.name.endsWith('.log') || entry.name === '.DS_Store') continue;
        files.push({ rel: childRel, full, size: fs.statSync(full).size });
      }
    }
  };
  walk(ROOT);
  return files.sort((a, b) => a.rel.localeCompare(b.rel));
}

async function mapLimit(items, limit, fn) {
  const result = new Array(items.length);
  let next = 0;
  async function worker() {
    for (;;) {
      const i = next++;
      if (i >= items.length) return;
      result[i] = await fn(items[i], i);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => worker()));
  return result;
}

const me = await api('GET', '/user');
if (me.login.toLowerCase() !== owner.toLowerCase()) {
  throw new Error(`Token belongs to @${me.login}, expected repository owner @${owner}`);
}

let repository;
try {
  repository = await api('GET', `/repos/${owner}/${repo}`);
} catch (error) {
  if (error.status !== 404 || !args.includes('--create')) throw error;
  repository = await api('POST', '/user/repos', {
    name: repo,
    description: pkg.description,
    homepage: pkg.homepage || 'https://parahub.ru',
    private: false,
    has_issues: true,
    has_projects: false,
    has_wiki: false,
    auto_init: true,
  });
  // auto_init creates the first commit asynchronously in some cases
  for (let i = 0; i < 10; i++) {
    try {
      repository = await api('GET', `/repos/${owner}/${repo}`);
      if (repository.default_branch) break;
    } catch {
      /* retry */
    }
    await new Promise((resolve) => setTimeout(resolve, 1500));
  }
  console.log(`Created ${owner}/${repo}`);
}

const branch = repository.default_branch || 'main';
let baseSha = null;
try {
  const ref = await api('GET', `/repos/${owner}/${repo}/git/ref/heads/${branch}`);
  baseSha = ref.object?.sha || null;
} catch (error) {
  if (error.status !== 404 && error.status !== 409) throw error;
}
if (!baseSha) {
  const refs = await api('GET', `/repos/${owner}/${repo}/git/refs`);
  const found = refs.find((entry) => entry.ref === `refs/heads/${branch}`);
  baseSha = found?.object?.sha || null;
}

const files = collectFiles();
console.log(`Preparing ${files.length} files (${(files.reduce((sum, file) => sum + file.size, 0) / 1024 / 1024).toFixed(1)} MB) for ${owner}/${repo}`);

// Reuse unchanged blobs from the current remote tree. Re-uploading every file
// on each release wastes GitHub write quota and can hit secondary rate limits.
const remoteBlobs = new Map();
if (baseSha) {
  try {
    const remoteTree = await api('GET', `/repos/${owner}/${repo}/git/trees/${baseSha}?recursive=1`);
    for (const entry of remoteTree.tree || []) {
      if (entry.type === 'blob') remoteBlobs.set(entry.path, entry.sha);
    }
  } catch (error) {
    console.warn(`Could not read current remote tree, uploading all files: ${error.message}`);
  }
}

function gitBlobSha(bytes) {
  return createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
}

let reusedBlobs = 0;
let uploadedBlobs = 0;
const blobs = await mapLimit(files, 2, async (file) => {
  const bytes = fs.readFileSync(file.full);
  const existing = remoteBlobs.get(file.rel);
  if (existing && existing === gitBlobSha(bytes)) {
    reusedBlobs += 1;
    return { path: file.rel, mode: '100644', type: 'blob', sha: existing };
  }
  const content = bytes.toString('base64');
  const blob = await api('POST', `/repos/${owner}/${repo}/git/blobs`, { content, encoding: 'base64' });
  uploadedBlobs += 1;
  return { path: file.rel, mode: '100644', type: 'blob', sha: blob.sha };
});
console.log(`Blobs: uploaded ${uploadedBlobs}, reused ${reusedBlobs} unchanged`);

const tree = await api('POST', `/repos/${owner}/${repo}/git/trees`, { tree: blobs });
const message = option('--message') || `Release ${version}`;
const commitPayload = { message, tree: tree.sha };
if (baseSha) commitPayload.parents = [baseSha];
const commit = await api('POST', `/repos/${owner}/${repo}/git/commits`, commitPayload);

if (baseSha) {
  await api('PATCH', `/repos/${owner}/${repo}/git/refs/heads/${branch}`, { sha: commit.sha, force: false });
} else {
  await api('POST', `/repos/${owner}/${repo}/git/refs`, { ref: `refs/heads/${branch}`, sha: commit.sha });
}
console.log(`main → ${commit.sha.slice(0, 12)} (${message})`);

let tagReady = false;
try {
  const tagRef = await api('GET', `/repos/${owner}/${repo}/git/ref/tags/${tag}`);
  if (tagRef.object?.sha === commit.sha) tagReady = true;
  else throw new Error(`Tag ${tag} already exists on another commit. Bump the version first.`);
} catch (error) {
  if (error.status !== 404 && error.status !== 409) throw error;
}
if (!tagReady) {
  await api('POST', `/repos/${owner}/${repo}/git/refs`, { ref: `refs/tags/${tag}`, sha: commit.sha });
  console.log(`tag ${tag} → ${commit.sha.slice(0, 12)}`);
}

let release;
try {
  release = await api('GET', `/repos/${owner}/${repo}/releases/tags/${tag}`);
} catch (error) {
  if (error.status !== 404) throw error;
}
const releasePayload = { name: `PARAHUB ${version}`, body: notes, draft: false, prerelease: false, make_latest: 'true' };
if (release) {
  release = await api('PATCH', `/repos/${owner}/${repo}/releases/${release.id}`, releasePayload);
  console.log(`Updated GitHub Release ${tag}`);
} else {
  release = await api('POST', `/repos/${owner}/${repo}/releases`, { tag_name: tag, ...releasePayload });
  console.log(`Published GitHub Release ${tag}`);
}

await api('PATCH', `/repos/${owner}/${repo}`, {
  description: pkg.description,
  homepage: pkg.homepage || 'https://parahub.ru',
  has_issues: true,
  has_projects: false,
  has_wiki: false,
});
try {
  await api('PUT', `/repos/${owner}/${repo}/topics`, {
    names: ['parahub', 'video-dating', 'dating-app', 'pwa', 'telegram-mini-app', 'nodejs', 'sqlite', 'editorial-design'],
  });
} catch {
  /* topics are cosmetic */
}

console.log(`https://github.com/${owner}/${repo}`);
console.log(`https://github.com/${owner}/${repo}/releases/tag/${tag}`);
