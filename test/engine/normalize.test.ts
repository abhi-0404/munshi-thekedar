import { describe, expect, it } from 'vitest';
import { isFiller, jaroWinkler, normalizeText, phoneticKey, tokenize, transliterate } from '../../src/engine/normalize.ts';

describe('transliterate', () => {
  it.each([
    ['रमेश', 'ramesh'],
    ['सुरेश', 'suresh'],
    ['राजू', 'raaju'],
    ['पप्पू', 'pappu'],
    ['मनोज', 'manoj'],
    ['सुनीता', 'sunita'],
    ['कमला', 'kamla'],
    ['छुट्टी', 'chhutti'],
    ['नहीं', 'nahin'],
    ['आधा', 'aadha'],
    ['पूरा', 'pura'],
    ['आया', 'aaya'],
    ['आए', 'aaye'],
    ['आज', 'aaj'],
    ['हज़ार', 'hazaar'],
    ['सत्रह', 'satrah'],
    ['पाँच', 'paanch'],
    ['हाँ', 'haan'],
    ['डेढ़', 'derh'],
    ['सौ', 'sau'],
    ['एडवांस', 'edvaans'],
    ['हिसाब', 'hisaab'],
  ])('%s -> %s', (input, expected) => {
    expect(transliterate(input)).toBe(expected);
  });

  it('deletes the word-final schwa but keeps single-syllable words', () => {
    expect(transliterate('कमल')).toBe('kamal');
    expect(transliterate('न')).toBe('na');
    expect(transliterate('सब')).toBe('sab');
  });

  it('deletes a medial schwa between vowels (kamla, not kamala)', () => {
    expect(transliterate('कमला')).toBe('kamla');
    expect(transliterate('इमरान')).toBe('imraan');
  });

  it('handles nukta, both pre-composed and decomposed', () => {
    expect(transliterate('ज़रूर')).toBe('zaroor'.replace('oo', 'u'));
    expect(transliterate('ज़रूर')).toBe(transliterate('ज़रूर'));
    expect(transliterate('फ़ोन')).toBe('fon');
  });

  it('converts Devanagari digits and the danda', () => {
    expect(transliterate('१५००')).toBe('1500');
    expect(transliterate('हाँ।')).toBe('haan.');
  });

  it('leaves Latin text alone and handles mixed script', () => {
    expect(transliterate('Suresh ko poora din')).toBe('Suresh ko poora din');
    expect(transliterate('Suresh को 500')).toBe('Suresh ko 500');
  });
});

describe('phoneticKey', () => {
  it.each([
    ['Ramesh', 'रमेश'],
    ['Raju', 'राजू'],
    ['Raju', 'Raaju'],
    ['poora', 'pura'],
    ['poora', 'पूरा'],
    ['hazaar', 'hazar'],
    ['hazaar', 'हज़ार'],
    ['chhutti', 'chutti'],
    ['chhutti', 'छुट्टी'],
    ['aaya', 'आया'],
    ['Pappu', 'Papu'],
    ['Pappu', 'पप्पू'],
    ['Ahirwar', 'अहिरवार'],
    ['Suresh', 'Sures'],
    ['phone', 'fone'],
    ['Sunita', 'Suneeta'],
    ['Deepak', 'Dipak'],
    ['satrah', 'satra'],
    ['aaye', 'आए'],
  ])('%s ~ %s', (a, b) => {
    expect(phoneticKey(a)).toBe(phoneticKey(b));
  });

  it.each([
    ['hazaar', 'hazri'],
    ['saat', 'saath'],
    ['Ramesh', 'Suresh'],
    ['Raju', 'Pappu'],
    ['teen', 'tees'],
  ])('%s is not %s', (a, b) => {
    expect(phoneticKey(a)).not.toBe(phoneticKey(b));
  });

  it('returns an empty string for non-letters', () => {
    expect(phoneticKey('1500')).toBe('');
    expect(phoneticKey('')).toBe('');
  });
});

describe('jaroWinkler', () => {
  it('is 1 for equal strings and 0 for disjoint ones', () => {
    expect(jaroWinkler('ramesh', 'ramesh')).toBe(1);
    expect(jaroWinkler('abc', 'xyz')).toBe(0);
    expect(jaroWinkler('', 'a')).toBe(0);
  });
  it('matches the textbook value for martha / marhta', () => {
    expect(jaroWinkler('martha', 'marhta')).toBeCloseTo(0.9611, 3);
  });
  it('scores near misses high', () => {
    expect(jaroWinkler('dipak', 'dipk')).toBeGreaterThan(0.9);
    expect(jaroWinkler('rames', 'suresh')).toBeLessThan(0.8);
  });
});

describe('tokenize', () => {
  it('splits words and marks boundaries', () => {
    expect(tokenize('Suresh aadha din... nahi nahi, Suresh poora din.')).toEqual([
      'suresh', 'aadha', 'din', ',', 'nahi', 'nahi', ',', 'suresh', 'poora', 'din',
    ]);
  });

  it('keeps a hard boundary for a full stop in the middle', () => {
    expect(tokenize('Raju aaya. Suresh chhutti')).toEqual(['raju', 'aaya', '.', 'suresh', 'chhutti']);
  });

  it('turns the rupee sign, rs and rupaye into one currency token', () => {
    expect(tokenize('₹1,500')).toEqual(['rs', '1500']);
    expect(tokenize('Rs. 500')).toEqual(['rs', '500']);
    expect(tokenize('500 rupaye')).toEqual(['500', 'rs']);
    expect(tokenize('१५०० रुपये')).toEqual(['1500', 'rs']);
  });

  it('joins thousands separators, including the Indian style', () => {
    expect(tokenize('1,500')).toEqual(['1500']);
    expect(tokenize('1,50,000')).toEqual(['150000']);
    expect(tokenize('1,500 aur 2,000')).toEqual(['1500', 'aur', '2000']);
  });

  it('keeps decimals', () => {
    expect(tokenize('1.5 hazaar')).toEqual(['1.5', 'hazaar']);
  });

  it('lower-cases and strips stray punctuation', () => {
    expect(tokenize('RAJU!!! Chhutti??')).toEqual(['raju', ',', 'chhutti']);
    expect(tokenize('Suresh - half day; Raju')).toEqual(['suresh', 'half', 'day', ',', 'raju']);
  });

  it('returns nothing for an empty or punctuation-only input', () => {
    expect(tokenize('')).toEqual([]);
    expect(tokenize('...')).toEqual([]);
  });
});

describe('normalizeText', () => {
  it('drops fillers and punctuation', () => {
    expect(normalizeText('umm acha haan to Suresh aaya!')).toBe('suresh aaya');
  });
  it('transliterates Devanagari', () => {
    expect(normalizeText('आज सब आए बस राजू छुट्टी पे है')).toBe('aaj sab aaye bas raaju chhutti pe hai');
  });
  it('drops currency marks', () => {
    expect(normalizeText('Ramesh ko ₹1,500 advance')).toBe('ramesh ko 1500 advance');
  });
  it('recognises fillers in both scripts', () => {
    expect(isFiller('umm')).toBe(true);
    expect(isFiller('अच्छा')).toBe(true);
    expect(isFiller('suresh')).toBe(false);
  });
});
