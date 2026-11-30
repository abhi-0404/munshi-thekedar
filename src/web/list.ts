// Long lists: what to show first, and what matches a search. Small crews are never searched, sorted or cut.
import type { Card, CardStatus } from './cards.ts';

/** Above this many workers a list gets a search box, a useful order and a "more" button. */
export const MANY = 24;
export const PAGE = 48;

export type CountKey = 'full' | 'half' | 'dedh' | 'absent' | 'unmarked';

/** "Double" is counted with "dedh": both are more than one day. */
export function countKey(s: CardStatus): CountKey {
  return s === 'double' ? 'dedh' : s;
}

export function matches(name: string, nameHi: string | undefined, query: string): boolean {
  const q = query.trim().toLowerCase();
  return !q || name.toLowerCase().includes(q) || (nameHi ?? '').includes(q);
}

const ORDER: Record<CountKey, number> = { absent: 1, half: 2, dedh: 3, unmarked: 4, full: 5 };

/** In a big crew: the people just named, then money, then absent and half days, and the long "full day" list last. */
export function exceptionsFirst(cards: Card[]): Card[] {
  const rank = (c: Card) => (c.pending && !c.implicit ? 0 : c.advance || c.payment ? 0.5 : ORDER[countKey(c.status)]);
  return cards.map((c, i) => ({ c, i })).sort((a, b) => rank(a.c) - rank(b.c) || a.i - b.i).map((x) => x.c);
}
