// Starts the real Munshi server for the e2e run: fresh temp database, production build, no Sarvam key.
// Env: PORT, DB_PATH (set by playwright.config.ts).
import { spawn, spawnSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const dbPath = process.env.DB_PATH;
if (!dbPath) throw new Error('DB_PATH is required');

for (const suffix of ['', '-wal', '-shm']) rmSync(dbPath + suffix, { force: true });

const vite = resolve(root, 'node_modules/vite/bin/vite.js');
const build = spawnSync(process.execPath, [vite, 'build'], { cwd: root, stdio: 'inherit', env: { ...process.env, BASE: '/' } });
if (build.status !== 0) process.exit(build.status ?? 1);

const env = { ...process.env };
delete env.SARVAM_API_KEY;
const child = spawn(process.execPath, ['server/index.ts'], { cwd: root, stdio: 'inherit', env });
child.on('exit', (code) => process.exit(code ?? 0));
for (const sig of ['SIGINT', 'SIGTERM'] as const) process.on(sig, () => child.kill());
