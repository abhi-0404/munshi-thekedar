// Demo seed: the crew roster plus a sample week of attendance. Pure (no Node APIs, no DOM), so the
// server and the browser-only store build the same data. Safe to import from Vite and from Node.
import type { Days, Entry, Worker } from '../engine/types.ts';
import { DEMO_CONTRACTOR, DEMO_ROSTER } from './demo.ts';

export const DEMO_SETTINGS = { contractorName: DEMO_CONTRACTOR };

export interface Seed {
  workers: Worker[];
  entries: Entry[];
}

interface SeedDay {
  /** Days before today (5 = oldest, 1 = yesterday). */
  back: number;
  /** What the contractor "said" that evening. Stored on every entry of that day. */
  transcript: string;
  /** Per-worker exceptions to the default of 1 full day. */
  exceptions: Record<string, Days>;
}

// Ramesh Kumar (w02): 1 + 1 + 1 + 1.5 + 1 = 5.5 days at 700/day = 3850 gross. The demo then
// adds a live 1500 advance ("Saadhe paanch din, saat sau roz, 3850"), so no advance is seeded.
const SAMPLE_WEEK: SeedDay[] = [
  { back: 5, transcript: 'sab aaye aaj', exceptions: {} },
  { back: 4, transcript: 'sab aaye, bas Kamla chhutti', exceptions: { w08: 0 } },
  { back: 3, transcript: 'sab aaye, Raju aur Pappu aadha din', exceptions: { w04: 0.5, w05: 0.5 } },
  { back: 2, transcript: 'sab aaye, Ramesh Kumar dedh hazri, Mohan Lal aadha din', exceptions: { w02: 1.5, w09: 0.5 } },
  { back: 1, transcript: 'sab aaye, Sunita aadha din', exceptions: { w07: 0.5 } },
];

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

/** Shifts an ISO date (YYYY-MM-DD) by n days. Pure UTC arithmetic, so no DST or timezone surprises. */
export function addDays(iso: string, n: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** Builds the demo roster and the sample week ending the day before `today` (YYYY-MM-DD). */
export function makeSeed(today: string): Seed {
  const workers: Worker[] = DEMO_ROSTER.map((w) => ({ ...w, aliases: w.aliases ? [...w.aliases] : undefined }));
  const entries: Entry[] = [];
  for (const day of SAMPLE_WEEK) {
    const date = addDays(today, -day.back);
    workers.forEach((w, i) => {
      const named = Object.hasOwn(day.exceptions, w.id);
      const days: Days = named ? day.exceptions[w.id] : 1;
      entries.push({
        id: `seed-${date}-${w.id}`,
        date,
        action: named ? { kind: 'attendance', workerId: w.id, days } : { kind: 'attendance', workerId: w.id, days, implicit: true },
        transcript: day.transcript,
        source: 'typed',
        // Evening, 13:00 UTC = 18:30 IST. Seconds order the entries within the day.
        createdAt: `${date}T13:00:${pad(i)}.000Z`,
      });
    });
  }
  return { workers, entries };
}
