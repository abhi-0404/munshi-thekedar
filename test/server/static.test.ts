import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer } from '../../server/index.ts';

let tmp: string;
let dist: string;
let server: Server;
let emptyServer: Server;
let port: number;
let emptyPort: number;

function listen(s: Server): Promise<number> {
  return new Promise((r) => s.listen(0, '127.0.0.1', () => r((s.address() as AddressInfo).port)));
}

/** Raw request so the path is sent exactly as written (fetch would normalise "/../"). */
function raw(p: number, path: string): Promise<{ status: number; body: string; type: string | undefined }> {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port: p, path, method: 'GET' }, (res) => {
      let body = '';
      res.on('data', (c) => (body += c));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body, type: res.headers['content-type'] }));
    });
    req.on('error', reject);
    req.end();
  });
}

beforeAll(async () => {
  tmp = mkdtempSync(join(tmpdir(), 'munshi-static-'));
  dist = join(tmp, 'dist');
  mkdirSync(join(dist, 'assets'), { recursive: true });
  writeFileSync(join(dist, 'index.html'), '<!doctype html><title>Munshi SPA</title>');
  writeFileSync(join(dist, 'assets', 'app.js'), 'console.log(1)');
  writeFileSync(join(dist, 'assets', 'app.css'), 'body{}');
  writeFileSync(join(tmp, 'secret.txt'), 'top secret');
  server = createServer({ dbPath: ':memory:', distDir: dist });
  emptyServer = createServer({ dbPath: ':memory:', distDir: join(tmp, 'missing') });
  port = await listen(server);
  emptyPort = await listen(emptyServer);
});
afterAll(async () => {
  await new Promise<void>((r) => server.close(() => r()));
  await new Promise<void>((r) => emptyServer.close(() => r()));
  rmSync(tmp, { recursive: true, force: true });
});

describe('static files', () => {
  it('serves index.html at the root', async () => {
    const r = await raw(port, '/');
    expect(r.status).toBe(200);
    expect(r.type).toBe('text/html; charset=utf-8');
    expect(r.body).toContain('Munshi SPA');
  });

  it('serves assets with the right content type and a long cache', async () => {
    const js = await fetch(`http://127.0.0.1:${port}/assets/app.js`);
    expect(js.status).toBe(200);
    expect(js.headers.get('content-type')).toBe('text/javascript; charset=utf-8');
    expect(js.headers.get('cache-control')).toContain('immutable');
    expect(await js.text()).toBe('console.log(1)');
    const css = await fetch(`http://127.0.0.1:${port}/assets/app.css`);
    expect(css.headers.get('content-type')).toBe('text/css; charset=utf-8');
  });

  it('falls back to index.html for client-side routes', async () => {
    const r = await raw(port, '/workers/w02/payslip');
    expect(r.status).toBe(200);
    expect(r.body).toContain('Munshi SPA');
  });

  it('answers 404 for a missing file that has an extension', async () => {
    expect((await raw(port, '/assets/missing.js')).status).toBe(404);
  });

  it('blocks path traversal in every encoding', async () => {
    for (const p of ['/../secret.txt', '/../../secret.txt', '/..%2fsecret.txt', '/%2e%2e%2fsecret.txt', '/assets/..%2f..%2fsecret.txt', '/..%5csecret.txt', '/%00']) {
      const r = await raw(port, p);
      expect(r.body, p).not.toContain('top secret');
      expect([200, 400, 404], p).toContain(r.status);
    }
    expect((await raw(port, '/..%2fsecret.txt')).status).toBe(404);
  });

  it('rejects a malformed percent escape with 400', async () => {
    expect((await raw(port, '/%E0%A4%A')).status).toBe(400);
  });

  it('does not serve static files for non-GET methods', async () => {
    const res = await fetch(`http://127.0.0.1:${port}/`, { method: 'POST' });
    expect(res.status).toBe(405);
  });

  it('keeps /api routes out of the static fallback', async () => {
    const r = await raw(port, '/api/unknown');
    expect(r.status).toBe(404);
    expect(r.type).toContain('application/json');
  });
});

describe('missing dist', () => {
  it('shows a small page telling you to run pnpm build', async () => {
    const r = await raw(emptyPort, '/');
    expect(r.status).toBe(503);
    expect(r.type).toBe('text/html; charset=utf-8');
    expect(r.body).toContain('pnpm build');
    const deep = await raw(emptyPort, '/some/route');
    expect(deep.body).toContain('pnpm build');
  });

  it('still serves the API', async () => {
    const res = await fetch(`http://127.0.0.1:${emptyPort}/api/health`);
    expect(res.status).toBe(200);
  });
});
