// Munshi server: node:http + node:sqlite, no npm runtime dependencies.
// Run: node server/index.ts   (env: PORT, DB_PATH, SARVAM_API_KEY)
import { readFileSync } from 'node:fs';
import { createServer as createHttpServer } from 'node:http';
import type { Server } from 'node:http';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openStore } from './db.ts';
import { handleApi } from './routes.ts';
import { createSarvam } from './sarvam.ts';
import { serveStatic } from './static.ts';

const here = dirname(fileURLToPath(import.meta.url));

export interface ServerOptions {
  /** SQLite file path, or ":memory:". */
  dbPath: string;
  /** Sarvam API key. Leave unset to run without speech services (stt/tts answer 501). */
  sarvamKey?: string;
  /** Folder with the built web app. */
  distDir: string;
  /** Override for tests (a fake Sarvam backend). */
  fetchImpl?: typeof fetch;
  /** Override for tests. Default: local date. */
  today?: () => string;
}

function localToday(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function readVersion(): string {
  try {
    return (JSON.parse(readFileSync(resolve(here, '../package.json'), 'utf8')) as { version?: string }).version ?? '0.0.0';
  } catch {
    return '0.0.0';
  }
}

/** Builds the HTTP server (not listening yet). The database is closed when the server closes. */
export function createServer(opts: ServerOptions): Server {
  const today = opts.today ?? localToday;
  const store = openStore(opts.dbPath);
  store.seedIfEmpty(today());
  const ctx = { store, sarvam: createSarvam(opts.sarvamKey, opts.fetchImpl), version: readVersion(), today };

  const server = createHttpServer((req, res) => {
    const raw = req.url ?? '/';
    const q = raw.indexOf('?');
    const rawPath = q === -1 ? raw : raw.slice(0, q);
    if (rawPath === '/api' || rawPath.startsWith('/api/')) {
      void handleApi(ctx, req, res, rawPath, new URLSearchParams(q === -1 ? '' : raw.slice(q + 1)));
    } else {
      void serveStatic(opts.distDir, req, res, rawPath).catch(() => {
        if (!res.headersSent) res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' });
        res.end('internal error');
      });
    }
  });
  server.requestTimeout = 30_000;
  server.on('close', () => store.close());
  return server;
}

function main(): void {
  const port = Number(process.env.PORT) || 8080;
  const server = createServer({
    dbPath: resolve(process.env.DB_PATH || './data/munshi.db'),
    sarvamKey: process.env.SARVAM_API_KEY,
    distDir: resolve(here, '../dist'),
  });
  server.listen(port, '0.0.0.0', () => {
    console.log(`Munshi listening on http://localhost:${port} (sarvam: ${process.env.SARVAM_API_KEY?.trim() ? 'on' : 'key not set'})`);
  });
  const stop = () => {
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 2000).unref();
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
