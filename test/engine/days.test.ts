import { describe, expect, it } from 'vitest';
import { parse } from '../../src/engine/parse.ts';
import { readBack } from '../../src/engine/speak.ts';
import { futureToPresent } from '../../src/engine/days.ts';
import { tokenize } from '../../src/engine/normalize.ts';
import { DEMO_ROSTER } from '../../src/shared/demo.ts';
import type { Action } from '../../src/engine/types.ts';

const R = DEMO_ROSTER;
const explicit = (text: string): Action[] => parse(text, R).actions.filter((a) => !(a.kind === 'attendance' && a.implicit));
const implicit = (text: string): Action[] => parse(text, R).actions.filter((a) => a.kind === 'attendance' && a.implicit);
const att = (workerId: string, days: number) => ({ kind: 'attendance', workerId, days });

describe('past days: dayOffset', () => {
  it.each([
    ['Kal Raju aadha din aaya tha', -1, [att('w04', 0.5)]],
    ['Parso Suresh nahi aaya', -2, [att('w03', 0)]],
    ['कल राजू नहीं आया', -1, [att('w04', 0)]],
    ['परसों सुनीता आधा दिन आई थी', -2, [att('w07', 0.5)]],
    ['bite kal Pappu poora din aaya', -1, [att('w05', 1)]],
    ['बीते कल पप्पू पूरा दिन आया', -1, [att('w05', 1)]],
    ['yesterday Manoj did not come', -1, [att('w06', 0)]],
    ['day before yesterday Manoj came', -2, [att('w06', 1)]],
    ['Raju kal chhutti pe tha', -1, [att('w04', 0)]],
    ['Kal Raju, Suresh aur Pappu aaye', -1, [att('w04', 1), att('w03', 1), att('w05', 1)]],
    ['Kal Vikram ki dedh hazri thi', -1, [att('w11', 1.5)]],
  ])('%s', (text, offset, actions) => {
    const r = parse(text, R);
    expect(r.dayOffset).toBe(offset);
    expect(r.dayIssue).toBeUndefined();
    expect(r.actions).toEqual(actions);
  });

  it('puts money on the past day too', () => {
    const r = parse('Kal ka Raju ka advance 500 tha', R);
    expect(r.dayOffset).toBe(-1);
    expect(r.actions).toEqual([{ kind: 'advance', workerId: 'w04', amount: 500 }]);
    expect(parse('Mohan ko kal 300 advance diya tha', R).dayOffset).toBe(-1);
    expect(parse('parso Gopal 500 advance liya tha', R).dayOffset).toBe(-2);
  });

  it('"kal sab aaye" fills the crew for that day', () => {
    const r = parse('Kal sab aaye', R);
    expect(r.dayOffset).toBe(-1);
    expect(r.actions).toHaveLength(18);
    expect(r.actions.every((a) => a.kind === 'attendance' && a.implicit && a.days === 1)).toBe(true);
  });

  it('"aaj" sets nothing', () => {
    for (const t of ['Aaj Raju aaya', 'आज राजू आया', 'Aaj sab aaye', 'today Raju came']) {
      const r = parse(t, R);
      expect(r.dayOffset).toBeUndefined();
      expect(r.dayIssue).toBeUndefined();
      expect(r.actions.length).toBeGreaterThan(0);
    }
  });

  it('without a tense cue, kal with attendance or money words is the past', () => {
    expect(parse('kal Raju aaya', R).dayOffset).toBe(-1);
    expect(parse('kal Raju chhutti', R).dayOffset).toBe(-1);
    expect(parse('parso Raju aadha din', R).dayOffset).toBe(-2);
    expect(parse('kal Raju 500 advance', R).dayOffset).toBe(-1);
  });

  it('a self-correction inside the sentence still works on the past day', () => {
    const r = parse('Kal Raju aadha din... nahi nahi, poora din', R);
    expect(r.dayOffset).toBe(-1);
    expect(r.actions).toEqual([{ kind: 'attendance', workerId: 'w04', days: 1, correction: { from: 0.5, to: 1, cue: 'nahi nahi' } }]);
  });

  it('an ambiguous name keeps its question and the day', () => {
    const r = parse('kal Ramesh aaya tha', R);
    expect(r.dayOffset).toBe(-1);
    expect(r.ambiguities).toHaveLength(1);
  });

  it('keeps the normalised text of what was said', () => {
    expect(parse('Kal Raju aaya tha', R).normalized).toBe('kal raju aaya tha');
  });
});

describe('words that only contain kal, and sentences that are not about a day', () => {
  it.each(['kal baarish hogi', 'Raju ko kal subah bulana hai', 'advance dena hai kal', 'kal truck aayega', 'Pappu ko kal 10 baje bulana hai', 'Kal ka kaam kal dekhenge'])(
    '%s saves nothing and sets no day',
    (text) => {
      const r = parse(text, R);
      expect(r.actions).toEqual([]);
      expect(r.dayOffset).toBeUndefined();
      expect(r.dayIssue).toBeUndefined();
    },
  );

  it('Kalu, Kalyan and Kalra are names or words, not "kal"', () => {
    expect(parse('Kalu aaya', R).dayOffset).toBeUndefined();
    expect(parse('Kalu aaya', R).unknownNames).toEqual(['Kalu']);
    expect(parse('Raju Kalra aaya', R).dayOffset).toBeUndefined();
    expect(parse('kalam Raju aaya', R).actions).toEqual([att('w04', 1)]);
  });

  it('"aaj kal" means nowadays, not yesterday', () => {
    const r = parse('Aaj kal Raju bahut late aata hai', R);
    expect(r.dayOffset).toBeUndefined();
    expect(r.dayIssue).toBeUndefined();
  });

  it('"Suresh ka bhai kal aayega" is about the brother', () => {
    const r = parse('Suresh ka bhai kal aayega', R);
    expect(r.actions).toEqual([]);
    expect(r.dayIssue).toBeUndefined();
  });

  it('a hisaab query for kal stays a query', () => {
    for (const t of ['Raju ka kal tak ka hisaab', 'kal ka hisaab Suresh ka', 'parso ka hisaab Suresh ka', 'कल तक का राजू का हिसाब']) {
      const r = parse(t, R);
      expect(r.query?.kind).toBe('hisaab');
      expect(r.actions).toEqual([]);
      expect(r.dayOffset).toBeUndefined();
      expect(r.dayIssue).toBeUndefined();
    }
  });

  it('a day word in one clause with nothing to save leaves the other clause alone', () => {
    const r = parse('kal baarish hogi, Raju aaya', R);
    expect(r.dayOffset).toBeUndefined();
    expect(r.actions).toEqual([att('w04', 1)]);
  });
});

describe('future days: dayIssue "future"', () => {
  it.each([
    'Raju kal se nahi aayega',
    'kal sab aayenge',
    'parso chhutti lega',
    'Suresh parso nahi aayega',
    'कल राजू नहीं आएगा',
    'परसों सुनीता छुट्टी लेगी',
    'Pappu kal 500 advance lega',
    'kal Mohan chhutti pe rahega',
    'Manoj tomorrow will not come',
    'kal Raju chhutti mangega',
    'kal Raju ko 500 advance dena hai',
    'Raju parso se aayega',
  ])('%s', (text) => {
    const r = parse(text, R);
    expect(r.dayIssue).toBe('future');
    expect(r.actions).toEqual([]);
    expect(r.ambiguities).toEqual([]);
    expect(r.dayOffset).toBeUndefined();
  });

  it('today plus a future clause is never saved as today', () => {
    for (const t of ['Raju aaj aaya, kal nahi aayega', 'aaj Raju aaya, kal Suresh chhutti lega', 'Suresh kal chhutti lega, aaj aaya', 'Pappu aaya aur kal 300 advance dunga']) {
      const r = parse(t, R);
      expect(r.dayIssue, t).toBe('future');
      expect(r.actions, t).toEqual([]);
    }
  });

  it('a promise of more money tomorrow does not spoil today\'s entry', () => {
    expect(parse('Raju ko 500 advance diya, kal aur dunga', R).actions).toEqual([{ kind: 'advance', workerId: 'w04', amount: 500 }]);
  });

  it('futureToPresent keeps the token count', () => {
    const t = tokenize('Raju kal nahi aayega, Suresh chhutti lega');
    expect(futureToPresent(t)).toHaveLength(t.length);
    expect(futureToPresent(t)).toContain('aaya');
  });
});

describe('two days at once: dayIssue "mixed"', () => {
  it.each([
    'Kal Raju aadha din, aaj poora din',
    'Raju kal aaya tha aur aaj nahi aaya',
    'kal Suresh aaya tha, parso Pappu aaya tha',
    'कल राजू आधा दिन, आज सुरेश पूरा दिन',
    'Suresh kal nahi aaya, aaj aaya',
    'Pappu kal bhi nahi aaya aur aaj bhi nahi',
    'kal Raju 500 advance, aaj Suresh 300 advance',
    'Raju kal aadha din aaya tha parso poora din',
    'कल राजू आधा दिन आया था और परसों पूरा दिन',
    'yesterday Raju came, today Suresh came',
    'Raju kal se nahi aaya',
  ])('%s', (text) => {
    const r = parse(text, R);
    expect(r.dayIssue).toBe('mixed');
    expect(r.actions).toEqual([]);
    expect(r.ambiguities).toEqual([]);
  });

  it('a day that cannot be placed counts as another day', () => {
    for (const t of ['pichhle hafte Raju aaya tha', 'somvar ko Raju nahi aaya', '5 tarikh ko Raju aaya tha', 'do din pehle Raju aaya tha']) {
      expect(parse(t, R).dayIssue, t).toBe('mixed');
      expect(parse(t, R).actions, t).toEqual([]);
    }
  });

  it('a corrected day uses the corrected day', () => {
    expect(explicit('kal... nahi nahi, aaj Raju aaya')).toEqual([att('w04', 1)]);
    expect(parse('kal... nahi nahi, aaj Raju aaya', R).dayOffset).toBeUndefined();
    const r = parse('aaj, matlab kal, Raju chhutti', R);
    expect(r.dayOffset).toBe(-1);
    expect(r.actions).toEqual([att('w04', 0)]);
    const s = parse('Kal Suresh aaya tha, nahi nahi aaj Suresh aadha din', R);
    expect(s.dayOffset).toBeUndefined();
    expect(s.dayIssue).toBeUndefined();
    expect(s.actions).toEqual([{ kind: 'attendance', workerId: 'w03', days: 0.5, correction: { from: 1, to: 0.5, cue: 'nahi nahi' } }]);
  });
});

describe('the rest are absent', () => {
  it('"baaki sab chhutti" after named workers', () => {
    expect(explicit('Raju aaya, Suresh aaya, baaki sab chhutti')).toEqual([att('w04', 1), att('w03', 1)]);
    const imp = implicit('Raju aaya, Suresh aaya, baaki sab chhutti');
    expect(imp).toHaveLength(16);
    expect(imp.every((a) => a.kind === 'attendance' && a.days === 0)).toBe(true);
    expect(imp.map((a) => a.workerId)).not.toContain('w03');
    expect(imp.map((a) => a.workerId)).not.toContain('w04');
  });

  it.each([
    'Raju, Suresh aaye, baki koi nahi aaya',
    'Raju aur Suresh aaye baaki log nahi aaye',
    'Raju aaya Suresh aaya baaki chhutti',
    'Raju aur Suresh aaye the, baaki chhutti the',
    'राजू सुरेश आए बाकी छुट्टी',
  ])('%s', (text) => {
    expect(explicit(text).map((a) => a.workerId).sort()).toEqual(['w03', 'w04']);
    expect(implicit(text)).toHaveLength(16);
  });

  it('"baaki chhutti" with nobody marked asks again: the others may be saved already', () => {
    expect(implicit('baaki chhutti')).toEqual([]);
    expect(parse('baaki chhutti', R).confidence).toBeLessThan(0.6);
  });

  it.each(['sirf Raju aur Suresh aaye', 'bas Raju aur Suresh aaye', 'Aaj sirf Raju aur Suresh aaye', 'सिर्फ राजू और सुरेश आए', 'only Raju and Suresh came', 'Raju aur Suresh hi aaye'])(
    'only these came: %s',
    (text) => {
      expect(explicit(text).map((a) => a.workerId).sort()).toEqual(['w03', 'w04']);
      const imp = implicit(text);
      expect(imp).toHaveLength(16);
      expect(imp.every((a) => a.kind === 'attendance' && a.days === 0)).toBe(true);
    },
  );

  it('"sirf Raju aaya" and a different count for someone else', () => {
    expect(explicit('sirf Raju aur Suresh aaye, Pappu aadha din').map((a) => a.workerId).sort()).toEqual(['w03', 'w04', 'w05']);
    expect(implicit('sirf Raju aur Suresh aaye, Pappu aadha din')).toHaveLength(15);
  });

  it('"baaki sab aaye" is the same for present', () => {
    expect(explicit('Raju aaya, Suresh aaya, baaki sab aaye')).toEqual([att('w04', 1), att('w03', 1)]);
    const imp = implicit('Raju aaya, Suresh aaya, baaki sab aaye');
    expect(imp).toHaveLength(16);
    expect(imp.every((a) => a.kind === 'attendance' && a.days === 1)).toBe(true);
  });

  it('"Sab aaye, bas Raju chhutti" is unchanged', () => {
    expect(explicit('Sab aaye, bas Raju chhutti')).toEqual([att('w04', 0)]);
    expect(implicit('Sab aaye, bas Raju chhutti')).toHaveLength(17);
  });

  it.each(['sirf Raju aadha din', 'sirf Raju ko advance 500', 'sirf Raju ko 500 advance', 'sirf Raju chhutti pe hai', 'bas Raju nahi aaya', 'sirf Raju aur Pappu ko advance 500 diya'])(
    'conservative: %s marks nobody else',
    (text) => {
      expect(implicit(text)).toEqual([]);
      expect(explicit(text).length).toBeGreaterThan(0);
    },
  );

  it.each(['Raju abhi hi aaya', 'sirf ek ghante ke liye Raju aaya', 'sirf subah Raju aaya', 'sirf Raju ko 300 advance, Suresh aaya', 'sirf Raju aur Suresh poora din'])(
    'conservative: only-words about time or amounts do not fill: %s',
    (text) => {
      expect(implicit(text)).toEqual([]);
    },
  );

  it('never fills a candidate of a pending ambiguity', () => {
    const r = parse('Ramesh aaya, baaki chhutti', R);
    expect(r.ambiguities).toHaveLength(1);
    const ids = r.actions.map((a) => a.workerId);
    expect(ids).not.toContain('w01');
    expect(ids).not.toContain('w02');
    expect(r.actions).toHaveLength(16);
    // not even when the ambiguity is about an advance
    const m = parse('baaki chhutti, Ramesh ko 500 advance', R);
    expect(m.actions.map((a) => a.workerId)).not.toContain('w01');
    expect(m.actions.map((a) => a.workerId)).not.toContain('w02');
  });

  it('does not mark the others absent when a name was not recognised', () => {
    const r = parse('Raju aaya baaki chhutti Gulab bhi aaya', R);
    expect(r.unknownNames).toEqual(['Gulab']);
    expect(r.actions.filter((a) => a.kind === 'attendance' && a.implicit)).toEqual([]);
  });

  it('a conflicting rest ("sab aaye" and "baaki chhutti") fills nobody', () => {
    expect(implicit('baaki sab chhutti, Raju sab aaye')).toEqual([]);
  });

  it('works on a past day', () => {
    const r = parse('kal sirf Raju aur Suresh aaye the', R);
    expect(r.dayOffset).toBe(-1);
    expect(r.actions.filter((a) => a.kind === 'attendance' && a.implicit)).toHaveLength(16);
  });
});

describe('nobody came', () => {
  it.each(['aaj koi nahi aaya', 'आज कोई नहीं आया', 'koi bhi nahi aaya', 'ek bhi banda nahi aaya', 'koi hazir nahi tha', 'kaam band tha', 'aaj kaam band hai', 'site band hai aaj', 'sab chhutti pe', 'सब छुट्टी पर हैं', 'sab chhutti pe gaye hain', 'sab ko chhutti di'])(
    '%s',
    (text) => {
      const imp = implicit(text);
      expect(imp).toHaveLength(18);
      expect(imp.every((a) => a.kind === 'attendance' && a.days === 0)).toBe(true);
      expect(explicit(text)).toEqual([]);
    },
  );

  it('"Koi nahi aaya, bas Raju aaya" is an exception', () => {
    expect(explicit('Koi nahi aaya, bas Raju aaya')).toEqual([att('w04', 1)]);
    expect(implicit('Koi nahi aaya, bas Raju aaya')).toHaveLength(17);
    expect(explicit('koi nahi aaya sirf Raju aur Suresh aaye').map((a) => a.workerId).sort()).toEqual(['w03', 'w04']);
  });

  it.each(['kaam band nahi tha, Raju aaya', 'koi chhutti nahi di, Raju aaya', 'kaam band nahi hai aaj', 'Raju ko koi advance nahi diya', 'aaj koi chhutti nahi hai', 'Raju ne kaam band kar diya', 'Aaj chhutti hai'])(
    'is not "nobody": %s',
    (text) => {
      expect(implicit(text)).toEqual([]);
    },
  );

  it('keeps a worker who has a name before it', () => {
    expect(explicit('Raju koi nahi aaya')).toEqual([att('w04', 0)]);
    expect(implicit('Raju koi nahi aaya')).toEqual([]);
  });

  it('on a past day', () => {
    const r = parse('kal kaam band tha', R);
    expect(r.dayOffset).toBe(-1);
    expect(r.actions).toHaveLength(18);
    expect(r.actions.every((a) => a.kind === 'attendance' && a.implicit && a.days === 0)).toBe(true);
  });
});

describe('wrong-person saves found while probing', () => {
  it('"X ne Y ko 500 advance diya" is Y\'s advance', () => {
    expect(parse('Raju ne Suresh ko 500 advance diya', R).actions).toEqual([{ kind: 'advance', workerId: 'w03', amount: 500 }]);
    expect(parse('राजू ने सुरेश को 500 एडवांस दिया', R).actions).toEqual([{ kind: 'advance', workerId: 'w03', amount: 500 }]);
    expect(parse('Suresh ko Raju ne 500 diye', R).actions).toEqual([{ kind: 'payment', workerId: 'w03', amount: 500 }]);
  });

  it('"X ne 500 advance liya" is still X\'s', () => {
    expect(parse('Raju ne 500 advance liya', R).actions).toEqual([{ kind: 'advance', workerId: 'w04', amount: 500 }]);
  });

  it('a name followed by other words does not take the next name\'s amount', () => {
    expect(parse('Raju ko savere nahi bulaya, Pappu ka 300 advance tha', R).actions).toEqual([{ kind: 'advance', workerId: 'w05', amount: 300 }]);
  });

  it('a list of bare names still shares the amount', () => {
    expect(parse('Raju, Suresh 500 advance', R).actions).toEqual([
      { kind: 'advance', workerId: 'w04', amount: 500 },
      { kind: 'advance', workerId: 'w03', amount: 500 },
    ]);
  });

  it('"Suresh ka bhai aaya" is not Suresh', () => {
    expect(parse('Suresh ka bhai aaya', R).actions).toEqual([]);
    expect(parse('Raju ka bhai aaya', R).actions).toEqual([]);
  });
});

describe('readBack for days and rest', () => {
  it('begins a past day with the day, never with "आज"', () => {
    expect(readBack(parse('Kal Raju aadha din aaya tha', R), R)).toBe('बीते कल राजू आधा दिन। सही है?');
    expect(readBack(parse('Parso Suresh nahi aaya', R), R)).toBe('परसों सुरेश छुट्टी। सही है?');
    expect(readBack(parse('Kal sab aaye', R), R)).toBe('बीते कल सब लोग पूरा दिन। सही है?');
    expect(readBack(parse('Parso sab aaye the, bas Kamla chhutti pe thi', R), R)).toBe('परसों सत्रह लोग पूरा दिन, कमला छुट्टी। सही है?');
    expect(readBack(parse('kal Raju ko 500 advance diya tha', R), R)).toBe('बीते कल राजू, पाँच सौ एडवांस। सही है?');
    for (const t of ['Kal Raju aaya tha', 'Parso Raju aaya tha', 'kal sab aaye', 'kal sirf Raju aaya tha', 'kal kaam band tha']) {
      expect(readBack(parse(t, R), R)).not.toContain('आज');
    }
  });

  it('keeps today\'s read-backs as they were', () => {
    expect(readBack(parse('Aaj sab aaye, bas Raju chhutti pe hai, Suresh aadha din... nahi nahi, Suresh poora din.', R), R)).toBe('आज सत्रह लोग पूरा दिन, राजू छुट्टी। सही है?');
    expect(readBack(parse('Sab aaye', R), R)).toBe('आज सब लोग पूरा दिन। सही है?');
    expect(readBack(parse('Pappu ki dedh hazri, aur Manoj aadha din.', R), R)).toBe('पप्पू डेढ़ हाज़िरी, मनोज आधा दिन। सही है?');
  });

  it('reads the rest as one short phrase', () => {
    expect(readBack(parse('Raju aaya, Suresh aaya, baaki sab chhutti', R), R)).toBe('राजू, सुरेश पूरा दिन, बाकी सोलह छुट्टी। सही है?');
    expect(readBack(parse('sirf Raju aur Suresh aaye', R), R)).toBe('राजू, सुरेश पूरा दिन, बाकी सोलह छुट्टी। सही है?');
    expect(readBack(parse('aaj koi nahi aaya', R), R)).toBe('सब छुट्टी। सही है?');
    expect(readBack(parse('Koi nahi aaya, bas Raju aaya', R), R)).toBe('राजू पूरा दिन, बाकी सत्रह छुट्टी। सही है?');
    expect(readBack(parse('kal kaam band tha', R), R)).toBe('बीते कल सब छुट्टी। सही है?');
  });

  it('gives a short instruction, not a question, when the day is not usable', () => {
    const mixed = readBack(parse('Kal Raju aadha din, aaj poora din', R), R);
    const future = readBack(parse('Raju kal se nahi aayega', R), R);
    expect(mixed).toBe('एक बार में एक ही दिन बताइए, सिर्फ़ आज, कल या परसों।');
    expect(future).toBe('सिर्फ़ काम हो चुके दिन ही दर्ज हो सकते हैं।');
    for (const t of [mixed, future]) {
      expect(t.endsWith('सही है?')).toBe(false);
    }
  });
});

describe('style', () => {
  it('has no long dashes in the day-related output', () => {
    const dashes = new RegExp('[' + String.fromCharCode(0x2013, 0x2014) + ']');
    for (const t of ['Kal sab aaye', 'Raju kal se nahi aayega', 'Kal Raju aadha din, aaj poora din', 'sirf Raju aaya']) {
      expect(readBack(parse(t, R), R)).not.toMatch(dashes);
    }
  });
});

describe('two days joined in one list', () => {
  it.each(['Kal aur parso dono din Raju aadha din aaya tha.', 'aaj aur kal Raju aaya', 'aaj bhi kal bhi Raju aadha din', 'कल और परसों राजू नहीं आया'])('%s is refused', (t) => {
    const r = parse(t, R);
    expect(r.dayIssue).toBe('mixed');
    expect(r.actions).toEqual([]);
  });

  it('a corrected day is not a list', () => {
    expect(parse('aaj, matlab kal, Raju chhutti', R)).toMatchObject({ dayOffset: -1, actions: [{ workerId: 'w04', days: 0 }] });
    expect(parse('Raju aaj kal aata hai', R).dayIssue).toBeUndefined();
  });
});
