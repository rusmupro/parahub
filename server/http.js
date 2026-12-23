import fs from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';

export class HttpError extends Error {
  constructor(status, code, message, extra = {}) {
    super(message || code);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

export const badRequest = (message, code = 'bad_request') => new HttpError(400, code, message);
export const unauthorized = (message = 'Нужен вход') => new HttpError(401, 'unauthorized', message);
export const forbidden = (message = 'Нет доступа') => new HttpError(403, 'forbidden', message);
export const notFound = (message = 'Не найдено') => new HttpError(404, 'not_found', message);
export const conflict = (message) => new HttpError(409, 'conflict', message);
export const tooMany = (message = 'Слишком много запросов') => new HttpError(429, 'rate_limited', message);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.weba': 'audio/webm',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.apk': 'application/vnd.android.package-archive',
  '.aab': 'application/octet-stream',
};

export function mimeFor(filePath) {
  return MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
}

export function sendJson(res, status, body, headers = {}) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
    'Cache-Control': 'no-store',
    ...headers,
  });
  res.end(payload);
}

export function sendNoContent(res, headers = {}) {
  res.writeHead(204, headers);
  res.end();
}

export async function readJson(req, limit = 1024 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new HttpError(413, 'payload_too_large', 'Слишком большой запрос');
    chunks.push(chunk);
  }
  if (!size) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw badRequest('Некорректный JSON');
  }
}

export function parseCookies(req) {
  const header = req.headers.cookie;
  const out = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    const key = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(value);
    } catch {
      out[key] = value;
    }
  }
  return out;
}

export function serializeCookie(name, value, options = {}) {
  const parts = [`${name}=${encodeURIComponent(value)}`];
  if (options.maxAge !== undefined) parts.push(`Max-Age=${Math.floor(options.maxAge)}`);
  parts.push(`Path=${options.path || '/'}`);
  parts.push('HttpOnly');
  parts.push('SameSite=Lax');
  if (options.secure) parts.push('Secure');
  return parts.join('; ');
}

/** Streams a file with HTTP Range support so the browser can seek and prefetch video. */
export async function sendFile(req, res, filePath, { cacheControl = 'public, max-age=3600' } = {}) {
  let stat;
  try {
    stat = await fs.promises.stat(filePath);
  } catch {
    throw notFound();
  }
  if (!stat.isFile()) throw notFound();

  const type = mimeFor(filePath);
  const extension = path.extname(filePath).toLowerCase();
  const attachmentHeaders = extension === '.apk' || extension === '.aab'
    ? { 'Content-Disposition': `attachment; filename="${path.basename(filePath)}"` }
    : {};
  const range = req.headers.range;
  const etag = `"${stat.size.toString(16)}-${stat.mtimeMs.toString(16)}"`;

  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
    if (match) {
      let start = match[1] === '' ? null : Number(match[1]);
      let end = match[2] === '' ? null : Number(match[2]);
      if (start === null && end === null) throw new HttpError(416, 'bad_range', 'Некорректный диапазон');
      if (start === null) {
        // suffix range: last N bytes
        start = Math.max(0, stat.size - end);
        end = stat.size - 1;
      } else if (end === null || end >= stat.size) {
        end = stat.size - 1;
      }
      if (start > end || start >= stat.size) {
        res.writeHead(416, { 'Content-Range': `bytes */${stat.size}` });
        res.end();
        return;
      }
      res.writeHead(206, {
        'Content-Type': type,
        'Content-Length': end - start + 1,
        'Content-Range': `bytes ${start}-${end}/${stat.size}`,
        'Accept-Ranges': 'bytes',
        ETag: etag,
        'Cache-Control': cacheControl,
        ...attachmentHeaders,
      });
      if (req.method === 'HEAD') return res.end();
      await pipeline(fs.createReadStream(filePath, { start, end }), res);
      return;
    }
  }

  res.writeHead(200, {
    'Content-Type': type,
    'Content-Length': stat.size,
    'Accept-Ranges': 'bytes',
    ETag: etag,
    'Cache-Control': cacheControl,
    ...attachmentHeaders,
  });
  if (req.method === 'HEAD') return res.end();
  await pipeline(fs.createReadStream(filePath), res);
}

/** Tiny router with `:param` support. Handlers get a context object. */
export function createRouter() {
  const routes = [];
  const add = (method, pattern, handler) => {
    const keys = [];
    const regex = new RegExp(
      '^' +
        pattern
          .split('/')
          .map((seg) => {
            if (seg.startsWith(':')) {
              keys.push(seg.slice(1));
              return '([^/]+)';
            }
            return seg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          })
          .join('/') +
        '/?$',
    );
    routes.push({ method, regex, keys, handler, pattern });
  };
  return {
    get: (pattern, handler) => add('GET', pattern, handler),
    post: (pattern, handler) => add('POST', pattern, handler),
    patch: (pattern, handler) => add('PATCH', pattern, handler),
    delete: (pattern, handler) => add('DELETE', pattern, handler),
    match(method, pathname) {
      for (const route of routes) {
        if (route.method !== method) continue;
        const result = route.regex.exec(pathname);
        if (!result) continue;
        const params = {};
        route.keys.forEach((key, i) => {
          params[key] = decodeURIComponent(result[i + 1]);
        });
        return { handler: route.handler, params, pattern: route.pattern };
      }
      return null;
    },
    methodsFor(pathname) {
      return routes
        .filter((route) => route.regex.test(pathname))
        .map((route) => route.method.toLowerCase());
    },
  };
}
