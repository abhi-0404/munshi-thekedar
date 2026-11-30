import { describe, expect, it } from 'vitest';
import { askWhich, daysToHindiWords, formatRupees, numberToHindiWords, payslipText, readBack, speakHisaab } from '../../src/engine/speak.ts';
import { parse } from '../../src/engine/parse.ts';
import { computeHisaab } from '../../src/engine/hisaab.ts';
import { DEMO_CONTRACTOR, DEMO_ROSTER } from '../../src/shared/demo.ts';
import type { Entry, Hisaab } from '../../src/engine/types.ts';

const LONG_DASHES = new RegExp('[' + String.fromCharCode(0x2013, 0x2014) + ']');

const R = DEMO_ROSTER;
const kumar = R.find((w) => w.id === 'w02')!;

describe('numberToHindiWords', () => {
  it.each([
    [0, 'शून्य'], [1, 'एक'], [2, 'दो'], [5, 'पाँच'], [6, 'छह'], [10, 'दस'], [17, 'सत्रह'], [18, 'अठारह'], [21, 'इक्कीस'], [25, 'पच्चीस'],
    [50, 'पचास'], [99, 'निन्यानवे'], [100, 'एक सौ'], [150, 'एक सौ पचास'], [200, 'दो सौ'], [350, 'तीन सौ पचास'], [500, 'पाँच सौ'],
    [700, 'सात सौ'], [999, 'नौ सौ निन्यानवे'], [1000, 'एक हज़ार'], [1500, 'एक हज़ार पाँच सौ'], [2000, 'दो हज़ार'], [2350, 'दो हज़ार तीन सौ पचास'],
    [3850, 'तीन हज़ार आठ सौ पचास'], [10000, 'दस हज़ार'], [15000, 'पंद्रह हज़ार'], [20050, 'बीस हज़ार पचास'], [99999, 'निन्यानवे हज़ार नौ सौ निन्यानवे'],
    [100000, 'एक लाख'], [250000, 'दो लाख पचास हज़ार'],
  ])('%i -> %s', (n, words) => {
    expect(numberToHindiWords(n)).toBe(words);
  });

  it('gives a non-empty Devanagari-only string for 0..99999', () => {
    for (let n = 0; n <= 99999; n += n < 1200 ? 1 : 37) {
      const w = numberToHindiWords(n);
      expect(w.length).toBeGreaterThan(0);
      expect(w).not.toMatch(/[0-9A-Za-z]/);
    }
  });

  it('rounds and handles negatives', () => {
    expect(numberToHindiWords(349.6)).toBe('तीन सौ पचास');
    expect(numberToHindiWords(-5)).toBe('ऋण पाँच');
  });
});

describe('daysToHindiWords', () => {
  it.each([
    [0.5, 'आधा'], [1, 'एक'], [1.5, 'डेढ़'], [2, 'दो'], [2.5, 'ढाई'], [3.5, 'साढ़े तीन'], [5.5, 'साढ़े पाँच'], [6, 'छह'], [1.25, 'सवा एक'], [3.75, 'पौने चार'],
  ])('%f -> %s', (d, words) => {
    expect(daysToHindiWords(d)).toBe(words);
  });
});

describe('readBack', () => {
  it('reads the demo crew line exactly', () => {
    const r = parse('Aaj sab aaye, bas Raju chhutti pe hai, Suresh aadha din... nahi nahi, Suresh poora din.', R);
    expect(readBack(r, R)).toBe('आज सत्रह लोग पूरा दिन, राजू छुट्टी। सही है?');
  });

  it('reads the Devanagari version the same way', () => {
    const r = parse('आज सब आए बस राजू छुट्टी पे है सुरेश आधा दिन नहीं नहीं सुरेश पूरा दिन', R);
    expect(readBack(r, R)).toBe('आज सत्रह लोग पूरा दिन, राजू छुट्टी। सही है?');
  });

  it('reads an advance with the full name', () => {
    const r = parse('Ramesh Kumar ko dedh hazaar advance diya', R);
    expect(readBack(r, R)).toBe('रमेश कुमार, एक हज़ार पाँच सौ एडवांस। सही है?');
  });

  it('uses the first name when it is unique', () => {
    expect(readBack(parse('Suresh ko 500 advance', R), R)).toBe('सुरेश, पाँच सौ एडवांस। सही है?');
  });

  it('reads attendance by name and groups names that share a status', () => {
    expect(readBack(parse('Pappu ki dedh hazri, aur Manoj aadha din', R), R)).toBe('पप्पू डेढ़ हाज़िरी, मनोज आधा दिन। सही है?');
    expect(readBack(parse('Raju aur Pappu chhutti pe hain', R), R)).toBe('राजू, पप्पू छुट्टी। सही है?');
  });

  it('reads payments', () => {
    expect(readBack(parse('Raju ko 500 diye', R), R)).toBe('राजू, पाँच सौ का भुगतान। सही है?');
  });

  it('says "everyone" when the whole crew came', () => {
    expect(readBack(parse('Sab aaye', R), R)).toBe('आज सब लोग पूरा दिन। सही है?');
  });

  it('reads the exceptions after the group', () => {
    const r = parse('Sab aaye, Raju chhutti, Pappu aadha din', R);
    expect(readBack(r, R)).toBe('आज सोलह लोग पूरा दिन, राजू छुट्टी, पप्पू आधा दिन। सही है?');
  });

  it('combines attendance and money', () => {
    const r = parse('Pappu poora din aur 300 advance', R);
    expect(readBack(r, R)).toBe('पप्पू पूरा दिन, पप्पू, तीन सौ एडवांस। सही है?');
  });

  it('ends every read-back with "सही है?" and is empty when nothing was understood', () => {
    for (const t of ['Suresh aaya', 'Raju ko 500 advance', 'Sab aaye bas Raju chhutti']) {
      expect(readBack(parse(t, R), R).endsWith('सही है?')).toBe(true);
    }
    expect(readBack(parse('kal baarish hogi', R), R)).toBe('');
  });

  it('falls back to the Latin name when there is no Devanagari one', () => {
    const roster = [{ id: 'x', name: 'Ramu', dailyRate: 400 }];
    expect(readBack(parse('Ramu aaya', roster), roster)).toBe('Ramu पूरा दिन। सही है?');
  });
});

describe('askWhich', () => {
  it('asks the demo question', () => {
    const r = parse('Ramesh ko dedh hazaar advance diya', R);
    expect(askWhich(r.ambiguities[0]!, R)).toBe('दो रमेश हैं। रमेश यादव या रमेश कुमार?');
  });

  it('counts three candidates', () => {
    const roster = [
      { id: 'a', name: 'Suresh A', nameHi: 'सुरेश अ', dailyRate: 1 },
      { id: 'b', name: 'Suresh B', nameHi: 'सुरेश ब', dailyRate: 1 },
      { id: 'c', name: 'Suresh C', nameHi: 'सुरेश स', dailyRate: 1 },
    ];
    const r = parse('Suresh aaya', roster);
    expect(askWhich(r.ambiguities[0]!, roster)).toBe('तीन सुरेश हैं। सुरेश अ, सुरेश ब या सुरेश स?');
  });

  it('returns an empty string for unknown candidates', () => {
    expect(askWhich({ heard: 'x', candidateIds: ['nope'], pending: { kind: 'attendance', workerId: '', days: 1 } }, R)).toBe('');
  });
});

describe('speakHisaab', () => {
  const base: Hisaab = {
    workerId: 'w02', from: '2026-11-22', to: '2026-11-28', days: 5.5, dailyRate: 700, gross: 3850, advances: 1500, payments: 0, net: 2350, lines: [],
  };

  it('speaks the demo line exactly', () => {
    expect(speakHisaab(base, kumar)).toBe('साढ़े पाँच दिन, सात सौ रोज़, तीन हज़ार आठ सौ पचास। एडवांस एक हज़ार पाँच सौ कटा। देना है दो हज़ार तीन सौ पचास।');
  });

  it('mentions payments, and handles a settled or overpaid account', () => {
    expect(speakHisaab({ ...base, payments: 350, net: 2000 }, kumar)).toContain('भुगतान तीन सौ पचास कटा।');
    expect(speakHisaab({ ...base, advances: 3850, net: 0 }, kumar)).toContain('हिसाब बराबर है।');
    expect(speakHisaab({ ...base, advances: 4000, net: -150 }, kumar)).toContain('एक सौ पचास ज़्यादा दिए जा चुके हैं।');
  });

  it('handles a week with no attendance', () => {
    expect(speakHisaab({ ...base, days: 0, gross: 0, advances: 0, net: 0 }, kumar)).toBe('कोई हाज़िरी नहीं लगी। हिसाब बराबर है।');
  });

  it('skips the advance sentence when there is none', () => {
    expect(speakHisaab({ ...base, advances: 0, net: 3850 }, kumar)).toBe('साढ़े पाँच दिन, सात सौ रोज़, तीन हज़ार आठ सौ पचास। देना है तीन हज़ार आठ सौ पचास।');
  });
});

describe('payslipText', () => {
  const entries: Entry[] = [
    { id: '1', date: '2026-11-22', action: { kind: 'attendance', workerId: 'w02', days: 1 }, transcript: 'Aaj sab aaye', source: 'web-speech', createdAt: '2026-11-22T18:00:00Z' },
    { id: '2', date: '2026-11-23', action: { kind: 'attendance', workerId: 'w02', days: 0.5 }, transcript: 'Ramesh Kumar aadha din', source: 'typed', createdAt: '2026-11-23T18:00:00Z' },
    { id: '3', date: '2026-11-24', action: { kind: 'attendance', workerId: 'w02', days: 0 }, transcript: 'Kumar wala chhutti', source: 'typed', createdAt: '2026-11-24T18:00:00Z' },
    { id: '4', date: '2026-11-25', action: { kind: 'advance', workerId: 'w02', amount: 1500 }, transcript: 'Ramesh Kumar ko dedh hazaar advance', source: 'typed', createdAt: '2026-11-25T18:00:00Z' },
  ];
  const h = computeHisaab(kumar, entries, '2026-11-22', '2026-11-28');
  const text = payslipText(h, kumar, DEMO_CONTRACTOR);

  it('has a header with contractor, worker and period', () => {
    expect(text).toContain('Thekedar: Santosh Patel');
    expect(text).toContain('Mazdoor: Ramesh Kumar');
    expect(text).toContain('Period: 22 Nov 2026 se 28 Nov 2026');
  });

  it('quotes the spoken line for each day', () => {
    expect(text).toContain('Sun 22 Nov: poora din - "Aaj sab aaye"');
    expect(text).toContain('Mon 23 Nov: aadha din - "Ramesh Kumar aadha din"');
    expect(text).toContain('Tue 24 Nov: chhutti - "Kumar wala chhutti"');
  });

  it('lists each advance and payment with its date and spoken line, oldest first', () => {
    expect(text).toContain('Advance aur payment:\nWed 25 Nov: advance Rs 1,500 - "Ramesh Kumar ko dedh hazaar advance"');
    const more: Entry[] = [...entries, { ...entries[3]!, id: '5', date: '2026-11-23', action: { kind: 'payment', workerId: 'w02', amount: 300 }, transcript: '300 diye' }];
    const t = payslipText(computeHisaab(kumar, more, '2026-11-22', '2026-11-28'), kumar, DEMO_CONTRACTOR);
    expect(t.indexOf('Mon 23 Nov: payment Rs 300 - "300 diye"')).toBeGreaterThan(0);
    expect(t.indexOf('payment Rs 300')).toBeLessThan(t.indexOf('advance Rs 1,500'));
  });

  it('shows totals with Indian grouping and the net amount', () => {
    expect(text).toContain('Kul din: 1.5');
    expect(text).toContain('Rate: Rs 700 per din');
    expect(text).toContain('Kamai: Rs 1,050');
    expect(text).toContain('Advance kata: Rs 1,500');
    expect(text).toContain('Zyada diya gaya: Rs 450');
  });

  it('ends with the footer', () => {
    expect(text.trim().endsWith('Munshi se bheja gaya\nhttps://abhi-0404.github.io/munshi-thekedar/')).toBe(true);
  });

  it('shows what is owed when the net is positive', () => {
    const full: Hisaab = { workerId: 'w02', from: '2026-11-22', to: '2026-11-28', days: 5.5, dailyRate: 700, gross: 3850, advances: 1500, payments: 0, net: 2350, lines: [] };
    const t = payslipText(full, kumar, 'Santosh Patel');
    expect(t).toContain('*Dena hai: Rs 2,350*');
    expect(t).not.toContain('Din ka hisaab');
  });

  it('is plain Latin text with no long dashes and truncates very long transcripts', () => {
    const long = 'a '.repeat(100).trim();
    const t = payslipText({ ...h, lines: [{ date: '2026-11-22', days: 1, transcript: long }] }, kumar, 'Santosh Patel');
    expect(t).toContain('...');
    expect(t).not.toMatch(LONG_DASHES);
    expect(text).not.toMatch(LONG_DASHES);
  });

  it('formats rupees in the Indian way', () => {
    expect(formatRupees(0)).toBe('Rs 0');
    expect(formatRupees(999)).toBe('Rs 999');
    expect(formatRupees(3850)).toBe('Rs 3,850');
    expect(formatRupees(150000)).toBe('Rs 1,50,000');
    expect(formatRupees(1234567)).toBe('Rs 12,34,567');
    expect(formatRupees(-450)).toBe('-Rs 450');
  });
});
