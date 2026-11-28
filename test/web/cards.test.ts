import { describe, expect, it } from 'vitest';
import type { Entry, ParseResult, Worker } from '../../src/engine/types.ts';
import { buildCards, countStatuses, statusOfDays } from '../../src/web/cards.ts';

const roster: Worker[] = [
  { id: 'a', name: 'Raju', dailyRate: 550 },
  { id: 'b', name: 'Suresh', dailyRate: 550 },
  { id: 'c', name: 'Pappu', dailyRate: 550 },
];

function entry(id: string, action: Entry['action']): Entry {
  return { id, date: '2026-11-28', action, transcript: 't', source: 'typed', createdAt: '2026-11-28T10:00:00.000Z' };
}

function result(actions: ParseResult['actions']): ParseResult {
  return { normalized: '', actions, ambiguities: [], unknownNames: [], confidence: 0.9 };
}

describe('buildCards', () => {
  it('has one unmarked card per worker when nothing is known', () => {
    const cards = buildCards(roster, [], null);
    expect(cards.map((c) => c.status)).toEqual(['unmarked', 'unmarked', 'unmarked']);
  });

  it('shows saved attendance and sums advances', () => {
    const cards = buildCards(
      roster,
      [
        entry('1', { kind: 'attendance', workerId: 'a', days: 0 }),
        entry('2', { kind: 'attendance', workerId: 'b', days: 1, implicit: true }),
        entry('3', { kind: 'advance', workerId: 'b', amount: 500 }),
        entry('4', { kind: 'advance', workerId: 'b', amount: 1000 }),
        entry('5', { kind: 'payment', workerId: 'c', amount: 2000 }),
      ],
      null,
    );
    expect(cards[0].status).toBe('absent');
    expect(cards[1]).toMatchObject({ status: 'full', implicit: true, advance: 1500 });
    expect(cards[2]).toMatchObject({ status: 'unmarked', payment: 2000 });
    expect(cards.every((c) => !c.pending)).toBe(true);
  });

  it('keeps the spoken correction for strike-through', () => {
    const cards = buildCards(
      roster,
      [],
      result([{ kind: 'attendance', workerId: 'b', days: 1, correction: { from: 0.5, to: 1, cue: 'nahi nahi' } }]),
    );
    expect(cards[1]).toMatchObject({ status: 'full', pending: true, correction: { from: 0.5, to: 1 } });
  });

  it('shows an overwrite of a saved mark as a correction', () => {
    const cards = buildCards(
      roster,
      [entry('1', { kind: 'attendance', workerId: 'a', days: 0.5 })],
      result([{ kind: 'attendance', workerId: 'a', days: 1 }]),
    );
    expect(cards[0]).toMatchObject({ status: 'full', correction: { from: 0.5, to: 1 }, pending: true });
  });

  it('ignores actions for workers not on the roster', () => {
    expect(() => buildCards(roster, [], result([{ kind: 'advance', workerId: 'zzz', amount: 5 }]))).not.toThrow();
  });
});

describe('statusOfDays and countStatuses', () => {
  it('maps every Days value', () => {
    expect([0, 0.5, 1, 1.5, 2].map((d) => statusOfDays(d as 0))).toEqual(['absent', 'half', 'full', 'dedh', 'double']);
  });

  it('counts per bucket', () => {
    const cards = buildCards(
      roster,
      [],
      result([
        { kind: 'attendance', workerId: 'a', days: 1.5 },
        { kind: 'attendance', workerId: 'b', days: 0 },
      ]),
    );
    expect(countStatuses(cards)).toEqual({ full: 0, half: 0, extra: 1, absent: 1, unmarked: 1 });
  });
});
