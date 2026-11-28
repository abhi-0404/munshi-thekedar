// Static file server for the built web app (dist/), with SPA fallback and path traversal protection.
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { extname, resolve, sep } from 'node:path';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.wasm': 'application/wasm',
};

export const MISSING_DIST_HTML =
  '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
  '<title>Munshi</title><body style="font-family:system-ui,sans-serif;max-width:32rem;margin:4rem auto;padding:0 1rem">' +
  '<h1>Munshi</h1><p>The web app is not built yet. Run <code>pnpm build</code>, then reload this page.</p>' +
  '<p>The API is up: <a href="/api/health">/api/health</a>.</p></body></html>';

async function fileInfo(path: string): Promise<{ size: number } | undefined> {
  try {
    const s = await stat(path);
    return s.isFile() ? { size: s.size } : undefined;
  } catch {
    return undefined;
  }
}

function send(res: ServerResponse, status: number, type: string, body: string): void {
  res.writeHead(status, { 'content-type': type, 'content-length': Buffer.byteLength(body), 'x-content-type-options': 'nosniff' });
  res.end(body);
}

/**
 * Serves `rawPath` (the URL path, still percent-encoded) from distDir.
 * Unknown paths without a file extension fall back to index.html so client-side routes work.
 */
export async function serveStatic(distDir: string, req: IncomingMessage, res: ServerResponse, rawPath: string): Promise<void> {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('allow', 'GET, HEAD');
    return send(res, 405, 'text/plain; charset=utf-8', 'method not allowed');
  }
  let decoded: string;
  try {
    decoded = decodeURIComponent(rawPath);
  } catch {
    return send(res, 400, 'text/plain; charset=utf-8', 'bad request');
  }
  if (decoded.includes('\0')) return send(res, 400, 'text/plain; charset=utf-8', 'bad request');

  const root = resolve(distDir);
  // resolve() collapses "..", so the prefix check below is what blocks traversal (also with backslashes on Windows).
  let target = resolve(root, '.' + (decoded.startsWith('/') ? decoded : '/' + decoded));
  if (target !== root && !target.startsWith(root + sep)) return send(res, 404, 'text/plain; charset=utf-8', 'not found');
  const isRoot = target === root;
  if (isRoot) target = resolve(root, 'index.html');

  let info = await fileInfo(target);
  let cache = 'public, max-age=31536000, immutable';
  if (!info) {
    if (!isRoot && extname(target) !== '') return send(res, 404, 'text/plain; charset=utf-8', 'not found');
    target = resolve(root, 'index.html');
    info = await fileInfo(target);
    if (!info) return send(res, 503, 'text/html; charset=utf-8', MISSING_DIST_HTML);
  }
  if (target.endsWith(sep + 'index.html') || !target.includes(sep + 'assets' + sep)) cache = 'no-cache';

  res.writeHead(200, {
    'content-type': TYPES[extname(target).toLowerCase()] ?? 'application/octet-stream',
    'content-length': info.size,
    'cache-control': cache,
    'x-content-type-options': 'nosniff',
  });
  if (req.method === 'HEAD') return void res.end();
  createReadStream(target).on('error', () => res.destroy()).pipe(res);
}
