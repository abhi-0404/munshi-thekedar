import { describe, expect, it } from 'vitest';
import {
  addDays,
  formatDateShort,
  formatDays,
  formatRange,
  formatRupee,
  looksLikeBurst,
  periodRange,
  startOfWeek,
  summaryTodayHi,
  todayISO,
  toISODate,
  weekRange,
} from '../../src/web/format.ts';

describe('formatRupee', () => {
  it('groups in the Indian style', () => {
    expect(formatRupee(0)).toBe('₹0');
    expect(formatRupee(550)).toBe('₹550');
    expect(formatRupee(1000)).toBe('₹1,000');
    expect(formatRupee(3850)).toBe('₹3,850');
    expect(formatRupee(100000)).toBe('₹1,00,000');
    expect(formatRupee(1234567)).toBe('₹12,34,567');
    expect(formatRupee(123456789)).toBe('₹12,34,56,789');
  });

  it('handles negatives and decimals', () => {
    expect(formatRupee(-1200)).toBe('-₹1,200');
    expect(formatRupee(1234.5)).toBe('₹1,234.50');
    expect(formatRupee(-0.001)).toBe('₹0');
  });

  it('is safe for NaN and Infinity', () => {
    expect(formatRupee(Number.NaN)).toBe('₹0');
    expect(formatRupee(Number.POSITIVE_INFINITY)).toBe('₹0');
  });
});

describe('formatDays', () => {
  it('shows halves and whole numbers cleanly', () => {
    expect(formatDays(5.5)).toBe('5.5');
    expect(formatDays(6)).toBe('6');
    expect(formatDays(0)).toBe('0');
  });
});

describe('dates', () => {
  it('uses the device local date', () => {
    expect(todayISO(new Date(2026, 10, 28, 23, 59))).toBe('2026-11-28');
    expect(todayISO(new Date(2026, 0, 1, 0, 1))).toBe('2026-01-01');
    expect(toISODate(new Date(2026, 11, 5))).toBe('2026-12-05');
  });

  it('adds days across month and year boundaries', () => {
    expect(addDays('2026-11-28', 3)).toBe('2026-12-01');
    expect(addDays('2026-01-01', -1)).toBe('2025-12-31');
    expect(addDays('2024-02-28', 1)).toBe('2024-02-29');
  });

  it('startOfWeek is Monday', () => {
    expect(startOfWeek('2026-11-28')).toBe('2026-11-23'); // Saturday
    expect(startOfWeek('2026-11-23')).toBe('2026-11-23'); // Monday
    expect(startOfWeek('2026-11-29')).toBe('2026-11-23'); // Sunday belongs to the week that began Monday
    expect(startOfWeek('2026-12-02')).toBe('2026-11-30'); // Wednesday, week starts in the previous month
    expect(startOfWeek('2027-01-01')).toBe('2026-12-28'); // across the year
  });

  it('weekRange is a rolling 7 days ending today, whatever the weekday', () => {
    expect(weekRange('2026-11-26')).toEqual({ from: '2026-11-20', to: '2026-11-26' });
    expect(weekRange('2026-11-23')).toEqual({ from: '2026-11-17', to: '2026-11-23' }); // Monday
    expect(weekRange('2026-11-29')).toEqual({ from: '2026-11-23', to: '2026-11-29' }); // Sunday
    expect(weekRange('2026-12-02')).toEqual({ from: '2026-11-26', to: '2026-12-02' }); // across a month
  });

  it('weekRange always spans exactly 7 calendar days', () => {
    for (let i = 0; i < 14; i++) {
      const today = addDays('2026-11-20', i);
      const { from, to } = weekRange(today);
      expect(to).toBe(today);
      expect(addDays(from, 6)).toBe(today);
    }
  });

  it('periodRange covers week, today and all', () => {
    expect(periodRange('week', '2026-11-28')).toEqual({ from: '2026-11-22', to: '2026-11-28' });
    expect(periodRange('today', '2026-11-28')).toEqual({ from: '2026-11-28', to: '2026-11-28' });
    expect(periodRange('all', '2026-11-28')).toEqual({ from: '2000-01-01', to: '2026-11-28' });
  });

  it('formats short dates and ranges', () => {
    expect(formatDateShort('2026-11-28')).toBe('Sat 28 Nov');
    expect(formatRange('2026-11-23', '2026-11-28')).toBe('Mon 23 Nov - Sat 28 Nov');
    expect(formatRange('2026-11-28', '2026-11-28')).toBe('Sat 28 Nov');
  });
});

describe('looksLikeBurst', () => {
  it('flags a whole phrase arriving at once but not typing', () => {
    expect(looksLikeBurst('', 'Pappu ki dedh hazri, aur Manoj aadha din')).toBe(true);
    expect(looksLikeBurst('Pappu', 'Pappu k')).toBe(false);
    expect(looksLikeBurst('abc', 'abcd')).toBe(false);
  });
});

describe('summaryTodayHi', () => {
  it('lists the non-zero counts', () => {
    const s = summaryTodayHi({ full: 17, half: 0, extra: 0, absent: 1, unmarked: 0 });
    expect(s).toBe('आज 17 लोग पूरे दिन, 1 छुट्टी पर।');
  });
  it('says so when nobody is marked', () => {
    expect(summaryTodayHi({ full: 0, half: 0, extra: 0, absent: 0, unmarked: 18 })).toContain('नहीं लगी');
  });
  it('mentions who is left', () => {
    expect(summaryTodayHi({ full: 2, half: 1, extra: 1, absent: 0, unmarked: 3 })).toContain('3 की हाज़िरी बाकी');
  });
});
