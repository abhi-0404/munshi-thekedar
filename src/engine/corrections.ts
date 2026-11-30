// Self-correction cues ("nahi nahi", "matlab", "I mean"...) and the "nahi aaya" = absent trap.
// A cue only says "the value that follows replaces the last one"; parse.ts applies it to the right slot.

import type { Correction } from './types.ts';
import { phoneticKey, isBoundary, SOFT } from './normalize.ts';

const keys = (words: string[]): Set<string> => new Set(words.map(phoneticKey));

/** "nahi" in all its spellings (नहीं is transliterated to "nahin"). */
const NAHI = keys(['nahi', 'nahin', 'nahee', 'nahein', 'nahii', 'नहीं', 'नही']);
/** Words that make "nahi X" mean "X did not come". */
const CAME = keys([
  'aaya', 'aaye', 'aayi', 'aya', 'aye', 'ayi', 'आया', 'आये', 'आए', 'आई', 'hazir', 'haazir', 'हाज़िर', 'हाजिर',
  'present', 'aata', 'aati', 'aate', 'aayee',
]);
const MATLAB = keys(['matlab', 'matlub', 'mtlb', 'मतलब', 'balki', 'बल्कि']);
const SORRY = keys(['sorry', 'sory', 'सॉरी', 'सारी', 'maaf']);
const ACTUALLY = keys(['actually', 'actualy', 'एक्चुअली']);
const ARRE = keys(['arre', 'arey', 'are', 'arrey', 'अरे', 'arre', 'oh', 'ohh']);
const GALTI = keys(['galti', 'गलती', 'galati']);
const SE = keys(['se', 'से', 'say']);
const MEAN = keys(['mean', 'means', 'meant']);
const I = keys(['i']);
const NO = keys(['no', 'nope', 'na', 'naa']);

export interface CueMatch {
  /** The cue as spoken, normalised, e.g. "nahi nahi", "i mean". */
  cue: string;
  /** One past the last token of the cue. */
  end: number;
}

export function isNahiToken(token: string | undefined): boolean {
  return token !== undefined && NAHI.has(phoneticKey(token));
}

export function isCameToken(token: string | undefined): boolean {
  return token !== undefined && token !== 'at' && CAME.has(phoneticKey(token));
}

/**
 * "nahi aaya" / "nahin aaye" / "नहीं आया": the worker did NOT come. This is an attendance value (0),
 * never a correction. Returns the number of tokens it spans (2) or 0.
 */
export function absentPhraseLength(tokens: string[], i: number): number {
  if (isNahiToken(tokens[i]) && isCameToken(tokens[i + 1])) return 2;
  if (NO.has(phoneticKey(tokens[i] ?? '')) && tokens[i] !== 'no' && isCameToken(tokens[i + 1])) return 2;
  return 0;
}

/** Length of one cue unit at i (1 or 2 tokens), or 0. */
function unitAt(tokens: string[], i: number): number {
  const t = tokens[i];
  if (t === undefined || isBoundary(t)) return 0;
  const k = phoneticKey(t);
  if (NAHI.has(k) || MATLAB.has(k) || SORRY.has(k) || ACTUALLY.has(k)) return 1;
  if (GALTI.has(k)) return SE.has(phoneticKey(tokens[i + 1] ?? '')) ? 2 : 1;
  if (I.has(k) && MEAN.has(phoneticKey(tokens[i + 1] ?? ''))) return 2;
  if (NO.has(k) && t === 'no' && tokens[i + 1] === 'no') return 2;
  if (t === 'no' && tokens[i + 1] === SOFT) return 1; // "500, no, 700"
  if (NO.has(k) && t !== 'no' && NO.has(phoneticKey(tokens[i + 1] ?? '')) && tokens[i + 1] !== 'no') return 2; // "na na"
  if (ARRE.has(k)) {
    const nx = tokens[i + 1] === SOFT ? i + 2 : i + 1;
    return nx < tokens.length && NAHI.has(phoneticKey(tokens[nx] ?? '')) ? 1 : 0;
  }
  return 0;
}

/**
 * Match a (possibly chained) correction cue starting at token i: "nahi nahi", "arre nahi", "matlab",
 * "galti se", "sorry", "i mean", "actually", "नहीं नहीं", "मतलब". Commas between cue words are skipped.
 * The caller must first rule out absentPhraseLength() and make sure a value follows.
 */
export function matchCue(tokens: string[], i: number): CueMatch | null {
  const words: string[] = [];
  let j = i;
  for (;;) {
    let k = j;
    if (words.length > 0 && tokens[k] === SOFT) k++;
    const u = unitAt(tokens, k);
    if (u === 0) break;
    // "nahi aaya" after a cue is a value, not another cue.
    if (absentPhraseLength(tokens, k)) break;
    words.push(tokens.slice(k, k + u).join(' '));
    j = k + u;
  }
  if (words.length === 0) return null;
  return { cue: words.join(' '), end: j };
}

/** Build a Correction record, or undefined when nothing actually changed. */
export function makeCorrection<T>(from: T, to: T, cue: string): Correction<T> | undefined {
  if (from === to) return undefined;
  return { from, to, cue };
}
