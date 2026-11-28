// Munshi engine: public API. Pure TypeScript, no dependencies, no DOM, no Node APIs.

import type { Engine } from './types.ts';
import { parse } from './parse.ts';
import { parseReply } from './reply.ts';
import { computeHisaab } from './hisaab.ts';
import { askWhich, payslipText, readBack, speakHisaab } from './speak.ts';

export { parse, parseReply, computeHisaab, readBack, askWhich, speakHisaab, payslipText };
export { numberToHindiWords, daysToHindiWords, formatRupees } from './speak.ts';
export { normalizeText, transliterate, tokenize, phoneticKey, jaroWinkler } from './normalize.ts';
export { parseNumberAt, parseNumberWords, findNumbers } from './numbers.ts';
export { matchCue, absentPhraseLength, makeCorrection } from './corrections.ts';
export { matchSpokenName, matchNameAt, findNames, buildIndex } from './roster.ts';

export const engine: Engine = { parse, parseReply, computeHisaab, readBack, askWhich, speakHisaab, payslipText };
