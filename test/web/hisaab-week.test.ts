// End to end check of the demo numbers with the REAL engine and seed: the weekly hisaab must not
// depend on which weekday the demo is recorded on.
import { describe, expect, it } from 'vitest';
import { engine } from '../../src/engine/index.ts';
import type { Entry } from '../../src/engine/types.ts';
import { addDays, makeSeed } from '../../src/shared/seed.ts';
import { weekRange } from '../../src/web/format.ts';
import { initialSession, reduce, resultToEntries } from '../../src/web/session.ts';

const SAB_AAYE = 'Aaj sab aaye, bas Raju chhutti pe hai, Suresh aadha din... nahi nahi, Suresh poora din.';
const RAMESH_ADVANCE = 'Ramesh ko dedh hazaar advance diya.';

function runDemo(today: string, saveAttendance: boolean): Entry[] {
  const seed = makeSeed(today);
  const entries = [...seed.entries];
  let n = 0;
  const save = (text: string, pick?: string) => {
    let s = reduce(initialSession, { type: 'utterance', text, source: 'typed', result: engine.parse(text, seed.workers), date: '2026-11-28' });
    if (pick) s = reduce(s, { type: 'reply', reply: { kind: 'choice', workerId: pick } });
    expect(s.phase).toBe('reviewing');
    for (const e of resultToEntries(s.result!, today, text, 'typed')) {
      entries.push({ ...e, id: `live-${n++}`, createdAt: `${today}T10:00:${String(n).padStart(2, '0')}.000Z` });
    }
  };
  if (saveAttendance) save(SAB_AAYE);
  save(RAMESH_ADVANCE, 'w02');
  return entries;
}

function rameshKumar(today: string, saveAttendance: boolean) {
  const seed = makeSeed(today);
  const worker = seed.workers.find((w) => w.id === 'w02')!;
  const { from, to } = weekRange(today);
  const inRange = runDemo(today, saveAttendance).filter((e) => e.date >= from && e.date <= to);
  return engine.computeHisaab(worker, inRange, from, to);
}

// Seven consecutive dates cover every weekday (2026-11-22 is a Sunday).
const WEEK = Array.from({ length: 7 }, (_, i) => addDays('2026-11-22', i));

describe('Ramesh Kumar weekly hisaab on any weekday', () => {
  for (const today of WEEK) {
    it(`${today}: 6.5 days, 4550 gross, 1500 advance, 3050 net after today's line is saved`, () => {
      const h = rameshKumar(today, true);
      expect(h.days).toBe(6.5);
      expect(h.gross).toBe(4550);
      expect(h.advances).toBe(1500);
      expect(h.net).toBe(3050);
    });

    it(`${today}: 5.5 days, 3850 gross, 2350 net before today's line is saved`, () => {
      const h = rameshKumar(today, false);
      expect(h.days).toBe(5.5);
      expect(h.gross).toBe(3850);
      expect(h.net).toBe(2350);
    });
  }
});
