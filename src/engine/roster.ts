// Match spoken names to the roster: first name, full name, surname, "Kumar wala", aliases, nameHi.
// Jaro-Winkler on phonetic keys, with an exact-token bonus. Ties on a first name become an ambiguity.

import type { Worker } from './types.ts';
import { jaroWinkler, phoneticKey, skeleton, tokenize, isBoundary, RS } from './normalize.ts';

export type FormKind = 'full' | 'first' | 'last' | 'lastwala' | 'alias' | 'hi-full' | 'hi-first' | 'hi-last';

interface Form {
  kind: FormKind;
  /** Normalised Latin tokens. */
  tokens: string[];
  keys: string[];
}

interface IndexedWorker {
  worker: Worker;
  order: number;
  forms: Form[];
}

export interface RosterIndex {
  workers: IndexedWorker[];
}

export interface Candidate {
  worker: Worker;
  score: number;
  kind: FormKind;
}

export interface NameMatch {
  /** First token index of the spoken name. */
  start: number;
  /** One past the last token (includes a trailing "wala"). */
  end: number;
  /** The spoken name, normalised to Latin. */
  heard: string;
  /** Best first. More than one entry means the name is ambiguous. */
  candidates: Candidate[];
  /** Score of the best candidate (1 = exact). */
  score: number;
}

const WALA = new Set(['wala', 'wale', 'wali', 'vala', 'vale', 'vali', 'waala', 'waale', 'waali'].map(phoneticKey));

export function isWalaToken(t: string | undefined): boolean {
  return t !== undefined && WALA.has(phoneticKey(t));
}

function wordsOf(text: string): string[] {
  return tokenize(text).filter((t) => !isBoundary(t) && t !== RS && /^[a-z]/.test(t));
}

function makeForm(kind: FormKind, tokens: string[]): Form | null {
  if (!tokens.length) return null;
  return { kind, tokens, keys: tokens.map(phoneticKey) };
}

function buildForms(w: Worker): Form[] {
  const forms: Form[] = [];
  const push = (f: Form | null) => {
    if (f) forms.push(f);
  };
  const latin = wordsOf(w.name);
  push(makeForm('full', latin));
  if (latin.length > 1) {
    push(makeForm('first', [latin[0]!]));
    push(makeForm('last', [latin[latin.length - 1]!]));
    push(makeForm('lastwala', [latin[latin.length - 1]!, 'wala']));
  } else {
    push(makeForm('first', latin));
  }
  if (w.nameHi) {
    const hi = wordsOf(w.nameHi);
    push(makeForm('hi-full', hi));
    if (hi.length > 1) {
      push(makeForm('hi-first', [hi[0]!]));
      push(makeForm('hi-last', [hi[hi.length - 1]!]));
    }
  }
  for (const a of w.aliases ?? []) push(makeForm('alias', wordsOf(a)));
  return forms;
}

const cache = new WeakMap<Worker[], RosterIndex>();

export function buildIndex(roster: Worker[]): RosterIndex {
  const hit = cache.get(roster);
  if (hit && hit.workers.length === roster.length) return hit;
  const idx: RosterIndex = { workers: roster.map((worker, order) => ({ worker, order, forms: buildForms(worker) })) };
  cache.set(roster, idx);
  return idx;
}

/** Score one spoken token against one form token (0..1). */
export function tokenScore(spoken: string, form: string, reserved = false): number {
  if (spoken === form) return 1;
  const a = phoneticKey(spoken);
  const b = phoneticKey(form);
  if (!a || !b) return 0;
  if (a === b) return 0.99;
  if (reserved) return 0;
  // Shyam / Sham: ignore a glide y
  const ay = a.replace(/y/g, '');
  if (ay.length >= 3 && ay === b.replace(/y/g, '')) return 0.95;
  if (Math.min(a.length, b.length) < 4) return 0;
  let s = jaroWinkler(a, b);
  const sa = skeleton(a);
  const sb = skeleton(b);
  if (sa.length >= 3 && sa === sb) s = Math.max(s, 0.93);
  return Math.min(s, 0.98);
}

const THRESHOLD = 0.9;
const TIE_BAND = 0.02;

function scoreWindow(win: string[], reserved: boolean[], form: Form): number {
  if (form.tokens.length !== win.length) return 0;
  let sum = 0;
  for (let i = 0; i < win.length; i++) {
    const s = tokenScore(win[i]!, form.tokens[i]!, reserved[i]);
    if (s < 0.85) return 0;
    sum += s;
  }
  return sum / win.length;
}

function candidatesFor(index: RosterIndex, win: string[], reserved: boolean[]): Candidate[] {
  const out: Candidate[] = [];
  for (const iw of index.workers) {
    let best = 0;
    let kind: FormKind = 'full';
    for (const f of iw.forms) {
      const s = scoreWindow(win, reserved, f);
      if (s > best) {
        best = s;
        kind = f.kind;
      }
    }
    if (best >= THRESHOLD) out.push({ worker: iw.worker, score: best, kind });
  }
  out.sort((x, y) => y.score - x.score || index.workers.findIndex((w) => w.worker === x.worker) - index.workers.findIndex((w) => w.worker === y.worker));
  if (!out.length) return out;
  const top = out[0]!.score;
  return out.filter((c) => c.score >= top - TIE_BAND);
}

export interface MatchOptions {
  /** Tokens that are ordinary words (status, keywords...) and may only match a name exactly. */
  reserved?: (token: string) => boolean;
  /** Only consider these worker ids (used for replies). */
  only?: Set<string>;
}

/** Match a roster name starting at token i, preferring the longest span of tokens. */
export function matchNameAt(tokens: string[], i: number, index: RosterIndex, opts: MatchOptions = {}): NameMatch | null {
  const first = tokens[i];
  if (first === undefined || !/^[a-z]/.test(first) || /n't$/.test(first)) return null;
  let best: { n: number; cands: Candidate[] } | null = null;
  for (let n = 3; n >= 1; n--) {
    const win: string[] = [];
    for (let k = 0; k < n; k++) {
      const t = tokens[i + k];
      if (t === undefined || !/^[a-z]/.test(t)) break;
      win.push(t);
    }
    if (win.length < n) continue;
    const reserved = win.map((t) => (opts.reserved ? opts.reserved(t) : false));
    let cands = candidatesFor(index, win, reserved);
    if (opts.only) cands = cands.filter((c) => opts.only!.has(c.worker.id));
    if (cands.length) {
      best = { n, cands };
      break;
    }
  }
  if (!best) return null;
  let end = i + best.n;
  const lastForm = best.cands[0]!.kind;
  if (lastForm !== 'lastwala' && lastForm !== 'alias' && isWalaToken(tokens[end])) end++;
  return {
    start: i,
    end,
    heard: tokens.slice(i, i + best.n).join(' '),
    candidates: best.cands,
    score: best.cands[0]!.score,
  };
}

/** Find every roster name in a token list, left to right, non-overlapping. */
export function findNames(tokens: string[], roster: Worker[], opts: MatchOptions = {}): NameMatch[] {
  const index = buildIndex(roster);
  const out: NameMatch[] = [];
  let i = 0;
  while (i < tokens.length) {
    const m = matchNameAt(tokens, i, index, opts);
    if (m) {
      out.push(m);
      i = m.end;
    } else i++;
  }
  return out;
}

export interface SpokenMatch {
  heard: string;
  /** Best matches with scores; more than one at the top score means ambiguous. */
  matches: Candidate[];
  ambiguous: boolean;
}

/** Convenience: match the first roster name found in free text. */
export function matchSpokenName(text: string, roster: Worker[]): SpokenMatch | null {
  const tokens = tokenize(text);
  const found = findNames(tokens, roster);
  const m = found[0];
  if (!m) return null;
  return { heard: m.heard, matches: m.candidates, ambiguous: m.candidates.length > 1 };
}
