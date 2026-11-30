// What to do with the words the recogniser gives us, before the engine sees them: pick the best of its guesses,
// repair a few common mis-hearings, and drop the app's own voice. Pure, so all of it is tested without a mic.
import type { Engine, ParseResult, Worker } from '../../engine/types.ts';

/** Same letters, no punctuation or extra spaces: "सही है?" and "सही है" compare equal. */
export function plain(text: string): string {
  return text
    .toLowerCase()
    .replace(/[।?!.,"'“”‘’…:;-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const REPAIRS: [RegExp, string][] = [
  // "सब आए" is often heard as "सवा आए", "सबा है" or "सभा आए"
  [/(^|\s)(सवा|सबा|सभा|शबा|सब्बा) (आए|आये|आया|हैं|है)(?=\s|$)/g, '$1सब आए'],
  [/(^|\s)(सवाई|सबाई|सब आई)(?=\s|$)/g, '$1सब आए'],
  // "डेढ़ हाज़िरी" as "देर हाजिरी"
  [/(^|\s)(देर|डेड|ढेर|देढ़|देढ) (हाजिरी|हाज़िरी|हाजरी|हज़री|हजरी)(?=\s|$)/g, '$1डेढ़ हाजिरी'],
  [/(^|\s)(देर|डेड|ढेर|देढ़|देढ) (हजार|हज़ार)(?=\s|$)/g, '$1डेढ़ हजार'],
  [/(^|\s)पूरे दिन(?=\s|$)/g, '$1पूरा दिन'],
  [/(^|\s)(कितना बना|कितने बने|कितना हुआ|कितने हुए)(?=\s|$)/g, '$1का हिसाब'],
  [/का का हिसाब/g, 'का हिसाब'],
];

/** Fixes mis-hearings that have no other meaning on a work site. */
export function repair(text: string): string {
  let out = text;
  for (const [from, to] of REPAIRS) out = out.replace(from, to);
  // "राजू ने काम किया" with no day said is a full day
  if (/काम किया/.test(out) && !/(दिन|हाजिरी|हाज़िरी)/.test(out)) out = out.replace(/(\s+ने)?\s+काम किया( है| था)?/, ' आया');
  return out.replace(/\s+/g, ' ').trim();
}

/** True when the mic only picked up what the app itself has just said. */
export function isEcho(heard: string, spoken: string): boolean {
  const h = plain(heard);
  const s = plain(spoken);
  if (h.split(' ').length < 3 || !s) return false;
  return s.includes(h);
}

export function usable(r: ParseResult, low: number): boolean {
  return !!r.dayIssue || (r.confidence >= low && (r.actions.length > 0 || r.ambiguities.length > 0 || !!r.query));
}

/** The recogniser's first guess when the engine understands it, else the first other guess that it does. */
export function bestGuess(engine: Pick<Engine, 'parse'>, roster: Worker[], guesses: string[], low: number): string {
  const all = guesses.map(repair).filter(Boolean);
  return all.find((g) => usable(engine.parse(g, roster), low)) ?? all[0] ?? '';
}

/** For a short answer: the first guess that reads as haan, nahi or one of the names asked about. */
export function bestReply(engine: Pick<Engine, 'parseReply'>, candidates: Worker[], guesses: string[]): string {
  return guesses.find((g) => engine.parseReply(g, candidates).kind !== 'unclear') ?? guesses[0] ?? '';
}
