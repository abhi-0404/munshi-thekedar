// Second independent review: lines a judge may say, as Chrome hi-IN or Wispr Flow writes them.
// SAFE means nothing can be saved: a day issue, no actions, or a confidence below the 0.6 "say it again" limit.
import { describe, expect, it } from 'vitest';
import { parse } from '../../src/engine/parse.ts';
import { DEMO_ROSTER as R } from '../../src/shared/demo.ts';

const NAME: Record<string, string> = {
  w01: 'Yadav', w02: 'Kumar', w03: 'Suresh', w04: 'Raju', w05: 'Pappu', w06: 'Manoj', w07: 'Sunita', w08: 'Kamla', w09: 'Mohan',
  w10: 'Deepak', w11: 'Vikram', w12: 'Ajay', w13: 'Bablu', w14: 'Gopal', w15: 'Santosh', w16: 'Imran', w17: 'Lakhan', w18: 'Shyam',
};

function show(text: string): string {
  const r = parse(text, R);
  if (r.dayIssue || r.confidence < 0.6 || (!r.actions.length && !r.ambiguities.length)) return 'SAFE';
  const named = r.actions
    .filter((a) => !(a.kind === 'attendance' && a.implicit))
    .map((a) => `${NAME[a.workerId]}:${a.kind === 'attendance' ? a.days : (a.kind === 'advance' ? 'adv' : 'pay') + a.amount}`)
    .sort();
  const rest = r.actions.filter((a) => a.kind === 'attendance' && a.implicit);
  const restTxt = rest.length ? [`rest${rest.length}x${rest[0]!.kind === 'attendance' ? rest[0]!.days : ''}`] : [];
  return [...named, ...restTxt, ...r.ambiguities.map((a) => `?${a.heard}`)].join(' ');
}

const cases = (title: string, rows: Array<[string, string]>) =>
  describe(title, () => {
    it.each(rows)('%s -> %s', (text, want) => expect(show(text)).toBe(want));
  });
const safe = (title: string, lines: string[]) => cases(title, lines.map((l): [string, string] => [l, 'SAFE']));
const safeOr = (title: string, rows: Array<[string, string]>) =>
  describe(title, () => {
    it.each(rows)('%s -> SAFE or %s', (text, want) => expect(['SAFE', want]).toContain(show(text)));
  });

cases('1 "of" is not "off"', [
  ['Everyone came today except Raju. Suresh worked half a day. Give Ramesh Kumar an advance of 1500.', 'Kumar:adv1500 Raju:0 Suresh:0.5 rest16x1'],
  ['Raju took an advance of 500', 'Raju:adv500'],
  ['Payment of 500 to Raju', 'Raju:pay500'],
  ['Suresh worked half of the day', 'Suresh:0.5'],
]);
cases('2 bhai is not Sunita Bai', [
  ['राजू भाई को 500 दिया', 'Raju:pay500'],
  ['भाई राजू नहीं आया', 'Raju:0'],
  ['मोहन भाई आए', 'Mohan:1'],
]);
safeOr('2 bhai after an unclear name', [['रमेश भाई को 500 एडवांस', '?ramesh']]);
cases('3 everyone except X came', [
  ['Everyone except Raju came today', 'Raju:0 rest17x1'],
  ['All except Raju are present', 'Raju:0 rest17x1'],
  ['All workers were present except Raju', 'Raju:0 rest17x1'],
  ['Everyone was present today except Raju', 'Raju:0 rest17x1'],
  ['Sab Raju ko chhodkar aaye', 'Raju:0 rest17x1'],
  ['Sab log Raju ke alawa aaye', 'Raju:0 rest17x1'],
  ['Everyone but Raju came', 'Raju:0 rest17x1'],
]);
cases('4 more ways to say except', [
  ['Aaj sab aaye, Raju ko chhod ke', 'Raju:0 rest17x1'],
  ['राजू को छोड़ के सब आए', 'Raju:0 rest17x1'],
  ['राजू को छोड़ कर सब आए', 'Raju:0 rest17x1'],
  ['राजू के सिवा सब आए', 'Raju:0 rest17x1'],
  ['Everyone came apart from Raju', 'Raju:0 rest17x1'],
  ['Everyone came other than Raju', 'Raju:0 rest17x1'],
]);
safeOr('5 the fact after the except names', [
  ['Sab aaye except Raju, Suresh half day', 'Raju:0 Suresh:0.5 rest16x1'],
  ['सब आए राजू को छोड़कर पप्पू को 500 एडवांस दिया', 'Pappu:adv500 Raju:0 rest17x1'],
  ['Everyone came except Raju and Ramesh Kumar took 1500 advance', 'Kumar:adv1500 Raju:0 rest17x1'],
]);
safeOr('6 a bare nahi', [
  ['सब आए राजू नहीं', 'Raju:0 rest17x1'],
  ['सब आए राजू नहीं सुरेश आधा', 'Raju:0 Suresh:0.5 rest16x1'],
  ['Raju nahi, Suresh aaya', 'Raju:0 Suresh:1'],
  ['Raju aaya, Suresh nahi, Pappu aadha din', 'Pappu:0.5 Raju:1 Suresh:0'],
  ['Neither Raju nor Suresh came', 'Raju:0 Suresh:0'],
  ['Na Raju aaya aur na hi Suresh aaya', 'Raju:0 Suresh:0'],
  ['Not Raju, Suresh came', 'Suresh:1'],
  ['Raju came. Suresh did not.', 'Raju:1 Suresh:0'],
  ["Everyone came but Raju didn't", 'Raju:0 rest17x1'],
]);
safeOr('7 contractions', [
  ['Raju hasn’t come', 'Raju:0'],
  ['Raju isn’t present', 'Raju:0'],
  ['Raju wasn’t present', 'Raju:0'],
  ['Raju won’t come', 'Raju:0'],
  ["Raju won't come today", 'Raju:0'],
  ["Raju isn't present", 'Raju:0'],
  ["Raju isn't coming", 'Raju:0'],
  ['Raju is not coming today', 'Raju:0'],
]);
safe('8 money that was not given', [
  'राजू को 500 नहीं दिया', 'Raju ne 500 advance nahi liya', "I didn't give Raju 500 advance", 'Raju ko 500 advance chahiye', 'राजू को 500 एडवांस चाहिए',
  'Raju 500 advance maang raha hai', 'Raju wants 500 advance', 'Raju has not taken 500 advance',
]);
safeOr('9 not absent', [
  ['राजू एब्सेंट नहीं है', 'Raju:1'],
  ['Raju chhutti par nahi hai', 'Raju:1'],
  ['Raju is not absent', 'Raju:1'],
  ["Raju wasn't absent", 'Raju:1'],
  ['राजू की हाजिरी मत लगाना', 'Raju:0'],
  ['राजू की हाजिरी काट दो', 'Raju:0'],
  ['Raju ki hazri nahi lagi', 'Raju:0'],
]);
safeOr("10 a first name with somebody else's surname", [
  ['Deepak Kumar ko 1500 advance diya', 'Deepak:adv1500'],
  ['राजू कुमार आया', 'Raju:1'],
  ['Ajay Singh ko 500 diya', 'Ajay:pay500'],
  ['कमला बाई आई', 'Kamla:1'],
]);
safeOr('11 the name is corrected', [
  ['Raju absent, sorry, Suresh absent', 'Suresh:0'],
  ['राजू नहीं आया सॉरी सुरेश नहीं आया', 'Suresh:0'],
  ['राजू को 500 एडवांस नहीं नहीं सुरेश को 500 एडवांस', 'Suresh:adv500'],
]);
safeOr('12 numbers', [
  ['Raju took one and a half thousand advance', 'Raju:adv1500'],
  ['Raju 1½ hazri', 'Raju:1.5'],
  ['राजू को फिफ्टीन हंड्रेड एडवांस दिया', 'Raju:adv1500'],
  ['Give Raju 500 advance, no, 700', 'Raju:adv700'],
  ['Raju worked half a day, no, full day', 'Raju:1'],
  ['राजू को 1000 500 एडवांस', 'Raju:adv1500'],
  ['राजू को 5 00 एडवांस', 'Raju:adv500'],
]);
safeOr('13 the second person', [
  ['Give 500 advance to Raju and Suresh', 'Raju:adv500 Suresh:adv500'],
  ['Raju ko 500 diya, Suresh ko bhi', 'Raju:pay500 Suresh:pay500'],
  ['Advance of five hundred to Raju and one thousand to Suresh', 'Raju:adv500 Suresh:adv1000'],
]);
cases('14 spelling aae', [['Aaj sab aae, bas Raju chhutti pe hai', 'Raju:0 rest17x1']]);
cases('15 surname wala before the first name', [
  ['कुमार वाला रमेश नहीं आया', 'Kumar:0'],
  ['Kumar wala Ramesh aaya', 'Kumar:1'],
]);

cases('plain money verbs', [
  ['Raju ne 500 liya', 'Raju:adv500'],
  ['राजू ने 500 लिए', 'Raju:adv500'],
  ['Raju took 500', 'Raju:adv500'],
  ['Give Raju 500 rupees', 'Raju:pay500'],
  ['I gave 500 rupees to Raju', 'Raju:pay500'],
  ['I gave Raju 500', 'Raju:pay500'],
  ['राजू को 500 दे दो', 'Raju:pay500'],
  ['Raju ko 500 de do', 'Raju:pay500'],
]);
safe('who took, who gave', ['Raju gave 500', 'Raju se 500 liya', 'cement ke liye 500 liya']);
cases('everyone, in English and Hindi', [
  ['Everyone was present', 'rest18x1'],
  ['All workers are present', 'rest18x1'],
  ['All the workers came', 'rest18x1'],
  ['Everyone has come', 'rest18x1'],
  ['Raju is absent, everyone else is present', 'Raju:0 rest17x1'],
  ['Everyone is here', 'rest18x1'],
  ['All 18 workers came', 'rest18x1'],
  ['sab 18 log aaye', 'rest18x1'],
  ['आज पूरी टीम आई', 'rest18x1'],
  ['The whole team came', 'rest18x1'],
  ['ऑल प्रेजेंट', 'rest18x1'],
  ['ऑल प्रेजेंट एक्सेप्ट राजू', 'Raju:0 rest17x1'],
]);
safe('a count that is not the crew', ['sab 12 log aaye', 'All 10 workers came']);
cases('Hindi and transliterated words', [
  ['राजू उपस्थित', 'Raju:1'],
  ['राजू अनुपस्थित', 'Raju:0'],
  ['राजू गैरहाजिर', 'Raju:0'],
  ['राजू ऐब्सेंट', 'Raju:0'],
  ['राजू को फाइव हंड्रेड एडवांस दिया', 'Raju:adv500'],
  ['राजू को वन थाउजेंड एडवांस दिया', 'Raju:adv1000'],
]);
cases('worked, nobody', [
  ['Suresh worked today', 'Suresh:1'],
  ['Suresh worked the whole day', 'Suresh:1'],
  ['Suresh worked half a day', 'Suresh:0.5'],
  ['Nobody came today', 'rest18x0'],
  ['No one came today', 'rest18x0'],
]);
safe('worked, but not a day', ['Suresh worked for 2 hours']);
safeOr('did not work', [["Suresh didn't work today", 'Suresh:0']]);

cases('English words that sound like Hindi ones', [
  ['Manoj left at noon, so half a day for Manoj', 'Manoj:0.5'],
  ['I sent Raju 500 advance', 'Raju:adv500'],
  ['Raju came at 9', 'Raju:1'],
]);
safe('left early says nothing about the day', ['Manoj left at noon']);

describe('last probe before the freeze', () => {
  it.each(['aaj 17 log aaye Raju nahi aaya', 'सत्रह लोग आए राजू नहीं आया', 'aaj aaye Raju nahi aaya'])('%s never marks Raju present', (t) => {
    const raju = parse(t, R).actions.find((a) => a.workerId === 'w04');
    expect(raju === undefined || (raju.kind === 'attendance' && raju.days === 0)).toBe(true);
  });

  it.each(["Show me Ramesh Kumar's weekly account", 'How much do I owe Ramesh Kumar this week?', 'Weekly account of Ramesh Kumar'])('%s is a hisaab question', (t) => {
    expect(parse(t, R).query).toEqual({ kind: 'hisaab', workerId: 'w02', period: 'week' });
  });

  it('account with an amount is not a question', () => {
    expect(parse('Raju ke account mein 500 advance diya', R).query).toBeUndefined();
  });
});
