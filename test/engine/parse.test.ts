import { describe, expect, it } from 'vitest';
import { parse } from '../../src/engine/parse.ts';
import { engine } from '../../src/engine/index.ts';
import { DEMO_ROSTER } from '../../src/shared/demo.ts';
import type { Action } from '../../src/engine/types.ts';

const R = DEMO_ROSTER;
const explicit = (text: string): Action[] => parse(text, R).actions.filter((a) => !(a.kind === 'attendance' && a.implicit));
const implicit = (text: string): Action[] => parse(text, R).actions.filter((a) => a.kind === 'attendance' && a.implicit);

describe('the demo script (docs/GRANDMASTER.md section 2)', () => {
  const LINE1 = 'Aaj sab aaye, bas Raju chhutti pe hai, Suresh aadha din... nahi nahi, Suresh poora din.';
  const LINE1_HI = 'आज सब आए बस राजू छुट्टी पे है सुरेश आधा दिन नहीं नहीं सुरेश पूरा दिन';

  it.each([LINE1, LINE1_HI])('0:18 crew line: %s', (text) => {
    const r = parse(text, R);
    const exp = r.actions.filter((a) => !(a.kind === 'attendance' && a.implicit));
    expect(exp).toEqual([
      { kind: 'attendance', workerId: 'w04', days: 0 },
      { kind: 'attendance', workerId: 'w03', days: 1, correction: { from: 0.5, to: 1, cue: expect.stringMatching(/^nahi?n? nahi?n?$/) } },
    ]);
    const imp = r.actions.filter((a) => a.kind === 'attendance' && a.implicit);
    expect(imp).toHaveLength(16);
    expect(imp.every((a) => a.kind === 'attendance' && a.days === 1)).toBe(true);
    expect(imp.map((a) => a.workerId)).not.toContain('w03');
    expect(imp.map((a) => a.workerId)).not.toContain('w04');
    expect(r.actions).toHaveLength(18);
    expect(r.ambiguities).toEqual([]);
    expect(r.unknownNames).toEqual([]);
    expect(r.confidence).toBeGreaterThanOrEqual(0.9);
  });

  it('Devanagari line followed by the advance line parses both', () => {
    const r = parse(LINE1_HI + ' रमेश को 1500 एडवांस दिया', R);
    expect(r.ambiguities).toHaveLength(1);
    expect(r.ambiguities[0]).toMatchObject({ heard: 'ramesh', candidateIds: ['w01', 'w02'], pending: { kind: 'advance', workerId: '', amount: 1500 } });
  });

  it.each([
    'Ramesh ko dedh hazaar advance diya',
    'रमेश को डेढ़ हज़ार एडवांस दिया',
    'रमेश को 1500 एडवांस दिया',
    'Ramesh ko 1500 advance diya',
  ])('0:45 ambiguous advance: %s', (text) => {
    const r = parse(text, R);
    expect(r.actions).toEqual([]);
    expect(r.ambiguities).toEqual([
      { heard: 'ramesh', candidateIds: ['w01', 'w02'], pending: { kind: 'advance', workerId: '', amount: 1500 } },
    ]);
  });

  it.each(['Ramesh Kumar ko dedh hazaar advance diya', 'रमेश कुमार को 1500 एडवांस दिया'])('after "Kumar wala": %s', (text) => {
    expect(parse(text, R).actions).toEqual([{ kind: 'advance', workerId: 'w02', amount: 1500 }]);
  });

  it.each(['Pappu ki dedh hazri, aur Manoj aadha din.', 'पप्पू की डेढ़ हाज़री और मनोज आधा दिन'])('1:10 Wispr line: %s', (text) => {
    expect(parse(text, R).actions).toEqual([
      { kind: 'attendance', workerId: 'w05', days: 1.5 },
      { kind: 'attendance', workerId: 'w06', days: 0.5 },
    ]);
  });

  it.each([
    ['Ramesh Kumar ka hafte ka hisaab', 'w02'],
    ['रमेश कुमार का हफ्ते का हिसाब', 'w02'],
    ['Ramesh Kumar ka hafte ka hisaab batao', 'w02'],
  ])('1:25 hisaab query: %s', (text, id) => {
    const r = parse(text, R);
    expect(r.query).toEqual({ kind: 'hisaab', workerId: id, period: 'week' });
    expect(r.actions).toEqual([]);
  });
});

describe('attendance synonyms', () => {
  it.each([
    ['full', 1], ['poora din', 1], ['pura din', 1], ['pura', 1], ['full day', 1], ['aaya', 1], ['aaye', 1], ['aayi', 1], ['present', 1],
    ['hazir', 1], ['hazri', 1], ['half', 0.5], ['aadha', 0.5], ['aadha din', 0.5], ['half day', 0.5], ['half din', 0.5],
    ['chhutti', 0], ['chhutti pe hai', 0], ['chutti', 0], ['absent', 0], ['nahi aaya', 0], ['nahin aaya', 0], ['nahi aayi', 0], ['gayab', 0],
    ['leave', 0], ['leave pe hai', 0], ['aaya nahi', 0], ['dedh hazri', 1.5], ['dedh din', 1.5], ['dedh', 1.5], ['double', 2], ['do hazri', 2],
    ['1.5 hazri', 1.5], ['2 hazri', 2],
  ])('Suresh %s = %f', (phrase, days) => {
    expect(explicit(`Suresh ${phrase}`)).toEqual([{ kind: 'attendance', workerId: 'w03', days }]);
  });

  it.each([
    ['आया', 1], ['आए', 1], ['पूरा दिन', 1], ['आधा दिन', 0.5], ['छुट्टी', 0], ['नहीं आया', 0], ['नहीं आई', 0], ['गायब', 0], ['डेढ़ हाज़री', 1.5],
    ['हाज़िर', 1], ['हाफ डे', 0.5], ['एब्सेंट', 0],
  ])('सुरेश %s = %f', (phrase, days) => {
    expect(explicit(`सुरेश ${phrase}`)).toEqual([{ kind: 'attendance', workerId: 'w03', days }]);
  });

  it('several workers sharing one status, and juxtaposition', () => {
    expect(explicit('Raju aur Suresh aaye').map((a) => a.workerId)).toEqual(['w04', 'w03']);
    expect(explicit('Pappu, Manoj aur Sunita chhutti pe hain')).toHaveLength(3);
    expect(explicit('Raju chhutti Suresh aadha din Pappu poora din')).toEqual([
      { kind: 'attendance', workerId: 'w04', days: 0 },
      { kind: 'attendance', workerId: 'w03', days: 0.5 },
      { kind: 'attendance', workerId: 'w05', days: 1 },
    ]);
  });

  it('refines "aaya, aadha din" to a half day', () => {
    expect(explicit('Lakhan aaj late aaya, aadha din')).toEqual([{ kind: 'attendance', workerId: 'w17', days: 0.5 }]);
  });

  it('understands English', () => {
    expect(explicit('Raju was absent and Suresh worked full day').map((a) => (a as { days: number }).days)).toEqual([0, 1]);
    expect(explicit("Pappu didn't come")).toEqual([{ kind: 'attendance', workerId: 'w05', days: 0 }]);
  });

  it('keeps the explicit status when a worker is mentioned twice', () => {
    expect(explicit('Suresh aadha din Suresh poora din')).toEqual([{ kind: 'attendance', workerId: 'w03', days: 1 }]);
  });
});

describe('"sab aaye" and exceptions', () => {
  it.each([
    'Sab aaye', 'Sab log aaye aaj', 'Sab present', 'Everyone came today', 'Sabhi aaye', 'सब आए', 'सब हाज़िर', 'sab poora din', 'All present',
  ])('%s -> 18 implicit full days', (text) => {
    const r = parse(text, R);
    expect(r.actions).toHaveLength(18);
    expect(r.actions.every((a) => a.kind === 'attendance' && a.days === 1 && a.implicit === true)).toBe(true);
  });

  it.each([
    ['Sab aaye bas Raju nahi aaya', ['w04']],
    ['Sab aaye sirf Pappu chhutti pe hai', ['w05']],
    ['Sab aaye lekin Manoj aadha din', ['w06']],
    ['Sab aaye except Raju', ['w04']],
    ['Everyone present except Gopal', ['w14']],
    ['सब आए सिवाय कमला के', ['w08']],
    ['Baaki sab aaye, Raju chhutti pe hai', ['w04']],
  ])('%s', (text, named) => {
    const r = parse(text, R);
    expect(r.actions).toHaveLength(18);
    expect(explicit(text).map((a) => a.workerId)).toEqual(named);
    expect(implicit(text)).toHaveLength(17);
  });

  it('"except X" makes X absent', () => {
    expect(explicit('Sab aaye except Raju')).toEqual([{ kind: 'attendance', workerId: 'w04', days: 0 }]);
  });

  it('an ambiguous exception leaves both candidates out of the implicit list', () => {
    const r = parse('Sab aaye bas Ramesh chhutti pe hai', R);
    expect(r.ambiguities).toHaveLength(1);
    expect(r.actions).toHaveLength(16);
    expect(r.actions.map((a) => a.workerId)).not.toContain('w01');
    expect(r.actions.map((a) => a.workerId)).not.toContain('w02');
  });

  it('an advance to an ambiguous Ramesh does not remove him from "sab aaye"', () => {
    const r = parse('Sab aaye aur Ramesh ko 500 advance', R);
    expect(r.actions.filter((a) => a.kind === 'attendance')).toHaveLength(18);
    expect(r.ambiguities).toHaveLength(1);
  });

  it('a list of names before "sab aaye" means those people, not the crew', () => {
    expect(explicit('Vikram Singh, Mohan Lal, Ajay Meena sab aaye').map((a) => a.workerId)).toEqual(['w11', 'w09', 'w12']);
    expect(implicit('Vikram Singh, Mohan Lal, Ajay Meena sab aaye')).toHaveLength(0);
  });

  it('"sab aaye" without names does not leak into later sentences', () => {
    const r = parse('Raju chhutti. Sab aaye.', R);
    expect(r.actions).toHaveLength(18);
    expect(r.actions.find((a) => a.workerId === 'w04')).toMatchObject({ days: 0 });
  });
});

describe('advances', () => {
  it.each([
    ['Suresh ko paanch sau advance diya', 500],
    ['Suresh ko 500 advance', 500],
    ['advance 500 Suresh ko', 500],
    ['Suresh ko advance 500', 500],
    ['500 advance Suresh ko', 500],
    ['Suresh ko dedh hazaar advance', 1500],
    ['Suresh ko ₹1,500 advance', 1500],
    ['Suresh ko Rs. 500 advance', 500],
    ['Suresh ko 1,000 rupaye advance diya', 1000],
    ['Suresh ko udhaar do sau', 200],
    ['Suresh ko udhaar 200', 200],
    ['Suresh ko kharchi paanch sau diya', 500],
    ['Suresh ne paanch sau udhaar liya', 500],
    ['Suresh ko saadhe teen sau advance', 350],
    ['Suresh ko dhai hazaar advance', 2500],
    ['Suresh ko sava sau advance', 125],
    ['Suresh ko paune do sau advance', 175],
    ['Suresh ko five hundred advance', 500],
    ['Suresh ko one thousand advance diya', 1000],
    ['Suresh ko 2 hazaar advance', 2000],
    ['Suresh ko 5 sau advance', 500],
    ['Suresh ko do hazaar paanch sau advance', 2500],
    ['Suresh ko hazaar rupaye advance', 1000],
    ['सुरेश को पाँच सौ एडवांस', 500],
    ['सुरेश को एडवांस 300', 300],
    ['सुरेश को साढ़े तीन सौ एडवांस दिया', 350],
    ['सुरेश को 2000 रुपये एडवांस दिया', 2000],
  ])('%s = %i', (text, amount) => {
    expect(explicit(text)).toEqual([{ kind: 'advance', workerId: 'w03', amount }]);
  });

  it('two advances in one sentence share the keyword or have their own', () => {
    expect(explicit('Raju ko 500 aur Suresh ko 300 advance diya')).toEqual([
      { kind: 'advance', workerId: 'w04', amount: 500 },
      { kind: 'advance', workerId: 'w03', amount: 300 },
    ]);
    expect(explicit('Raju ko 500 advance diya aur Suresh ko 500 payment diya').map((a) => a.kind)).toEqual(['advance', 'payment']);
  });

  it('"de do" is the verb, not the number 2', () => {
    expect(explicit('paanch sau Suresh ko advance de do')).toEqual([{ kind: 'advance', workerId: 'w03', amount: 500 }]);
  });

  it('an amount with no word for what it is, and no name, is dropped', () => {
    expect(parse('paanch sau', R).actions).toEqual([]);
    expect(parse('Suresh ko 500', R).actions).toEqual([]);
  });

  it('attendance and an advance in one sentence', () => {
    expect(explicit('Pappu poora din aur 300 advance')).toEqual([
      { kind: 'attendance', workerId: 'w05', days: 1 },
      { kind: 'advance', workerId: 'w05', amount: 300 },
    ]);
  });
});

describe('payments', () => {
  it.each([
    ['Suresh ko 500 diye', 500],
    ['Suresh ko 500 de diya', 500],
    ['Suresh ko 700 payment', 700],
    ['Suresh ko 2000 bhugtan kiya', 2000],
    ['Suresh ko paanch sau de diye', 500],
    ['Suresh ko dedh hazaar payment kiya', 1500],
    ['Suresh ko sattar rupaye diye', 70],
    ['सुरेश को 500 दिए', 500],
    ['सुरेश को 1000 भुगतान', 1000],
    ['सुरेश को सात सौ पेमेंट दिया', 700],
  ])('%s = %i', (text, amount) => {
    expect(explicit(text)).toEqual([{ kind: 'payment', workerId: 'w03', amount }]);
  });

  it('"diya" next to "advance" stays an advance', () => {
    expect(explicit('Suresh ko 500 advance diya')[0]).toMatchObject({ kind: 'advance' });
  });
});

describe('queries', () => {
  it.each([
    ['Ramesh Kumar ka hafte ka hisaab', 'w02', 'week'],
    ['Suresh ka is hafte ka hisaab', 'w03', 'week'],
    ['Suresh ka hisaab', 'w03', 'week'],
    ['Suresh ka aaj ka hisaab', 'w03', 'today'],
    ['Suresh ka poora hisaab', 'w03', 'all'],
    ['Suresh ka total hisaab', 'w03', 'all'],
    ['Suresh ka weekly hisaab', 'w03', 'week'],
    ['hisaab dikhao Suresh ka', 'w03', 'week'],
    ['payslip bhejo Suresh ko', 'w03', 'week'],
    ['Kumar wala ka hisaab', 'w02', 'week'],
    ['सुरेश का पूरा हिसाब', 'w03', 'all'],
    ['सुरेश का आज का हिसाब', 'w03', 'today'],
  ])('%s', (text, id, period) => {
    expect(parse(text, R).query).toEqual({ kind: 'hisaab', workerId: id, period });
  });

  it.each([
    ['Ramesh ka hisaab', 'week'],
    ['Ramesh ka hafte ka hisaab', 'week'],
    ['Ramesh ka aaj ka hisaab', 'today'],
    ['रमेश का हिसाब', 'week'],
  ])('ambiguous: %s', (text, period) => {
    expect(parse(text, R).query).toEqual({ kind: 'hisaab-ambiguous', heard: 'ramesh', candidateIds: ['w01', 'w02'], period });
  });

  it.each(['aaj ka summary', 'aaj kitne aaye', 'aaj kitne log aaye hain', 'आज कितने आए', 'summary'])('summary: %s', (text) => {
    expect(parse(text, R).query).toEqual({ kind: 'summary-today' });
  });

  it('a hisaab for someone not on the roster is reported as unknown', () => {
    const r = parse('Dinesh ka hisaab', R);
    expect(r.query).toBeUndefined();
    expect(r.unknownNames).toEqual(['Dinesh']);
  });

  it('a query produces no actions', () => {
    expect(parse('Raju ka hisaab', R).actions).toEqual([]);
  });
});

describe('unknown names', () => {
  it('reports a name that is not on the roster', () => {
    const r = parse('Dinesh ko 500 advance', R);
    expect(r.actions).toEqual([]);
    expect(r.unknownNames).toEqual(['Dinesh']);
    expect(r.confidence).toBeLessThan(0.6);
  });

  it('still parses the known names around it', () => {
    const r = parse('Dinesh chhutti pe hai aur Raju aaya', R);
    expect(r.actions).toEqual([{ kind: 'attendance', workerId: 'w04', days: 1 }]);
    expect(r.unknownNames).toEqual(['Dinesh']);
  });
});

describe('noise and irrelevant sentences', () => {
  it.each([
    'kal baarish hogi', 'mujhe chai chahiye', 'what time is it', 'paanch baje meeting hai', 'Ramesh ka phone number kya hai', 'haan', '',
    '...', 'hello hello testing one two three', 'रात को घर जाना है', 'Raju ka phone aaya', 'Aaj Suresh ki shaadi hai', 'teen baje tak aana',
    'Manoj aadha ghanta late tha',
  ])('"%s" yields nothing', (text) => {
    const r = parse(text, R);
    expect(r.actions).toEqual([]);
    expect(r.ambiguities).toEqual([]);
    expect(r.query).toBeUndefined();
    expect(r.confidence).toBeLessThan(0.6);
  });

  it.each([
    ['haan to Suresh aaya', 1],
    ['umm Pappu aadha din', 1],
    ['acha acha Ramesh Kumar ko 500 advance diya', 1],
    ['Suresh... aadha din.', 1],
    ['Suresh aaya!!! Raju?? chhutti pe', 2],
    ['RAJU CHHUTTI PE HAI', 1],
    ['अच्छा उम्म सुरेश पूरा दिन', 1],
  ])('fillers and punctuation: %s', (text, count) => {
    expect(parse(text, R).actions).toHaveLength(count);
  });

  it('Wispr Flow style punctuation, dashes and colons', () => {
    expect(explicit('Suresh - half day; Raju - absent')).toHaveLength(2);
    expect(explicit('Suresh: poora din. Raju: chhutti.')).toHaveLength(2);
    expect(explicit('Ramesh Kumar ko, ₹1,500 advance diya.')).toEqual([{ kind: 'advance', workerId: 'w02', amount: 1500 }]);
  });
});

describe('result shape', () => {
  it('normalizes the utterance', () => {
    expect(parse('umm Aaj Raju CHHUTTI pe hai!', R).normalized).toBe('aaj raju chhutti pe hai');
    expect(parse('सुरेश को 1,500 एडवांस', R).normalized).toBe('suresh ko 1500 edvaans');
  });

  it('confidence drops with unrecognised words and stays in range', () => {
    const clean = parse('Suresh poora din', R).confidence;
    const noisy = parse('Suresh poora din blah blahblah zzz qqq www', R).confidence;
    expect(clean).toBeGreaterThanOrEqual(0.9);
    expect(noisy).toBeLessThan(clean);
    for (const t of ['', 'x', 'Suresh', 'Sab aaye', 'Ramesh aaya']) {
      const c = parse(t, R).confidence;
      expect(c).toBeGreaterThanOrEqual(0);
      expect(c).toBeLessThanOrEqual(1);
    }
  });

  it('ambiguity pending actions carry an empty workerId', () => {
    const r = parse('Ramesh aadha din', R);
    expect(r.ambiguities).toEqual([
      { heard: 'ramesh', candidateIds: ['w01', 'w02'], pending: { kind: 'attendance', workerId: '', days: 0.5 } },
    ]);
  });

  it('is exposed through the engine object', () => {
    expect(engine.parse('Suresh aaya', R).actions).toEqual([{ kind: 'attendance', workerId: 'w03', days: 1 }]);
    expect(Object.keys(engine).sort()).toEqual(['askWhich', 'computeHisaab', 'parse', 'parseReply', 'payslipText', 'readBack', 'speakHisaab']);
  });

  it('works with an empty roster', () => {
    const r = parse('Sab aaye', []);
    expect(r.actions).toEqual([]);
    expect(parse('Suresh aaya', []).actions).toEqual([]);
  });
});

describe('review fixes: "everyone came" variants and exceptions after the name', () => {
  const absentOf = (text: string): string[] =>
    parse(text, R).actions.filter((a) => a.kind === 'attendance' && a.days === 0).map((a) => a.workerId);
  const presentImplicit = (text: string): string[] => implicit(text).map((a) => a.workerId);

  it.each([
    'राजू को छोड़कर सब आए',
    'राजू के अलावा सब आए',
    'सब आए राजू को छोड़कर',
    'sab aaye Raju ke alawa',
    'Raju ko chhodkar sab aaye',
    'Raju ko chodkar sab aaye',
    'sab present Raju ke alaawa',
    'sab aaye Raju ke siwaye',
    'sab aaye Raju ke bina',
    'राजू के सिवाय सब आए',
    'राजू के बिना सब आए',
  ])('the name before an exception word is absent, the rest present: %s', (text) => {
    expect(explicit(text)).toEqual([{ kind: 'attendance', workerId: 'w04', days: 0 }]);
    const imp = presentImplicit(text);
    expect(imp).toHaveLength(17);
    expect(imp).not.toContain('w04');
  });

  it('two excepted names', () => {
    expect(absentOf('Raju aur Mohan ko chhodkar sab aaye').sort()).toEqual(['w04', 'w09']);
    expect(presentImplicit('Raju aur Mohan ko chhodkar sab aaye')).toHaveLength(16);
  });

  it.each(['सब आ गए', 'Sab aa gaye', 'sab aa gaya', 'sab aa gae', 'sab aa gye', 'सब प्रेजेंट', 'sab prejent', 'sab prezent'])('everyone came: %s', (text) => {
    expect(explicit(text)).toEqual([]);
    expect(presentImplicit(text)).toHaveLength(18);
  });

  it('"sab aa gaye bas Raju nahi aaya" is Raju absent and 17 present', () => {
    expect(explicit('sab aa gaye bas Raju nahi aaya')).toEqual([{ kind: 'attendance', workerId: 'w04', days: 0 }]);
    expect(presentImplicit('sab aa gaye bas Raju nahi aaya')).toHaveLength(17);
  });

  it('everyone came plus an individual exception or day count', () => {
    expect(explicit('सब आ गए, कमला नहीं आई')).toEqual([{ kind: 'attendance', workerId: 'w08', days: 0 }]);
    expect(presentImplicit('सब आ गए, कमला नहीं आई')).toHaveLength(17);
    expect(explicit('sab aa gaye, Pappu aadha din')).toEqual([{ kind: 'attendance', workerId: 'w05', days: 0.5 }]);
  });

  it('an explicit list followed by sab aaye is still only those names', () => {
    expect(parse('Vikram, Mohan, Ajay sab aaye', R).actions).toEqual([
      { kind: 'attendance', workerId: 'w11', days: 1 },
      { kind: 'attendance', workerId: 'w09', days: 1 },
      { kind: 'attendance', workerId: 'w12', days: 1 },
    ]);
  });

  it('an except word before the names still works', () => {
    expect(explicit('sab aaye except Raju')).toEqual([{ kind: 'attendance', workerId: 'w04', days: 0 }]);
    expect(explicit('sab aaye bina Raju ke')).toEqual([{ kind: 'attendance', workerId: 'w04', days: 0 }]);
  });
});

describe('review fixes: "aa gaye" and "prejent" as the present verb', () => {
  it.each([
    ['Raju aa gaya', 'w04'],
    ['Sunita aa gayi', 'w07'],
    ['राजू आ गया', 'w04'],
    ['Pappu aa gaye', 'w05'],
    ['Raju prejent', 'w04'],
    ['Raju prezent', 'w04'],
    ['राजू प्रेजेंट', 'w04'],
  ])('%s', (text, id) => {
    expect(parse(text, R).actions).toEqual([{ kind: 'attendance', workerId: id, days: 1 }]);
  });

  it('two names then "aa gaye"', () => {
    expect(parse('Raju aur Pappu aa gaye', R).actions).toEqual([
      { kind: 'attendance', workerId: 'w04', days: 1 },
      { kind: 'attendance', workerId: 'w05', days: 1 },
    ]);
  });

  it('"nahi aa gaya" stays absent and a mixed list keeps each status', () => {
    expect(parse('Raju nahi aa gaya', R).actions).toEqual([{ kind: 'attendance', workerId: 'w04', days: 0 }]);
    expect(parse('अजय आ गया, मोहन नहीं आया', R).actions).toEqual([
      { kind: 'attendance', workerId: 'w12', days: 1 },
      { kind: 'attendance', workerId: 'w09', days: 0 },
    ]);
  });
});

describe('review fixes: amounts are whole rupees', () => {
  it.each([
    ['Pappu ko 99.50 advance', 'w05', 100],
    ['Pappu ko 99.4 advance', 'w05', 99],
    ['Manoj ko 250.40 advance', 'w06', 250],
    ['Pappu ko 1200.5 advance', 'w05', 1201],
    ['Pappu ko 500 advance', 'w05', 500],
    ['पप्पू को 99.50 एडवांस', 'w05', 100],
  ])('%s -> %d', (text, id, amount) => {
    expect(parse(text, R).actions).toEqual([{ kind: 'advance', workerId: id, amount }]);
  });

  it('a payment is rounded too', () => {
    expect(parse('Suresh ko 1200.5 payment', R).actions).toEqual([{ kind: 'payment', workerId: 'w03', amount: 1201 }]);
  });

  it('a correction rounds both the old and the new amount', () => {
    const [a] = parse('Pappu ko 500 advance, matlab 450.75', R).actions;
    expect(a).toMatchObject({ kind: 'advance', workerId: 'w05', amount: 451, correction: { from: 500, to: 451 } });
    const [b] = parse('Pappu ko 99.5 advance, nahi nahi 150.2', R).actions;
    expect(b).toMatchObject({ kind: 'advance', amount: 150, correction: { from: 100, to: 150 } });
  });
});

describe('review fixes: English day counts', () => {
  it('"Pappu one and a half days, Manoj half day"', () => {
    expect(parse('Pappu one and a half days, Manoj half day', R).actions).toEqual([
      { kind: 'attendance', workerId: 'w05', days: 1.5 },
      { kind: 'attendance', workerId: 'w06', days: 0.5 },
    ]);
  });

  it.each([
    ['Pappu one and a half days', 1.5],
    ['Pappu one and a half day', 1.5],
    ['Pappu one and a half shift', 1.5],
    ['Pappu one and half days', 1.5],
    ['Pappu 1 and a half days', 1.5],
    ['Pappu 1.5 days', 1.5],
    ['Pappu one day', 1],
    ['Pappu one shift', 1],
    ['Pappu two days', 2],
    ['Pappu 2 days', 2],
    ['Pappu two shifts', 2],
    ['Pappu full day', 1],
    ['Pappu half day', 0.5],
    ['Pappu half shift', 0.5],
  ])('%s -> %d', (text, days) => {
    expect(parse(text, R).actions).toEqual([{ kind: 'attendance', workerId: 'w05', days }]);
  });

  it('a list of English day counts', () => {
    expect(parse('Pappu one day, Manoj two days, Suresh full day, Raju half day', R).actions).toEqual([
      { kind: 'attendance', workerId: 'w05', days: 1 },
      { kind: 'attendance', workerId: 'w06', days: 2 },
      { kind: 'attendance', workerId: 'w03', days: 1 },
      { kind: 'attendance', workerId: 'w04', days: 0.5 },
    ]);
  });

  it('"two days ago" is not a day count', () => {
    expect(parse('Pappu two days ago nahi aaya tha kya', R).actions.filter((a) => a.kind === 'attendance' && a.days === 2)).toEqual([]);
    expect(parse('do din ka kaam hai', R).actions).toEqual([]);
  });
});
