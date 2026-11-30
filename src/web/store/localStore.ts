import type { Entry, Worker } from '../../engine/types.ts';
import { DEMO_CONTRACTOR, DEMO_ROSTER } from '../../shared/demo.ts';
import { makeSeed } from '../../shared/seed.ts';
import type { Health, NewEntry, Settings, Store, WorkerInput } from './types.ts';

const K_WORKERS = 'munshi.workers.v1';
const K_ENTRIES = 'munshi.entries.v1';
const K_SETTINGS = 'munshi.settings.v1';

function uid(prefix: string): string {
  const rnd = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID().slice(0, 8) : Math.random().toString(36).slice(2, 10);
  return `${prefix}-${rnd}`;
}

/** Browser-only store: localStorage when it works, memory otherwise. Seeded with the demo crew and sample week. */
export class LocalStore implements Store {
  readonly kind = 'local' as const;
  private memory = new Map<string, string>();
  private today: () => string;

  constructor(today: () => string) {
    this.today = today;
  }

  private read<T>(key: string): T | null {
    let raw: string | null | undefined;
    try {
      raw = window.localStorage.getItem(key);
    } catch {
      raw = this.memory.get(key);
    }
    if (!raw) return null;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return null;
    }
  }

  private write(key: string, value: unknown): void {
    const raw = JSON.stringify(value);
    this.memory.set(key, raw);
    try {
      window.localStorage.setItem(key, raw);
    } catch {
      // storage blocked or full: memory copy keeps the session working
    }
  }

  private seedIfEmpty(): void {
    if (this.read<Worker[]>(K_WORKERS)) return;
    const seed = makeSeed(this.today());
    this.write(K_WORKERS, seed.workers.length ? seed.workers : DEMO_ROSTER);
    this.write(K_ENTRIES, seed.entries);
    this.write(K_SETTINGS, { contractorName: DEMO_CONTRACTOR });
  }

  async health(): Promise<Health> {
    return { ok: true, sarvam: false, version: 'local' };
  }

  async workers(): Promise<Worker[]> {
    this.seedIfEmpty();
    const list = this.read<Worker[]>(K_WORKERS) ?? [];
    return [...list].sort((a, b) => a.name.localeCompare(b.name));
  }

  async saveWorker(w: WorkerInput): Promise<Worker> {
    this.seedIfEmpty();
    const list = this.read<Worker[]>(K_WORKERS) ?? [];
    const { id, ...rest } = w;
    if (id) {
      const saved: Worker = { ...rest, id };
      const idx = list.findIndex((x) => x.id === id);
      if (idx >= 0) list[idx] = saved;
      else list.push(saved);
      this.write(K_WORKERS, list);
      return saved;
    }
    const created: Worker = { ...rest, id: uid('w') };
    list.push(created);
    this.write(K_WORKERS, list);
    return created;
  }

  async deleteWorker(id: string): Promise<void> {
    this.seedIfEmpty();
    this.write(
      K_WORKERS,
      (this.read<Worker[]>(K_WORKERS) ?? []).filter((w) => w.id !== id),
    );
    this.write(
      K_ENTRIES,
      (this.read<Entry[]>(K_ENTRIES) ?? []).filter((e) => e.action.workerId !== id),
    );
  }

  async entries(from?: string, to?: string): Promise<Entry[]> {
    this.seedIfEmpty();
    const all = this.read<Entry[]>(K_ENTRIES) ?? [];
    return all
      .filter((e) => (!from || e.date >= from) && (!to || e.date <= to))
      .sort((a, b) => (a.date === b.date ? a.createdAt.localeCompare(b.createdAt) : a.date.localeCompare(b.date)));
  }

  async addEntries(entries: NewEntry[], saveId?: string): Promise<Entry[]> {
    this.seedIfEmpty();
    const all = this.read<Entry[]>(K_ENTRIES) ?? [];
    if (saveId) {
      const before = all.filter((e) => e.id.startsWith(`${saveId}_`));
      if (before.length) return before;
    }
    const now = Date.now();
    const created = entries.map((e, i): Entry => ({ ...e, id: saveId ? `${saveId}_${i}` : uid('e'), createdAt: new Date(now + i).toISOString() }));
    this.write(K_ENTRIES, [...all, ...created]);
    return created;
  }

  async reset(): Promise<{ workers: Worker[]; entries: Entry[] }> {
    const seed = makeSeed(this.today());
    const workers = seed.workers.length ? seed.workers : DEMO_ROSTER;
    this.write(K_WORKERS, workers);
    this.write(K_ENTRIES, seed.entries);
    this.write(K_SETTINGS, { contractorName: DEMO_CONTRACTOR });
    return { workers, entries: seed.entries };
  }

  async settings(): Promise<Settings> {
    this.seedIfEmpty();
    return this.read<Settings>(K_SETTINGS) ?? { contractorName: DEMO_CONTRACTOR };
  }
}
