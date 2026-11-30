// "Kal" / "parso" entries: the work day is fixed when the utterance is parsed and travels with the pending result.
// These tests use hand-built ParseResults and a fake engine, so they do not depend on the parser.
import { describe, expect, it } from 'vitest';
import { engine } from '../../src/engine/index.ts';
import type { Action, Ambiguity, Engine, Entry, ParseResult, Worker } from '../../src/engine/types.ts';
import { DEMO_ROSTER } from '../../src/shared/demo.ts';
import { makeSeed } from '../../src/shared/seed.ts';
import { buildCards, countStatuses } from '../../src/web/cards.ts';
import { SAMPLE_LINES } from '../../src/web/components/DemoPanel.tsx';
import { statusText } from '../../src/web/components/MicPanel.tsx';
import { dayWord, dayWordEn, formatPastDay, weekRange } from '../../src/web/format.ts';
import {
  DAY_ISSUE_FALLBACK,
  dateForResult,
  dayIssueText,
  initialSession,
  isReviewPhase,
  isUsableSentence,
  reduce,
  resultToEntries,
  routeText,
  type SessionEvent,
  type Source,
  type SessionState,
} from '../../src/web/session.ts';

function result(over: Partial<ParseResult> = {}): ParseResult {
  return { normalized: 'x', actions: [], ambiguities: [], unknownNames: [], confidence: 0.9, ...over };
}
const att = (workerId: string, days: 0 | 0.5 | 1 | 1.5 | 2, implicit = false): Action =>
  implicit ? { kind: 'attendance', workerId, days, implicit: true } : { kind: 'attendance', workerId, days };
const run = (events: SessionEvent[], from: SessionState = initialSession): SessionState => events.reduce(reduce, from);
const say = (r: ParseResult, date: string, text = 'bolo', source: Source = 'web-speech'): SessionEvent => ({
  type: 'utterance',
  text,
  source,
  result: r,
  date,
});
const reply = (kind: 'yes' | 'no'): SessionEvent => ({ type: 'reply', reply: { kind } });

/** An engine whose parse() returns a canned result, so routeText can be tested without the real parser. */
function fakeEngine(parsed: ParseResult, readBack = ''): Pick<Engine, 'parse' | 'parseReply' | 'readBack'> {
  return { parse: () => parsed, parseReply: () => ({ kind: 'unclear' }), readBack: () => readBack };
}
const roster: Worker[] = [
  { id: 'w01', name: 'Ramesh Yadav', dailyRate: 800 },
  { id: 'w02', name: 'Ramesh Kumar', dailyRate: 700 },
  { id: 'w04', name: 'Raju Ahirwar', dailyRate: 550 },
];

describe('dateForResult', () => {
  it('is today when there is no offset', () => {
    expect(dateForResult(result(), '2026-11-29')).toBe('2026-11-29');
  });

  it('kal is yesterday, parso the day before', () => {
    expect(dateForResult(result({ dayOffset: -1 }), '2026-11-29')).toBe('2026-11-28');
    expect(dateForResult(result({ dayOffset: -2 }), '2026-11-29')).toBe('2026-11-27');
  });

  it('is correct across month, year and leap-day ends', () => {
    expect(dateForResult(result({ dayOffset: -1 }), '2026-12-01')).toBe('2026-11-30');
    expect(dateForResult(result({ dayOffset: -2 }), '2026-12-01')).toBe('2026-11-29');
    expect(dateForResult(result({ dayOffset: -1 }), '2027-01-01')).toBe('2026-12-31');
    expect(dateForResult(result({ dayOffset: -2 }), '2027-01-01')).toBe('2026-12-30');
    expect(dateForResult(result({ dayOffset: -2 }), '2027-01-02')).toBe('2026-12-31');
    expect(dateForResult(result({ dayOffset: -1 }), '2026-03-01')).toBe('2026-02-28');
    expect(dateForResult(result({ dayOffset: -2 }), '2024-03-01')).toBe('2024-02-28');
    expect(dateForResult(result({ dayOffset: -1 }), '2024-03-01')).toBe('2024-02-29');
  });

  it('does not slip a day around a daylight saving change', () => {
    // Local-time arithmetic: these dates sit on common DST switches in other zones.
    expect(dateForResult(result({ dayOffset: -1 }), '2026-03-29')).toBe('2026-03-28');
    expect(dateForResult(result({ dayOffset: -1 }), '2026-11-01')).toBe('2026-10-31');
  });
});

describe('routeText captures the day at parse time', () => {
  it('stamps a free utterance with today + dayOffset', () => {
    const e = routeText(fakeEngine(result({ actions: [att('w04', 0.5)], dayOffset: -1 })), roster, initialSession, 'Kal Raju aadha din', 'typed', 'free', '2026-11-29');
    expect(e).toMatchObject({ type: 'utterance', date: '2026-11-28' });
  });

  it('stamps today when the result has no offset', () => {
    const e = routeText(fakeEngine(result({ actions: [att('w04', 1)] })), roster, initialSession, 'Raju poora din', 'typed', 'free', '2026-11-29');
    expect(e).toMatchObject({ type: 'utterance', date: '2026-11-29' });
  });

  it('a sentence typed over a pending review is stamped from its own offset', () => {
    const pending = run([say(result({ actions: [att('w04', 1)] }), '2026-11-29')]);
    const long = 'Parso Raju aur Ramesh aadha din aaye the';
    const e = routeText(fakeEngine(result({ actions: [att('w04', 0.5)], dayOffset: -2 })), roster, pending, long, 'typed', 'free', '2026-11-29');
    expect(e).toMatchObject({ type: 'utterance', date: '2026-11-27' });
  });

  it('the day is the one at parse time even if the save happens after midnight', () => {
    // Parsed at 23:59 on 28 Nov for "kal", saved at 00:01 on 29 Nov: still 27 Nov.
    const ev = routeText(fakeEngine(result({ actions: [att('w04', 0.5)], dayOffset: -1 })), roster, initialSession, 'Kal Raju aadha din', 'typed', 'free', '2026-11-28');
    let s = reduce(initialSession, ev);
    s = run([{ type: 'readback-done' }, reply('yes')], s);
    expect(s.phase).toBe('saving');
    const entries = resultToEntries(s.result as ParseResult, s.date, s.transcript, s.source);
    expect(entries.map((e) => e.date)).toEqual(['2026-11-27']);
  });
});

describe('the date travels with the pending result', () => {
  const yesterday = '2026-11-28';
  const ramesh: Ambiguity = { heard: 'ramesh', candidateIds: ['w01', 'w02'], pending: { kind: 'advance', workerId: '', amount: 1500 } };

  it('is set on review and shown while reviewing, confirming and saving', () => {
    let s = run([say(result({ actions: [att('w04', 0.5)], dayOffset: -1 }), yesterday)]);
    expect(s.phase).toBe('reviewing');
    expect(s.date).toBe(yesterday);
    s = reduce(s, { type: 'readback-done' });
    expect(s.date).toBe(yesterday);
    s = reduce(s, reply('yes'));
    expect(s.phase).toBe('saving');
    expect(s.date).toBe(yesterday);
    s = reduce(s, { type: 'save-ok' });
    expect(s.phase).toBe('saved');
    expect(s.date).toBe(yesterday);
    expect(s.result?.dayOffset).toBe(-1);
  });

  it('survives the ambiguity question (kaun sa Ramesh)', () => {
    let s = run([say(result({ ambiguities: [ramesh], dayOffset: -1 }), yesterday)]);
    expect(s.phase).toBe('asking-which');
    expect(s.date).toBe(yesterday);
    s = reduce(s, { type: 'reply', reply: { kind: 'choice', workerId: 'w02' } });
    expect(s.phase).toBe('reviewing');
    expect(s.date).toBe(yesterday);
    expect(s.result?.dayOffset).toBe(-1);
    expect(s.result?.actions).toEqual([{ kind: 'advance', workerId: 'w02', amount: 1500 }]);
  });

  it('survives an unclear reply and a chain of two questions', () => {
    const second: Ambiguity = { heard: 'x', candidateIds: ['w02', 'w04'], pending: { kind: 'attendance', workerId: '', days: 0.5 } };
    let s = run([say(result({ ambiguities: [ramesh, second], dayOffset: -2 }), '2026-11-27')]);
    s = reduce(s, { type: 'reply', reply: { kind: 'unclear' } });
    expect(s.date).toBe('2026-11-27');
    s = reduce(s, { type: 'reply', reply: { kind: 'choice', workerId: 'w01' } });
    expect(s.phase).toBe('asking-which');
    expect(s.date).toBe('2026-11-27');
    s = reduce(s, { type: 'reply', reply: { kind: 'choice', workerId: 'w04' } });
    expect(s.phase).toBe('reviewing');
    expect(s.date).toBe('2026-11-27');
    expect(s.result?.dayOffset).toBe(-2);
  });

  it('survives a failed save and the retry', () => {
    let s = run([say(result({ actions: [att('w04', 0.5)], dayOffset: -1 }), yesterday), reply('yes')]);
    s = reduce(s, { type: 'save-failed', message: 'Server se jawab nahi aaya. Dobara try kijiye.' });
    expect(s.phase).toBe('error');
    expect(s.date).toBe(yesterday);
    s = reduce(s, { type: 'retry' });
    expect(s.phase).toBe('saving');
    expect(s.date).toBe(yesterday);
    expect(s.result?.dayOffset).toBe(-1);
    // Two failures in a row still keep it.
    s = run([{ type: 'save-failed', message: 'again' }, { type: 'retry' }], s);
    expect(s.phase).toBe('saving');
    expect(s.date).toBe(yesterday);
  });

  it('"nahi" throws the pending day away: the re-recorded line decides its own day', () => {
    const s = run([say(result({ actions: [att('w04', 0.5)], dayOffset: -1 }), yesterday), { type: 'readback-done' }, reply('no')]);
    expect(s.result).toBeNull();
    expect(s.date).toBe('');
    // The next line says nothing about a day, so it is today, never silently "kal" again.
    const again = reduce(s, say(result({ actions: [att('w04', 0.5)] }), '2026-11-29'));
    expect(again.date).toBe('2026-11-29');
    expect(again.result?.dayOffset).toBeUndefined();
  });

  it('a new utterance replaces result and date together: two days never share one review', () => {
    const kal = run([say(result({ actions: [att('w04', 0.5)], dayOffset: -1 }), '2026-11-28')]);
    const aaj = reduce(kal, say(result({ actions: [att('w02', 1)] }), '2026-11-29'));
    expect(aaj.date).toBe('2026-11-29');
    expect(aaj.result?.dayOffset).toBeUndefined();
    expect(aaj.result?.actions).toEqual([att('w02', 1)]);
    const parso = reduce(aaj, say(result({ actions: [att('w01', 1)], dayOffset: -2 }), '2026-11-27'));
    expect(parso.date).toBe('2026-11-27');
    expect(parso.result?.actions).toEqual([att('w01', 1)]);
    const entries = resultToEntries(parso.result as ParseResult, parso.date, 't', 'typed');
    expect(new Set(entries.map((e) => e.date))).toEqual(new Set(['2026-11-27']));
  });

  it('a query clears the date', () => {
    const s = run([say(result({ actions: [att('w04', 0.5)], dayOffset: -1 }), yesterday), say(result({ query: { kind: 'summary-today' } }), '2026-11-29')]);
    expect(s.date).toBe('');
    expect(s.result).toBeNull();
  });

  it('a mic reply that is only unclear leaves the pending day alone', () => {
    const pending = run([say(result({ actions: [att('w04', 0.5)], dayOffset: -1 }), yesterday), { type: 'readback-done' }]);
    const after = reduce(pending, { type: 'reply', reply: { kind: 'unclear' } });
    expect(after.date).toBe(yesterday);
    expect(after.result?.dayOffset).toBe(-1);
  });
});

describe('dayIssue: nothing is saved, the instruction is given, the mic stays usable', () => {
  const mixed = (): ParseResult => result({ dayIssue: 'mixed', confidence: 0.9 });
  const future = (): ParseResult => result({ dayIssue: 'future', confidence: 0.9 });

  it('typed text goes idle with the day-issue notice and no date', () => {
    for (const source of ['typed', 'wispr-flow'] as const) {
      const s = run([say(mixed(), '2026-11-29', 'kal aur parso', source)]);
      expect(s.phase).toBe('idle');
      expect(s.notice).toBe('day-issue');
      expect(s.date).toBe('');
      expect(isReviewPhase(s.phase)).toBe(false);
      expect(s.result?.dayIssue).toBe('mixed');
    }
  });

  it('spoken text keeps the mic open (listening), typing-only browsers stay idle', () => {
    const spoken = run([say(future(), '2026-11-29')]);
    expect(spoken.phase).toBe('listening');
    expect(spoken.notice).toBe('day-issue');
    const noMic = run([{ type: 'mic-support', supported: false }, say(future(), '2026-11-29')]);
    expect(noMic.phase).toBe('idle');
    expect(noMic.notice).toBe('day-issue');
  });

  it('drops any actions or questions the engine left in the result, so nothing can be saved', () => {
    const odd = result({ dayIssue: 'future', actions: [att('w04', 0)], ambiguities: [{ heard: 'r', candidateIds: ['w01', 'w02'], pending: att('', 1) }] });
    const s = run([say(odd, '2026-11-29', 'kal se nahi aayega', 'typed')]);
    expect(s.result?.actions).toEqual([]);
    expect(s.result?.ambiguities).toEqual([]);
    expect(s.ambiguity).toBeNull();
    expect(reduce(s, reply('yes'))).toBe(s);
    expect(reduce(s, { type: 'readback-done' })).toBe(s);
  });

  it('the mic can be started again right away', () => {
    const s = run([say(mixed(), '2026-11-29', 'x', 'typed'), { type: 'start' }]);
    expect(s.phase).toBe('listening');
    expect(s.notice).toBeNull();
    expect(s.result).toBeNull();
  });

  it('a good line after a day problem works and clears the notice', () => {
    const s = run([say(mixed(), '2026-11-29', 'x', 'typed'), say(result({ actions: [att('w04', 0.5)], dayOffset: -1 }), '2026-11-28', 'Kal Raju aadha din', 'typed')]);
    expect(s.phase).toBe('reviewing');
    expect(s.notice).toBeNull();
    expect(s.date).toBe('2026-11-28');
  });

  it('is understood as a new sentence while an entry is pending (typed replaces, mic reply does not)', () => {
    expect(isUsableSentence(mixed())).toBe(true);
    expect(isUsableSentence(result({ confidence: 0.2 }))).toBe(false);
    const pending = run([say(result({ actions: [att('w04', 1)] }), '2026-11-29'), { type: 'readback-done' }]);
    const long = 'kal aur parso dono din Raju aadha din aaya';
    const typed = routeText(fakeEngine(mixed()), roster, pending, long, 'typed', 'free', '2026-11-29');
    expect(typed.type).toBe('utterance');
    const s = reduce(pending, typed);
    expect(s.notice).toBe('day-issue');
    expect(s.result?.actions).toEqual([]);
    const heard = routeText(fakeEngine(mixed()), roster, pending, long, 'web-speech', 'reply', '2026-11-29');
    expect(heard).toEqual({ type: 'reply', reply: { kind: 'unclear' } });
  });

  it('dayIssueText uses the engine read-back, or a fixed Hindi sentence when it is empty or throws', () => {
    expect(dayIssueText(fakeEngine(mixed(), 'एक दिन बोलिए।') as Engine, mixed(), roster)).toBe('एक दिन बोलिए।');
    expect(dayIssueText(fakeEngine(mixed(), '   ') as Engine, mixed(), roster)).toBe(DAY_ISSUE_FALLBACK.mixed);
    const throwing = { readBack: () => { throw new Error('boom'); } } as unknown as Engine;
    expect(dayIssueText(throwing, future(), roster)).toBe(DAY_ISSUE_FALLBACK.future);
    expect(DAY_ISSUE_FALLBACK.mixed).toMatch(/[ऀ-ॿ]/);
  });

  it('statusText tells the person what to do', () => {
    expect(statusText(run([say(mixed(), '2026-11-29', 'x', 'typed')]), false)).toBe('Ek baar mein ek hi din boliye');
    expect(statusText(run([say(future(), '2026-11-29', 'x', 'typed')]), false)).toContain('Aane wale din');
  });
});

describe('day labels', () => {
  it('formats the badge as "Kal, Sat 28 Nov" and "Parso, Fri 27 Nov"', () => {
    expect(formatPastDay(-1, '2026-11-28')).toBe('Kal, Sat 28 Nov');
    expect(formatPastDay(-2, '2026-11-27')).toBe('Parso, Fri 27 Nov');
    expect(formatPastDay(-1, '2027-01-01')).toBe('Kal, Fri 1 Jan');
  });

  it('has the word and the English gloss', () => {
    expect([dayWord(-1), dayWord(-2)]).toEqual(['Kal', 'Parso']);
    expect(dayWordEn(-1)).toBe('yesterday');
    expect(dayWordEn(-2)).toBe('the day before yesterday');
  });
});

describe('cards for a past day', () => {
  const crew: Worker[] = [
    { id: 'a', name: 'Raju', dailyRate: 550 },
    { id: 'b', name: 'Suresh', dailyRate: 550 },
    { id: 'c', name: 'Pappu', dailyRate: 550 },
  ];
  const E = (id: string, workerId: string, date: string, createdAt: string, action: Action): Entry => ({ id, date, action: { ...action, workerId } as Action, transcript: 't', source: 'typed', createdAt });
  const kalSaved: Entry[] = [
    E('1', 'a', '2026-11-28', '2026-11-28T13:00:00.000Z', att('a', 1, true)),
    E('2', 'b', '2026-11-28', '2026-11-28T13:00:01.000Z', att('b', 1, true)),
    E('3', 'c', '2026-11-28', '2026-11-28T13:00:02.000Z', att('c', 0.5)),
  ];
  const todaySaved: Entry[] = [E('9', 'a', '2026-11-29', '2026-11-29T05:00:00.000Z', att('a', 1))];

  it("shows that day's values with the old value struck through", () => {
    const cards = buildCards(crew, kalSaved, result({ actions: [att('a', 0.5)], dayOffset: -1 }));
    expect(cards[0]).toMatchObject({ status: 'half', pending: true, correction: { from: 1, to: 0.5 } });
    expect(cards[1]).toMatchObject({ status: 'full', pending: false, implicit: true });
    expect(cards[2]).toMatchObject({ status: 'half', pending: false });
  });

  it("today's cards are built from today's entries only, so a saved past day does not change them", () => {
    const before = buildCards(crew, todaySaved, null);
    // Saving "kal Raju aadha din" adds an entry dated yesterday; the app asks the store for today's range only.
    const afterSave = [...kalSaved, E('4', 'a', '2026-11-28', '2026-11-29T06:00:00.000Z', att('a', 0.5))];
    const todayOnly = afterSave.filter((e) => e.date >= '2026-11-29' && e.date <= '2026-11-29').concat(todaySaved);
    expect(buildCards(crew, todayOnly, null)).toEqual(before);
    expect(before[0]).toMatchObject({ status: 'full' });
    expect(before[1].status).toBe('unmarked');
  });

  it('latest saved attendance wins over an older one for the same worker and day (no adding up)', () => {
    const entries = [...kalSaved, E('4', 'a', '2026-11-28', '2026-11-29T06:00:00.000Z', att('a', 0.5))];
    const cards = buildCards(crew, entries, null);
    expect(cards[0]).toMatchObject({ status: 'half', days: 0.5 });
    expect(countStatuses(cards)).toEqual({ full: 1, half: 2, extra: 0, absent: 0, unmarked: 0 });
  });

  it('a crew with the rest filled implicitly as absent: red cards, flagged as implicit', () => {
    const rest = result({
      actions: [att('a', 1), att('b', 0, true), att('c', 0, true)],
      dayOffset: -1,
    });
    const cards = buildCards(crew, [], rest);
    expect(cards.map((c) => c.status)).toEqual(['full', 'absent', 'absent']);
    expect(cards.map((c) => c.implicit)).toEqual([false, true, true]);
    expect(countStatuses(cards)).toMatchObject({ full: 1, absent: 2, unmarked: 0 });
  });
});

describe('computeHisaab with an entry for a day that already has one', () => {
  const week = (today: string) => weekRange(today);
  const today = '2026-11-29';
  const seed = makeSeed(today);
  const raju = seed.workers.find((w) => w.id === 'w04') as Worker;
  const rameshKumar = seed.workers.find((w) => w.id === 'w02') as Worker;
  const kal = '2026-11-28';
  const kalRaju = (days: 0 | 0.5 | 1, createdAt: string): Entry => ({
    id: `new-${createdAt}`,
    date: kal,
    action: att('w04', days),
    transcript: 'Kal Raju aadha din aaya tha.',
    source: 'typed',
    createdAt,
  });

  it('the latest value wins for that date; it is not added to the seeded one', () => {
    const { from, to } = week(today);
    const before = engine.computeHisaab(raju, seed.entries, from, to);
    const after = engine.computeHisaab(raju, [...seed.entries, kalRaju(0.5, `${today}T08:00:00.000Z`)], from, to);
    expect(after.lines.filter((l) => l.date === kal)).toHaveLength(1);
    expect(after.lines.find((l) => l.date === kal)).toMatchObject({ days: 0.5, transcript: 'Kal Raju aadha din aaya tha.' });
    expect(after.days).toBe(before.days - 0.5);
    expect(after.gross).toBe(before.gross - 0.5 * raju.dailyRate);
  });

  it('saving the same day twice (a retry that did go through) still counts once', () => {
    const { from, to } = week(today);
    const once = engine.computeHisaab(raju, [...seed.entries, kalRaju(0.5, `${today}T08:00:00.000Z`)], from, to);
    const twice = engine.computeHisaab(raju, [...seed.entries, kalRaju(0.5, `${today}T08:00:00.000Z`), kalRaju(0.5, `${today}T08:00:05.000Z`)], from, to);
    expect(twice.days).toBe(once.days);
    expect(twice.gross).toBe(once.gross);
  });

  it("the Kal ki hazri demo line (Raju) leaves Ramesh Kumar's scripted 5.5 days = 3850 alone", () => {
    const { from, to } = week(today);
    const entries = [...seed.entries, kalRaju(0.5, `${today}T08:00:00.000Z`)];
    const h = engine.computeHisaab(rameshKumar, entries, from, to);
    expect(h.days).toBe(5.5);
    expect(h.gross).toBe(3850);
  });
});

describe('demo chips', () => {
  it('keeps the four scripted lines and adds "Kal ki hazri" after them', () => {
    expect(SAMPLE_LINES.map((s) => s.text)).toEqual([
      'Aaj sab aaye, bas Raju chhutti pe hai, Suresh aadha din... nahi nahi, Suresh poora din.',
      'Ramesh ko dedh hazaar advance diya.',
      'Pappu ki dedh hazri, aur Manoj aadha din.',
      'Ramesh Kumar ka hafte ka hisaab.',
      'Kal Raju aadha din aaya tha.',
    ]);
    expect(SAMPLE_LINES[4].label).toBe('Kal ki hazri');
  });

  it('the roster the chip names is unambiguous (one Raju)', () => {
    expect(DEMO_ROSTER.filter((w) => /raju/i.test(w.name))).toHaveLength(1);
  });
});
