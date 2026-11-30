// Pure formatting and date helpers for the web app. No DOM, no React, no engine imports.

export type Period = 'week' | 'today' | 'all';

const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

/** Rupee amount with Indian digit grouping (lakh, crore): 1234567 -> "₹12,34,567". Negative: "-₹1,200". */
export function formatRupee(n: number): string {
  if (!Number.isFinite(n)) return '₹0';
  const abs = Math.round(Math.abs(n) * 100) / 100;
  const neg = n < 0 && abs > 0;
  const [intPart, frac] = abs.toFixed(abs % 1 === 0 ? 0 : 2).split('.');
  let grouped = intPart;
  if (intPart.length > 3) {
    const head = intPart.slice(0, -3);
    const tail = intPart.slice(-3);
    grouped = head.replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' + tail;
  }
  return `${neg ? '-' : ''}₹${grouped}${frac ? '.' + frac : ''}`;
}

/** Days as shown to people: 5.5 -> "5.5", 6 -> "6". */
export function formatDays(n: number): string {
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 10) / 10);
}

/** Parses YYYY-MM-DD as a LOCAL date (never UTC, so no off-by-one near midnight). */
export function parseISODate(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
}

/** Local date as YYYY-MM-DD. */
export function toISODate(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** The device's local date today. */
export function todayISO(now: Date = new Date()): string {
  return toISODate(now);
}

export function addDays(iso: string, n: number): string {
  const d = parseISODate(iso);
  d.setDate(d.getDate() + n);
  return toISODate(d);
}

/** Monday of the week containing `iso`. */
export function startOfWeek(iso: string): string {
  const d = parseISODate(iso);
  const sinceMonday = (d.getDay() + 6) % 7;
  return addDays(iso, -sinceMonday);
}

/**
 * "This week" is a rolling 7 days ending today (today and the 6 days before it). It must not depend on
 * the weekday: a Monday-based week would show one day on a Monday and miss the sample week mid-week.
 */
export function weekRange(today: string): { from: string; to: string } {
  return { from: addDays(today, -6), to: today };
}

/**
 * WhatsApp number for wa.me: digits only, leading zeros dropped, and 91 added to a plain 10 digit
 * Indian number. Returns '' for empty input and null when the result is not a plausible number.
 */
export function normalizePhone(raw: string): string | null {
  const digits = raw.replace(/\D/g, '').replace(/^0+/, '');
  if (!digits) return '';
  const full = digits.length === 10 ? `91${digits}` : digits;
  return full.length >= 12 && full.length <= 15 ? full : null;
}

export const ALL_TIME_FROM = '2000-01-01';

export function periodRange(period: Period, today: string): { from: string; to: string } {
  if (period === 'today') return { from: today, to: today };
  if (period === 'all') return { from: ALL_TIME_FROM, to: today };
  return weekRange(today);
}

/** "Mon 24 Nov". */
export function formatDateShort(iso: string): string {
  const d = parseISODate(iso);
  return `${DOW[d.getDay()]} ${d.getDate()} ${MON[d.getMonth()]}`;
}

/** How far back a spoken day reaches: -1 "kal" (yesterday), -2 "parso" (the day before). */
export type PastDayOffset = -1 | -2;

/** "Kal" or "Parso". */
export function dayWord(offset: PastDayOffset): string {
  return offset === -1 ? 'Kal' : 'Parso';
}

/** "yesterday" or "the day before yesterday", for the small English line. */
export function dayWordEn(offset: PastDayOffset): string {
  return offset === -1 ? 'yesterday' : 'the day before yesterday';
}

/** "Kal, Sat 28 Nov" / "Parso, Fri 27 Nov": the badge for a review about a day that is not today. */
export function formatPastDay(offset: PastDayOffset, date: string): string {
  return `${dayWord(offset)}, ${formatDateShort(date)}`;
}

/** "Mon 24 Nov - Fri 28 Nov", or a single date when from === to. */
export function formatRange(from: string, to: string): string {
  return from === to ? formatDateShort(from) : `${formatDateShort(from)} - ${formatDateShort(to)}`;
}

/**
 * Wispr Flow (and paste) insert a whole phrase in one change, while a person types a character at a
 * time. A single edit that adds this many characters at once is treated as dictation.
 */
export const BURST_MIN_CHARS = 12;

export function looksLikeBurst(prevValue: string, nextValue: string): boolean {
  return nextValue.length - prevValue.length >= BURST_MIN_CHARS;
}

export interface StatusCounts {
  full: number;
  half: number;
  extra: number;
  absent: number;
  unmarked: number;
}

/** Hindi (Devanagari) sentence for speechSynthesis: today's attendance counts. */
export function summaryTodayHi(c: StatusCounts): string {
  const parts: string[] = [];
  if (c.full) parts.push(`${c.full} लोग पूरे दिन`);
  if (c.half) parts.push(`${c.half} आधे दिन`);
  if (c.extra) parts.push(`${c.extra} डेढ़ या दोगुना`);
  if (c.absent) parts.push(`${c.absent} छुट्टी पर`);
  if (parts.length === 0) return 'आज अभी तक किसी की हाज़िरी नहीं लगी।';
  const tail = c.unmarked ? ` ${c.unmarked} की हाज़िरी बाकी है।` : '';
  return `आज ${parts.join(', ')}।${tail}`;
}
