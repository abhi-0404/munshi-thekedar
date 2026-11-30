import { describe, expect, it } from 'vitest';
import { computeHisaab } from '../../src/engine/hisaab.ts';
import { DEMO_ROSTER } from '../../src/shared/demo.ts';
import type { Action, Entry } from '../../src/engine/types.ts';

const KUMAR = DEMO_ROSTER.find((w) => w.id === 'w02')!; // 700 per day
const YADAV = DEMO_ROSTER.find((w) => w.id === 'w01')!; // 800 per day

let n = 0;
function entry(date: string, action: Action, transcript = 'x', createdAt = `2026-11-${String(10 + (n % 15)).padStart(2, '0')}T08:00:00.000Z`): Entry {
  n++;
  return { id: `e${n}`, date, action, transcript, source: 'typed', createdAt };
}
const att = (workerId: string, days: 0 | 0.5 | 1 | 1.5 | 2): Action => ({ kind: 'attendance', workerId, days });

// The seeded sample week behind the demo: 5.5 days at 700, 1500 advance -> 2350 to pay.
function sampleWeek(): Entry[] {
  return [
    entry('2026-11-21', att('w02', 1), 'Aaj sab aaye'),
    entry('2026-11-22', att('w02', 1), 'Aaj sab aaye'),
    entry('2026-11-23', att('w02', 0.5), 'Ramesh Kumar aadha din'),
    entry('2026-11-24', att('w02', 1), 'Ramesh Kumar poora din'),
    entry('2026-11-25', att('w02', 1), 'Aaj sab aaye'),
    entry('2026-11-26', att('w02', 1), 'Aaj sab aaye'),
    entry('2026-11-27', att('w02', 0), 'Ramesh Kumar chhutti'),
    entry('2026-11-28', att('w02', 1), 'Aaj sab aaye'),
    entry('2026-11-24', { kind: 'advance', workerId: 'w02', amount: 1500 }, 'Ramesh Kumar ko dedh hazaar advance'),
  ];
}

describe('computeHisaab', () => {
  it('reproduces the demo numbers: 5.5 days x 700 = 3850, minus 1500 = 2350', () => {
    const h = computeHisaab(KUMAR, sampleWeek(), '2026-11-22', '2026-11-28');
    expect(h).toMatchObject({ workerId: 'w02', from: '2026-11-22', to: '2026-11-28', days: 5.5, dailyRate: 700, gross: 3850, advances: 1500, payments: 0, net: 2350 });
  });

  it('dates are inclusive at both ends', () => {
    const h = computeHisaab(KUMAR, sampleWeek(), '2026-11-22', '2026-11-28');
    expect(h.lines[0]!.date).toBe('2026-11-22');
    expect(h.lines[h.lines.length - 1]!.date).toBe('2026-11-28');
    expect(h.lines).toHaveLength(7);
    const one = computeHisaab(KUMAR, sampleWeek(), '2026-11-23', '2026-11-23');
    expect(one.days).toBe(0.5);
  });

  it('leaves out days outside the range', () => {
    const h = computeHisaab(KUMAR, sampleWeek(), '2026-11-23', '2026-11-25');
    expect(h.days).toBe(2.5);
    expect(h.advances).toBe(1500);
    const none = computeHisaab(KUMAR, sampleWeek(), '2026-12-01', '2026-12-07');
    expect(none).toMatchObject({ days: 0, gross: 0, advances: 0, net: 0, lines: [] });
  });

  it('lines are sorted by date, oldest first, even if entries arrive shuffled', () => {
    const shuffled = [...sampleWeek()].reverse();
    const h = computeHisaab(KUMAR, shuffled, '2026-11-01', '2026-11-30');
    const dates = h.lines.map((l) => l.date);
    expect(dates).toEqual([...dates].sort());
  });

  it('lines quote the transcript', () => {
    const h = computeHisaab(KUMAR, sampleWeek(), '2026-11-22', '2026-11-28');
    expect(h.lines.find((l) => l.date === '2026-11-23')).toEqual({ date: '2026-11-23', days: 0.5, transcript: 'Ramesh Kumar aadha din' });
  });

  it('if a date has several attendance entries the latest createdAt wins', () => {
    const entries = [
      entry('2026-11-23', att('w02', 0.5), 'pehle aadha', '2026-11-23T09:00:00.000Z'),
      entry('2026-11-23', att('w02', 1), 'phir poora', '2026-11-23T18:00:00.000Z'),
      entry('2026-11-23', att('w02', 0), 'sabse pehle chhutti', '2026-11-23T07:00:00.000Z'),
    ];
    const h = computeHisaab(KUMAR, entries, '2026-11-23', '2026-11-23');
    expect(h.days).toBe(1);
    expect(h.lines).toEqual([{ date: '2026-11-23', days: 1, transcript: 'phir poora' }]);
  });

  it('on equal createdAt the later entry in the list wins', () => {
    const t = '2026-11-23T09:00:00.000Z';
    const h = computeHisaab(KUMAR, [entry('2026-11-23', att('w02', 0.5), 'a', t), entry('2026-11-23', att('w02', 2), 'b', t)], '2026-11-23', '2026-11-23');
    expect(h.days).toBe(2);
  });

  it('ignores other workers', () => {
    const entries = [...sampleWeek(), entry('2026-11-25', att('w01', 1)), entry('2026-11-25', { kind: 'advance', workerId: 'w01', amount: 999 })];
    expect(computeHisaab(KUMAR, entries, '2026-11-22', '2026-11-28').net).toBe(2350);
    const y = computeHisaab(YADAV, entries, '2026-11-22', '2026-11-28');
    expect(y).toMatchObject({ days: 1, gross: 800, advances: 999, net: -199 });
  });

  it('subtracts payments as well as advances, and sums several of each', () => {
    const entries = [
      entry('2026-11-22', att('w02', 2)),
      entry('2026-11-23', { kind: 'advance', workerId: 'w02', amount: 300 }),
      entry('2026-11-23', { kind: 'advance', workerId: 'w02', amount: 200 }),
      entry('2026-11-24', { kind: 'payment', workerId: 'w02', amount: 400 }),
    ];
    const h = computeHisaab(KUMAR, entries, '2026-11-22', '2026-11-28');
    expect(h).toMatchObject({ days: 2, gross: 1400, advances: 500, payments: 400, net: 500 });
  });

  it('advances and payments are not attendance lines', () => {
    const h = computeHisaab(KUMAR, [entry('2026-11-22', { kind: 'advance', workerId: 'w02', amount: 300 })], '2026-11-22', '2026-11-22');
    expect(h.lines).toEqual([]);
    expect(h.net).toBe(-300);
  });

  it('counts an absent day as a line with 0 days', () => {
    const h = computeHisaab(KUMAR, [entry('2026-11-22', att('w02', 0), 'Ramesh Kumar chhutti')], '2026-11-22', '2026-11-22');
    expect(h.lines).toEqual([{ date: '2026-11-22', days: 0, transcript: 'Ramesh Kumar chhutti' }]);
  });

  it('handles an empty ledger', () => {
    expect(computeHisaab(KUMAR, [], '2026-11-22', '2026-11-28')).toEqual({
      workerId: 'w02', from: '2026-11-22', to: '2026-11-28', days: 0, dailyRate: 700, gross: 0, advances: 0, payments: 0, net: 0, lines: [], money: [],
    });
  });

  it('does not mutate its input', () => {
    const entries = sampleWeek();
    const copy = JSON.stringify(entries);
    computeHisaab(KUMAR, entries, '2026-11-22', '2026-11-28');
    expect(JSON.stringify(entries)).toBe(copy);
  });
});
