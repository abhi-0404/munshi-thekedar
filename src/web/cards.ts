// Pure view-model for the "Aaj" card grid: roster + today's saved entries + the pending parse result.
import type { Action, Days, Entry, ParseResult, Worker } from '../engine/types.ts';
import type { StatusCounts } from './format.ts';

export type CardStatus = 'unmarked' | 'absent' | 'half' | 'full' | 'dedh' | 'double';

export const STATUS_LABEL: Record<CardStatus, { hi: string; en: string }> = {
  unmarked: { hi: 'Baaki', en: 'not marked' },
  absent: { hi: 'Chhutti', en: 'absent' },
  half: { hi: 'Aadha din', en: 'half day' },
  full: { hi: 'Poora din', en: 'full day' },
  dedh: { hi: 'Dedh din', en: '1.5 days' },
  double: { hi: 'Double', en: '2 days' },
};

export function statusOfDays(d: Days): CardStatus {
  if (d === 0) return 'absent';
  if (d === 0.5) return 'half';
  if (d === 1) return 'full';
  if (d === 1.5) return 'dedh';
  return 'double';
}

export interface Card {
  worker: Worker;
  status: CardStatus;
  days: Days | null;
  /** Set by "sab aaye" rather than said by name. */
  implicit: boolean;
  /** Old value to show struck through (a spoken self-correction or an overwritten mark). */
  correction: { from: Days; to: Days } | null;
  advance: number;
  payment: number;
  /** True when this card is touched by the not yet saved result. */
  pending: boolean;
}

function emptyCard(worker: Worker): Card {
  return { worker, status: 'unmarked', days: null, implicit: false, correction: null, advance: 0, payment: 0, pending: false };
}

function apply(card: Card, a: Action, pending: boolean): void {
  if (a.kind === 'attendance') {
    const previous = card.days;
    card.days = a.days;
    card.status = statusOfDays(a.days);
    card.implicit = !!a.implicit;
    if (a.correction) card.correction = { from: a.correction.from, to: a.correction.to };
    else if (previous !== null && previous !== a.days && pending) card.correction = { from: previous, to: a.days };
    else if (!pending) card.correction = null;
  } else if (a.kind === 'advance') {
    card.advance += a.amount;
  } else {
    card.payment += a.amount;
  }
  if (pending) card.pending = true;
}

/** One card per roster worker. Saved entries first (in the given order), then the pending result on top. */
export function buildCards(roster: Worker[], saved: Entry[], result: ParseResult | null): Card[] {
  const byId = new Map<string, Card>(roster.map((w) => [w.id, emptyCard(w)]));
  for (const e of saved) {
    const c = byId.get(e.action.workerId);
    if (c) apply(c, e.action, false);
  }
  if (result) {
    for (const a of result.actions) {
      const c = byId.get(a.workerId);
      if (c) apply(c, a, true);
    }
  }
  return roster.map((w) => byId.get(w.id) as Card);
}

export function countStatuses(cards: Card[]): StatusCounts {
  const c: StatusCounts = { full: 0, half: 0, extra: 0, absent: 0, unmarked: 0 };
  for (const card of cards) {
    if (card.status === 'full') c.full++;
    else if (card.status === 'half') c.half++;
    else if (card.status === 'dedh' || card.status === 'double') c.extra++;
    else if (card.status === 'absent') c.absent++;
    else c.unmarked++;
  }
  return c;
}
