import { describe, expect, it } from 'vitest';
import { buildCards } from '../../src/web/cards.ts';
import { countKey, exceptionsFirst, matches } from '../../src/web/list.ts';
import type { Action, Entry, ParseResult, Worker } from '../../src/engine/types.ts';

const roster: Worker[] = ['Asha', 'Bablu', 'Chandan', 'Dinesh', 'Esha'].map((name, i) => ({ id: `w${i}`, name, dailyRate: 500 }));
const entry = (action: Action, i: number): Entry => ({ id: `e${i}`, date: '2026-11-30', action, transcript: 'x', source: 'typed', createdAt: `2026-11-30T10:00:0${i}Z` });

describe('long lists', () => {
  it('puts money, then absent and half days, before the full days', () => {
    const saved = [
      entry({ kind: 'attendance', workerId: 'w0', days: 1 }, 0),
      entry({ kind: 'attendance', workerId: 'w1', days: 0.5 }, 1),
      entry({ kind: 'attendance', workerId: 'w2', days: 0 }, 2),
      entry({ kind: 'attendance', workerId: 'w3', days: 1 }, 3),
      entry({ kind: 'advance', workerId: 'w3', amount: 500 }, 4),
    ];
    expect(exceptionsFirst(buildCards(roster, saved, null)).map((c) => c.worker.name)).toEqual(['Dinesh', 'Chandan', 'Bablu', 'Esha', 'Asha']);
  });

  it('puts the people just named first, not the ones filled in by "sab aaye"', () => {
    const result: ParseResult = {
      normalized: 'x', ambiguities: [], unknownNames: [], confidence: 0.9,
      actions: roster.map((w) => ({ kind: 'attendance', workerId: w.id, days: w.id === 'w4' ? 0 : 1, implicit: w.id !== 'w4' })),
    };
    expect(exceptionsFirst(buildCards(roster, [], result))[0]!.worker.name).toBe('Esha');
  });

  it('counts double with dedh, and searches in both scripts', () => {
    expect(countKey('double')).toBe('dedh');
    expect(matches('Raju Ahirwar', 'राजू', ' raj ')).toBe(true);
    expect(matches('Raju Ahirwar', 'राजू', 'राजू')).toBe(true);
    expect(matches('Raju Ahirwar', undefined, 'mohan')).toBe(false);
    expect(matches('Raju Ahirwar', undefined, '')).toBe(true);
  });
});
