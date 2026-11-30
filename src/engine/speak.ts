// Spoken (Devanagari, for hi-IN speechSynthesis) and written (Roman Hinglish, for WhatsApp) output.

import type { Action, Ambiguity, Hisaab, ParseResult, Worker } from './types.ts';
import { HINDI_0_99 } from './numbers.ts';
import { phoneticKey } from './normalize.ts';

// ---------------------------------------------------------------------------
// Numbers in Hindi words
// ---------------------------------------------------------------------------

/** 1500 -> "एक हज़ार पाँच सौ", 17 -> "सत्रह", 350 -> "तीन सौ पचास". Handles 0..99999 and also lakhs. */
export function numberToHindiWords(n: number): string {
  if (!Number.isFinite(n)) return '';
  let v = Math.round(n);
  if (v < 0) return 'ऋण ' + numberToHindiWords(-v);
  if (v < 100) return HINDI_0_99[v]!;
  const parts: string[] = [];
  if (v >= 100000) {
    const lakh = Math.floor(v / 100000);
    parts.push(numberToHindiWords(lakh) + ' लाख');
    v %= 100000;
  }
  if (v >= 1000) {
    parts.push(HINDI_0_99[Math.floor(v / 1000)]! + ' हज़ार');
    v %= 1000;
  }
  if (v >= 100) {
    parts.push(HINDI_0_99[Math.floor(v / 100)]! + ' सौ');
    v %= 100;
  }
  if (v > 0) parts.push(HINDI_0_99[v]!);
  return parts.join(' ');
}

/** Days as spoken: 5.5 -> "साढ़े पाँच", 1.5 -> "डेढ़", 2.5 -> "ढाई", 0.5 -> "आधा". */
export function daysToHindiWords(d: number): string {
  if (d === 0.5) return 'आधा';
  if (d === 1.5) return 'डेढ़';
  if (d === 2.5) return 'ढाई';
  const whole = Math.floor(d);
  const frac = Math.round((d - whole) * 100) / 100;
  if (frac === 0) return numberToHindiWords(whole);
  if (frac === 0.5) return 'साढ़े ' + numberToHindiWords(whole);
  if (frac === 0.25) return whole === 0 ? 'पौन' : 'सवा ' + numberToHindiWords(whole);
  if (frac === 0.75) return 'पौने ' + numberToHindiWords(whole + 1);
  return String(d);
}

// ---------------------------------------------------------------------------
// Names
// ---------------------------------------------------------------------------

function workerById(roster: Worker[], id: string): Worker | undefined {
  return roster.find((w) => w.id === id);
}

function firstToken(s: string): string {
  return s.trim().split(/\s+/)[0] ?? s;
}

/** Hindi display name: nameHi when present, else the Latin name. */
function fullName(w: Worker): string {
  return w.nameHi ?? w.name;
}

/** First name only, unless another worker shares it (two Rameshes), then the full name. */
function shortName(w: Worker, roster: Worker[]): string {
  const key = phoneticKey(firstToken(w.name));
  const dup = roster.some((o) => o.id !== w.id && phoneticKey(firstToken(o.name)) === key);
  return dup ? fullName(w) : firstToken(fullName(w));
}

const DAY_LABEL: Record<string, string> = {
  '0': 'छुट्टी',
  '0.5': 'आधा दिन',
  '1': 'पूरा दिन',
  '1.5': 'डेढ़ हाज़िरी',
  '2': 'दो हाज़िरी',
};

function dayLabel(d: number): string {
  return DAY_LABEL[String(d)] ?? daysToHindiWords(d) + ' दिन';
}

// ---------------------------------------------------------------------------
// Read-back
// ---------------------------------------------------------------------------

function actionPhrase(a: Action, roster: Worker[]): string {
  const w = workerById(roster, a.workerId);
  const name = w ? shortName(w, roster) : '';
  if (a.kind === 'attendance') return `${name} ${dayLabel(a.days)}`.trim();
  if (a.kind === 'advance') return `${name}, ${numberToHindiWords(a.amount)} एडवांस`;
  return `${name}, ${numberToHindiWords(a.amount)} का भुगतान`;
}

/** What to say instead of a read-back when the day cannot be trusted (nothing is saved then). */
const DAY_ISSUE_TEXT: Record<'mixed' | 'future', string> = {
  mixed: 'एक बार में एक ही दिन बताइए, सिर्फ़ आज, कल या परसों।',
  future: 'सिर्फ़ काम हो चुके दिन ही दर्ज हो सकते हैं।',
};

/** How a past day is spoken at the start of the read-back. */
const DAY_OFFSET_TEXT: Record<'-1' | '-2', string> = { '-1': 'बीते कल', '-2': 'परसों' };

/** Names that share a status, in order of first appearance: "राजू, पप्पू छुट्टी". */
function groupByDays(attendance: Extract<Action, { kind: 'attendance' }>[], roster: Worker[]): string[] {
  const order: number[] = [];
  const byDays = new Map<number, string[]>();
  for (const a of attendance) {
    const w = workerById(roster, a.workerId);
    if (!w) continue;
    if (!byDays.has(a.days)) {
      byDays.set(a.days, []);
      order.push(a.days);
    }
    byDays.get(a.days)!.push(shortName(w, roster));
  }
  return order.map((d) => `${byDays.get(d)!.join(', ')} ${dayLabel(d)}`);
}

/** Hindi sentence to read back what was understood, ending in "सही है?" (or a short instruction when the day is not usable). */
export function readBack(result: ParseResult, roster: Worker[]): string {
  if (result.dayIssue) return DAY_ISSUE_TEXT[result.dayIssue];
  const when = result.dayOffset ? DAY_OFFSET_TEXT[String(result.dayOffset) as '-1' | '-2'] : '';
  const parts: string[] = [];
  const acts = result.actions;
  const attendance = acts.filter((a): a is Extract<Action, { kind: 'attendance' }> => a.kind === 'attendance');
  const implicit = attendance.filter((a) => a.implicit);
  let leadDone = false;
  if (implicit.length && implicit[0]!.days === 1) {
    const full = attendance.filter((a) => a.days === 1).length;
    const lead = when || 'आज';
    parts.push(full === roster.length ? `${lead} सब लोग पूरा दिन` : `${lead} ${numberToHindiWords(full)} लोग पूरा दिन`);
    for (const a of attendance) if (a.days !== 1) parts.push(actionPhrase(a, roster));
    leadDone = true;
  } else if (implicit.length) {
    // the rest are absent: "राजू, सुरेश पूरा दिन, बाकी सोलह छुट्टी"
    const named = attendance.filter((a) => !a.implicit);
    parts.push(...groupByDays(named, roster));
    parts.push(named.length ? `बाकी ${numberToHindiWords(implicit.length)} छुट्टी` : implicit.length === roster.length ? 'सब छुट्टी' : `${numberToHindiWords(implicit.length)} लोग छुट्टी`);
  } else {
    parts.push(...groupByDays(attendance, roster));
  }
  for (const a of acts) if (a.kind !== 'attendance') parts.push(actionPhrase(a, roster));
  if (!parts.length) return '';
  if (when && !leadDone) parts[0] = `${when} ${parts[0]}`;
  return `${parts.join(', ')}। सही है?`;
}

/** "दो रमेश हैं। रमेश यादव या रमेश कुमार?" */
export function askWhich(amb: Ambiguity, roster: Worker[]): string {
  const ws = amb.candidateIds.map((id) => workerById(roster, id)).filter((w): w is Worker => !!w);
  if (!ws.length) return '';
  const names = ws.map(fullName);
  const firsts = ws.map((w) => phoneticKey(firstToken(w.name)));
  const joined = names.length > 1 ? names.slice(0, -1).join(', ') + ' या ' + names[names.length - 1] : names[0]!;
  if (ws.length > 1 && firsts.every((f) => f === firsts[0])) {
    return `${numberToHindiWords(ws.length)} ${firstToken(fullName(ws[0]!))} हैं। ${joined}?`;
  }
  return `इनमें से कौन? ${joined}?`;
}

/** Spoken summary of a Hisaab, e.g. "साढ़े पाँच दिन, सात सौ रोज़, तीन हज़ार आठ सौ पचास। ...". */
export function speakHisaab(h: Hisaab, _worker: Worker): string {
  const out: string[] = [];
  if (h.days > 0) {
    out.push(`${daysToHindiWords(h.days)} दिन, ${numberToHindiWords(h.dailyRate)} रोज़, ${numberToHindiWords(h.gross)}।`);
  } else {
    out.push('कोई हाज़िरी नहीं लगी।');
  }
  if (h.advances > 0) out.push(`एडवांस ${numberToHindiWords(h.advances)} कटा।`);
  if (h.payments > 0) out.push(`भुगतान ${numberToHindiWords(h.payments)} कटा।`);
  if (h.net > 0) out.push(`देना है ${numberToHindiWords(h.net)}।`);
  else if (h.net === 0) out.push('हिसाब बराबर है।');
  else out.push(`${numberToHindiWords(-h.net)} ज़्यादा दिए जा चुके हैं।`);
  return out.join(' ');
}

// ---------------------------------------------------------------------------
// WhatsApp payslip (Roman Hinglish)
// ---------------------------------------------------------------------------

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function parseIso(d: string): { y: number; m: number; day: number } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d);
  if (!m) return null;
  return { y: Number(m[1]), m: Number(m[2]), day: Number(m[3]) };
}

function shortDate(d: string): string {
  const p = parseIso(d);
  if (!p) return d;
  return `${p.day} ${MONTHS[p.m - 1] ?? ''} ${p.y}`;
}

function dayWithWeekday(d: string): string {
  const p = parseIso(d);
  if (!p) return d;
  const wd = WEEKDAYS[new Date(Date.UTC(p.y, p.m - 1, p.day)).getUTCDay()]!;
  return `${wd} ${p.day} ${MONTHS[p.m - 1] ?? ''}`;
}

/** 3850 -> "3,850", 150000 -> "1,50,000" (Indian grouping). */
export function formatRupees(n: number): string {
  const neg = n < 0;
  const s = String(Math.round(Math.abs(n) * 100) / 100);
  const [intPart, frac] = s.split('.');
  let head = intPart!;
  if (head.length > 3) {
    const last3 = head.slice(-3);
    const rest = head.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
    head = rest + ',' + last3;
  }
  return (neg ? '-' : '') + 'Rs ' + head + (frac ? '.' + frac : '');
}

const DAY_LABEL_ROMAN: Record<string, string> = {
  '0': 'chhutti',
  '0.5': 'aadha din',
  '1': 'poora din',
  '1.5': 'dedh hazri',
  '2': 'do hazri',
};

function quote(t: string): string {
  const clean = t.replace(/\s+/g, ' ').trim();
  const cut = clean.length > 90 ? clean.slice(0, 87) + '...' : clean;
  return `"${cut}"`;
}

function fmtDays(d: number): string {
  return Number.isInteger(d) ? String(d) : String(Math.round(d * 100) / 100);
}

/** Plain-text WhatsApp payslip quoting each day's spoken line. */
/** In the payslip footer: a worker or another contractor who gets the message can open the app. */
const APP_LINK = 'https://abhi-0404.github.io/munshi-thekedar/';

export function payslipText(h: Hisaab, worker: Worker, contractorName: string): string {
  const lines: string[] = [];
  lines.push('*Munshi hisaab*');
  lines.push(`Thekedar: ${contractorName}`);
  lines.push(`Mazdoor: ${worker.name}`);
  lines.push(`Period: ${shortDate(h.from)} se ${shortDate(h.to)}`);
  lines.push('');
  if (h.lines.length) {
    lines.push('Din ka hisaab:');
    for (const l of h.lines) {
      const label = DAY_LABEL_ROMAN[String(l.days)] ?? `${fmtDays(l.days)} din`;
      lines.push(`${dayWithWeekday(l.date)}: ${label}${l.transcript.trim() ? ' - ' + quote(l.transcript) : ''}`);
    }
    lines.push('');
  }
  if (h.money?.length) {
    lines.push('Advance aur payment:');
    for (const m of h.money) {
      lines.push(`${dayWithWeekday(m.date)}: ${m.kind} ${formatRupees(m.amount)}${m.transcript.trim() ? ' - ' + quote(m.transcript) : ''}`);
    }
    lines.push('');
  }
  lines.push(`Kul din: ${fmtDays(h.days)}`);
  lines.push(`Rate: ${formatRupees(h.dailyRate)} per din`);
  lines.push(`Kamai: ${formatRupees(h.gross)}`);
  if (h.advances > 0) lines.push(`Advance kata: ${formatRupees(h.advances)}`);
  if (h.payments > 0) lines.push(`Payment kata: ${formatRupees(h.payments)}`);
  if (h.net > 0) lines.push(`*Dena hai: ${formatRupees(h.net)}*`);
  else if (h.net === 0) lines.push('*Hisaab barabar hai: Rs 0*');
  else lines.push(`*Zyada diya gaya: ${formatRupees(-h.net)}*`);
  lines.push('');
  lines.push('Munshi se bheja gaya');
  lines.push(APP_LINK);
  return lines.join('\n');
}
