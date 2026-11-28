// Interpret a short spoken reply: "haan", "nahi", "Kumar wala", "pehla wala".

import type { Reply, Worker } from './types.ts';
import { RS, isBoundary, phoneticKey, tokenize } from './normalize.ts';
import { buildIndex, matchNameAt } from './roster.ts';

const K = phoneticKey;
const ks = (words: string[]): Set<string> => new Set(words.map(K));

const YES = ks([
  'haan', 'haa', 'han', 'ha', 'hanji', 'ji', 'jee', 'sahi', 'theek', 'thik', 'ok', 'okay', 'yes', 'yeah', 'yep', 'yup', 'bilkul', 'pakka',
  'done', 'correct', 'right', 'हाँ', 'हां', 'हा', 'जी', 'सही', 'ठीक', 'हाँजी', 'save', 'confirm', 'sure',
]);
const NO = ks(['nahi', 'nahin', 'nahee', 'na', 'naa', 'no', 'nope', 'galat', 'wrong', 'mat', 'cancel', 'नहीं', 'नही', 'गलत', 'nai']);
const NEUTRAL = ks(['hai', 'hain', 'to', 'toh', 'um', 'umm', 'uh', 'uhh', 'hmm', 'acha', 'achha', 'accha', 'so', 'the', 'bhi', 'ye', 'yeh', 'wo', 'woh', 'bas', 'kar', 'karo', 'do', 'दो']);

const ORDINALS: Array<[number, Set<string>]> = [
  [0, ks(['pehla', 'pehle', 'pahla', 'pahle', 'first', 'पहला', 'पहले'])],
  [1, ks(['dusra', 'doosra', 'dusre', 'doosre', 'second', 'दूसरा', 'दूसरे'])],
  [2, ks(['teesra', 'tisra', 'third', 'तीसरा'])],
];

export function parseReply(text: string, candidates: Worker[]): Reply {
  const tokens = tokenize(text).filter((t) => !isBoundary(t) && t !== RS);
  if (!tokens.length) return { kind: 'unclear' };

  // 1. a name (or "X wala") that picks exactly one candidate
  if (candidates.length > 0) {
    const index = buildIndex(candidates);
    const reserved = (t: string) => YES.has(K(t)) || NO.has(K(t)) || NEUTRAL.has(K(t));
    for (let i = 0; i < tokens.length; i++) {
      const m = matchNameAt(tokens, i, index, { reserved });
      if (m && m.candidates.length === 1) return { kind: 'choice', workerId: m.candidates[0]!.worker.id };
      if (m) i = m.end - 1;
    }
    // "pehla wala" / "dusra"
    for (const [pos, set] of ORDINALS) {
      if (tokens.some((t) => set.has(K(t))) && candidates[pos]) return { kind: 'choice', workerId: candidates[pos]!.id };
    }
  }

  // 2. yes / no
  const SOFT_YES = [K('sahi'), K('theek'), K('thik')];
  // "sahi nahi hai" = no
  const negatedYes = tokens.some((t, x) => SOFT_YES.includes(K(t)) && tokens[x + 1] !== undefined && NO.has(K(tokens[x + 1]!)));
  if (negatedYes) return { kind: 'no' };
  const yes = tokens.filter((t) => YES.has(K(t)) && !NO.has(K(t))).length;
  const no = tokens.filter((t) => NO.has(K(t))).length;
  if (yes > 0 && no === 0) return { kind: 'yes' };
  if (no > 0 && yes === 0) return { kind: 'no' };
  return { kind: 'unclear' };
}
