// Weekly (or any period) hisaab for one worker.

import type { Entry, Hisaab, Worker } from './types.ts';

function round2(x: number): number {
  return Math.round(x * 100) / 100;
}

/**
 * Sum a worker's attendance, advances and payments between `from` and `to` (inclusive, YYYY-MM-DD).
 * If a date has several attendance entries the latest createdAt wins (ties: the later one in the array).
 * gross = days * dailyRate, net = gross - advances - payments. Lines are sorted by date, oldest first.
 */
export function computeHisaab(worker: Worker, entries: Entry[], from: string, to: string): Hisaab {
  const latest = new Map<string, { entry: Entry; days: number }>();
  let advances = 0;
  let payments = 0;
  const money: NonNullable<Hisaab['money']> = [];
  for (const e of entries) {
    const a = e.action;
    if (a.workerId !== worker.id) continue;
    if (e.date < from || e.date > to) continue;
    if (a.kind === 'attendance') {
      const cur = latest.get(e.date);
      if (!cur || e.createdAt >= cur.entry.createdAt) latest.set(e.date, { entry: e, days: a.days });
    } else if (a.kind === 'advance') {
      advances += a.amount;
      money.push({ date: e.date, kind: a.kind, amount: a.amount, transcript: e.transcript });
    } else {
      payments += a.amount;
      money.push({ date: e.date, kind: a.kind, amount: a.amount, transcript: e.transcript });
    }
  }
  const lines = [...latest.entries()]
    .sort((x, y) => (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0))
    .map(([date, v]) => ({ date, days: v.days, transcript: v.entry.transcript }));
  const days = lines.reduce((s, l) => s + l.days, 0);
  const gross = round2(days * worker.dailyRate);
  advances = round2(advances);
  payments = round2(payments);
  return {
    workerId: worker.id,
    from,
    to,
    days: round2(days),
    dailyRate: worker.dailyRate,
    gross,
    advances,
    payments,
    net: round2(gross - advances - payments),
    lines,
    money: money.sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : 0)),
  };
}
