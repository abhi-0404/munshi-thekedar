// Which day an utterance is about: today (default), kal / parso in the past, or a day that cannot be saved.
// "Kal Raju aaya tha" -> past; "Raju kal se nahi aayega" -> future (nothing to save); "kal Raju aadha din, aaj poora din" -> mixed.
// This module only decides the day. The attendance parsing itself stays in parse.ts, which hands in what it found where.

import { SOFT, isBoundary, phoneticKey } from './normalize.ts';
import { absentPhraseLength, isNahiToken, matchCue } from './corrections.ts';

const K = phoneticKey;
const ks = (words: string[]): Set<string> => new Set(words.map(K));

/** One thing parse.ts found in the utterance, with the token index just after it. */
export interface TraceSpan {
  pos: number;
  kind: 'att' | 'money' | 'all' | 'name';
  /** True when it would become (part of) an action: a bound worker, a named status, an amount with a kind, an "everyone" phrase. */
  fact: boolean;
  /** A bare "aaya" with nobody attached: not a fact by itself, but it is when a day word stands next to it ("aaj aaya"). */
  weak?: boolean;
}

export type DayOutcome =
  | { kind: 'none' }
  | { kind: 'issue'; issue: 'mixed' | 'future' }
  | { kind: 'past'; offset: -1 | -2; tokens: string[] };

export interface DayEnv {
  /** Spans found when the future verbs are read as present ("aayega" as "aaya"), same token positions (see futureToPresent). */
  futureTrace: () => TraceSpan[];
  /** Ordinary words of the lexicon: a clause made only of these and a day word just names the day. */
  isKnown: (token: string) => boolean;
}

// ---------------------------------------------------------------------------
// Lexicon
// ---------------------------------------------------------------------------

const TODAY = ks(['aaj', 'today', 'आज']);
const KAL = ks(['kal', 'कल']);
const PARSO = ks(['parso', 'parson', 'parsoon', 'parsu', 'परसों']);
const BITE = ks(['bite', 'beete', 'bitey', 'beetey', 'bita', 'beeta', 'bitta']);
const SE = ks(['se', 'से']);

/** Days the engine cannot place: "pichhle hafte", "somvar ko", "5 tarikh ko", "do din pehle". */
const WEEKDAYS = ks([
  'somvar', 'somwar', 'mangalvar', 'mangalwar', 'budhvar', 'budhwar', 'guruvar', 'guruwar', 'brihaspativar', 'shukravar', 'shukrawar', 'shanivar',
  'shaniwar', 'ravivar', 'raviwar', 'itwar', 'itwaar', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday',
]);
const LAST_NEXT = ks(['pichhle', 'pichle', 'pichhla', 'pichla', 'pichhli', 'pichli', 'last', 'agle', 'agla', 'next', 'aane']);
const PERIODS = ks(['hafte', 'hafta', 'haftey', 'week', 'mahine', 'mahina', 'month', 'saal', 'year', 'baar', 'time']);
const AGO_UNITS = ks(['din', 'dino', 'hafte', 'hafta', 'mahine', 'mahina', 'days', 'day', 'weeks', 'months']);
const AGO = ks(['pehle', 'ago', 'pahle']);
const TARIKH = ks(['tarikh', 'tareekh', 'taareekh']);
const KO = ks(['ko', 'को']);
const KA = ks(['ka', 'ki', 'ke', 'का', 'की', 'के']);
const BAAKI = ks(['baaki', 'baki', 'बाकी']);
const TAK = ks(['tak', 'तक']);
const TARAH = ks(['tarah', 'jaisa', 'jaise', 'jaisi', 'तरह', 'जैसा', 'जैसे']);
const LIYE = ks(['liye', 'lie', 'लिए']);
const THA = ks(['tha', 'thi', 'the', 'thay', 'था', 'थी', 'थे']);
const NUMBERISH = (t: string | undefined): boolean => t !== undefined && /^[0-9]+$/.test(t);
/** Words that make a first clause a day header: "kal ki hazri lagao." */
const HEADER = ks(['hazri', 'haziri', 'hajiri', 'haajiri', 'hazari', 'attendance', 'entry', 'register', 'diary', 'baat', 'likho', 'lagao', 'हाज़िरी', 'हाजिरी', 'हाज़री']);
/** What may follow a trailing day word without saying anything new: "Raju aaya kal", "500 diya tha kal hi". */
const TRAILING = ks(['hai', 'hain', 'hi', 'ko', 'ne', 'advance', 'payment', 'udhaar', 'kharchi', 'diya', 'liya', 'diye', 'liye']);
/** Words that join two days into a list: "kal aur parso", "aaj bhi kal bhi". */
const JOIN = ks(['aur', 'or', 'and', 'ya', 'bhi', 'tak', 'se', 'plus', 'और']);

/** Day words the parser must treat as ordinary words (never as an unknown worker name). */
export const DAY_WORDS: Set<string> = new Set([...PARSO, ...BITE, ...WEEKDAYS, ...LAST_NEXT, ...PERIODS, ...AGO, ...TARIKH, ...KAL]);

const PAST_CUES = ks([
  'tha', 'thi', 'the', 'thay', 'aaya', 'aaye', 'aayi', 'aya', 'aye', 'ayi', 'aayee', 'gaya', 'gayi', 'gaye', 'gae', 'diya', 'diye', 'liya', 'liye',
  'kiya', 'kiye', 'hua', 'hui', 'hue', 'chukaya', 'came', 'did', "didn't", 'didnt', 'was', 'were', 'wasn', "wasn't", 'wasnt', 'gave', 'took', 'paid',
]);

/** Finite future verbs: they say the day has not happened yet. Value = what to read them as (a present form the parser knows). */
const FUTURE_FINITE: Record<string, string> = {};
for (const w of ['aayega', 'aayegi', 'aayenge', 'aaega', 'aaegi', 'aaenge', 'ayega', 'ayegi', 'ayenge', 'aaunga', 'aaungi', 'aaoge', 'aaogi', 'aaonge', 'aaoge']) FUTURE_FINITE[K(w)] = 'aaya';
for (const w of [
  'lega', 'legi', 'lenge', 'karega', 'karegi', 'karenge', 'rahega', 'rahegi', 'rahenge', 'hoga', 'hogi', 'honge', 'jayega', 'jayegi', 'jayenge', 'jaayega',
  'jaenge', 'jaegi', 'dega', 'degi', 'denge', 'dunga', 'dungi', 'milega', 'milegi', 'milenge', 'padega', 'padegi', 'chalega', 'will', 'shall',
]) FUTURE_FINITE[K(w)] = 'hai';
for (const w of ["won't", 'wont']) FUTURE_FINITE[K(w)] = 'not';
const GAYA_KEYS = ks(['jayega', 'jayegi', 'jayenge', 'jaayega', 'jaenge', 'jaegi']);
const AA = ks(['aa', 'आ']);
/** Besides the past verbs: what may stand next to a day word and a bare "aaya" ("aaj bhi aaya", "kal present tha"). */
const WEAK_OK = ks(['bhi', 'hi', 'hai', 'hain', 'present', 'hazir', 'haazir', 'aa', 'come', 'prejent', 'aata', 'aate', 'aati']);

/** "dena hai", "aana hai", "chahiye": about something still to happen (unless it is "tha"). */
const FUTURE_INF = ks(['dena', 'dene', 'lena', 'lene', 'karna', 'aana', 'aane', 'jaana', 'jana', 'bhejna', 'bulana', 'rakhna', 'aani', 'karni', 'leni', 'deni', 'jaani', 'lana', 'lani', 'chahiye', 'chahie', 'chahiyen']);

/** Does anything say it already happened ("aaya", "tha")? */
export function saysPast(tokens: string[]): boolean {
  return tokens.some((t) => !isBoundary(t) && PAST_CUES.has(K(t)));
}

/** Any other "-ega / -enge / -unga / -oge" verb ("mangega", "bhejenge") is future too. Returns what to read it as, or undefined. */
function futureOf(token: string): string | undefined {
  const k = K(token);
  const known = FUTURE_FINITE[k];
  if (known !== undefined) return known;
  return /^[a-z]{4,}(ega|egi|enge|unga|ungi|oge|ogi)$/.test(token) ? 'hai' : undefined;
}

/** Read future verbs as their present form, keeping the number of tokens. */
export function futureToPresent(tokens: string[]): string[] {
  return tokens.map((t, i) => {
    if (isBoundary(t)) return t;
    const k = K(t);
    const to = futureOf(t);
    if (to === undefined) return t;
    if (GAYA_KEYS.has(k) && AA.has(K(tokens[i - 1] ?? ''))) return 'gaya';
    return to;
  });
}

// ---------------------------------------------------------------------------
// Markers
// ---------------------------------------------------------------------------

type Cls = 'today' | 'past1' | 'past2' | 'future' | 'since' | 'unclear';

interface Marker {
  start: number;
  end: number;
  /** 'kal' / 'parso' still need the tense; the others are fixed. */
  day: 'today' | 'kal' | 'parso' | 'past1' | 'past2' | 'future' | 'unclear';
  /** "kal se": since / from that day. */
  since: boolean;
}

function findMarkers(tokens: string[]): Marker[] {
  const out: Marker[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]!;
    if (isBoundary(t)) continue;
    const k = K(t);
    if (TODAY.has(k)) {
      // "aaj kal" = nowadays, not a day
      if (KAL.has(K(tokens[i + 1] ?? ''))) {
        i++;
        continue;
      }
      out.push({ start: i, end: i + 1, day: 'today', since: false });
    } else if (KAL.has(k) || PARSO.has(k)) {
      const since = SE.has(K(tokens[i + 1] ?? ''));
      const n1 = K(tokens[i + 1] ?? '');
      const n2 = tokens[i + 2];
      // "kal tak", "kal ke liye", "kal ki tarah", "kal ka 500 diya" (today, or kal?) do not place the entry on a day
      const moneyOf = KA.has(n1) && (NUMBERISH(n2) || NUMBERISH(tokens[i + 3])) && n2 !== undefined && !isBoundary(n2) && !tokens.slice(i).some((x) => THA.has(K(x)));
      if (BAAKI.has(K(tokens[i - 1] ?? '')) || TAK.has(n1) || TARAH.has(n1) || (KA.has(n1) && n2 !== undefined && (LIYE.has(K(n2)) || TARAH.has(K(n2)))) || moneyOf) {
        out.push({ start: i, end: i + 1, day: 'unclear', since: false });
        continue;
      }
      if (KAL.has(k) && i > 0 && BITE.has(K(tokens[i - 1]!))) out.push({ start: i - 1, end: i + 1, day: 'past1', since: false });
      else out.push({ start: i, end: i + 1, day: KAL.has(k) ? 'kal' : 'parso', since });
    } else if (WEEKDAYS.has(k)) {
      out.push({ start: i, end: i + 1, day: 'unclear', since: false });
    } else if (LAST_NEXT.has(k) && PERIODS.has(K(tokens[i + 1] ?? '')) && KA.has(K(tokens[i + 2] ?? '')) && (NUMBERISH(tokens[i + 3]) || NUMBERISH(tokens[i + 4]))) {
      i += 2; // "pichhle hafte ka 2000 diya": what the money is for, not the day it was paid
    } else if (LAST_NEXT.has(k) && PERIODS.has(K(tokens[i + 1] ?? ''))) {
      out.push({ start: i, end: i + 2, day: 'unclear', since: false });
      i++;
    } else if (AGO.has(k) && i > 0 && AGO_UNITS.has(K(tokens[i - 1]!))) {
      out.push({ start: i - 1, end: i + 1, day: 'unclear', since: false });
    } else if (TARIKH.has(k) && i > 0 && /^[0-9]+$/.test(tokens[i - 1]!) && KO.has(K(tokens[i + 1] ?? ''))) {
      out.push({ start: i - 1, end: i + 1, day: 'unclear', since: false });
    } else if (t === 'yesterday') {
      if (tokens[i - 1] === 'before' && tokens[i - 2] === 'day') out.push({ start: i - 2, end: i + 1, day: 'past2', since: false });
      else out.push({ start: i, end: i + 1, day: 'past1', since: false });
    } else if (t === 'tomorrow') {
      const span = tokens[i - 1] === 'after' && tokens[i - 2] === 'day' ? 2 : 0;
      out.push({ start: i - span, end: i + 1, day: 'future', since: false });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Clauses
// ---------------------------------------------------------------------------

interface Clause {
  start: number;
  /** Exclusive: index of the boundary token (or the end). */
  end: number;
  marker?: Marker;
  own: Cls | null;
  pastCue: boolean;
  futureCue: boolean;
  /** Facts when the tokens are read as they are / with future verbs read as present. */
  facts0: boolean;
  facts1: boolean;
  /** Nothing but the marker and filler or cue words: it only names the day. */
  lone: boolean;
  /** A roster name stands in it ("kal Raju, ..."): what is said about him comes in the next clause. */
  hasName: boolean;
  eff: Cls | null;
  src: number;
}

function cuesOf(tokens: string[], c: Clause): { past: boolean; strong: boolean; inf: boolean } {
  let past = false;
  // an infinitive after the day word ("sab aaye kal jaldi aana hai") is a plan, whatever came before the day word
  let tail = false;
  let strong = false;
  let inf = false;
  for (let i = c.start; i < c.end; i++) {
    if (c.marker && i >= c.marker.start && i < c.marker.end) continue;
    const t = tokens[i]!;
    if (isBoundary(t)) continue;
    const k = K(t);
    const after = c.marker !== undefined && i >= c.marker.end;
    if (PAST_CUES.has(k)) {
      past = true;
      if (after) tail = false;
    }
    if (futureOf(t) !== undefined) strong = true;
    if (FUTURE_INF.has(k)) {
      inf = true;
      if (after) tail = true;
    }
  }
  return { past: past && !tail, strong, inf };
}

function ownClass(c: Clause): Cls | null {
  const m = c.marker;
  if (!m) return null;
  if (m.day === 'today') return 'today';
  if (m.day === 'past1' || m.day === 'past2' || m.day === 'future' || m.day === 'unclear') return m.day;
  if (c.futureCue) return 'future';
  if (m.since) return c.pastCue ? 'since' : 'future';
  return m.day === 'kal' ? 'past1' : 'past2';
}

/** A cue ("nahi nahi", "matlab", "sorry") right before the marker: the day is being corrected. */
function dayCorrectionBefore(tokens: string[], m: Marker): string | null {
  let j = m.start;
  while (j > 0 && tokens[j - 1] === SOFT) j--;
  for (let s = Math.max(0, j - 4); s < j; s++) {
    if (isBoundary(tokens[s])) continue;
    if (absentPhraseLength(tokens, s)) continue;
    const cm = matchCue(tokens, s);
    if (cm && cm.end === j) return cm.cue;
  }
  return null;
}

/** Nothing in the clause but the day word and words that add nothing ("Raju aaya, kal hi"). */
function onlyNamesDay(tokens: string[], c: Clause): boolean {
  for (let x = c.start; x < c.end; x++) {
    if (c.marker && x >= c.marker.start && x < c.marker.end) continue;
    if (isBoundary(tokens[x])) continue;
    const k = K(tokens[x]!);
    if (!TRAILING.has(k) && !PAST_CUES.has(k)) return false;
  }
  return true;
}

const inClause = (s: TraceSpan, c: Clause): boolean => s.pos > c.start && s.pos <= c.end;

/** "kal aur parso dono din": different days with nothing but joining words between them. */
function listsDays(tokens: string[], markers: Marker[]): boolean {
  return markers.some((m, i) => {
    const next = markers[i + 1];
    if (!next || next.day === m.day) return false;
    return tokens.slice(m.end, next.start).every((t) => isBoundary(t) || JOIN.has(K(t)));
  });
}

/** Decide the day of the whole utterance. `trace` was found with the tokens as spoken. */
export function analyseDays(tokens: string[], trace: TraceSpan[], env: DayEnv): DayOutcome {
  const markers = findMarkers(tokens);
  if (!markers.some((m) => m.day !== 'today')) return { kind: 'none' };
  const trace1 = env.futureTrace();

  // split into clauses at boundaries, and where a second day word starts
  const clauses: Clause[] = [];
  let start = 0;
  let cur: Marker | undefined;
  const close = (end: number) => {
    if (end > start) clauses.push({ start, end, marker: cur, own: null, pastCue: false, futureCue: false, facts0: false, facts1: false, lone: false, hasName: false, eff: null, src: -1 });
  };
  let i = 0;
  while (i <= tokens.length) {
    if (i === tokens.length || isBoundary(tokens[i])) {
      close(i);
      start = i + 1;
      cur = undefined;
      i++;
      continue;
    }
    const m = markers.find((x) => x.start === i);
    if (m) {
      if (cur) {
        close(i);
        start = i;
      }
      cur = m;
      i = m.end;
      continue;
    }
    i++;
  }

  for (const c of clauses) {
    const cues = cuesOf(tokens, c);
    c.pastCue = cues.past;
    c.futureCue = cues.strong || (cues.inf && !cues.past);
    c.own = ownClass(c);
    c.facts0 = trace.some((s) => s.fact && inClause(s, c));
    c.facts1 = trace1.some((s) => s.fact && inClause(s, c));
    c.hasName = trace.some((s) => s.kind === 'name' && inClause(s, c));
    c.lone = true;
    for (let x = c.start; x < c.end; x++) {
      if (c.marker && x >= c.marker.start && x < c.marker.end) continue;
      const t = tokens[x]!;
      if (isBoundary(t)) continue;
      const k = K(t);
      if (!env.isKnown(t) && !PAST_CUES.has(k) && futureOf(t) === undefined && !FUTURE_INF.has(k)) c.lone = false;
    }
  }

  // "Suresh kal nahi aaya, aaj aaya": a bare "aaya" in a clause of its own counts once something else is said about another day
  if (clauses.some((c) => c.facts0 || c.facts1)) {
    for (const c of clauses) {
      if (!c.marker || c.facts0 || c.facts1) continue;
      let bare = true;
      for (let x = c.start; x < c.end && bare; x++) {
        if (x >= c.marker.start && x < c.marker.end) continue;
        const k = K(tokens[x]!);
        if (!PAST_CUES.has(k) && !WEAK_OK.has(k)) bare = false;
      }
      if (bare && trace.some((s) => s.weak && inClause(s, c))) c.facts0 = true;
      if (bare && trace1.some((s) => s.weak && inClause(s, c))) c.facts1 = true;
    }
  }

  // "kal bhi nahi aaya aur aaj bhi nahi": a day word with a bare "nahi" after a clause with facts says the same thing about that day
  clauses.forEach((c, k) => {
    const prev = clauses[k - 1];
    if (!c.marker || c.facts0 || !prev || !(prev.facts0 || prev.facts1) || dayCorrectionBefore(tokens, c.marker)) return;
    for (let x = c.start; x < c.end; x++) {
      if (isNahiToken(tokens[x])) {
        c.facts0 = true;
        c.facts1 = true;
        return;
      }
    }
  });

  // "Raju aaya kal bhi aaya tha", "sab aaye kal holiday hai": facts before the day word and something new after it
  const tangled = clauses.some((c) => {
    const m = c.marker;
    if (!m || m.day === 'today' || !trace.some((x) => x.fact && x.pos > c.start && x.pos <= m.start)) return false;
    for (let x = m.end; x < c.end; x++) {
      const k = K(tokens[x]!);
      if (!PAST_CUES.has(k) && !TRAILING.has(k)) return true;
    }
    return false;
  });

  // "kal ki hazri lagao. Raju aadha din.": a first clause about kal with nothing to save names the day of what follows,
  // when it says so; any other first clause about kal leaves the day open
  const head = clauses[0];
  let header: Cls | null = null;
  if (head?.marker && (head.own === 'past1' || head.own === 'past2') && !head.facts0 && !head.facts1 && !head.lone && !head.hasName) {
    const says = tokens.slice(head.start, head.end).some((x) => HEADER.has(K(x)));
    header = says ? head.own : 'unclear';
  }

  // each clause takes the day of the nearest day word before it; a correction cue before a day word replaces the old one
  let carry: { cls: Cls; src: number } | null = null;
  clauses.forEach((c, k) => {
    if (c.marker) {
      const own = c.own!;
      const cue = dayCorrectionBefore(tokens, c.marker);
      const prev = clauses[k - 1];
      const loneNahi = cue !== null && !cue.includes(' ') && isNahiToken(cue);
      if (cue !== null && carry && (!loneNahi || (prev?.marker && !prev.facts0 && !prev.facts1))) {
        for (const e of clauses.slice(0, k)) {
          if (e.src === carry.src) {
            e.eff = own;
            e.src = k;
          }
        }
      }
      c.eff = own;
      c.src = k;
      carry = c.facts0 || c.facts1 || c.lone || c.hasName ? { cls: own, src: k } : k === 0 && header ? { cls: header, src: k } : null;
      return;
    }
    if (carry) {
      c.eff = carry.cls;
      c.src = carry.src;
      // "kal Raju aaya tha, Suresh nahi aayega": a later clause that talks about the future is not that past day
      if ((carry.cls === 'past1' || carry.cls === 'past2') && c.futureCue) c.eff = 'future';
    } else {
      c.eff = 'today';
      c.src = -1;
    }
  });
  // "Raju aaya, kal": a day word alone at the end names the day of what came before it
  clauses.forEach((c, k) => {
    const next = clauses[k + 1];
    if (!c.marker && c.src === -1 && next?.marker && next.lone && onlyNamesDay(tokens, next) && !next.pastCue && !next.futureCue && !next.facts0 && !next.facts1 && next.eff && next.eff !== 'today') c.eff = next.eff;
  });

  const days = new Set<Cls>();
  for (const c of clauses) {
    const facts = c.eff === 'future' ? c.facts1 || c.facts0 : c.facts0;
    if (facts && c.eff) days.add(c.eff);
  }
  if (!days.size) return { kind: 'none' };
  if (days.has('future')) return { kind: 'issue', issue: 'future' };
  if (tangled) return { kind: 'issue', issue: clauses.some((c) => c.eff === 'future') ? 'future' : 'mixed' };
  if (listsDays(tokens, markers)) return { kind: 'issue', issue: 'mixed' };
  if (days.has('since') || days.has('unclear') || days.size > 1) return { kind: 'issue', issue: 'mixed' };
  const only = [...days][0]!;
  if (only === 'today') return { kind: 'none' };
  // "aaj" said as well, and not corrected away: never move it to yesterday
  if (clauses.some((c) => c.marker?.day === 'today' && c.eff === 'today')) return { kind: 'issue', issue: 'mixed' };
  const drop = new Set<number>();
  for (const m of markers) for (let x = m.start; x < m.end; x++) drop.add(x);
  // after a correction cue the day word keeps its place: without it "nahi nahi parso aaya" would read "nahi aaya"
  const corrected = new Set<number>(markers.filter((m) => dayCorrectionBefore(tokens, m) !== null).map((m) => m.start));
  return { kind: 'past', offset: only === 'past1' ? -1 : -2, tokens: tokens.map((x, n) => (drop.has(n) && corrected.has(n) ? 'aaj' : x)).filter((_, x) => !drop.has(x) || corrected.has(x)) };
}
