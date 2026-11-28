import type { Entry, Worker } from '../../engine/types.ts';

export type NewEntry = Omit<Entry, 'id' | 'createdAt'>;
export type WorkerInput = Omit<Worker, 'id'> & { id?: string };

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
  addEntries(entries: NewEntry[]): Promise<Entry[]>;
  /** Reseeds the demo crew and sample week. */
  reset(): Promise<{ workers: Worker[]; entries: Entry[] }>;
  settings(): Promise<Settings>;
}
