import { describe, expect, it } from 'vitest';
import { engine } from '../../src/engine/index.ts';
import { DEMO_ROSTER } from '../../src/shared/demo.ts';
import type { Action, Ambiguity, ParseResult, Reply, Worker } from '../../src/engine/types.ts';
import {
  initialSession,
  inRosterOrder,
  isReviewPhase,
  MAX_UNCLEAR,
  reduce,
  resultToEntries,
  routeText,
  type SessionEvent,
  type SessionState,
} from '../../src/web/session.ts';

function result(over: Partial<ParseResult> = {}): ParseResult {
  return { normalized: 'x', actions: [], ambiguities: [], unknownNames: [], confidence: 0.9, ...over };
}

const TODAY = '2026-11-28';
const full = (workerId: string): Action => ({ kind: 'attendance', workerId, days: 1 });
const advance = (workerId: string, amount: number): Action => ({ kind: 'advance', workerId, amount });
const rameshAmb: Ambiguity = {
  heard: 'ramesh',
  candidateIds: ['w01', 'w02'],
  pending: { kind: 'advance', workerId: '', amount: 1500 },
};

function run(events: SessionEvent[], from: SessionState = initialSession): SessionState {
  return events.reduce(reduce, from);
}
const say = (r: ParseResult, text = 'bolo'): SessionEvent => ({ type: 'utterance', text, source: 'web-speech', result: r, date: TODAY });
const reply = (r: Reply): SessionEvent => ({ type: 'reply', reply: r });

describe('happy path', () => {
  it('idle -> listening on start', () => {
    const s = reduce(initialSession, { type: 'start' });
    expect(s.phase).toBe('listening');
    expect(s.seq).toBeGreaterThan(initialSession.seq);
  });

  it('listening -> reviewing -> confirming -> saving -> saved', () => {
    let s = run([{ type: 'start' }, say(result({ actions: [full('w03')] }), 'Suresh poora din')]);
    expect(s.phase).toBe('reviewing');
    expect(s.transcript).toBe('Suresh poora din');
    expect(s.source).toBe('web-speech');
    expect(isReviewPhase(s.phase)).toBe(true);
    s = reduce(s, { type: 'readback-done' });
    expect(s.phase).toBe('confirming');
    expect(s.autoListen).toBe(true);
    s = reduce(s, reply({ kind: 'yes' }));
    expect(s.phase).toBe('saving');
    s = reduce(s, { type: 'save-ok' });
    expect(s.phase).toBe('saved');
    expect(s.savedCount).toBe(1);
    expect(isReviewPhase(s.phase)).toBe(false);
  });

  it('yes during the read-back (button pressed early) saves straight away', () => {
    const s = run([say(result({ actions: [full('w03')] })), reply({ kind: 'yes' })]);
    expect(s.phase).toBe('saving');
  });

  it('seq grows on every transition', () => {
    const a = reduce(initialSession, { type: 'start' });
    const b = reduce(a, say(result({ actions: [full('w03')] })));
    const c = reduce(b, { type: 'readback-done' });
    expect(b.seq).toBeGreaterThan(a.seq);
    expect(c.seq).toBeGreaterThan(b.seq);
  });

  it('typed and wispr-flow sources are kept for the saved entry', () => {
    const s = run([{ type: 'utterance', text: 'Pappu dedh', source: 'wispr-flow', result: result({ actions: [full('w05')] }), date: TODAY }]);
    expect(s.source).toBe('wispr-flow');
    const entries = resultToEntries(s.result as ParseResult, '2026-11-28', s.transcript, s.source);
    expect(entries).toEqual([{ date: '2026-11-28', action: full('w05'), transcript: 'Pappu dedh', source: 'wispr-flow' }]);
  });
});

describe('nahi', () => {
  it('discards and re-opens the mic from confirming', () => {
    const s = run([say(result({ actions: [full('w03')] })), { type: 'readback-done' }, reply({ kind: 'no' })]);
    expect(s.phase).toBe('listening');
    expect(s.notice).toBe('discarded');
    expect(s.result).toBeNull();
    expect(s.autoListen).toBe(true);
  });

  it('discards from reviewing too', () => {
    const s = run([say(result({ actions: [full('w03')] })), reply({ kind: 'no' })]);
    expect(s.phase).toBe('listening');
    expect(s.result).toBeNull();
  });

  it('discards while asking which', () => {
    const s = run([say(result({ ambiguities: [rameshAmb] })), reply({ kind: 'no' })]);
    expect(s.phase).toBe('listening');
    expect(s.ambiguity).toBeNull();
  });
});

describe('confidence', () => {
  it('below 0.6 keeps listening with a low-confidence notice', () => {
    const s = run([{ type: 'start' }, say(result({ actions: [full('w03')], confidence: 0.4 }))]);
    expect(s.phase).toBe('listening');
    expect(s.notice).toBe('low-confidence');
  });

  it('exactly 0.6 is accepted', () => {
    const s = run([say(result({ actions: [full('w03')], confidence: 0.6 }))]);
    expect(s.phase).toBe('reviewing');
  });

  it('an utterance with nothing actionable is treated as low confidence', () => {
    const s = run([say(result({ unknownNames: ['Golu'] }))]);
    expect(s.phase).toBe('listening');
    expect(s.notice).toBe('low-confidence');
    expect(s.result?.unknownNames).toEqual(['Golu']);
  });
});

describe('ambiguity', () => {
  it('asks which, then resolves into an action and reviews', () => {
    let s = run([say(result({ ambiguities: [rameshAmb] }))]);
    expect(s.phase).toBe('asking-which');
    expect(s.ambiguity).toBe(rameshAmb);
    s = reduce(s, reply({ kind: 'choice', workerId: 'w02' }));
    expect(s.phase).toBe('reviewing');
    expect(s.ambiguity).toBeNull();
    expect(s.result?.ambiguities).toEqual([]);
    expect(s.result?.actions).toEqual([advance('w02', 1500)]);
  });

  it('keeps the actions that were already clear', () => {
    const s = run([
      say(result({ actions: [full('w03')], ambiguities: [rameshAmb] })),
      reply({ kind: 'choice', workerId: 'w01' }),
    ]);
    expect(s.result?.actions).toEqual([full('w03'), advance('w01', 1500)]);
  });

  it('asks the next ambiguity before reviewing', () => {
    const second: Ambiguity = { heard: 'priya', candidateIds: ['w10', 'w11'], pending: { kind: 'attendance', workerId: '', days: 0.5 } };
    let s = run([say(result({ ambiguities: [rameshAmb, second] })), reply({ kind: 'choice', workerId: 'w01' })]);
    expect(s.phase).toBe('asking-which');
    expect(s.ambiguity).toBe(second);
    s = reduce(s, reply({ kind: 'choice', workerId: 'w11' }));
    expect(s.phase).toBe('reviewing');
    expect(s.result?.actions).toHaveLength(2);
  });

  it('a choice outside the candidates is unclear, not applied', () => {
    const s = run([say(result({ ambiguities: [rameshAmb] })), reply({ kind: 'choice', workerId: 'w99' })]);
    expect(s.phase).toBe('asking-which');
    expect(s.notice).toBe('unclear');
    expect(s.result?.actions).toEqual([]);
  });

  it('unclear and yes replies re-ask, then stop auto-listening after MAX_UNCLEAR', () => {
    let s = run([say(result({ ambiguities: [rameshAmb] }))]);
    const seq0 = s.seq;
    s = reduce(s, reply({ kind: 'unclear' }));
    expect(s.phase).toBe('asking-which');
    expect(s.autoListen).toBe(true);
    expect(s.seq).toBeGreaterThan(seq0);
    for (let i = 1; i < MAX_UNCLEAR; i++) s = reduce(s, reply({ kind: 'yes' }));
    expect(s.autoListen).toBe(false);
    expect(s.phase).toBe('asking-which');
  });

  it('relisten re-arms auto-listening', () => {
    let s = run([say(result({ ambiguities: [rameshAmb] }))]);
    for (let i = 0; i < MAX_UNCLEAR; i++) s = reduce(s, reply({ kind: 'unclear' }));
    expect(s.autoListen).toBe(false);
    s = reduce(s, { type: 'relisten' });
    expect(s.autoListen).toBe(true);
    expect(s.unclearCount).toBe(0);
  });
});

describe('unclear replies while confirming', () => {
  it('re-asks, keeps the result, gives up listening after MAX_UNCLEAR', () => {
    let s = run([say(result({ actions: [full('w03')] })), { type: 'readback-done' }]);
    s = reduce(s, reply({ kind: 'unclear' }));
    expect(s.phase).toBe('confirming');
    expect(s.notice).toBe('unclear');
    expect(s.autoListen).toBe(true);
    s = reduce(s, reply({ kind: 'unclear' }));
    expect(s.autoListen).toBe(false);
    expect(s.result?.actions).toHaveLength(1);
  });

  it('a stray unclear reply during the read-back is ignored', () => {
    const before = run([say(result({ actions: [full('w03')] }))]);
    expect(reduce(before, reply({ kind: 'unclear' }))).toBe(before);
  });

  it('heard-nothing stops auto-listening without changing phase', () => {
    const s = run([say(result({ actions: [full('w03')] })), { type: 'readback-done' }, { type: 'heard-nothing' }]);
    expect(s.phase).toBe('confirming');
    expect(s.autoListen).toBe(false);
  });
});

describe('queries', () => {
  it('hisaab goes idle with navigation to that worker', () => {
    const s = run([say(result({ query: { kind: 'hisaab', workerId: 'w02', period: 'week' }, confidence: 0.3 }))]);
    expect(s.phase).toBe('idle');
    expect(s.nav).toEqual({ kind: 'hisaab', workerId: 'w02', period: 'week' });
    expect(s.result).toBeNull();
    expect(reduce(s, { type: 'nav-done' }).nav).toBeNull();
  });

  it('summary-today navigates to the summary', () => {
    const s = run([say(result({ query: { kind: 'summary-today' } }))]);
    expect(s.phase).toBe('idle');
    expect(s.nav).toEqual({ kind: 'summary-today' });
  });

  it('ambiguous hisaab asks which, then navigates', () => {
    let s = run([say(result({ query: { kind: 'hisaab-ambiguous', heard: 'ramesh', candidateIds: ['w01', 'w02'], period: 'today' } }))]);
    expect(s.phase).toBe('asking-which');
    expect(s.ambiguity?.candidateIds).toEqual(['w01', 'w02']);
    expect(s.queryPeriod).toBe('today');
    s = reduce(s, reply({ kind: 'choice', workerId: 'w01' }));
    expect(s.phase).toBe('idle');
    expect(s.nav).toEqual({ kind: 'hisaab', workerId: 'w01', period: 'today' });
    expect(s.queryPeriod).toBeNull();
  });

  it('a new entry after a query clears the old navigation', () => {
    const q = run([say(result({ query: { kind: 'summary-today' } }))]);
    const s = reduce(q, say(result({ actions: [full('w03')] })));
    expect(s.nav).toBeNull();
    expect(s.phase).toBe('reviewing');
  });
});

describe('errors and edges', () => {
  it('save failure goes to error and retry saves again', () => {
    let s = run([say(result({ actions: [full('w03')] })), reply({ kind: 'yes' }), { type: 'save-failed', message: 'offline' }]);
    expect(s.phase).toBe('error');
    expect(s.error).toBe('offline');
    s = reduce(s, { type: 'retry' });
    expect(s.phase).toBe('saving');
    expect(s.error).toBeNull();
  });

  it('retry with nothing pending returns to idle', () => {
    const s = run([{ type: 'start' }, { type: 'mic-error', message: 'mic band' }, { type: 'retry' }]);
    expect(s.phase).toBe('idle');
  });

  it('mic error while listening is an error state', () => {
    const s = run([{ type: 'start' }, { type: 'mic-error', message: 'mic band' }]);
    expect(s.phase).toBe('error');
    expect(s.error).toBe('mic band');
  });

  it('nothing heard while listening returns to idle with a notice', () => {
    const s = run([{ type: 'start' }, { type: 'heard-nothing' }]);
    expect(s.phase).toBe('idle');
    expect(s.notice).toBe('nothing-heard');
  });

  it('cancel and reset clear everything but keep seq growing', () => {
    const a = run([say(result({ actions: [full('w03')] }))]);
    const b = reduce(a, { type: 'cancel' });
    expect(b.phase).toBe('idle');
    expect(b.result).toBeNull();
    expect(b.seq).toBeGreaterThan(a.seq);
  });

  it('start from saved or error begins a new listen and clears the old result', () => {
    const saved = run([say(result({ actions: [full('w03')] })), reply({ kind: 'yes' }), { type: 'save-ok' }]);
    const s = reduce(saved, { type: 'start' });
    expect(s.phase).toBe('listening');
    expect(s.result).toBeNull();
    expect(s.seq).toBeGreaterThan(saved.seq);
  });

  it('events that do not apply are ignored', () => {
    expect(reduce(initialSession, { type: 'save-ok' })).toBe(initialSession);
    expect(reduce(initialSession, { type: 'readback-done' })).toBe(initialSession);
    expect(reduce(initialSession, reply({ kind: 'yes' }))).toBe(initialSession);
    const saving = run([say(result({ actions: [full('w03')] })), reply({ kind: 'yes' })]);
    expect(reduce(saving, { type: 'start' })).toBe(saving);
    expect(reduce(saving, say(result({ actions: [full('w04')] })))).toBe(saving);
  });
});

describe('resultToEntries', () => {
  it('makes one entry per action with the shared transcript', () => {
    const r = result({ actions: [full('w03'), advance('w02', 1500)] });
    const entries = resultToEntries(r, '2026-11-28', 'Suresh poora din, Ramesh ko advance', 'typed');
    expect(entries).toHaveLength(2);
    expect(entries.every((e) => e.date === '2026-11-28' && e.source === 'typed')).toBe(true);
    expect(entries[1].action).toEqual(advance('w02', 1500));
  });
});

describe('typed and Wispr Flow text that is not understood', () => {
  const lowTyped = (r: ParseResult, source: 'typed' | 'wispr-flow' = 'typed'): SessionEvent => ({ type: 'utterance', text: 'kuch bhi', source, result: r, date: TODAY });

  it('goes to idle with the low-confidence notice and does not open the mic', () => {
    for (const source of ['typed', 'wispr-flow'] as const) {
      const s = run([lowTyped(result({ actions: [full('w03')], confidence: 0.3 }), source)]);
      expect(s.phase).toBe('idle');
      expect(s.notice).toBe('low-confidence');
      expect(s.nav).toBeNull();
    }
  });

  it('nothing actionable typed also goes to idle and keeps the unknown names for the warning', () => {
    const s = run([lowTyped(result({ unknownNames: ['Golu'] }))]);
    expect(s.phase).toBe('idle');
    expect(s.notice).toBe('low-confidence');
    expect(s.result?.unknownNames).toEqual(['Golu']);
  });

  it('spoken low confidence still keeps listening', () => {
    const s = run([say(result({ confidence: 0.2 }))]);
    expect(s.phase).toBe('listening');
  });

  it('a good typed line after that works normally', () => {
    const s = run([lowTyped(result({ confidence: 0.2 })), { type: 'utterance', text: 'Suresh poora din', source: 'typed', result: result({ actions: [full('w03')] }), date: TODAY }]);
    expect(s.phase).toBe('reviewing');
    expect(s.notice).toBeNull();
  });
});

describe('save failure (server timeout) can be retried', () => {
  it('returns from error to saving with the same result, and the error clears on success', () => {
    let s = run([say(result({ actions: [full('w03')] })), reply({ kind: 'yes' }), { type: 'save-failed', message: 'Server se jawab nahi aaya. Dobara try kijiye.' }]);
    expect(s.phase).toBe('error');
    expect(s.result?.actions).toHaveLength(1);
    s = run([{ type: 'retry' }, { type: 'save-ok' }], s);
    expect(s.phase).toBe('saved');
    expect(s.error).toBeNull();
  });
});

describe('routeText: replies versus new sentences while an entry is pending', () => {
  const roster: Worker[] = [
    { id: 'w01', name: 'Ramesh Yadav', dailyRate: 800 },
    { id: 'w02', name: 'Ramesh Kumar', dailyRate: 700 },
    { id: 'w03', name: 'Suresh Verma', dailyRate: 550 },
    { id: 'w10', name: 'Deepak Solanki', dailyRate: 600 },
  ];
  const confirming = (): SessionState => run([say(result({ actions: [full('w03')] })), { type: 'readback-done' }]);
  const reviewing = (): SessionState => run([say(result({ actions: [full('w03')] }))]);
  const pending = confirming();
  const longText = 'Aaj sab aaye, bas Raju chhutti pe hai, Suresh aadha din... nahi nahi, Suresh poora din.';

  it('typed long sentence containing "nahi nahi" replaces the pending entry instead of discarding it', () => {
    const e = routeText(engine, roster, pending, longText, 'typed', 'free');
    expect(e.type).toBe('utterance');
    const s = reduce(pending, e);
    expect(s.phase === 'reviewing' || s.phase === 'asking-which').toBe(true);
    expect(s.transcript).toBe(longText);
    expect(s.notice).toBeNull();
  });

  it('"Ok, Deepak aadha din" typed replaces the pending entry, it does not save the old one', () => {
    for (const phase of [reviewing(), pending]) {
      const e = routeText(engine, roster, phase, 'Ok, Deepak aadha din', 'wispr-flow', 'free');
      expect(e.type).toBe('utterance');
      const s = reduce(phase, e);
      expect(s.phase).toBe('reviewing');
      expect(s.result?.actions).toEqual([{ kind: 'attendance', workerId: 'w10', days: 0.5 }]);
    }
  });

  it('the same long sentence heard on the mic as a reply is only unclear', () => {
    const e = routeText(engine, roster, pending, longText, 'web-speech', 'reply');
    expect(e).toEqual({ type: 'reply', reply: { kind: 'unclear' } });
    const s = reduce(pending, e);
    expect(s.phase).toBe('confirming');
    expect(s.result?.actions).toEqual([full('w03')]);
  });

  it('short real replies still work: haan saves, nahi discards', () => {
    expect(reduce(pending, routeText(engine, roster, pending, 'haan', 'web-speech', 'reply')).phase).toBe('saving');
    expect(reduce(pending, routeText(engine, roster, pending, 'nahi', 'typed', 'free')).phase).toBe('listening');
  });

  it('a name reply while asking which still picks the candidate', () => {
    const asking = run([say(result({ ambiguities: [{ ...rameshAmb }] }))]);
    const e = routeText(engine, roster, asking, 'Kumar wala', 'web-speech', 'reply');
    expect(e).toMatchObject({ type: 'reply', reply: { kind: 'choice', workerId: 'w02' } });
  });

  it('with nothing pending, any text is a new utterance', () => {
    expect(routeText(engine, roster, initialSession, 'haan', 'web-speech', 'free').type).toBe('utterance');
  });
});

describe('typing-only browser (no Web Speech)', () => {
  const noMic = (from: SessionState = initialSession): SessionState => reduce(from, { type: 'mic-support', supported: false });
  const typed = (r: ParseResult, text = 'bolo'): SessionEvent => ({ type: 'utterance', text, source: 'typed', result: r, date: TODAY });

  it('typed "nahi" while confirming discards to idle (no listening, no error)', () => {
    let s = run([typed(result({ actions: [full('w03')] })), { type: 'readback-done' }], noMic());
    s = reduce(s, reply({ kind: 'no' }));
    expect(s.phase).toBe('idle');
    expect(s.notice).toBe('discarded');
    expect(s.result).toBeNull();
    expect(s.error).toBeNull();
  });

  it('typed "nahi" while asking which discards to idle', () => {
    const s = run([typed(result({ ambiguities: [rameshAmb] })), reply({ kind: 'no' })], noMic());
    expect(s.phase).toBe('idle');
    expect(s.notice).toBe('discarded');
  });

  it('a stray mic-error after the discard cannot turn it into the error phase', () => {
    let s = run([typed(result({ actions: [full('w03')] })), reply({ kind: 'no' })], noMic());
    s = reduce(s, { type: 'mic-error', message: 'Is browser mein bolna nahi chalta' });
    expect(s.phase).toBe('idle');
    expect(s.error).toBeNull();
  });

  it('typed gibberish stays idle with the low-confidence notice', () => {
    const s = run([typed(result({ confidence: 0.1 }), 'xyzzy qwerty plugh')], noMic());
    expect(s.phase).toBe('idle');
    expect(s.notice).toBe('low-confidence');
  });

  it('the setting survives cancel, reset and a new start', () => {
    let s = noMic();
    s = run([{ type: 'start' }, { type: 'cancel' }, { type: 'reset' }], s);
    expect(s.micSupported).toBe(false);
    s = run([typed(result({ actions: [full('w03')] })), reply({ kind: 'no' })], s);
    expect(s.phase).toBe('idle');
  });

  it('the mic button (start) still goes to listening so the explanation can show', () => {
    expect(reduce(noMic(), { type: 'start' }).phase).toBe('listening');
  });

  it('with speech supported, discard still reopens the mic', () => {
    const s = run([typed(result({ actions: [full('w03')] })), reply({ kind: 'no' })]);
    expect(s.phase).toBe('listening');
    expect(s.micSupported).toBe(true);
  });

  it('mic-support does not bump seq (no effect rerun)', () => {
    expect(noMic().seq).toBe(initialSession.seq);
  });
});

describe('ambiguous name candidates follow roster order', () => {
  // The app's roster arrives sorted by name, so Ramesh Kumar comes before Ramesh Yadav.
  const byName = [...DEMO_ROSTER].sort((a, b) => a.name.localeCompare(b.name));

  it('inRosterOrder sorts ids naturally', () => {
    expect(inRosterOrder(['w02', 'w01'])).toEqual(['w01', 'w02']);
    expect(inRosterOrder(['w10', 'w02'])).toEqual(['w02', 'w10']);
  });

  it('an entry ambiguity is stored as Ramesh Yadav then Ramesh Kumar', () => {
    const r = engine.parse('Ramesh ko dedh hazaar advance diya.', byName);
    const s = reduce(initialSession, { type: 'utterance', text: 'x', source: 'typed', result: r, date: TODAY });
    expect(s.phase).toBe('asking-which');
    expect(s.ambiguity?.candidateIds).toEqual(['w01', 'w02']);
    expect(s.result?.ambiguities[0]?.candidateIds).toEqual(['w01', 'w02']);
  });

  it('a hisaab query ambiguity is stored in the same order', () => {
    const r = engine.parse('Ramesh ka hafte ka hisaab.', byName);
    const s = reduce(initialSession, { type: 'utterance', text: 'x', source: 'typed', result: r, date: TODAY });
    expect(s.phase).toBe('asking-which');
    expect(s.ambiguity?.candidateIds).toEqual(['w01', 'w02']);
  });
});
