// What Munshi remembers, in two directions, both with a fixed size.
//   Horizontal: the conversation. The last few confirmed lines, so "उसको 500 और" and "सुरेश को भी" make sense.
//   Vertical: one worker over time. Any number of years becomes one small profile, worked out from the ledger.
// The ledger stays the only truth: nothing here is saved, and everything it suggests is read back before "haan".
import type { Action, Engine, Entry, Hisaab, ParseResult, Worker } from '../engine/types.ts';
import { numberToHindiWords } from '../engine/index.ts';
import { addDays } from '../shared/seed.ts';
import { plain } from './speech/hear.ts';

// ---------------------------------------------------------------- horizontal

/** One thing that was just confirmed or asked about. */
export interface Turn {
  workerIds: string[];
  /** What was said about them, so "भी" can repeat it. Absent for a question. */
  action?: Action;
  /** Set when it was about kal or parso. */
  dayOffset?: -1 | -2;
}

export const MAX_TURNS = 6;

/** Adds a turn and forgets the oldest: the conversation never grows. A turn about nobody in particular ends it. */
export function remember(turns: Turn[], turn: Turn): Turn[] {
  return turn.workerIds.length ? [...turns, turn].slice(-MAX_TURNS) : [];
}

/** The turn a confirmed sentence leaves behind. People filled in by "sab aaye" are not who it was about. */
export function turnOf(result: ParseResult): Turn {
  const named = result.actions.filter((a) => a.kind !== 'attendance' || !a.implicit);
  const last = named[named.length - 1];
  return { workerIds: [...new Set(named.map((a) => a.workerId))], ...(last ? { action: last } : {}), ...(result.dayOffset ? { dayOffset: result.dayOffset } : {}) };
}

const END = String.raw`(?=[\s,.!?।]|$)`;
const PRONOUN: [RegExp, string][] = [
  [new RegExp(String.raw`(^|\s)(उसको|उसे|इसको|इसे|usko|use|isko|ise)` + END, 'gi'), ' ko'],
  [new RegExp(String.raw`(^|\s)(उसका|उसकी|उसके|इसका|इसकी|uska|uski|uske|iska|iski)` + END, 'gi'), ' ka'],
  [new RegExp(String.raw`(^|\s)(उसने|इसने|usne|isne)` + END, 'gi'), ' ne'],
  [new RegExp(String.raw`(^|\s)(वो|वह|wo|woh|vo|voh)` + END, 'gi'), ''],
];

export function hasPronoun(text: string): boolean {
  return PRONOUN.some(([re]) => new RegExp(re.source, 'i').test(text));
}

/**
 * "उसको 500 और दो" becomes "राजू को 500 दे दो" when exactly one person was being talked about and the line itself names
 * nobody. Null otherwise: a name in the same line ("Suresh aadha din aur usko 300") always wins over the memory.
 */
export function resolvePronoun(engine: Pick<Engine, 'parse'>, text: string, turns: Turn[], roster: Worker[]): string | null {
  if (!hasPronoun(text)) return null;
  const last = turns[turns.length - 1];
  if (!last || last.workerIds.length !== 1) return null;
  const w = roster.find((x) => x.id === last.workerIds[0]);
  if (!w) return null;
  let rest = text;
  for (const [re] of PRONOUN) rest = rest.replace(re, ' ');
  const alone = engine.parse(rest, roster);
  if (alone.unknownNames.length || alone.ambiguities.length || alone.actions.length || namesIn(engine, rest, roster)) return null;
  let out = text;
  for (const [re, post] of PRONOUN) out = out.replace(re, ` ${w.name}${post}`);
  return out
    .replace(/\s(और|aur|फिर|phir)\s(?=\d|\S+\s*(सौ|हज़ार|हजार|sau|hazaar)|दे|de)/gi, ' ')
    // "500 और दो": here "दो" is "give", not the number two
    .replace(/(?<!दे|de)\s(?:(?:और|aur)\s)?(?:दो|do)[.।!]?$/i, ' दे दो')
    .replace(/\s+/g, ' ')
    .trim();
}

/** True when any word of the text is somebody on the crew, whatever is said about them. */
function namesIn(engine: Pick<Engine, 'parse'>, text: string, roster: Worker[]): boolean {
  return plain(text)
    .split(' ')
    .filter((w) => w.length > 2)
    .some((w) => calls(w, roster).length > 0 || engine.parse(`${w} को 500 एडवांस`, roster).ambiguities.length > 0);
}

/** The workers a spoken name is exactly: full name, first name, Hindi name or a taught spelling. */
function calls(name: string, roster: Worker[]): Worker[] {
  const n = plain(name);
  return roster.filter((w) => [w.name, w.nameHi ?? '', ...(w.aliases ?? [])].some((x) => x && (plain(x) === n || plain(x).split(' ')[0] === n)));
}

/** "सुरेश को भी" repeats the last thing for Suresh. Null unless the line is only a crew name and "भी". */
export function resolveAlso(text: string, turns: Turn[], roster: Worker[]): string | null {
  const t = plain(text);
  const m = t.match(/^(?:और |aur )?(.+?)(?: को| का| की| ko| ka| ki)? (?:भी|bhi)$/);
  const last = turns[turns.length - 1];
  const action = last?.action;
  // a past day is never repeated into today
  if (!m || !action || last.dayOffset) return null;
  const who = calls(m[1]!, roster);
  if (!who.length) return null;
  // two Rameshes go through the normal question
  const name = who.length === 1 ? who[0]!.name : m[1]!;
  if (action.kind === 'advance') return `${name} ko ${action.amount} advance diya`;
  if (action.kind === 'payment') return `${name} ko ${action.amount} payment diya`;
  return `${name} ${{ 0: 'chhutti', 0.5: 'aadha din', 1: 'poora din', 1.5: 'dedh hazri', 2: 'double hazri' }[action.days]}`;
}

// ------------------------------------------------------------------ vertical

/** Everything worth knowing about one worker, whatever the length of the history. */
export interface Profile {
  workerId: string;
  /** Days worked and absent in the last 30 days. */
  monthDays: number;
  monthAbsent: number;
  /** All time: earned minus advances and payments. */
  balance: number;
  lastSeen: string | null;
  lastAdvance: { date: string; amount: number } | null;
  /** Middle advance of the last ten, 0 when there is none. */
  usualAdvance: number;
  advances: number;
}

export function profileOf(engine: Pick<Engine, 'computeHisaab'>, worker: Worker, entries: Entry[], today: string): Profile {
  const mine = entries.filter((e) => e.action.workerId === worker.id && e.date <= today);
  const all: Hisaab = engine.computeHisaab(worker, mine, '2000-01-01', today);
  const month = engine.computeHisaab(worker, mine, addDays(today, -29), today);
  const adv = (all.money ?? []).filter((m) => m.kind === 'advance');
  const recent = adv.slice(-10).map((m) => m.amount).sort((a, b) => a - b);
  const last = adv[adv.length - 1];
  return {
    workerId: worker.id,
    monthDays: month.days,
    monthAbsent: month.lines.filter((l) => l.days === 0).length,
    balance: all.net,
    lastSeen: [...all.lines].reverse().find((l) => l.days > 0)?.date ?? null,
    lastAdvance: last ? { date: last.date, amount: last.amount } : null,
    usualAdvance: recent.length ? recent[Math.floor((recent.length - 1) / 2)]! : 0,
    advances: adv.length,
  };
}

const first = (w: Worker) => (w.nameHi ?? w.name).split(' ')[0]!;

/** Money that does not look like this worker's usual: said before "haan", never blocked. */
export function cautionFor(actions: Action[], roster: Worker[], profile: (workerId: string) => Profile | null): string {
  for (const a of actions) {
    if (a.kind === 'attendance') continue;
    const w = roster.find((x) => x.id === a.workerId);
    const p = profile(a.workerId);
    if (!w || !p) continue;
    if (p.advances >= 3 && a.kind === 'advance' && a.amount >= 4 * p.usualAdvance) {
      return `ध्यान दीजिए, ${first(w)} का एडवांस आमतौर पर ${numberToHindiWords(p.usualAdvance)} के आसपास होता है।`;
    }
    if (a.amount > 7 * w.dailyRate) return `ध्यान दीजिए, ये ${first(w)} की सात दिन की कमाई से ज़्यादा है।`;
  }
  return '';
}

export type VerticalAsk = 'month' | 'last-advance' | 'balance' | 'last-seen';

const MONTHS_HI = ['जनवरी', 'फ़रवरी', 'मार्च', 'अप्रैल', 'मई', 'जून', 'जुलाई', 'अगस्त', 'सितंबर', 'अक्टूबर', 'नवंबर', 'दिसंबर'];
function dayHi(iso: string, today: string): string {
  if (iso === today) return 'आज';
  if (iso === addDays(today, -1)) return 'कल';
  const [, m, d] = iso.split('-').map(Number);
  return `${numberToHindiWords(d!)} ${MONTHS_HI[m! - 1]} को`;
}

export function answerVertical(ask: VerticalAsk, w: Worker, p: Profile, today: string): string {
  const n = first(w);
  switch (ask) {
    case 'month':
      return `${n} ने पिछले तीस दिन में ${daysHi(p.monthDays)} दिन काम किया${p.monthAbsent ? `, ${numberToHindiWords(p.monthAbsent)} दिन छुट्टी` : ''}।`;
    case 'last-advance':
      return p.lastAdvance ? `${n} को आखिरी एडवांस ${dayHi(p.lastAdvance.date, today)}, ${numberToHindiWords(p.lastAdvance.amount)} रुपये।` : `${n} को अभी तक कोई एडवांस नहीं दिया।`;
    case 'last-seen':
      return p.lastSeen ? `${n} आखिरी बार ${dayHi(p.lastSeen, today)} आया था।` : `${n} की कोई हाज़िरी नहीं मिली।`;
    case 'balance':
      return p.balance > 0 ? `${n} को कुल ${numberToHindiWords(p.balance)} रुपये देने हैं।` : p.balance < 0 ? `${n} को ${numberToHindiWords(-p.balance)} रुपये ज़्यादा दिए जा चुके हैं।` : `${n} का हिसाब बराबर है।`;
  }
}

function daysHi(d: number): string {
  if (d === 0.5) return 'आधा';
  if (d === 1.5) return 'डेढ़';
  if (d === 2.5) return 'ढाई';
  return Number.isInteger(d) ? numberToHindiWords(d) : `साढ़े ${numberToHindiWords(Math.floor(d))}`;
}

// ------------------------------------------------------------------- context

export const CONTEXT_LIMIT = 1200;

/**
 * The whole memory as one short sheet: today, the conversation, and the profiles of the few people it is about. It has a
 * hard size limit, so five years of records cost the same as one week. This is what an optional model would be given
 * (none is used today).
 */
export function contextSheet(today: string, crew: number, turns: Turn[], profiles: Profile[], roster: Worker[]): string {
  const name = (id: string) => roster.find((w) => w.id === id)?.name ?? '?';
  const about = [...new Set([...turns].reverse().flatMap((t) => t.workerIds))].slice(0, 5);
  const lines = [
    `today ${today}, crew ${crew}`,
    ...turns.map((t) => `said: ${t.workerIds.slice(0, 5).map(name).join(', ')}${t.action ? ` ${t.action.kind} ${t.action.kind === 'attendance' ? t.action.days : t.action.amount}` : ' (asked)'}`),
    ...about.flatMap((id) => {
      const p = profiles.find((x) => x.workerId === id);
      return p ? [`${name(id)}: 30 days ${p.monthDays}, balance ${p.balance}, usual advance ${p.usualAdvance}, last advance ${p.lastAdvance ? `${p.lastAdvance.amount} on ${p.lastAdvance.date}` : 'none'}`] : [];
    }),
  ];
  let out = '';
  for (const l of lines) {
    if (out.length + l.length + 1 > CONTEXT_LIMIT) break;
    out += `${l}\n`;
  }
  return out;
}
