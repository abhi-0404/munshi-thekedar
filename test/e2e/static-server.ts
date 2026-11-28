// Builds the app for a sub-path (BASE=/munshi-thekedar/, like GitHub Pages) into a temp folder and serves it
// with node:http. There is deliberately no /api: requests for it answer 404, so the app uses browser storage.
// Env: E2E_STATIC_PORT, E2E_STATIC_BASE.
import { spawnSync } from 'node:child_process';
import { createReadStream, mkdtempSync, rmSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const port = Number(process.env.E2E_STATIC_PORT) || 18081;
const base = process.env.E2E_STATIC_BASE || '/munshi-thekedar/';
const outDir = mkdtempSync(join(tmpdir(), 'munshi-e2e-static-'));

const vite = resolve(root, 'node_modules/vite/bin/vite.js');
const build = spawnSync(process.execPath, [vite, 'build', '--outDir', outDir, '--emptyOutDir'], {
  cwd: root,
  stdio: 'inherit',
  env: { ...process.env, BASE: base },
});
if (build.status !== 0) process.exit(build.status ?? 1);

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

function isFile(p: string): boolean {
  try {
    return statSync(p).isFile();
  } catch {
    return false;
  }
}

const server = createServer((req, res) => {
  const path = decodeURIComponent((req.url ?? '/').split('?')[0]);
  if (!path.startsWith(base) || path.startsWith(base + 'api/') || path === base + 'api') {
    res.writeHead(404, { 'content-type': 'text/plain' });
    res.end('not found');
    return;
  }
  const rel = normalize(path.slice(base.length) || 'index.html');
  let file = resolve(outDir, rel.endsWith(sep) || rel === '.' ? join(rel, 'index.html') : rel);
  if (!file.startsWith(outDir)) {
    res.writeHead(403);
    res.end();
    return;
  }
  if (!isFile(file)) file = join(outDir, 'index.html');
  res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' });
  createReadStream(file).pipe(res);
});

function stop(): void {
  server.close();
  rmSync(outDir, { recursive: true, force: true });
  process.exit(0);
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
server.listen(port, '127.0.0.1', () => console.log(`static e2e server on http://127.0.0.1:${port}${base}`));
