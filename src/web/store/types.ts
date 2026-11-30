import type { Entry, Worker } from '../../engine/types.ts';

export type NewEntry = Omit<Entry, 'id' | 'createdAt'>;
export type WorkerInput = Omit<Worker, 'id'> & { id?: string };

/** A random id for one save. crypto.randomUUID is missing on plain http pages, so this does not need it. */
export function newSaveId(): string {
  return `s-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12).padEnd(10, '0')}`;
}

export interface Health {
  ok: boolean;
  /** True when the server has a Sarvam key (speech to text and text to speech available). */
  sarvam: boolean;
  version?: string;
}

export interface Settings {
  contractorName: string;
}

export interface Store {
  /** "server" = ApiStore (shared database), "local" = LocalStore (this phone only). */
  readonly kind: 'server' | 'local';
  health(): Promise<Health>;
  workers(): Promise<Worker[]>;
  saveWorker(w: WorkerInput): Promise<Worker>;
  deleteWorker(id: string): Promise<void>;
  entries(from?: string, to?: string): Promise<Entry[]>;
  /** Saving again with the same saveId (a retry after a lost answer) returns the first save instead of adding twice. */
  addEntries(entries: NewEntry[], saveId?: string): Promise<Entry[]>;
  /** Reseeds the demo crew and sample week. */
  reset(): Promise<{ workers: Worker[]; entries: Entry[] }>;
  settings(): Promise<Settings>;
}
