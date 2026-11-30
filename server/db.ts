// SQLite storage (node:sqlite). Synchronous API, so a request handler never interleaves with another one.
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import type { Action, Entry, Worker } from '../src/engine/types.ts';
import { DEMO_SETTINGS, makeSeed } from '../src/shared/seed.ts';
import type { NewEntry, NewWorker } from './validate.ts';

interface WorkerRow {
  id: string;
  name: string;
  name_hi: string | null;
  aliases: string | null;
  daily_rate: number;
  role: string | null;
  phone: string | null;
}

interface EntryRow {
  id: string;
  date: string;
  action: string;
  transcript: string;
  source: Entry['source'];
  created_at: string;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS workers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  name_hi TEXT,
  aliases TEXT,
  daily_rate INTEGER NOT NULL,
  role TEXT,
  phone TEXT
);
CREATE TABLE IF NOT EXISTS entries (
  id TEXT PRIMARY KEY,
  date TEXT NOT NULL,
  action TEXT NOT NULL,
  transcript TEXT NOT NULL,
  source TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS entries_date ON entries (date, created_at);
CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`;

function toWorker(r: WorkerRow): Worker {
  const w: Worker = { id: r.id, name: r.name, dailyRate: r.daily_rate };
  if (r.name_hi) w.nameHi = r.name_hi;
  if (r.aliases) w.aliases = JSON.parse(r.aliases) as string[];
  if (r.role) w.role = r.role;
  if (r.phone) w.phone = r.phone;
  return w;
}

function toEntry(r: EntryRow): Entry {
  return { id: r.id, date: r.date, action: JSON.parse(r.action) as Action, transcript: r.transcript, source: r.source, createdAt: r.created_at };
}

export interface Store {
  listWorkers(): Worker[];
  getWorker(id: string): Worker | undefined;
  workerExists(id: string): boolean;
  createWorker(input: NewWorker): Worker;
  updateWorker(id: string, input: NewWorker): Worker | undefined;
  /** Deletes the worker and that worker's entries. Returns false when the id is unknown. */
  deleteWorker(id: string): boolean;
  listEntries(from?: string, to?: string): Entry[];
  /** All-or-nothing: every row is inserted in one transaction, or none is. */
  /** The same saveId again returns the rows of the first save (a client retry never adds twice). */
  createEntries(inputs: NewEntry[], saveId?: string): Entry[];
  deleteEntry(id: string): boolean;
  getContractorName(): string;
  setContractorName(name: string): string;
  /** Seeds the demo crew and sample week when the database has never been seeded. */
  seedIfEmpty(today: string): boolean;
  /** Replaces everything with the demo crew and sample week. */
  resetDemo(today: string): { workers: Worker[]; entries: Entry[] };
  close(): void;
}

export function openStore(path: string): Store {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  if (path !== ':memory:') db.exec('PRAGMA journal_mode = WAL');
  db.exec(SCHEMA);

  function tx<T>(fn: () => T): T {
    db.exec('BEGIN');
    try {
      const out = fn();
      db.exec('COMMIT');
      return out;
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }

  const insertWorkerSql = db.prepare('INSERT INTO workers (id, name, name_hi, aliases, daily_rate, role, phone) VALUES (?, ?, ?, ?, ?, ?, ?)');
  const updateWorkerSql = db.prepare('UPDATE workers SET name = ?, name_hi = ?, aliases = ?, daily_rate = ?, role = ?, phone = ? WHERE id = ?');
  const insertEntrySql = db.prepare('INSERT INTO entries (id, date, action, transcript, source, created_at) VALUES (?, ?, ?, ?, ?, ?)');
  const setSettingSql = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');

  const putWorker = (w: Worker) =>
    insertWorkerSql.run(w.id, w.name, w.nameHi ?? null, w.aliases?.length ? JSON.stringify(w.aliases) : null, w.dailyRate, w.role ?? null, w.phone ?? null);
  const putEntry = (e: Entry) => insertEntrySql.run(e.id, e.date, JSON.stringify(e.action), e.transcript, e.source, e.createdAt);

  function getWorker(id: string): Worker | undefined {
    const row = db.prepare('SELECT * FROM workers WHERE id = ?').get(id) as unknown as WorkerRow | undefined;
    return row ? toWorker(row) : undefined;
  }
  const listWorkers = () => (db.prepare('SELECT * FROM workers ORDER BY name COLLATE NOCASE, id').all() as unknown as WorkerRow[]).map(toWorker);
  const listEntries = (from?: string, to?: string) => {
    const where: string[] = [];
    const args: string[] = [];
    if (from) (where.push('date >= ?'), args.push(from));
    if (to) (where.push('date <= ?'), args.push(to));
    const sql = `SELECT * FROM entries ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY date, created_at, rowid`;
    return (db.prepare(sql).all(...args) as unknown as EntryRow[]).map(toEntry);
  };

  function loadSeed(today: string) {
    const seed = makeSeed(today);
    seed.workers.forEach(putWorker);
    seed.entries.forEach(putEntry);
    setSettingSql.run('contractorName', DEMO_SETTINGS.contractorName);
    setSettingSql.run('seeded', '1');
  }

  return {
    listWorkers,
    getWorker,
    workerExists: (id) => db.prepare('SELECT 1 FROM workers WHERE id = ?').get(id) !== undefined,
    createWorker(input) {
      const w: Worker = { id: 'w_' + randomUUID().slice(0, 8), ...input };
      putWorker(w);
      return w;
    },
    updateWorker(id, input) {
      const r = updateWorkerSql.run(input.name, input.nameHi ?? null, input.aliases?.length ? JSON.stringify(input.aliases) : null, input.dailyRate, input.role ?? null, input.phone ?? null, id);
      return r.changes ? getWorker(id) : undefined;
    },
    deleteWorker(id) {
      return tx(() => {
        db.prepare("DELETE FROM entries WHERE json_extract(action, '$.workerId') = ?").run(id);
        return db.prepare('DELETE FROM workers WHERE id = ?').run(id).changes > 0;
      });
    },
    listEntries,
    createEntries(inputs, saveId) {
      if (saveId) {
        const before = (db.prepare('SELECT * FROM entries WHERE substr(id, 1, ?) = ? ORDER BY rowid').all(saveId.length + 1, `${saveId}_`) as unknown as EntryRow[]).map(toEntry);
        if (before.length) return before;
      }
      const now = new Date().toISOString();
      const rows: Entry[] = inputs.map((e, i) => ({ id: saveId ? `${saveId}_${i}` : randomUUID(), ...e, createdAt: now }));
      tx(() => rows.forEach(putEntry));
      return rows;
    },
    deleteEntry: (id) => db.prepare('DELETE FROM entries WHERE id = ?').run(id).changes > 0,
    getContractorName() {
      const row = db.prepare("SELECT value FROM settings WHERE key = 'contractorName'").get() as unknown as { value: string } | undefined;
      return row?.value ?? DEMO_SETTINGS.contractorName;
    },
    setContractorName(name) {
      setSettingSql.run('contractorName', name);
      return name;
    },
    seedIfEmpty(today) {
      const seeded = db.prepare("SELECT 1 FROM settings WHERE key = 'seeded'").get();
      if (seeded) return false;
      tx(() => loadSeed(today));
      return true;
    },
    resetDemo(today) {
      tx(() => {
        db.exec('DELETE FROM entries; DELETE FROM workers; DELETE FROM settings;');
        loadSeed(today);
      });
      return { workers: listWorkers(), entries: listEntries() };
    },
    close: () => db.close(),
  };
}
