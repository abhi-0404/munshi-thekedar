import { describe, expect, it } from 'vitest';
import { engine, numberToHindiWords } from '../../src/engine/index.ts';
import { DEMO_ROSTER as R } from '../../src/shared/demo.ts';
import { addDays } from '../../src/shared/seed.ts';
import { answerVertical, cautionFor, CONTEXT_LIMIT, contextSheet, MAX_TURNS, profileOf, remember, turnOf, type Turn } from '../../src/web/memory.ts';
import { initialSession, reduce, routeText, type SessionState } from '../../src/web/session.ts';
import { humanNumbers, vary } from '../../src/web/speech/natural.ts';
import type { Action, Entry } from '../../src/engine/types.ts';

const TODAY = '2026-11-30';
const raju = R.find((w) => w.id === 'w04')!;
const say = (s: SessionState, text: string) => reduce(s, routeText(engine, R, s, text, 'web-speech', 'free', TODAY));
const haan = (s: SessionState) => {
  const read = reduce(s, { type: 'readback-done' });
  return reduce(reduce(reduce(read, { type: 'reply', reply: { kind: 'yes' } }), { type: 'save-ok' }), { type: 'reset' });
};
const acts = (s: SessionState) => s.result?.actions.filter((a) => a.kind !== 'attendance' || !a.implicit);
let n = 0;
const entry = (date: string, action: Action): Entry => ({ id: `e${n++}`, date, action, transcript: 'x', source: 'typed', createdAt: `${date}T10:00:00.000Z` });

describe('horizontal memory: the conversation', () => {
  it.each(['उसको 500 और दो', 'usko 500 diya', 'उसे 500 दिया'])('after Raju, "%s" is about Raju', (next) => {
    const s = haan(say(initialSession, 'राजू आधा दिन'));
    expect(s.turns).toEqual([{ workerIds: ['w04'], action: expect.objectContaining({ days: 0.5 }) }]);
    expect(acts(say(s, next))).toMatchObject([{ workerId: 'w04', amount: 500 }]);
  });

  it('"उसका हिसाब" after an entry opens that worker', () => {
    const s = haan(say(initialSession, 'राजू आधा दिन'));
    expect(say(s, 'उसका हिसाब')).toMatchObject({ nav: { kind: 'hisaab', workerId: 'w04' } });
  });

  it('a question also sets who is being talked about', () => {
    const s = say(initialSession, 'क्या सुरेश आया');
    expect(acts(say(s, 'उसको 300 एडवांस दिया'))).toMatchObject([{ kind: 'advance', workerId: 'w03', amount: 300 }]);
  });

  it.each([['सुरेश को भी', 'w03'], ['और पप्पू भी', 'w05'], ['Manoj ko bhi', 'w06']])('"%s" repeats the advance', (next, id) => {
    const s = haan(say(initialSession, 'राजू को 500 एडवांस'));
    expect(acts(say(s, next))).toMatchObject([{ kind: 'advance', workerId: id, amount: 500 }]);
  });

  it('"भी" repeats attendance, and two Rameshes are still asked about', () => {
    const s = haan(say(initialSession, 'राजू आधा दिन'));
    expect(acts(say(s, 'सुरेश भी'))).toMatchObject([{ workerId: 'w03', days: 0.5 }]);
    expect(say(s, 'रमेश भी').phase).toBe('asking-which');
  });

  it('never guesses: nobody to point at, or more than one person, asks for the name', () => {
    expect(say(initialSession, 'उसको 500 दिया')).toMatchObject({ hint: { kind: 'who' } });
    const two = haan(say(initialSession, 'राजू और सुरेश आधा दिन'));
    const s = say(two, 'उसको 500 दिया');
    expect(s.hint).toMatchObject({ kind: 'who' });
    expect(s.result?.actions ?? []).toEqual([]);
  });

  it('nahi leaves no trace, and "sab aaye" is about nobody in particular', () => {
    expect(reduce(say(initialSession, 'राजू आधा दिन'), { type: 'reply', reply: { kind: 'no' } }).turns).toEqual([]);
    expect(turnOf(engine.parse('आज सब आए, बस राजू छुट्टी पे है', R)).workerIds).toEqual(['w04']);
  });

  it('is forgotten after a gap and never grows', () => {
    const s = haan(say(initialSession, 'राजू आधा दिन'));
    expect(reduce(s, { type: 'forget' }).turns).toEqual([]);
    let turns: Turn[] = [];
    for (let i = 0; i < 100; i++) turns = remember(turns, { workerIds: [`w${i}`] });
    expect(turns).toHaveLength(MAX_TURNS);
    expect(turns[MAX_TURNS - 1]!.workerIds).toEqual(['w99']);
  });

  it.each(['kya Raju aur Suresh aaye', 'राजू और सुरेश आए क्या', 'क्या सब आए'])('"%s" asks and saves nothing', (t) => {
    const s = say(initialSession, t);
    expect(s).toMatchObject({ phase: 'idle', result: null });
  });

  it.each([
    ['Suresh aadha din aur usko 300 advance', ['w04']], ['सुरेश आया और उसको 500 एडवांस दिया', ['w04']], ['वो सुरेश को 500 दिया', ['w04']],
    ['Wo Pappu chhutti pe hai', ['w04']], ['wo Abhishek ko 500 diya', ['w04']], ['Wo Ramesh ko 500 diya', ['w04']],
    ['Aaj sab aaye. Suresh aadha din. Usko 500 advance diya.', []],
  ])('a name in the line wins over the memory: "%s"', (t, never) => {
    const s = say(haan(say(initialSession, 'राजू को 500 एडवांस')), t);
    for (const id of never) expect((acts(s) ?? []).filter((a) => a.workerId === id)).toEqual([]);
    expect((s.result?.actions ?? []).filter((a) => a.kind !== 'attendance' && a.workerId === 'w04')).toEqual([]);
  });

  it('"usko" never points at a stale person', () => {
    const start = haan(say(initialSession, 'राजू को 500 एडवांस'));
    const noRaju = (s: SessionState) => expect((say(s, 'usko 500 diya').result?.actions ?? []).filter((a) => a.workerId === 'w04')).toEqual([]);
    const asked = say(start, 'Ramesh ka hisaab');
    expect(asked.phase).toBe('asking-which');
    const kumar = reduce(asked, { type: 'reply', reply: { kind: 'choice', workerId: 'w02' } });
    expect(acts(say(kumar, 'usko 500 diya'))).toMatchObject([{ workerId: 'w02', amount: 500 }]);
    noRaju(say(start, 'Suresh'));
    noRaju(reduce(reduce(say(start, 'Suresh aadha din'), { type: 'readback-done' }), { type: 'reply', reply: { kind: 'no' } }));
    noRaju(say(start, 'Abhishek aaya'));
    noRaju(haan(say(start, 'Aaj sab aaye')));
  });

  it.each(['Suresh aadha din bhi', 'सुरेश छुट्टी भी', 'Suresh double hazri bhi', 'Suresh ko payment bhi', 'Suresh nahi bhi'])('"%s" keeps its own words', (t) => {
    const s = say(haan(say(initialSession, 'राजू को 500 एडवांस')), t);
    expect((acts(s) ?? []).filter((a) => a.kind === 'advance')).toEqual([]);
  });

  it('a past day is not repeated into today', () => {
    const s = haan(say(initialSession, 'कल राजू आधा दिन'));
    expect(acts(say(s, 'Suresh bhi')) ?? []).toEqual([]);
  });

  it.each([
    'Raju aaya, Suresh aadha din, aur last mein Pappu chhutti', 'Raju ko aakhri 500 diya', 'Raju ko balance 500 diya', 'Raju ko bakaya 2000 payment diya',
    'Raju ko 500 advance diya aur last wale Suresh ko 300', 'Raju chhutti, kab aayega pata nahi', 'Raju aadha din, jaane kab chala gaya',
    'Raju ka last hafte ka hisaab', 'Ramesh ko 500 advance diya?', 'Raju ko 500 advance diya?', 'Aaj sab aaye, bas Raju chhutti pe hai?',
  ])('an entry is not swallowed as a question: "%s"', (t) => {
    const e = routeText(engine, R, initialSession, t, 'typed', 'free', TODAY);
    expect(e.type).toBe('utterance');
  });

  it.each([['Usko 1,500 advance diya', 1500], ['usko 2,000 diya', 2000], ['Usko 500 diya.', 500]])('"%s" keeps the amount', (t, amount) => {
    expect(acts(say(haan(say(initialSession, 'राजू आधा दिन')), t))).toMatchObject([{ workerId: 'w04', amount }]);
  });
  it.each([['vo aadha din', 0.5], ['wo chhutti', 0], ['usko 1.5 din', 1.5]])('"%s"', (t, days) => {
    const s = say(haan(say(initialSession, 'राजू को 500 एडवांस')), t);
    const a = acts(s) ?? [];
    expect(a.length === 0 || (a.length === 1 && a[0]!.workerId === 'w04' && a[0]!.kind === 'attendance' && a[0]!.days === days)).toBe(true);
  });

  it('two close names are not offered as one', () => {
    expect(say(initialSession, 'Rajesh aaya').hint?.maybe?.name ?? '').not.toMatch(/Ramesh/);
  });

  it('the demo lines are read exactly as before', () => {
    for (const t of ['Aaj sab aaye, bas Raju chhutti pe hai, Suresh aadha din... nahi nahi, Suresh poora din.', 'Ramesh ko dedh hazaar advance diya.', 'Kal Raju aadha din aaya tha.']) {
      const s = haan(say(initialSession, 'राजू को 500 एडवांस'));
      expect(say(s, t).result?.actions.length).toBe(engine.parse(t, R).actions.length);
    }
  });
});

describe('vertical memory: one worker over time', () => {
  const years = (): Entry[] => {
    const out: Entry[] = [];
    for (let i = 5 * 365; i >= 0; i--) {
      const d = addDays(TODAY, -i);
      out.push(entry(d, { kind: 'attendance', workerId: 'w04', days: i % 7 === 0 ? 0 : 1 }));
      if (i % 30 === 5) out.push(entry(d, { kind: 'advance', workerId: 'w04', amount: 500 }));
    }
    return out;
  };

  it('five years become one small profile', () => {
    const p = profileOf(engine, raju, years(), TODAY);
    expect(p).toMatchObject({ usualAdvance: 500, lastAdvance: { date: addDays(TODAY, -5), amount: 500 }, lastSeen: addDays(TODAY, -1), monthAbsent: 5, monthDays: 25 });
    expect(JSON.stringify(p).length).toBeLessThan(260);
  });

  it('the context sheet has the same limit for one week and for five years', () => {
    const turns: Turn[] = Array.from({ length: MAX_TURNS }, (_, i) => ({ workerIds: [R[i]!.id], action: { kind: 'advance', workerId: R[i]!.id, amount: 500 } as Action }));
    const all = years();
    const sheet = contextSheet(TODAY, 240, turns, R.map((w) => profileOf(engine, w, all, TODAY)), R);
    expect(sheet.length).toBeLessThanOrEqual(CONTEXT_LIMIT);
    expect(sheet).toContain('usual advance');
    expect(contextSheet(TODAY, 18, [], [], R).length).toBeLessThan(60);
  });

  it.each([
    ['राजू ने इस महीने कितने दिन काम किया', 'month', 'दिन काम किया'],
    ['राजू को आखिरी एडवांस कब दिया', 'last-advance', 'पाँच सौ'],
    ['राजू का कितना बाकी है', 'balance', 'रुपये देने हैं'],
    ['राजू कब आया था', 'last-seen', 'कल'],
  ] as const)('%s', (text, ask, says) => {
    const s = say(initialSession, text);
    expect(s).toMatchObject({ phase: 'idle', nav: { kind: 'about', about: { ask, workerId: 'w04' } } });
    expect(answerVertical(ask, raju, profileOf(engine, raju, years(), TODAY), TODAY)).toContain(says);
  });

  it('unusual money is pointed out, usual money is not, and nothing is blocked', () => {
    const p = profileOf(engine, raju, years(), TODAY);
    const adv = (amount: number): Action[] => [{ kind: 'advance', workerId: 'w04', amount }];
    expect(cautionFor(adv(5000), R, () => p)).toContain('आमतौर पर पाँच सौ');
    expect(cautionFor(adv(700), R, () => p)).toBe('');
    const fresh = profileOf(engine, raju, [], TODAY);
    expect(cautionFor(adv(1500), R, () => fresh)).toBe('');
    expect(cautionFor(adv(9000), R, () => fresh)).toContain('सात दिन');
    expect(cautionFor([{ kind: 'attendance', workerId: 'w04', days: 1 }], R, () => p)).toBe('');
  });

  it('a spelling that was taught is understood next time', () => {
    expect(engine.parse('Rajjan aaya', R).actions).toEqual([]);
    const taught = R.map((w) => (w.id === 'w04' ? { ...w, aliases: [...(w.aliases ?? []), 'Rajjan'] } : w));
    expect(engine.parse('Rajjan aaya', taught).actions).toMatchObject([{ workerId: 'w04', days: 1 }]);
  });
});

describe('a human way to say amounts', () => {
  it.each([[1500, 'डेढ़ हज़ार'], [2500, 'ढाई हज़ार'], [4500, 'साढ़े चार हज़ार'], [150, 'डेढ़ सौ'], [250, 'ढाई सौ'], [350, 'साढ़े तीन सौ']])('%d is %s', (amount, words) => {
    expect(humanNumbers(numberToHindiWords(amount))).toBe(words);
  });

  it('never changes an amount: every shortened one is read back by the engine as the same money', () => {
    let short = 0;
    for (let a = 50; a <= 99_950; a += 50) {
      const said = humanNumbers(numberToHindiWords(a));
      if (said === numberToHindiWords(a)) continue;
      short++;
      expect(engine.parse(`राजू को ${said} एडवांस`, R).actions, `${a} ${said}`).toMatchObject([{ kind: 'advance', workerId: 'w04', amount: a }]);
    }
    expect(short).toBeGreaterThan(100);
  });

  it('leaves longer numbers, days and names alone', () => {
    for (const t of ['चार हज़ार पाँच सौ पचास', 'आज सत्रह लोग पूरा दिन, राजू छुट्टी।', 'साढ़े पाँच दिन', 'एक लाख पाँच सौ']) expect(humanNumbers(t)).toBe(t);
  });

  it('a saved line is said in different words, none of which is a reply', () => {
    const said = new Set([0, 1, 2].map(() => vary('ठीक है, सेव हो गया।')));
    expect(said.size).toBe(3);
    expect(vary('राजू आधा दिन। सही है?')).toBe('राजू आधा दिन। सही है?');
  });
});
