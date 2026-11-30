import type { Entry, Worker } from '../../engine/types.ts';
import type { Health, NewEntry, Settings, Store, WorkerInput } from './types.ts';

/** Base path of the API, honouring the Vite base so a sub-path deploy still finds /api. */
export const API_BASE = `${import.meta.env.BASE_URL ?? '/'}api`.replace(/\/{2,}/g, '/');

export const REQUEST_TIMEOUT_MS = 10_000;
export const NO_RESPONSE_MESSAGE = 'Server se jawab nahi aaya. Dobara try kijiye.';

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    const signal = typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(REQUEST_TIMEOUT_MS) : undefined;
    res = await fetch(`${API_BASE}${path}`, { ...init, signal });
  } catch {
    // Timeout, offline or the server is down: a plain Hinglish message, so the UI can leave "saving".
    throw new Error(NO_RESPONSE_MESSAGE);
  }
  if (!res.ok) {
    let detail = '';
    try {
      const body = (await res.json()) as { error?: string; details?: string[] };
      detail = [body.error, ...(body.details ?? [])].filter(Boolean).join(': ');
    } catch {
      // not JSON
    }
    throw new Error(detail || `Server error ${res.status}`);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

function json(method: string, body: unknown): RequestInit {
  return { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) };
}

export class ApiStore implements Store {
  readonly kind = 'server' as const;
  private cachedHealth: Health | null;

  constructor(health: Health | null = null) {
    this.cachedHealth = health;
  }

  async health(): Promise<Health> {
    if (!this.cachedHealth) this.cachedHealth = await call<Health>('/health');
    return this.cachedHealth;
  }

  workers(): Promise<Worker[]> {
    return call<Worker[]>('/workers');
  }

  saveWorker(w: WorkerInput): Promise<Worker> {
    const { id, ...rest } = w;
    return id ? call<Worker>(`/workers/${encodeURIComponent(id)}`, json('PUT', rest)) : call<Worker>('/workers', json('POST', rest));
  }

  async deleteWorker(id: string): Promise<void> {
    await call<void>(`/workers/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }

  entries(from?: string, to?: string): Promise<Entry[]> {
    const q = new URLSearchParams();
    if (from) q.set('from', from);
    if (to) q.set('to', to);
    const qs = q.toString();
    return call<Entry[]>(`/entries${qs ? `?${qs}` : ''}`);
  }

  addEntries(entries: NewEntry[], saveId?: string): Promise<Entry[]> {
    return call<Entry[]>('/entries', json('POST', { entries, saveId }));
  }

  reset(): Promise<{ workers: Worker[]; entries: Entry[] }> {
    return call('/demo/reset', { method: 'POST' });
  }

  settings(): Promise<Settings> {
    return call<Settings>('/settings');
  }
}
