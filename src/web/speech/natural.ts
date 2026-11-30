// Makes the spoken lines sound like a person: conversational wording, one sentence at a time, and a
// slightly different tone for questions and amounts. The screen keeps the engine's exact read-back, and
// nothing here changes a name, a day or an amount.

import { numberToHindiWords } from '../../engine/index.ts';

/** The short way people say round amounts: 1500 is "डेढ़ हज़ार", 250 is "ढाई सौ", 4500 is "साढ़े चार हज़ार". Same amount. */
const SHORT = new Map<string, string>();
const NUMBER_WORDS = new Set<string>(['सौ', 'हज़ार', 'लाख']);
for (let i = 0; i < 100; i++) for (const w of numberToHindiWords(i).split(' ')) NUMBER_WORDS.add(w);
for (const [unit, name, max] of [[100, 'सौ', 9], [1000, 'हज़ार', 99]] as const) {
  SHORT.set(numberToHindiWords(1.5 * unit), `डेढ़ ${name}`);
  SHORT.set(numberToHindiWords(2.5 * unit), `ढाई ${name}`);
  for (let k = 3; k <= max; k++) SHORT.set(numberToHindiWords((k + 0.5) * unit), `साढ़े ${numberToHindiWords(k)} ${name}`);
}

/** Replaces a number only when the whole run of number words is one of the short forms. */
export function humanNumbers(text: string): string {
  const out: string[] = [];
  let run: string[] = [];
  const flush = (tail = '') => {
    if (run.length) {
      const said = run.join(' ');
      out.push((SHORT.get(said) ?? said) + tail);
    }
    run = [];
  };
  for (const token of text.split(' ')) {
    const m = token.match(/^([^,।?!]*)([,।?!]*)$/);
    const word = m?.[1] ?? token;
    const tail = m?.[2] ?? '';
    if (NUMBER_WORDS.has(word)) {
      run.push(word);
      if (tail) flush(tail);
    } else {
      flush();
      out.push(token);
    }
  }
  flush();
  return out.join(' ');
}

/** Nobody says the same sentence every time. Each has the same meaning, and none ends in a word the mic could take as a reply. */
const VARIED: Record<string, string[]> = {
  'ठीक है, सेव हो गया।': ['ठीक है, लिख लिया।', 'जी, लिख दिया।', 'हो गया, लिख लिया।'],
  'ठीक है, दोबारा बोलिए।': ['ठीक है, दोबारा बोलिए।', 'अच्छा, फिर से बोलिए।', 'कोई बात नहीं, फिर से बोलिए।'],
};
let turn = 0;
export function vary(text: string): string {
  const options = VARIED[text];
  return options ? options[turn++ % options.length]! : text;
}

export interface SpokenPart {
  text: string;
  rate: number;
  pitch: number;
  /** Silence after this part, in ms. */
  pause: number;
}

/** "राजू छुट्टी।" reads like a list; "राजू छुट्टी पर।" is how a munshi would say it. "सही है?" stays as it is: a "ना" at the end could be heard by the app's own mic as a no. */
export function conversational(text: string): string {
  const said = text
    .replace(/छुट्टी(?=\s*[,।])/g, 'छुट्टी पर')
    .replace(/([^,।\s][^,।]*), ([^,।]+?) एडवांस(?=\s*[,।])/g, '$1 को $2 का एडवांस')
    .replace(/([^,।\s][^,।]*), ([^,।]+?) का भुगतान(?=\s*[,।])/g, '$1 को $2 का भुगतान')
    .replace(/^([^,।]+ दिन), ([^,।]+) रोज़, ([^,।]+)।/, '$1 का काम, $2 रोज़ के हिसाब से, कुल $3 रुपये।')
    .replace(/एडवांस ([^,।]+) कटा।/g, 'इसमें से $1 एडवांस कटा।')
    .replace(/भुगतान ([^,।]+) कटा।/g, 'और $1 भुगतान कटा।')
    .replace(/(^|\s)देना है ([^,।]+)।/g, '$1तो अब देना है, $2 रुपये।');
  return humanNumbers(said);
}

/** Neural voices already have a natural tone: changing their pitch makes them sound worse. */
export function isNeural(v: Pick<SpeechSynthesisVoice, 'name'> | null): boolean {
  return !!v && /natural|neural|premium|enhanced|wavenet/i.test(v.name);
}

/** Splits into sentences, so the voice breathes between them instead of reading one flat block. */
export function spokenParts(text: string): SpokenPart[] {
  const sentences = conversational(text).match(/[^।?!]+[।?!]?/g) ?? [];
  return sentences
    .map((s) => s.trim())
    .filter((s) => /[^\s।?!]/.test(s))
    .map((s) => {
      if (s.endsWith('?')) return { text: s, rate: 1, pitch: 1.1, pause: 0 };
      if (/रुपये|एडवांस|भुगतान/.test(s)) return { text: s, rate: 0.92, pitch: 1, pause: 220 };
      return { text: s, rate: 1, pitch: 1.03, pause: 180 };
    });
}

/** Higher is more natural: neural voices, then Google, then whatever the device has. -1 is not Hindi. */
export function voiceScore(v: Pick<SpeechSynthesisVoice, 'name' | 'lang' | 'localService'>): number {
  const lang = v.lang.replace('_', '-').toLowerCase();
  if (!/^hi(-|$)/.test(lang)) return -1;
  let score = lang === 'hi-in' ? 20 : 15;
  if (/natural|neural/i.test(v.name)) score += 100;
  if (/premium|enhanced|wavenet/i.test(v.name)) score += 80;
  if (/google/i.test(v.name)) score += 50;
  if (!v.localService) score += 20;
  if (/espeak|compact/i.test(v.name)) score -= 12;
  return score;
}

/** The Hindi voices worth offering, most natural first. When there are neural ones, the old robotic ones are left out. */
export function hindiVoices<V extends Pick<SpeechSynthesisVoice, 'name' | 'lang' | 'localService'>>(voices: V[]): V[] {
  const hi = voices.filter((v) => voiceScore(v) > 0).sort((a, b) => voiceScore(b) - voiceScore(a));
  const neural = hi.filter(isNeural);
  return neural.length ? neural : hi;
}
