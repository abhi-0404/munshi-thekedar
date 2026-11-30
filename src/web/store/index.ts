import { todayISO } from '../format.ts';
import { API_BASE, ApiStore } from './apiStore.ts';
import { LocalStore } from './localStore.ts';
import type { Health, Store } from './types.ts';

export { newSaveId } from './types.ts';
export type { Health, NewEntry, Settings, Store, WorkerInput } from './types.ts';

export const HEALTH_TIMEOUT_MS = 1500;

async function probeHealth(): Promise<Health | null> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), HEALTH_TIMEOUT_MS);
  try {
    const res = await fetch(`${API_BASE}/health`, { signal: ctl.signal });
    if (!res.ok) return null;
    const body = (await res.json()) as Partial<Health>;
    if (!body || body.ok !== true) return null;
    return { ok: true, sarvam: body.sarvam === true, version: body.version };
  } catch {
    // no server (static site), blocked, timed out or not JSON
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** ApiStore when GET /api/health answers within 1.5 s, otherwise a LocalStore (works as a static site). */
export async function pickStore(): Promise<Store> {
  const health = await probeHealth();
  if (health) return new ApiStore(health);
  return new LocalStore(() => todayISO());
}
