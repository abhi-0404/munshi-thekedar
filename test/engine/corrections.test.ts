import { describe, expect, it } from 'vitest';
import { absentPhraseLength, isCameToken, isNahiToken, makeCorrection, matchCue } from '../../src/engine/corrections.ts';
import { tokenize } from '../../src/engine/normalize.ts';
import { parse } from '../../src/engine/parse.ts';
import { DEMO_ROSTER } from '../../src/shared/demo.ts';

describe('matchCue', () => {
  it.each([
    ['nahi nahi poora din', 'nahi nahi'],
    ['nahin nahin poora din', 'nahin nahin'],
    ['nahin poora din', 'nahin'],
    ['matlab poora din', 'matlab'],
    ['galti se poora din', 'galti se'],
    ['sorry poora din', 'sorry'],
    ['I mean poora din', 'i mean'],
    ['actually poora din', 'actually'],
    ['arre nahi poora din', 'arre nahi'],
    ['no no poora din', 'no no'],
    ['नहीं नहीं पूरा दिन', 'nahin nahin'],
    ['मतलब पूरा दिन', 'matlab'],
    ['nahi nahi matlab poora din', 'nahi nahi matlab'],
    ['nahi, nahi, poora din', 'nahi nahi'],
  ])('%s -> cue "%s"', (text, cue) => {
    const m = matchCue(tokenize(text), 0);
    expect(m?.cue).toBe(cue);
  });

  it('returns the end index of the cue', () => {
    const t = tokenize('nahi nahi poora din');
    expect(matchCue(t, 0)?.end).toBe(2);
  });

  it('does not match ordinary words', () => {
    expect(matchCue(tokenize('poora din'), 0)).toBeNull();
    expect(matchCue(tokenize('arre yaar poora din'), 0)).toBeNull();
  });
});

describe('nahi aaya is absent, not a correction', () => {
  it.each(['nahi aaya', 'nahi aya', 'nahin aaye', 'नहीं आया', 'nahi aayi', 'nahi hazir'])('%s', (text) => {
    expect(absentPhraseLength(tokenize(text), 0)).toBe(2);
  });

  it('is not triggered by "nahi nahi"', () => {
    expect(absentPhraseLength(tokenize('nahi nahi poora din'), 0)).toBe(0);
  });

  it('the parser marks the worker absent and records no correction', () => {
    for (const text of ['Raju nahi aaya', 'Raju nahi aya', 'राजू नहीं आया']) {
      const r = parse(text, DEMO_ROSTER);
      expect(r.actions).toEqual([{ kind: 'attendance', workerId: 'w04', days: 0 }]);
    }
  });

  it('"aaya nahi nahi X" is a correction, "aaya nahi" alone is absent', () => {
    expect(parse('Raju aaya nahi', DEMO_ROSTER).actions).toEqual([{ kind: 'attendance', workerId: 'w04', days: 0 }]);
    const r = parse('Raju aaya, nahi nahi aadha din', DEMO_ROSTER);
    expect(r.actions).toEqual([
      { kind: 'attendance', workerId: 'w04', days: 0.5, correction: { from: 1, to: 0.5, cue: 'nahi nahi' } },
    ]);
  });
});

describe('token helpers', () => {
  it('recognise spellings', () => {
    expect(isNahiToken('nahin')).toBe(true);
    expect(isNahiToken('nahi')).toBe(true);
    expect(isNahiToken('haan')).toBe(false);
    expect(isCameToken('aaye')).toBe(true);
    expect(isCameToken('ramesh')).toBe(false);
  });
});

describe('makeCorrection', () => {
  it('records from, to and cue', () => {
    expect(makeCorrection(0.5, 1, 'nahi nahi')).toEqual({ from: 0.5, to: 1, cue: 'nahi nahi' });
  });
  it('returns undefined when nothing changed', () => {
    expect(makeCorrection(1, 1, 'nahi nahi')).toBeUndefined();
  });
});

describe('corrections in the parser', () => {
  const byId = (r: ReturnType<typeof parse>, id: string) => r.actions.find((a) => a.workerId === id);

  it('replaces the status of the named worker', () => {
    const r = parse('Suresh aadha din nahi nahi Suresh poora din', DEMO_ROSTER);
    expect(r.actions).toEqual([{ kind: 'attendance', workerId: 'w03', days: 1, correction: { from: 0.5, to: 1, cue: 'nahi nahi' } }]);
  });

  it('with no name after the cue, the latest status is replaced', () => {
    const r = parse('Raju aaya aur Suresh aadha din nahi nahi poora din', DEMO_ROSTER);
    expect(byId(r, 'w03')).toMatchObject({ days: 1, correction: { from: 0.5, to: 1 } });
    expect(byId(r, 'w04')).toMatchObject({ days: 1 });
    expect(byId(r, 'w04')?.correction).toBeUndefined();
  });

  it('a name after the cue targets that worker, not the latest', () => {
    const r = parse('Raju aaya aur Suresh aadha din nahi nahi Raju chhutti', DEMO_ROSTER);
    expect(byId(r, 'w04')).toMatchObject({ days: 0, correction: { from: 1, to: 0 } });
    expect(byId(r, 'w03')).toMatchObject({ days: 0.5 });
    expect(byId(r, 'w03')?.correction).toBeUndefined();
  });

  it('chained corrections keep the latest value and the value it replaced', () => {
    const r = parse('Suresh aadha din nahi nahi dedh hazri nahi nahi poora din', DEMO_ROSTER);
    expect(r.actions).toEqual([{ kind: 'attendance', workerId: 'w03', days: 1, correction: { from: 1.5, to: 1, cue: 'nahi nahi' } }]);
  });

  it('corrects an amount', () => {
    const r = parse('Ramesh Kumar ko 1000 advance nahi nahi 1500', DEMO_ROSTER);
    expect(r.actions).toEqual([{ kind: 'advance', workerId: 'w02', amount: 1500, correction: { from: 1000, to: 1500, cue: 'nahi nahi' } }]);
  });

  it('corrects the latest amount only', () => {
    const r = parse('Raju ko 500 advance Suresh ko 300 advance nahi nahi 400', DEMO_ROSTER);
    expect(r.actions).toEqual([
      { kind: 'advance', workerId: 'w04', amount: 500 },
      { kind: 'advance', workerId: 'w03', amount: 400, correction: { from: 300, to: 400, cue: 'nahi nahi' } },
    ]);
  });

  it.each([
    ['Raju chhutti, matlab aadha din', 0, 0.5, 'matlab'],
    ['Pappu poora din sorry aadha din', 1, 0.5, 'sorry'],
    ['Manoj aaya, I mean chhutti', 1, 0, 'i mean'],
    ['Suresh aadha din, actually poora din', 0.5, 1, 'actually'],
    ['Suresh aadha din arre nahi poora din', 0.5, 1, 'arre nahi'],
    ['Suresh poora din no no half day', 1, 0.5, 'no no'],
  ])('%s', (text, from, to, cue) => {
    const r = parse(text, DEMO_ROSTER);
    expect(r.actions).toHaveLength(1);
    expect(r.actions[0]).toMatchObject({ kind: 'attendance', days: to, correction: { from, to, cue } });
  });

  it('a cue with nothing after it changes nothing', () => {
    const r = parse('Suresh aadha din nahi nahi', DEMO_ROSTER);
    expect(r.actions).toEqual([{ kind: 'attendance', workerId: 'w03', days: 0.5 }]);
  });

  it('a cue before anything was said is ignored', () => {
    const r = parse('matlab Suresh poora din', DEMO_ROSTER);
    expect(r.actions).toEqual([{ kind: 'attendance', workerId: 'w03', days: 1 }]);
  });

  it('records no correction when the value did not change', () => {
    const r = parse('Suresh poora din nahi nahi poora din', DEMO_ROSTER);
    expect(r.actions).toEqual([{ kind: 'attendance', workerId: 'w03', days: 1 }]);
  });
});
