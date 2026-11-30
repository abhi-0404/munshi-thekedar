// Regression tests for an independent review: natural lines that used to save a wrong person, day or amount.
// SAFE means nothing can be saved: a day issue, no actions, or a confidence below the 0.6 "say it again" limit.
import { describe, expect, it } from 'vitest';
import { parse } from '../../src/engine/parse.ts';
import { readBack } from '../../src/engine/speak.ts';
import { DEMO_ROSTER as R } from '../../src/shared/demo.ts';

const NAME: Record<string, string> = {
  w01: 'Yadav', w02: 'Kumar', w03: 'Suresh', w04: 'Raju', w05: 'Pappu', w06: 'Manoj', w07: 'Sunita', w08: 'Kamla', w09: 'Mohan',
  w10: 'Deepak', w11: 'Vikram', w12: 'Ajay', w13: 'Bablu', w14: 'Gopal', w15: 'Santosh', w16: 'Imran', w17: 'Lakhan', w18: 'Shyam',
};

/** "kal Raju:0.5 Suresh:adv500 rest16x0", or "SAFE". */
function show(text: string): string {
  const r = parse(text, R);
  if (r.dayIssue || r.confidence < 0.6 || (!r.actions.length && !r.ambiguities.length)) {
    if (r.dayIssue) expect(r.actions.length + r.ambiguities.length, text).toBe(0);
    return 'SAFE';
  }
  const named = r.actions
    .filter((a) => !(a.kind === 'attendance' && a.implicit))
    .map((a) => `${NAME[a.workerId]}:${a.kind === 'attendance' ? a.days : (a.kind === 'advance' ? 'adv' : 'pay') + a.amount}`)
    .sort();
  const rest = r.actions.filter((a) => a.kind === 'attendance' && a.implicit);
  const day = r.dayOffset === -1 ? ['kal'] : r.dayOffset === -2 ? ['parso'] : [];
  const restTxt = rest.length ? [`rest${rest.length}x${rest[0]!.kind === 'attendance' ? rest[0]!.days : ''}`] : [];
  return [...day, ...named, ...restTxt, ...r.ambiguities.map((a) => `?${a.heard}`)].join(' ');
}

const cases = (title: string, rows: Array<[string, string]>) =>
  describe(title, () => {
    it.each(rows)('%s -> %s', (text, want) => expect(show(text)).toBe(want));
  });
const safe = (title: string, lines: string[]) => cases(title, lines.map((l): [string, string] => [l, 'SAFE']));
/** Either refused, or exactly the given correct reading. */
const safeOr = (title: string, rows: Array<[string, string]>) =>
  describe(title, () => {
    it.each(rows)('%s -> SAFE or %s', (text, want) => expect(['SAFE', want]).toContain(show(text)));
  });

cases('M1 every one of "X aur Y ne" gets the amount', [
  ['Raju aur Suresh ne 500 advance liya', 'Raju:adv500 Suresh:adv500'],
  ['Raju, Suresh aur Pappu ne 500 advance liya', 'Pappu:adv500 Raju:adv500 Suresh:adv500'],
  ['Ramesh Kumar aur Raju ne 500 advance liya', 'Kumar:adv500 Raju:adv500'],
  ['राजू और सुरेश ने 500 एडवांस लिया', 'Raju:adv500 Suresh:adv500'],
  ['kal Raju aur Suresh ne 500 advance liya', 'kal Raju:adv500 Suresh:adv500'],
  ['Raju aur Suresh ne 500 500 advance liya', 'Raju:adv500 Suresh:adv500'],
  ['Raju ne Suresh ko 500 advance diya', 'Suresh:adv500'],
  ['Raju aur Suresh ne Pappu ko 500 advance diya', 'Pappu:adv500'],
]);
safe('M1 amounts that do not match the names', ['Raju Suresh Pappu ne 300 300 advance liya']);

safe('M2 "nobody is absent"', ['koi absent nahi', 'koi bhi absent nahi tha', 'koi gayab nahi']);
cases('M2 and everyone came', [['aaj koi absent nahi sab aaye', 'rest18x1']]);

safe('M3 "not all came"', [
  'sab nahi aaye', 'aaj sab nahi aaye', 'sab log nahi aaye', 'everyone did not come', 'aaj sab nahi aaye the 5 log aaye', 'सब नहीं आए',
]);

safe('M4 two days without a pause', [
  'Raju kal aadha din aaj poora din', 'Raju kal nahi aaya aaj poora din', 'राजू कल नहीं आया आज पूरा दिन', 'kal Raju nahi aaya aaj aadha din aaya',
  'Raju kal 1 hazri aaj 2 hazri', 'Raju aaj aadha din aaya kal poora din karega', 'Raju aaj aadha din aaya kal poora din aayega',
  'kal Raju aadha din. aaj Raju poora din.', 'Raju aaj aaya, Raju kal nahi aaya tha',
]);

safeOr('M5 a trailing plan for tomorrow never moves today to yesterday', [
  ['sab aaye kal jaldi aana hai', 'rest18x1'],
  ['sab aaye kal Suresh ko bulana hai', 'rest18x1'],
  ['sab aaye kal cement lana hai', 'rest18x1'],
  ['sab aaye kal chhutti', 'rest18x1'],
  ['sab aaye kal holiday hai', 'rest18x1'],
  ['Raju aaya Suresh ko kal 500 dena hai', 'Raju:1'],
  ['Raju aaya aur Suresh ko kal bulana hai', 'Raju:1'],
  ['Raju aadha din aaya kal doctor ke paas jaana hai', 'Raju:0.5'],
  ['Raju aaya, kal subah jaldi aana hai', 'Raju:1'],
  ['Raju ko 500 diya kal aur dena hai', 'Raju:pay500'],
  ['Raju ko 500 diya baaki kal', 'Raju:pay500'],
  ['Suresh chhutti kal uski shaadi hai', 'Suresh:0'],
  ['Suresh kal tak chhutti pe hai', 'Suresh:0'],
  ['Raju ko 500 advance kal ki dawai ke liye', 'Raju:adv500'],
]);

safeOr('M6 "aaj" next to kal is never yesterday', [
  ['kal ka baaki 500 Raju ko aaj diya', 'Raju:pay500'],
  ['Raju ne kal ka 500 advance aaj liya', 'Raju:adv500'],
  ['aaj bhi kal ki tarah Raju aadha din', 'Raju:0.5'],
  ['kal ki tarah sab aaye aaj', 'rest18x1'],
]);
safe('M6 both days said', ['kal Raju aaya aur aaj bhi', 'Raju aaya kal bhi aaya tha']);

cases('M7 a day header as its own sentence', [
  ['kal ki hazri lagao. Raju aadha din. Suresh poora din.', 'kal Raju:0.5 Suresh:1'],
  ['kal ki hazri likho. Raju aadha din.', 'kal Raju:0.5'],
  ['kal ki attendance, Raju aadha din, Suresh poora din', 'kal Raju:0.5 Suresh:1'],
  ['kal ki entry karo. sab aaye.', 'kal rest18x1'],
  ['कल की हाजिरी लगाओ। राजू आधा दिन।', 'kal Raju:0.5'],
]);
safe('M7 an unclear first clause about kal', ['kal ka likhna reh gaya. Raju aadha din.']);

cases('M8 "bas" as a filler or a bus marks nobody absent', [
  ['Pappu ko 500 diya bas Raju aaya', 'Pappu:pay500 Raju:1'],
  ['Pappu ko 500 advance bas, Suresh aaya', 'Pappu:adv500 Suresh:1'],
  ['chalo bas, Raju aaya, Suresh aaya, Pappu aadha din', 'Pappu:0.5 Raju:1 Suresh:1'],
  ['theek hai bas Raju aaya aur Suresh aaya', 'Raju:1 Suresh:1'],
  ['bas ho gaya Raju aaya', 'Raju:1'],
  ['bas ab Raju aaya', 'Raju:1'],
  ['bas se Raju aaya', 'Raju:1'],
  ['bas mein Raju Suresh aaye', 'Raju:1 Suresh:1'],
  ['abhi tak sirf Raju aaya hai', 'Raju:1'],
  ['aaj Raju hi aaya tha abhi tak', 'Raju:1'],
]);

cases('M9 work that stopped is not a day nobody came', [
  ['Raju aaya aadha din, kaam band ho gaya', 'Raju:0.5'],
  ['Raju poora din aaya aur 5 baje kaam band', 'Raju:1'],
  ['kaam band hua to Raju aadha din gaya', 'Raju:0.5'],
  ['kaam band hone se pehle Raju aaya', 'Raju:1'],
]);
safe('M9 nobody named', ['aadhe din baad kaam band ho gaya', 'site band hone ke baad sab chale gaye', 'kaam band karo', 'kaam band kar diya Raju ne']);

describe('M10 an unknown name blocks "the rest are absent" and is reported', () => {
  it.each([
    ['Dinesh aur Raju aaye baaki sab chhutti', 'Dinesh'],
    ['Raju Dinesh aur Suresh aaye baaki sab chhutti', 'Dinesh'],
    ['Guddu Raju aur Suresh aaye baaki nahi aaye', 'Guddu'],
    ['Dinesh aur Raju hi aaye', 'Dinesh'],
    ['गुड्डू और राजू ही आए', ''],
  ])('%s', (text, name) => {
    const r = parse(text, R);
    expect(r.actions.filter((a) => a.kind === 'attendance' && a.implicit)).toEqual([]);
    expect(r.unknownNames.length).toBeGreaterThan(0);
    if (name) expect(r.unknownNames).toContain(name);
  });
});

safe('M11 "baaki chhutti" with nobody marked', ['baaki sab chhutti', 'baaki chhutti', 'baaki sab nahi aaye']);
safeOr('M11 money is not attendance', [['Raju ko 500 diya baaki sab chhutti', 'Raju:pay500']]);
cases('M11 a worker named before "baaki" is not one of the rest', [['Raju aaya, Pappu ko 200 advance, baaki sab chhutti', 'Pappu:adv200 Raju:1 rest16x0']]);

cases('M12 the last word on "everyone" wins after a correction', [
  ['aaj sirf Raju aaya nahi nahi sab aaye', 'Raju:1 rest17x1'],
  ['Raju aaya baaki sab chhutti nahi nahi sab aaye', 'Raju:1 rest17x1'],
  ['sab aaye nahi nahi koi nahi aaya', 'rest18x0'],
  ['sab aaye nahi nahi sirf Raju aaya', 'Raju:1 rest17x0'],
]);
safe('M12 two readings without a correction', ['sirf Raju aaya tha subah baad mein sab aaye']);

cases('M13 a corrected day keeps the status', [['kal Raju aaya nahi nahi parso aaya', 'parso Raju:1']]);

cases('S1 a period that describes the money is not the day', [
  ['Raju ko pichhle hafte ka 2000 diya', 'Raju:pay2000'],
  ['last week ka balance 2000 Raju ko diya', 'Raju:pay2000'],
  ['Raju ko pichhli baar ka 500 diya', 'Raju:pay500'],
  ['Raju ko agle hafte ka 1000 advance diya', 'Raju:adv1000'],
]);
safe('S1 money for yesterday, paid on a day that was not said', ['Raju ko kal ka 500 diya']);

describe('S2 the refusal names the days that work', () => {
  it.each(['2 din pehle Raju aaya tha', 'somvar ko Raju nahi aaya', 'Raju kal se nahi aaya'])('%s', (t) => {
    expect(readBack(parse(t, R), R)).toContain('आज, कल या परसों');
  });
});

cases('S3 the brother of a worker', [['Suresh ka bhai nahi aaya Raju aaya', 'Raju:1']]);
it('S3 is reported, not dropped', () => {
  const r = parse('Suresh ka bhai aaya', R);
  expect(r.actions).toEqual([]);
  expect(r.unknownNames).toEqual(['Suresh ka bhai']);
});

cases('demo lines are unchanged', [
  ['Aaj sab aaye, bas Raju chhutti pe hai, Suresh aadha din... nahi nahi, Suresh poora din.', 'Raju:0 Suresh:1 rest16x1'],
  ['Ramesh ko dedh hazaar advance diya.', '?ramesh'],
  ['Pappu ki dedh hazri, aur Manoj aadha din.', 'Manoj:0.5 Pappu:1.5'],
  ['Kal Raju aadha din aaya tha.', 'kal Raju:0.5'],
]);

cases('found while fixing', [
  ['Raju ke alawa koi nahi aaya', 'Raju:1 rest17x0'],
  ['Raju aur Suresh ko 500 diya', 'Raju:pay500 Suresh:pay500'],
  ['kal Raju nahi nahi Suresh aaya tha', 'kal Suresh:1'],
  ['kal shaam ko Raju ko 500 diya', 'kal Raju:pay500'],
  ['kal ki hazri likho Raju aadha din', 'kal Raju:0.5'],
  ['kal kaam band tha', 'kal rest18x0'],
  ['sab chhutti mangte hain Raju aaya', 'Raju:1'],
]);
safe('found while fixing: refused', ['kal kaam band hai', 'kal sab chhutti', 'Raju aaya nahi nahi Suresh aaya']);

describe('found by the last probe', () => {
  it.each([
    ['Raju ko sau rupaye chai ke diye', 100],
    ['राजू को सौ रुपये चाय के दिए', 100],
    ['Raju ko chai ke sau rupaye diye', 100],
    ['Raju ko ek sau chhah rupaye diye', 106],
  ])('%s is %d rupees', (t, amount) => {
    expect(parse(t, R).actions).toEqual([{ kind: 'payment', workerId: 'w04', amount }]);
  });

  it.each(['aaj teen log nahi aaye Raju Suresh aur Pappu', 'sirf teen log aaye Raju Suresh Pappu'])('%s: names left without a status ask again', (t) => {
    expect(parse(t, R).confidence).toBeLessThan(0.6);
  });
});
