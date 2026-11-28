import { describe, expect, it } from 'vitest';
import { buildIndex, findNames, matchNameAt, matchSpokenName, tokenScore } from '../../src/engine/roster.ts';
import { tokenize } from '../../src/engine/normalize.ts';
import { DEMO_ROSTER } from '../../src/shared/demo.ts';

const ids = (text: string) => matchSpokenName(text, DEMO_ROSTER)?.matches.map((m) => m.worker.id);

describe('roster matching', () => {
  it('matches a unique first name', () => {
    expect(ids('Suresh')).toEqual(['w03']);
    expect(ids('Raju')).toEqual(['w04']);
    expect(ids('Santosh')).toEqual(['w15']);
  });

  it('matches full names, surnames and "X wala"', () => {
    expect(ids('Ramesh Kumar')).toEqual(['w02']);
    expect(ids('Ramesh Yadav')).toEqual(['w01']);
    expect(ids('Kumar')).toEqual(['w02']);
    expect(ids('Yadav')).toEqual(['w01']);
    expect(ids('Kumar wala')).toEqual(['w02']);
    expect(ids('Yadav wala')).toEqual(['w01']);
    expect(ids('Verma wala')).toEqual(['w03']);
    expect(ids('Mohan Lal')).toEqual(['w09']);
    expect(ids('Lal')).toEqual(['w09']);
  });

  it('matches aliases', () => {
    expect(ids('Chhota Santosh')).toEqual(['w15']);
  });

  it('flags two Rameshes as ambiguous, best first', () => {
    const m = matchSpokenName('Ramesh', DEMO_ROSTER)!;
    expect(m.ambiguous).toBe(true);
    expect(m.matches.map((x) => x.worker.id)).toEqual(['w01', 'w02']);
    expect(m.heard).toBe('ramesh');
    expect(m.matches[0]!.score).toBe(1);
  });

  it('resolves a Devanagari name', () => {
    expect(ids('रमेश कुमार')).toEqual(['w02']);
    expect(ids('रमेश')).toEqual(['w01', 'w02']);
    expect(ids('सुरेश')).toEqual(['w03']);
    expect(ids('राजू')).toEqual(['w04']);
    expect(ids('पप्पू')).toEqual(['w05']);
    expect(ids('कुमार वाला')).toEqual(['w02']);
    expect(ids('मोहन लाल')).toEqual(['w09']);
  });

  it.each([
    ['Sures', 'w03'],
    ['Suresh Vrma', 'w03'],
    ['Raaju', 'w04'],
    ['Papu', 'w05'],
    ['Pappoo', 'w05'],
    ['Manooj', 'w06'],
    ['Sunitha', 'w07'],
    ['Kamala Devi', 'w08'],
    ['Mohan Laal', 'w09'],
    ['Deepk', 'w10'],
    ['Dipak', 'w10'],
    ['Vikrm Singh', 'w11'],
    ['Gopaal', 'w14'],
    ['Imraan', 'w16'],
    ['Shyaam', 'w18'],
    ['Sham', 'w18'],
  ])('fuzzy: %s -> %s', (spoken, id) => {
    expect(ids(spoken)).toEqual([id]);
  });

  it('a misspelt shared first name stays ambiguous', () => {
    expect(ids('Rmesh')).toEqual(['w01', 'w02']);
  });

  it('returns null for names that are not on the roster', () => {
    expect(matchSpokenName('Dinesh', DEMO_ROSTER)).toBeNull();
    expect(matchSpokenName('Prakash Gupta', DEMO_ROSTER)).toBeNull();
    expect(matchSpokenName('', DEMO_ROSTER)).toBeNull();
  });

  it('does not match ordinary words', () => {
    for (const w of ['kal', 'aaj', 'baarish', 'chai', 'cement', 'mausam', 'meeting', 'thekedar', 'garmi', 'phone']) {
      expect(matchSpokenName(w, DEMO_ROSTER), w).toBeNull();
    }
  });

  it('prefers the longest window: "Ramesh Kumar" is one worker, not two matches', () => {
    const found = findNames(tokenize('Ramesh Kumar aur Suresh'), DEMO_ROSTER);
    expect(found.map((f) => [f.start, f.end, f.candidates.map((c) => c.worker.id)])).toEqual([
      [0, 2, ['w02']],
      [3, 4, ['w03']],
    ]);
  });

  it('swallows a trailing "wala"', () => {
    const idx = buildIndex(DEMO_ROSTER);
    const m = matchNameAt(tokenize('Santosh wala aaya'), 0, idx);
    expect(m?.end).toBe(2);
  });

  it('can be limited to some candidates', () => {
    const idx = buildIndex(DEMO_ROSTER);
    const only = new Set(['w02']);
    const m = matchNameAt(tokenize('Ramesh'), 0, idx, { only });
    expect(m?.candidates.map((c) => c.worker.id)).toEqual(['w02']);
  });

  it('reserved words only match exactly', () => {
    const idx = buildIndex(DEMO_ROSTER);
    expect(matchNameAt(['sures'], 0, idx, { reserved: () => true })?.candidates[0]!.worker.id).toBe('w03');
    expect(matchNameAt(['suresj'], 0, idx, { reserved: () => true })).toBeNull();
    expect(matchNameAt(['suresj'], 0, idx)).not.toBeNull();
  });

  it('scores exact tokens above phonetic matches above fuzzy ones', () => {
    expect(tokenScore('ramesh', 'ramesh')).toBe(1);
    expect(tokenScore('Ramesh', 'ramesh')).toBeGreaterThan(0.98);
    expect(tokenScore('rmesh', 'ramesh')).toBeLessThan(0.99);
    expect(tokenScore('rmesh', 'ramesh')).toBeGreaterThan(0.9);
    expect(tokenScore('baarish', 'barela')).toBeLessThan(0.9);
  });

  it('works with a small custom roster and Hindi names', () => {
    const roster = [
      { id: 'a', name: 'Ramu Prasad', nameHi: 'रामू प्रसाद', aliases: ['Ramu Kaka'], dailyRate: 500 },
      { id: 'b', name: 'Shyam Lal', dailyRate: 500 },
    ];
    expect(matchSpokenName('Ramu Kaka', roster)?.matches[0]!.worker.id).toBe('a');
    expect(matchSpokenName('श्याम', roster)?.matches[0]!.worker.id).toBe('b');
    expect(matchSpokenName('रामू', roster)?.matches[0]!.worker.id).toBe('a');
  });
});
