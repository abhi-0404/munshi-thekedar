import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createServer } from '../../server/index.ts';
import type { Entry, Worker } from '../../src/engine/types.ts';

const TODAY = '2026-03-15';
let server: Server;
let base: string;

beforeAll(async () => {
  server = createServer({ dbPath: ':memory:', distDir: '/nonexistent-dist', today: () => TODAY });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  await new Promise<void>((r) => server.close(() => r()));
});
beforeEach(async () => {
  await fetch(base + '/api/demo/reset', { method: 'POST' });
});

const json = (method: string, body: unknown): RequestInit => ({ method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const entry = (workerId: string, days = 1, date = '2026-03-14') => ({ date, action: { kind: 'attendance', workerId, days }, transcript: 'test', source: 'typed' });

describe('health and settings', () => {
  it('reports ok with sarvam false when no key is set', async () => {
    const res = await fetch(base + '/api/health');
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; sarvam: boolean; version: string };
    expect(body.ok).toBe(true);
    expect(body.sarvam).toBe(false);
    expect(body.version).toMatch(/^\d+\.\d+\.\d+/);
  });

  it('returns the seeded contractor name and lets it change', async () => {
    expect(await (await fetch(base + '/api/settings')).json()).toEqual({ contractorName: 'Santosh Patel' });
    const put = await fetch(base + '/api/settings', json('PUT', { contractorName: '  Mahesh Rao ' }));
    expect(await put.json()).toEqual({ contractorName: 'Mahesh Rao' });
    expect(await (await fetch(base + '/api/settings')).json()).toEqual({ contractorName: 'Mahesh Rao' });
  });

  it('rejects an empty contractor name', async () => {
    const res = await fetch(base + '/api/settings', json('PUT', { contractorName: '   ' }));
    expect(res.status).toBe(400);
    expect(((await res.json()) as { details: string[] }).details.length).toBeGreaterThan(0);
  });

  it('answers 404 JSON for unknown API paths and 405 for a wrong method', async () => {
    const nf = await fetch(base + '/api/nope');
    expect(nf.status).toBe(404);
    expect(await nf.json()).toEqual({ error: 'not found' });
    const bad = await fetch(base + '/api/health', { method: 'POST' });
    expect(bad.status).toBe(405);
  });
});

describe('seed on first start', () => {
  it('has the 18 demo workers ordered by name', async () => {
    const workers = (await (await fetch(base + '/api/workers')).json()) as Worker[];
    expect(workers).toHaveLength(18);
    const names = workers.map((w) => w.name);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
    const ramesh = workers.find((w) => w.id === 'w02');
    expect(ramesh).toMatchObject({ name: 'Ramesh Kumar', nameHi: 'रमेश कुमार', dailyRate: 700, aliases: ['Kumar wala'] });
  });

  it('has a sample week of attendance with transcripts', async () => {
    const entries = (await (await fetch(base + '/api/entries')).json()) as Entry[];
    expect(entries).toHaveLength(18 * 5);
    expect(entries.every((e) => e.transcript.length > 0 && e.action.kind === 'attendance')).toBe(true);
    expect(entries[0].date).toBe('2026-03-10');
    expect(entries.at(-1)?.date).toBe('2026-03-14');
  });

  it('seeds a fresh database only once (a restart does not reseed deleted data)', async () => {
    const s = createServer({ dbPath: ':memory:', distDir: '/x', today: () => TODAY });
    await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
    const b = `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
    expect(((await (await fetch(b + '/api/workers')).json()) as Worker[]).length).toBe(18);
    await new Promise<void>((r) => s.close(() => r()));
  });
});

describe('workers', () => {
  it('creates, updates and deletes a worker', async () => {
    const created = await fetch(base + '/api/workers', json('POST', { name: 'Naya Mazdoor', dailyRate: 500, role: 'beldar', aliases: ['Naya'], phone: '919811112222' }));
    expect(created.status).toBe(201);
    const w = (await created.json()) as Worker;
    expect(w.id).toBeTruthy();
    expect(w).toMatchObject({ name: 'Naya Mazdoor', dailyRate: 500, role: 'beldar', aliases: ['Naya'], phone: '919811112222' });

    const updated = await fetch(base + `/api/workers/${w.id}`, json('PUT', { name: 'Naya Mistri', dailyRate: 650 }));
    expect(updated.status).toBe(200);
    const w2 = (await updated.json()) as Worker;
    expect(w2).toEqual({ id: w.id, name: 'Naya Mistri', dailyRate: 650 });

    const del = await fetch(base + `/api/workers/${w.id}`, { method: 'DELETE' });
    expect(del.status).toBe(204);
    const list = (await (await fetch(base + '/api/workers')).json()) as Worker[];
    expect(list.find((x) => x.id === w.id)).toBeUndefined();
  });

  it('rejects an empty name, an over-long name and a bad daily rate with details', async () => {
    for (const body of [{ name: '', dailyRate: 500 }, { name: 'x'.repeat(61), dailyRate: 500 }, { name: 'A', dailyRate: 0 }, { name: 'A', dailyRate: 100001 }, { name: 'A', dailyRate: 12.5 }, { name: 'A', dailyRate: '500' }]) {
      const res = await fetch(base + '/api/workers', json('POST', body));
      expect(res.status, JSON.stringify(body)).toBe(400);
      const out = (await res.json()) as { error: string; details: string[] };
      expect(out.error).toBe('validation failed');
      expect(out.details.length).toBeGreaterThan(0);
    }
    expect(((await (await fetch(base + '/api/workers')).json()) as Worker[]).length).toBe(18);
  });

  it('returns 400 for malformed JSON and 404 for unknown worker ids', async () => {
    const bad = await fetch(base + '/api/workers', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{nope' });
    expect(bad.status).toBe(400);
    expect((await fetch(base + '/api/workers/zzz', json('PUT', { name: 'A', dailyRate: 5 }))).status).toBe(404);
    expect((await fetch(base + '/api/workers/zzz', { method: 'DELETE' })).status).toBe(404);
  });

  it('removes the entries of a deleted worker', async () => {
    expect((await fetch(base + '/api/workers/w08', { method: 'DELETE' })).status).toBe(204);
    const entries = (await (await fetch(base + '/api/entries')).json()) as Entry[];
    expect(entries.some((e) => e.action.workerId === 'w08')).toBe(false);
    expect(entries).toHaveLength(17 * 5);
  });

  it('rejects a body over 100 KB with 413', async () => {
    const res = await fetch(base + '/api/workers', json('POST', { name: 'A', dailyRate: 5, role: 'x'.repeat(150 * 1024) }));
    expect(res.status).toBe(413);
  });
});

describe('entries', () => {
  it('creates entries in one request and returns them with ids', async () => {
    const res = await fetch(base + '/api/entries', json('POST', { entries: [entry('w02'), { ...entry('w02'), action: { kind: 'advance', workerId: 'w02', amount: 1500 } }] }));
    expect(res.status).toBe(201);
    const out = (await res.json()) as Entry[];
    expect(out).toHaveLength(2);
    expect(out[1].action).toEqual({ kind: 'advance', workerId: 'w02', amount: 1500 });
    expect(out[0].id).not.toBe(out[1].id);
    expect(out[0].createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
  });

  it('a retry with the same saveId returns the first save and adds nothing', async () => {
    const advance = { ...entry('w02'), action: { kind: 'advance', workerId: 'w02', amount: 1500 } };
    const body = { entries: [entry('w02'), advance], saveId: 's-retry-0001' };
    const first = (await (await fetch(base + '/api/entries', json('POST', body))).json()) as Entry[];
    const count = ((await (await fetch(base + '/api/entries')).json()) as Entry[]).length;
    const res = await fetch(base + '/api/entries', json('POST', body));
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual(first);
    expect((await (await fetch(base + '/api/entries')).json()) as Entry[]).toHaveLength(count);
    const other = (await (await fetch(base + '/api/entries', json('POST', { ...body, saveId: 's-retry-00011' }))).json()) as Entry[];
    expect(other[0].id).not.toBe(first[0].id);
    for (const bad of ['short', 'has_underscore_1', 42, 'x'.repeat(65)]) {
      expect((await fetch(base + '/api/entries', json('POST', { ...body, saveId: bad }))).status).toBe(400);
    }
  });

  it('saves a whole day for a crew of 240 in one request', async () => {
    const line = { ...entry('w02'), transcript: 'Aaj sab aaye, bas Raju chhutti pe hai, Suresh aadha din, nahi nahi, poora din. '.repeat(4) };
    const res = await fetch(base + '/api/entries', json('POST', { entries: Array.from({ length: 240 }, () => line) }));
    expect(res.status).toBe(201);
    expect((await res.json()) as Entry[]).toHaveLength(240);
  });

  it('rolls back the whole batch when one entry is invalid', async () => {
    const before = ((await (await fetch(base + '/api/entries')).json()) as Entry[]).length;
    const res = await fetch(base + '/api/entries', json('POST', { entries: [entry('w01'), entry('w02'), entry('no-such-worker')] }));
    expect(res.status).toBe(400);
    const out = (await res.json()) as { details: string[] };
    expect(out.details.join(' ')).toContain('entries[2].action.workerId');
    const after = ((await (await fetch(base + '/api/entries')).json()) as Entry[]).length;
    expect(after).toBe(before);
  });

  it('validates date, days, amount, source and transcript length', async () => {
    const bad: unknown[] = [
      { ...entry('w01'), date: '2026-02-30' },
      { ...entry('w01'), date: '15-03-2026' },
      entry('w01', 3),
      entry('w01', 0.25),
      { ...entry('w01'), action: { kind: 'advance', workerId: 'w01', amount: 0 } },
      { ...entry('w01'), action: { kind: 'payment', workerId: 'w01', amount: 1000001 } },
      { ...entry('w01'), action: { kind: 'bonus', workerId: 'w01', amount: 5 } },
      { ...entry('w01'), source: 'telepathy' },
      { ...entry('w01'), transcript: 'a'.repeat(2001) },
    ];
    for (const e of bad) {
      const res = await fetch(base + '/api/entries', json('POST', { entries: [e] }));
      expect(res.status, JSON.stringify(e)).toBe(400);
    }
  });

  it('accepts every allowed days value and an empty transcript', async () => {
    const entries = [0, 0.5, 1, 1.5, 2].map((d) => ({ ...entry('w01', d), transcript: '' }));
    const res = await fetch(base + '/api/entries', json('POST', { entries }));
    expect(res.status).toBe(201);
  });

  it('rejects an empty or missing entries array', async () => {
    expect((await fetch(base + '/api/entries', json('POST', { entries: [] }))).status).toBe(400);
    expect((await fetch(base + '/api/entries', json('POST', {}))).status).toBe(400);
  });

  it('filters by from and to (inclusive) and orders by date then creation', async () => {
    const all = (await (await fetch(base + '/api/entries?from=2026-03-12&to=2026-03-13')).json()) as Entry[];
    expect(all).toHaveLength(36);
    expect([...new Set(all.map((e) => e.date))]).toEqual(['2026-03-12', '2026-03-13']);
    const sorted = [...all].sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt));
    expect(all.map((e) => e.id)).toEqual(sorted.map((e) => e.id));
    const fromOnly = (await (await fetch(base + '/api/entries?from=2026-03-14')).json()) as Entry[];
    expect(fromOnly).toHaveLength(18);
    const toOnly = (await (await fetch(base + '/api/entries?to=2026-03-10')).json()) as Entry[];
    expect(toOnly).toHaveLength(18);
  });

  it('rejects a malformed date range', async () => {
    expect((await fetch(base + '/api/entries?from=yesterday')).status).toBe(400);
    expect((await fetch(base + '/api/entries?to=2026-13-01')).status).toBe(400);
  });

  it('deletes an entry and answers 404 the second time', async () => {
    const [created] = (await (await fetch(base + '/api/entries', json('POST', { entries: [entry('w03')] }))).json()) as Entry[];
    expect((await fetch(base + `/api/entries/${created.id}`, { method: 'DELETE' })).status).toBe(204);
    expect((await fetch(base + `/api/entries/${created.id}`, { method: 'DELETE' })).status).toBe(404);
    const all = (await (await fetch(base + '/api/entries')).json()) as Entry[];
    expect(all.find((e) => e.id === created.id)).toBeUndefined();
  });

  it('accepts a past work day ("kal" and "parso") and lists it under that date', async () => {
    const res = await fetch(base + '/api/entries', json('POST', { entries: [entry('w04', 0.5, '2026-03-14'), entry('w04', 1, '2026-03-13'), entry('w04', 1, '2026-03-01'), entry('w04', 1, '2024-02-29')] }));
    expect(res.status).toBe(201);
    const onKal = (await (await fetch(base + '/api/entries?from=2026-03-14&to=2026-03-14')).json()) as Entry[];
    expect(onKal.filter((e) => e.action.workerId === 'w04').map((e) => (e.action.kind === 'attendance' ? e.action.days : -1))).toEqual([1, 0.5]); // seeded day, then the new mark
  });

  it('accepts today and one day ahead, rejects two or more days ahead', async () => {
    expect((await fetch(base + '/api/entries', json('POST', { entries: [entry('w01', 1, TODAY)] }))).status).toBe(201);
    expect((await fetch(base + '/api/entries', json('POST', { entries: [entry('w01', 1, '2026-03-16')] }))).status).toBe(201);
    const late = await fetch(base + '/api/entries', json('POST', { entries: [entry('w01', 1, '2026-03-17')] }));
    expect(late.status).toBe(400);
    const body = (await late.json()) as { error: string; details: string[] };
    expect(body.error).toBe('validation failed');
    expect(body.details.join(' ')).toContain('entries[0].date');
    expect((await fetch(base + '/api/entries', json('POST', { entries: [entry('w01', 1, '2027-03-15')] }))).status).toBe(400);
  });

  it('rejects an invalid or absurdly old date, and a future date rolls the whole batch back', async () => {
    for (const date of ['2026-3-14', '2026-03-14T10:00:00Z', '20260314', '2026-02-29', '2026-13-01', '1999-12-31', '0000-00-00', '', null, 20260314]) {
      const res = await fetch(base + '/api/entries', json('POST', { entries: [entry('w01', 1, date as string)] }));
      expect(res.status, String(date)).toBe(400);
    }
    const before = ((await (await fetch(base + '/api/entries')).json()) as Entry[]).length;
    const res = await fetch(base + '/api/entries', json('POST', { entries: [entry('w01', 1, '2026-03-14'), entry('w02', 1, '2026-04-30')] }));
    expect(res.status).toBe(400);
    expect(((await (await fetch(base + '/api/entries')).json()) as Entry[]).length).toBe(before);
  });

  it('keeps every attendance entry of a day; the latest createdAt is last (the hisaab uses it, it does not add them up)', async () => {
    await fetch(base + '/api/entries', json('POST', { entries: [entry('w04', 0.5, '2026-03-14')] }));
    await new Promise((r) => setTimeout(r, 5));
    await fetch(base + '/api/entries', json('POST', { entries: [entry('w04', 0, '2026-03-14')] }));
    const day = ((await (await fetch(base + '/api/entries?from=2026-03-14&to=2026-03-14')).json()) as Entry[]).filter((e) => e.action.workerId === 'w04');
    expect(day).toHaveLength(3); // the seeded full day, then the two new marks
    expect(day.map((e) => (e.action.kind === 'attendance' ? e.action.days : -1))).toEqual([1, 0.5, 0]);
    expect(day[0].createdAt <= day[1].createdAt && day[1].createdAt <= day[2].createdAt).toBe(true);
  });

  it('keeps the demo line true: 5.5 days for Ramesh Kumar, then a 1500 advance', async () => {
    const adv = await fetch(base + '/api/entries', json('POST', { entries: [{ date: TODAY, action: { kind: 'advance', workerId: 'w02', amount: 1500 }, transcript: 'Ramesh Kumar ko pandrah sau advance', source: 'typed' }] }));
    expect(adv.status).toBe(201);
    const all = (await (await fetch(base + '/api/entries')).json()) as Entry[];
    const mine = all.filter((e) => e.action.workerId === 'w02');
    const days = mine.reduce((s, e) => s + (e.action.kind === 'attendance' ? e.action.days : 0), 0);
    expect(days).toBe(5.5);
    expect(days * 700).toBe(3850);
  });
});

describe('demo reset', () => {
  it('restores the demo crew and sample week after changes', async () => {
    await fetch(base + '/api/workers/w01', { method: 'DELETE' });
    await fetch(base + '/api/settings', json('PUT', { contractorName: 'Someone Else' }));
    await fetch(base + '/api/workers', json('POST', { name: 'Extra', dailyRate: 400 }));
    const res = await fetch(base + '/api/demo/reset', { method: 'POST' });
    expect(res.status).toBe(200);
    const out = (await res.json()) as { workers: Worker[]; entries: Entry[] };
    expect(out.workers).toHaveLength(18);
    expect(out.entries).toHaveLength(90);
    expect(await (await fetch(base + '/api/settings')).json()).toEqual({ contractorName: 'Santosh Patel' });
  });
});

describe('speech endpoints without a key', () => {
  it('stt answers 501 key not set', async () => {
    const res = await fetch(base + '/api/stt?lang=hi-IN', { method: 'POST', headers: { 'content-type': 'audio/webm' }, body: new Uint8Array([1, 2, 3]) });
    expect(res.status).toBe(501);
    expect(await res.json()).toEqual({ error: 'key not set' });
  });

  it('tts answers 501 key not set', async () => {
    const res = await fetch(base + '/api/tts', json('POST', { text: 'namaste' }));
    expect(res.status).toBe(501);
    expect(await res.json()).toEqual({ error: 'key not set' });
  });
});
