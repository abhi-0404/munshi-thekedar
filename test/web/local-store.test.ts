import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LocalStore } from '../../src/web/store/localStore.ts';
import { newSaveId, type NewEntry } from '../../src/web/store/types.ts';

beforeEach(() => {
  const data = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  });
});

const advance: NewEntry = {
  date: '2026-11-28',
  action: { kind: 'advance', workerId: 'w02', amount: 1500 },
  transcript: 'Ramesh Kumar ko dedh hazaar advance diya',
  source: 'typed',
};

describe('LocalStore.addEntries with a saveId', () => {
  it('a retry adds nothing, a new save adds again', async () => {
    const store = new LocalStore(() => '2026-11-28');
    const id = newSaveId();
    const before = (await store.entries()).length;
    const first = await store.addEntries([advance], id);
    expect(await store.addEntries([advance], id)).toEqual(first);
    expect(await store.entries()).toHaveLength(before + 1);
    await store.addEntries([advance], newSaveId());
    expect(await store.entries()).toHaveLength(before + 2);
  });

  it('makes ids the server accepts', () => {
    for (let i = 0; i < 50; i++) expect(newSaveId()).toMatch(/^[A-Za-z0-9-]{8,64}$/);
  });
});
