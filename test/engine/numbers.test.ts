import { describe, expect, it } from 'vitest';
import {
  HINDI_0_99,
  HINDI_0_100_ROMAN,
  findNumbers,
  isMultiplierToken,
  isNumberToken,
  parseNumberAt,
  parseNumberWords,
} from '../../src/engine/numbers.ts';
import { tokenize } from '../../src/engine/normalize.ts';

describe('numbers 0-100 table', () => {
  it('has a Devanagari and a Roman word for every number', () => {
    expect(HINDI_0_99).toHaveLength(100);
    expect(HINDI_0_100_ROMAN).toHaveLength(101);
  });

  it.each(Array.from({ length: 100 }, (_, n) => n))('%i in Devanagari and Roman', (n) => {
    expect(parseNumberWords(HINDI_0_99[n]!)).toBe(n);
    expect(parseNumberWords(HINDI_0_100_ROMAN[n]!)).toBe(n);
  });

  it('knows sau = 100', () => {
    expect(parseNumberWords('sau')).toBe(100);
    expect(parseNumberWords('सौ')).toBe(100);
  });

  it.each([
    ['ek', 1], ['do', 2], ['teen', 3], ['char', 4], ['chaar', 4], ['paanch', 5], ['panch', 5], ['chhe', 6], ['chhah', 6], ['saat', 7],
    ['aath', 8], ['nau', 9], ['das', 10], ['gyarah', 11], ['barah', 12], ['terah', 13], ['chaudah', 14], ['pandrah', 15], ['solah', 16],
    ['satrah', 17], ['atharah', 18], ['bees', 20], ['pachchis', 25], ['pachas', 50], ['saath', 60], ['sattar', 70], ['assi', 80], ['nabbe', 90],
  ])('%s = %i', (w, n) => {
    expect(parseNumberWords(w)).toBe(n);
  });

  it('keeps saat (7) and saath (60) apart', () => {
    expect(parseNumberWords('saat')).toBe(7);
    expect(parseNumberWords('saath')).toBe(60);
  });
});

describe('fractions', () => {
  it.each([
    ['dedh', 1.5],
    ['dedh sau', 150],
    ['dedh hazaar', 1500],
    ['dedh lakh', 150000],
    ['dhai', 2.5],
    ['dhai sau', 250],
    ['dhai hazaar', 2500],
    ['saadhe teen sau', 350],
    ['saadhe paanch sau', 550],
    ['saadhe teen hazaar', 3500],
    ['saadhe paanch', 5.5],
    ['sava sau', 125],
    ['sava hazaar', 1250],
    ['sava do sau', 225],
    ['paune do sau', 175],
    ['paune do hazaar', 1750],
    ['paun sau', 75],
    ['aadha', 0.5],
    ['aadha hazaar', 500],
    ['aadha lakh', 50000],
    ['डेढ़ हज़ार', 1500],
    ['ढाई सौ', 250],
    ['साढ़े तीन सौ', 350],
    ['सवा सौ', 125],
    ['पौने दो सौ', 175],
  ])('%s = %f', (text, expected) => {
    expect(parseNumberWords(text)).toBe(expected);
  });

  it('parses "saadhe paanch din" as 5.5 and stops before din', () => {
    const t = tokenize('saadhe paanch din');
    expect(parseNumberAt(t, 0)).toEqual({ value: 5.5, start: 0, end: 2 });
  });

  it('refuses a bare "saadhe"', () => {
    expect(parseNumberAt(['saadhe', 'hazaar'], 0)).toBeNull();
  });
});

describe('digits', () => {
  it.each([
    ['1500', 1500],
    ['1,500', 1500],
    ['1,50,000', 150000],
    ['₹800', 800],
    ['5 sau', 500],
    ['2 hazaar', 2000],
    ['1.5 hazaar', 1500],
    ['2.5 hazaar', 2500],
    ['15 sau', 1500],
    ['2k', 2000],
    ['0', 0],
  ])('%s = %f', (text, expected) => {
    expect(parseNumberWords(text)).toBe(expected);
  });
});

describe('English number words', () => {
  it.each([
    ['five hundred', 500],
    ['one thousand', 1000],
    ['one thousand five hundred', 1500],
    ['twenty five', 25],
    ['one hundred and fifty', 150],
    ['two lakh', 200000],
    ['ten', 10],
    ['ninety nine', 99],
    ['three thousand two hundred', 3200],
  ])('%s = %i', (text, expected) => {
    expect(parseNumberWords(text)).toBe(expected);
  });
});

describe('compound Hindi numbers', () => {
  it.each([
    ['ek hazaar paanch sau', 1500],
    ['ek hazaar paanch sau pachas', 1550],
    ['do hazaar paanch sau', 2500],
    ['do hazaar teen sau pachas', 2350],
    ['pandrah sau', 1500],
    ['teen sau pachas', 350],
    ['do sau', 200],
    ['paanch hazaar', 5000],
    ['bees hazaar', 20000],
    ['ek lakh', 100000],
    ['hazaar', 1000],
    ['paanch sau tees', 530],
  ])('%s = %i', (text, expected) => {
    expect(parseNumberWords(text)).toBe(expected);
  });
});

describe('spans', () => {
  it('returns start and end token indexes', () => {
    const t = tokenize('Ramesh ko dedh hazaar advance diya');
    expect(parseNumberAt(t, 2)).toEqual({ value: 1500, start: 2, end: 4 });
  });

  it('returns null when no number starts at the index', () => {
    expect(parseNumberAt(['ramesh', 'ko'], 0)).toBeNull();
    expect(parseNumberAt([], 0)).toBeNull();
  });

  it('does not run on into a second, unrelated number', () => {
    const t = tokenize('paanch sau teen hazaar');
    expect(parseNumberAt(t, 0)).toEqual({ value: 500, start: 0, end: 2 });
  });

  it('finds several numbers in one utterance', () => {
    const t = tokenize('Raju ko 500 aur Suresh ko dedh hazaar');
    expect(findNumbers(t).map((m) => m.value)).toEqual([500, 1500]);
  });

  it('knows which tokens are numbers or multipliers', () => {
    expect(isNumberToken('hazaar')).toBe(true);
    expect(isNumberToken('1500')).toBe(true);
    expect(isNumberToken('ramesh')).toBe(false);
    expect(isMultiplierToken('sau')).toBe(true);
    expect(isMultiplierToken('din')).toBe(false);
  });

  it('keeps hazaar (1000) and hazri (attendance) apart', () => {
    expect(isNumberToken('hazri')).toBe(false);
    expect(parseNumberAt(['dedh', 'hazri'], 0)).toEqual({ value: 1.5, start: 0, end: 1 });
  });

  it('returns null for non-numbers in parseNumberWords', () => {
    expect(parseNumberWords('Ramesh')).toBeNull();
    expect(parseNumberWords('paanch sau Ramesh')).toBeNull();
    expect(parseNumberWords('')).toBeNull();
  });
});
