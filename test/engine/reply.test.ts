import { describe, expect, it } from 'vitest';
import { parseReply } from '../../src/engine/reply.ts';
import { DEMO_ROSTER } from '../../src/shared/demo.ts';

const RAMESHES = DEMO_ROSTER.filter((w) => w.name.startsWith('Ramesh'));
const [YADAV, KUMAR] = RAMESHES;

describe('parseReply: yes', () => {
  it.each([
    'haan', 'haa', 'han', 'ha', 'ji', 'ji haan', 'haan ji', 'sahi', 'sahi hai', 'theek', 'thik hai', 'theek hai', 'ok', 'okay', 'yes',
    'Haan.', 'HAAN', 'haan haan', 'haan to', 'bilkul sahi hai', 'हाँ', 'हां', 'जी', 'सही', 'सही है', 'हाँ जी', 'जी हाँ', 'ठीक है',
  ])('%s', (text) => {
    expect(parseReply(text, [])).toEqual({ kind: 'yes' });
    expect(parseReply(text, RAMESHES)).toEqual({ kind: 'yes' });
  });
});

describe('parseReply: no', () => {
  it.each(['nahi', 'nahin', 'na', 'galat', 'no', 'nahi nahi', 'galat hai', 'nahi galat hai', 'नहीं', 'गलत', 'नहीं नहीं', 'sahi nahi hai'])('%s', (text) => {
    expect(parseReply(text, [])).toEqual({ kind: 'no' });
    expect(parseReply(text, RAMESHES)).toEqual({ kind: 'no' });
  });
});

describe('parseReply: choice', () => {
  it.each([
    ['Kumar wala', KUMAR!.id],
    ['kumar wala', KUMAR!.id],
    ['Kumar', KUMAR!.id],
    ['Ramesh Kumar', KUMAR!.id],
    ['Kumar wale', KUMAR!.id],
    ['कुमार वाला', KUMAR!.id],
    ['रमेश कुमार', KUMAR!.id],
    ['Yadav wala', YADAV!.id],
    ['Yadav', YADAV!.id],
    ['Ramesh Yadav', YADAV!.id],
    ['yadav wale', YADAV!.id],
    ['यादव वाला', YADAV!.id],
    ['haan Kumar wala', KUMAR!.id],
    ['nahi, Yadav wala', YADAV!.id],
    ['Kumr wala', KUMAR!.id],
    ['pehla wala', YADAV!.id],
    ['dusra', KUMAR!.id],
    ['second', KUMAR!.id],
  ])('%s -> %s', (text, id) => {
    expect(parseReply(text, RAMESHES)).toEqual({ kind: 'choice', workerId: id });
  });

  it('works for any candidate set, e.g. surnames only', () => {
    const c = DEMO_ROSTER.filter((w) => ['w03', 'w04'].includes(w.id));
    expect(parseReply('Verma wala', c)).toEqual({ kind: 'choice', workerId: 'w03' });
    expect(parseReply('Ahirwar', c)).toEqual({ kind: 'choice', workerId: 'w04' });
  });

  it('uses aliases', () => {
    const c = DEMO_ROSTER.filter((w) => ['w15', 'w03'].includes(w.id));
    expect(parseReply('Chhota Santosh', c)).toEqual({ kind: 'choice', workerId: 'w15' });
  });

  it('ignores workers who are not among the candidates', () => {
    expect(parseReply('Suresh', RAMESHES)).toEqual({ kind: 'unclear' });
  });
});

describe('parseReply: unclear', () => {
  it.each(['', '...', 'Ramesh', 'kya', 'kaun sa', 'haan nahi', 'umm', 'cement'])('"%s"', (text) => {
    expect(parseReply(text, RAMESHES)).toEqual({ kind: 'unclear' });
  });

  it('a first name shared by both candidates is not a choice', () => {
    expect(parseReply('Ramesh', RAMESHES)).toEqual({ kind: 'unclear' });
  });
});

describe('parseReply: a negated name is not the choice', () => {
  it.each(['Yadav nahi, Kumar wala', 'Yadav nahi Kumar wala', 'यादव नहीं कुमार', 'Yadav nahi Kumar', 'Ramesh Yadav nahi, Ramesh Kumar'])('%s -> Ramesh Kumar', (text) => {
    expect(parseReply(text, RAMESHES)).toEqual({ kind: 'choice', workerId: KUMAR!.id });
  });

  it.each(['Kumar nahi, Yadav wala', 'कुमार नहीं यादव'])('%s -> Ramesh Yadav', (text) => {
    expect(parseReply(text, RAMESHES)).toEqual({ kind: 'choice', workerId: YADAV!.id });
  });

  it('a lone rejected name is a no', () => {
    expect(parseReply('Yadav nahi', RAMESHES)).toEqual({ kind: 'no' });
  });

  it.each(['रमेश यादव या रमेश कुमार', 'Ramesh Yadav ya Ramesh Kumar', 'Yadav ya Kumar'])('both named and none rejected is unclear: %s', (text) => {
    expect(parseReply(text, RAMESHES)).toEqual({ kind: 'unclear' });
  });

  it.each(['oke', 'ओके', 'Oke'])('%s is a yes', (text) => {
    expect(parseReply(text, RAMESHES)).toEqual({ kind: 'yes' });
    expect(parseReply(text, [])).toEqual({ kind: 'yes' });
  });
});
