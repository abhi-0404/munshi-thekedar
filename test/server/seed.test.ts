import { describe, expect, it } from 'vitest';
import { DEMO_ROSTER } from '../../src/shared/demo.ts';
import { DEMO_SETTINGS, addDays, makeSeed } from '../../src/shared/seed.ts';
import { isIsoDate, validateEntriesBody, validateEntryInput, validateSettings, validateWorkerInput } from '../../server/validate.ts';

const TODAY = '2026-03-15';

function daysFor(workerId: string, seed = makeSeed(TODAY)): number {
  return seed.entries.reduce((s, e) => s + (e.action.workerId === workerId && e.action.kind === 'attendance' ? e.action.days : 0), 0);
}

describe('makeSeed', () => {
  it('returns the demo roster and settings', () => {
    const seed = makeSeed(TODAY);
    expect(seed.workers.map((w) => w.id)).toEqual(DEMO_ROSTER.map((w) => w.id));
    expect(DEMO_SETTINGS.contractorName).toBe('Santosh Patel');
  });

  it('gives Ramesh Kumar exactly 5.5 days, which is 3850 at 700 a day', () => {
    expect(daysFor('w02')).toBe(5.5);
    expect(daysFor('w02') * 700).toBe(3850);
  });

  it('marks all 18 workers for each of the 5 days before today, never today itself', () => {
    const seed = makeSeed(TODAY);
    expect(seed.entries).toHaveLength(90);
    const dates = [...new Set(seed.entries.map((e) => e.date))];
    expect(dates).toEqual(['2026-03-10', '2026-03-11', '2026-03-12', '2026-03-13', '2026-03-14']);
    for (const d of dates) expect(seed.entries.filter((e) => e.date === d)).toHaveLength(18);
  });

  it('has realistic variety: halves, one absence, one dedh hazri', () => {
    const days = makeSeed(TODAY).entries.map((e) => (e.action.kind === 'attendance' ? e.action.days : -1));
    expect(days.filter((d) => d === 0)).toHaveLength(1);
    expect(days.filter((d) => d === 1.5)).toHaveLength(1);
    expect(days.filter((d) => d === 0.5).length).toBeGreaterThanOrEqual(3);
  });

  it('stores a Hinglish transcript on every entry and no advance', () => {
    const seed = makeSeed(TODAY);
    expect(seed.entries.every((e) => e.transcript.trim().length > 0)).toBe(true);
    expect(seed.entries.some((e) => e.transcript === 'sab aaye, bas Kamla chhutti')).toBe(true);
    expect(seed.entries.every((e) => e.action.kind === 'attendance')).toBe(true);
  });

  it('has unique ids, valid dates and workers that exist', () => {
    const seed = makeSeed(TODAY);
    expect(new Set(seed.entries.map((e) => e.id)).size).toBe(seed.entries.length);
    const ids = new Set(seed.workers.map((w) => w.id));
    for (const e of seed.entries) {
      expect(isIsoDate(e.date)).toBe(true);
      expect(ids.has(e.action.workerId)).toBe(true);
    }
  });

  it('is pure: same input gives equal output, and the demo roster is not mutated', () => {
    const before = JSON.stringify(DEMO_ROSTER);
    expect(makeSeed(TODAY)).toEqual(makeSeed(TODAY));
    makeSeed(TODAY).workers[0].name = 'changed';
    expect(JSON.stringify(DEMO_ROSTER)).toBe(before);
  });

  it('crosses month and year boundaries correctly', () => {
    const seed = makeSeed('2026-01-03');
    expect(seed.entries[0].date).toBe('2025-12-29');
    expect(addDays('2024-03-01', -1)).toBe('2024-02-29');
  });
});

describe('validate', () => {
  const ok = () => true;
  it('isIsoDate accepts real dates only', () => {
    expect(isIsoDate('2024-02-29')).toBe(true);
    expect(isIsoDate('2025-02-29')).toBe(false);
    expect(isIsoDate('2025-2-9')).toBe(false);
    expect(isIsoDate(20250209)).toBe(false);
  });

  it('worker input is trimmed and unknown fields are dropped', () => {
    const r = validateWorkerInput({ name: '  Ravi  ', dailyRate: 500, id: 'hack', extra: 1 });
    expect(r).toEqual({ ok: true, value: { name: 'Ravi', dailyRate: 500 } });
  });

  it('worker phone must be digits and aliases must be strings', () => {
    expect(validateWorkerInput({ name: 'A', dailyRate: 5, phone: '+91 98' }).ok).toBe(false);
    expect(validateWorkerInput({ name: 'A', dailyRate: 5, aliases: [1] }).ok).toBe(false);
    expect(validateWorkerInput('nope').ok).toBe(false);
  });

  it('entry validation lists every problem', () => {
    const r = validateEntryInput({ date: 'x', action: { kind: 'attendance', workerId: 'w1', days: 9 }, transcript: 5, source: 'q' }, ok);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.length).toBeGreaterThanOrEqual(4);
  });

  it('with a today, allows any past day and at most one day ahead (month and year ends too)', () => {
    const one = (date: string, today: string) =>
      validateEntriesBody({ entries: [{ date, action: { kind: 'attendance', workerId: 'w1', days: 1 }, transcript: 't', source: 'typed' }] }, ok, today);
    expect(one('2026-11-28', '2026-11-29').ok).toBe(true);
    expect(one('2026-11-29', '2026-11-29').ok).toBe(true);
    expect(one('2026-11-30', '2026-11-29').ok).toBe(true);
    expect(one('2026-12-01', '2026-11-29').ok).toBe(false);
    expect(one('2027-01-01', '2026-12-31').ok).toBe(true);
    expect(one('2027-01-02', '2026-12-31').ok).toBe(false);
    expect(one('2026-12-31', '2027-01-01').ok).toBe(true);
    expect(one('2024-03-01', '2024-02-28').ok).toBe(false);
    expect(one('2024-02-29', '2024-02-28').ok).toBe(true);
    expect(one('2000-01-01', '2026-11-29').ok).toBe(true);
    expect(one('1999-12-31', '2026-11-29').ok).toBe(false);
    // Without a today (older callers) only the date shape is checked.
    expect(one('2099-01-01', undefined as unknown as string).ok).toBe(true);
  });

  it('keeps implicit and correction on attendance entries', () => {
    const r = validateEntriesBody(
      { entries: [{ date: '2026-03-14', action: { kind: 'attendance', workerId: 'w1', days: 1, implicit: true, correction: { from: 0.5, to: 1, cue: 'nahi nahi' } }, transcript: 't', source: 'sarvam' }] },
      ok,
    );
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.value[0].action).toEqual({ kind: 'attendance', workerId: 'w1', days: 1, implicit: true, correction: { from: 0.5, to: 1, cue: 'nahi nahi' } });
  });

  it('settings need a non-empty name of at most 60 characters', () => {
    expect(validateSettings({ contractorName: 'x'.repeat(61) }).ok).toBe(false);
    expect(validateSettings({}).ok).toBe(false);
    expect(validateSettings({ contractorName: 'Ok' }).ok).toBe(true);
  });
});
