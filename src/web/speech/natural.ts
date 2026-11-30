// Makes the spoken lines sound like a person: conversational wording, one sentence at a time, and a
// slightly different tone for questions and amounts. The screen keeps the engine's exact read-back, and
// nothing here changes a name, a day or an amount.

export interface SpokenPart {
  text: string;
  rate: number;
  pitch: number;
  /** Silence after this part, in ms. */
  pause: number;
}

/** "राजू छुट्टी।" reads like a list; "राजू छुट्टी पर।" is how a munshi would say it. "सही है?" stays as it is: a "ना" at the end could be heard by the app's own mic as a no. */
export function conversational(text: string): string {
  return text
    .replace(/छुट्टी(?=\s*[,।])/g, 'छुट्टी पर')
    .replace(/([^,।\s][^,।]*), ([^,।]+?) एडवांस(?=\s*[,।])/g, '$1 को $2 का एडवांस')
    .replace(/([^,।\s][^,।]*), ([^,।]+?) का भुगतान(?=\s*[,।])/g, '$1 को $2 का भुगतान')
    .replace(/^([^,।]+ दिन), ([^,।]+) रोज़, ([^,।]+)।/, '$1 का काम, $2 रोज़ के हिसाब से, कुल $3 रुपये।')
    .replace(/एडवांस ([^,।]+) कटा।/g, 'इसमें से $1 एडवांस कटा।')
    .replace(/भुगतान ([^,।]+) कटा।/g, 'और $1 भुगतान कटा।')
    .replace(/(^|\s)देना है ([^,।]+)।/g, '$1तो अब देना है, $2 रुपये।');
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
