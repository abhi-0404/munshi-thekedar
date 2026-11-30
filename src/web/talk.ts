// The conversation around the entries: questions it can answer, and a useful next step when a line was not enough.
// Rules only, no LLM. Nothing here ever saves anything.
import { jaroWinkler, numberToHindiWords, phoneticKey } from '../engine/index.ts';
import type { Engine, ParseResult, Worker } from '../engine/types.ts';
import type { Card } from './cards.ts';
import type { VerticalAsk } from './memory.ts';
import { plain, usable } from './speech/hear.ts';

export type Ask = 'hello' | 'help' | 'thanks' | 'absent' | 'present' | 'left' | 'advance' | 'crew' | 'whose-hisaab' | 'total' | 'day' | 'time' | 'you' | 'outside';

/** A question about one worker: "Raju aaya kya?", "Raju ka rate?". */
export interface About {
  ask: 'status' | 'rate' | VerticalAsk;
  workerId: string;
}

const has = (t: string, words: string[]) => words.some((w) => ` ${t} `.includes(` ${w} `));

/** A question or a greeting, in Hindi script or Roman. Null when it is neither. */
export function askOf(text: string): Ask | null {
  const t = plain(text);
  const who = has(t, ['कौन', 'kaun', 'kon', 'who', 'किसने', 'किस', 'किसकी', 'kisne', 'kiski', 'किसको', 'kisko']);
  const many = has(t, ['कितने', 'कितना', 'kitne', 'kitna', 'how many']);
  const off = has(t, ['छुट्टी', 'chhutti', 'chutti', 'नहीं आया', 'नहीं आए', 'नहीं आये', 'nahi aaya', 'nahi aaye', 'absent', 'एब्सेंट', 'गैरहाजिर', 'missing']);
  const ask = who || many || has(t, ['क्या', 'kya', 'what', 'कब', 'kab', 'when', 'क्यों', 'kyon', 'why', 'कैसे', 'kaise', 'how', 'कहाँ', 'कहां', 'kahan', 'where']);
  if (has(t, ['कौन हो', 'kaun ho', 'who are you', 'नाम क्या', 'तुम्हारा नाम', 'आपका नाम', 'your name', 'tumhara naam'])) return 'you';
  if (has(t, ['तारीख', 'tarikh', 'date', 'कौन सा दिन', 'kaun sa din', 'which day', 'what day'])) return 'day';
  if (has(t, ['टाइम', 'time', 'बजे', 'baje', 'समय', 'samay']) && ask) return 'time';
  if (many && has(t, ['कुल', 'total', 'टोटल', 'सबका', 'sabka', 'सबको', 'sabko', 'all', 'पूरा', 'kul']) && has(t, ['देना', 'dena', 'पैसा', 'पैसे', 'paisa', 'paise', 'हिसाब', 'hisaab', 'pay', 'बना'])) return 'total';
  if (has(t, ['सबका हिसाब', 'sabka hisaab', 'कुल हिसाब', 'टोटल हिसाब', 'total hisaab', 'इस हफ्ते का हिसाब', 'इस हफ़्ते का हिसाब', 'is hafte ka hisaab'])) return 'total';
  if ((who || many) && has(t, ['बाकी', 'बाक़ी', 'baaki', 'baki', 'बचा', 'बचे', 'left', 'नहीं लगी', 'nahi lagi'])) return 'left';
  if (who || many) {
    if (has(t, ['एडवांस', 'advance', 'उधार', 'udhaar'])) return 'advance';
    if (off) return 'absent';
    if (has(t, ['मजदूर', 'mazdoor', 'workers', 'crew', 'क्रू']) && many) return 'crew';
    if (has(t, ['आया', 'आए', 'आये', 'aaya', 'aaye', 'came', 'present', 'प्रेजेंट', 'हाजिर'])) return 'present';
  }
  if (has(t, ['क्या कर सकते', 'क्या करते', 'kya kar sakte', 'kya karte', 'what can you', 'मदद', 'madad', 'help', 'हेल्प', 'कैसे बोलूं', 'कैसे बोलना', 'kaise bolu', 'क्या बोलूं', 'kya bolu'])) return 'help';
  if (has(t, ['हिसाब', 'hisaab', 'hisab'])) return 'whose-hisaab';
  if (has(t, ['धन्यवाद', 'शुक्रिया', 'थैंक यू', 'थैंक्यू', 'thank you', 'thanks', 'dhanyavad', 'shukriya'])) return 'thanks';
  if (has(t, ['हेलो', 'हैलो', 'हलो', 'हाय', 'नमस्ते', 'नमस्कार', 'राम राम', 'hello', 'hi', 'namaste', 'hey'])) return 'hello';
  return ask ? 'outside' : null;
}

/** "राजू आया क्या?" asks, it does not mark Raju present. Null unless it is clearly a question about one known worker. */
export function aboutOf(engine: Pick<Engine, 'parse'>, roster: Worker[], text: string): About | null {
  const t = plain(text);
  const rate = has(t, ['रेट', 'rate', 'दिहाड़ी', 'dihadi', 'मजदूरी', 'mazdoori']) && !/\d/.test(t);
  const parsed = engine.parse(text, roster);
  const entry = entryLike(parsed);
  const asks = kyaForm(t) || (/[?？]\s*$/.test(text) && !entry);
  const when = has(t, ['कब', 'kab', 'when']);
  const last = has(t, ['आखिरी', 'आख़िरी', 'aakhri', 'last']);
  const count = has(t, ['कितने', 'कितना', 'kitne', 'kitna', 'how many', 'how much']);
  const money = has(t, ['एडवांस', 'advance', 'उधार', 'udhaar']);
  const over: VerticalAsk | null =
    parsed.query && count && has(t, ['बाकी', 'baaki', 'baki', 'बकाया', 'bakaya']) && !has(t, ['हिसाब', 'hisaab', 'हफ्ते', 'hafte']) ? 'balance'
    : entry || /\d/.test(t) ? null
    : money && (when || last) ? 'last-advance'
    : count && has(t, ['दिन', 'din', 'days']) ? 'month'
    : (has(t, ['बकाया', 'bakaya', 'balance', 'बैलेंस']) && !has(t, ['दिया', 'दिए', 'diya', 'diye'])) || (has(t, ['बाकी', 'baaki', 'baki']) && count) ? 'balance'
    : when ? 'last-seen'
    : null;
  if (!asks && !rate && !over) return null;
  const bare = t.replace(/^(क्या|kya|did|is|was) /, '').replace(/ (क्या|kya)$/, '');
  const words = bare.split(' ');
  // the shortest start of the line that names exactly one worker
  for (let n = 1; n <= Math.min(2, words.length); n++) {
    for (let i = 0; i + n <= words.length; i++) {
      const r = engine.parse(`${words.slice(i, i + n).join(' ')} आया`, roster);
      const named = r.actions.filter((a) => a.kind === 'attendance' && !a.implicit);
      if (named.length === 1 && r.actions.length === 1 && !r.ambiguities.length && r.confidence >= 0.9) return { ask: rate ? 'rate' : (over ?? 'status'), workerId: named[0]!.workerId };
    }
  }
  return null;
}

const kyaForm = (t: string) => /^(क्या|kya|did|is|was|are|were) /.test(t) || / (क्या|kya)$/.test(t);

/** More than "somebody came": money, a half day, several people, a whole crew or a hisaab query. A "?" added by dictation must not swallow it. */
function entryLike(r: ParseResult): boolean {
  return (
    !!r.query ||
    r.ambiguities.length > 0 ||
    r.actions.length > 1 ||
    r.actions.some((a) => a.kind !== 'attendance' || a.days !== 1 || a.implicit === true)
  );
}

/** A yes/no question by its shape: "kya ... aaye?", "... aaye kya". Never an entry, even when it names several people. */
export function isQuestion(engine: Pick<Engine, 'parse'>, roster: Worker[], text: string): boolean {
  return kyaForm(plain(text)) || (/[?？]\s*$/.test(text) && !entryLike(engine.parse(text, roster)));
}

const nameHi = (w: Worker) => (w.nameHi ?? w.name).split(' ')[0]!;

function list(cards: Card[]): string {
  const names = cards.slice(0, 5).map((c) => nameHi(c.worker));
  return names.join(', ') + (cards.length > 5 ? ` और ${cards.length - 5} लोग` : '');
}

const STATUS_HI: Record<Card['status'], string> = { unmarked: 'की हाज़िरी अभी नहीं लगी', absent: 'छुट्टी पर', half: 'आधा दिन', full: 'पूरा दिन', dedh: 'डेढ़ दिन', double: 'डबल' };

export function answerAbout(about: About, cards: Card[]): string {
  const c = cards.find((x) => x.worker.id === about.workerId);
  if (!c) return 'ये नाम क्रू में नहीं मिला।';
  if (about.ask !== 'status' && about.ask !== 'rate') return '';
  if (about.ask === 'rate') return `${nameHi(c.worker)} का रेट ${numberToHindiWords(c.worker.dailyRate)} रुपये रोज़।`;
  const money = c.advance ? `, एडवांस ${numberToHindiWords(c.advance)} रुपये` : '';
  return c.status === 'unmarked' ? `${nameHi(c.worker)} ${STATUS_HI.unmarked}${money}।` : `आज ${nameHi(c.worker)} ${STATUS_HI[c.status]}${money}।`;
}

const DAYS_HI = ['रविवार', 'सोमवार', 'मंगलवार', 'बुधवार', 'गुरुवार', 'शुक्रवार', 'शनिवार'];
const MONTHS_HI = ['जनवरी', 'फ़रवरी', 'मार्च', 'अप्रैल', 'मई', 'जून', 'जुलाई', 'अगस्त', 'सितंबर', 'अक्टूबर', 'नवंबर', 'दिसंबर'];

/** The answer, in Hindi, from today's saved cards. `total` is what the whole crew is owed for the last 7 days. */
export function answer(ask: Ask, cards: Card[], now: Date = new Date(), total = 0): string {
  const marked = cards.filter((c) => c.days !== null);
  const came = cards.filter((c) => (c.days ?? 0) > 0);
  const off = cards.filter((c) => c.days === 0);
  const adv = cards.filter((c) => c.advance > 0);
  const none = 'आज अभी किसी की हाज़िरी नहीं लगी।';
  switch (ask) {
    case 'hello':
      return 'नमस्ते! आज की हाज़िरी बोलिए, जैसे: आज सब आए, बस राजू छुट्टी पे है।';
    case 'help':
      return 'आप हाज़िरी, एडवांस या हिसाब बोल सकते हैं। जैसे: राजू आधा दिन। रमेश को पाँच सौ एडवांस। रमेश कुमार का हिसाब।';
    case 'thanks':
      return 'जी, और कुछ हो तो बोलिए।';
    case 'crew':
      return `आपकी क्रू में ${cards.length} लोग हैं।`;
    case 'absent':
      if (!marked.length) return none;
      return off.length ? `आज ${list(off)} छुट्टी पर।` : 'आज कोई छुट्टी पर नहीं।';
    case 'present':
      if (!marked.length) return none;
      return came.length > 5 ? `आज ${came.length} लोग आए${off.length ? `, ${list(off)} छुट्टी पर` : ''}।` : came.length ? `आज ${list(came)} आए।` : 'आज कोई नहीं आया।';
    case 'advance':
      return adv.length ? `आज का एडवांस: ${adv.slice(0, 5).map((c) => `${nameHi(c.worker)} ${numberToHindiWords(c.advance)} रुपये`).join(', ')}।` : 'आज किसी को एडवांस नहीं दिया।';
    case 'left': {
      const left = cards.filter((c) => c.days === null);
      return left.length ? (left.length > 5 ? `${left.length} लोगों की हाज़िरी बाकी है।` : `${list(left)} की हाज़िरी बाकी है।`) : 'सबकी हाज़िरी लग गई।';
    }
    case 'total':
      return `इस हफ्ते सबको मिलाकर ${numberToHindiWords(Math.max(0, Math.round(total)))} रुपये देने हैं।`;
    case 'day':
      return `आज ${DAYS_HI[now.getDay()]}, ${numberToHindiWords(now.getDate())} ${MONTHS_HI[now.getMonth()]}।`;
    case 'time':
      return `अभी ${numberToHindiWords(now.getHours() % 12 || 12)} बजकर ${numberToHindiWords(now.getMinutes())} मिनट हुए हैं।`;
    case 'you':
      return 'मैं मुंशी हूँ। आपकी क्रू की हाज़िरी, एडवांस और हिसाब रखता हूँ।';
    case 'outside':
      return 'ये मुझे नहीं पता। मैं हाज़िरी, एडवांस और हिसाब देखता हूँ। पूछिए: आज कौन नहीं आया?';
    case 'whose-hisaab':
      return 'किसका हिसाब? नाम बोलिए, जैसे: रमेश कुमार का हिसाब।';
  }
}

/** Why a line could not be used and what to say next. */
export interface Hint {
  kind: 'unknown-name' | 'who' | 'what-about' | 'how-much' | 'example';
  /** Spoken and shown, in Hindi. */
  say: string;
  /** The name to add to the crew. */
  name?: string;
  /** A crew member whose name sounds close: "Raju hi hai" teaches the new spelling. */
  maybe?: { id: string; name: string };
  /** The line to complete with the next words ("राजू" + "आधा दिन"). */
  partial?: string;
}

const NOT_NAMES = new Set('मुझे मैं मैंने हम हमें हमको वो वह ये यह उस उसको उसने इसको आप तुम तू आज कल परसों mujhe main maine hum wo woh ye us usko isko aap tum aaj kal parso i me he she it they you'.split(' '));

const MONEY = /(पैसे|पैसा|रुपए|रुपये|रुपया|एडवांस|advance|paise|paisa|rupaye|rupees|udhaar|उधार)/i;

export function hintFor(engine: Pick<Engine, 'parse'>, roster: Worker[], text: string, result: ParseResult, low: number): Hint {
  const bare = plain(text);
  const known = roster[0]?.name.split(' ')[0] ?? '';
  const name = result.unknownNames[0];
  if (name && known) {
    const words = bare.split(' ');
    const heard = words.find((w, i) => !NOT_NAMES.has(w) && usable(engine.parse(words.map((x, k) => (k === i ? known : x)).join(' '), roster), low));
    if (heard) {
      const key = phoneticKey(name.toLowerCase());
      const ranked = roster
        .map((w) => ({ w, score: jaroWinkler(key, phoneticKey(w.name.split(' ')[0]!.toLowerCase())) }))
        .sort((x, y) => y.score - x.score);
      const near = ranked[0];
      // two close names (two Rameshes): offering one of them would teach it to the wrong person
      const tie = !!near && !!ranked[1] && near.score - ranked[1].score < 0.03;
      const maybe = near && !tie && near.score >= 0.75 ? { id: near.w.id, name: near.w.name } : undefined;
      return { kind: 'unknown-name', say: maybe ? `${heard} नाम नहीं मिला। क्या ये ${nameHi(near!.w)} है?` : `${heard} आपकी क्रू में नहीं है। जोड़ना हो तो नीचे दबाइए।`, name, ...(maybe ? { maybe } : {}) };
    }
  }
  const short = bare.split(' ').length <= 5;
  // A known name with nothing said about it: the same words plus "came" would make sense.
  if (short) {
    const probe = engine.parse(`${bare.replace(/ (का|की|को|ने|ka|ki|ko|ne)$/, '')} आया`, roster);
    const named = probe.actions.some((a) => a.kind === 'attendance' && !a.implicit) || probe.ambiguities.length > 0;
    if (usable(probe, low) && named && !MONEY.test(bare)) {
      const w = roster.find((x) => x.id === probe.actions.find((a) => a.kind === 'attendance' && !a.implicit)?.workerId);
      return { kind: 'what-about', say: `${w ? nameHi(w) : 'उस'} का क्या लिखूँ? पूरा दिन, आधा दिन, छुट्टी या एडवांस?`, partial: bare.replace(/ (का|की|को|ने|ka|ki|ko|ne)$/, '') };
    }
  }
  if (MONEY.test(bare) && !/\d/.test(bare)) {
    const probe = engine.parse(bare.replace(MONEY, '500 रुपए $1'), roster);
    if (usable(probe, low)) return { kind: 'how-much', say: 'कितने रुपये?', partial: bare };
  }
  return { kind: 'example', say: 'ये साफ़ नहीं हुआ। ऐसे बोलिए: राजू आधा दिन।' };
}

/** The earlier half-line completed with the new words, or null when together they still make no sense. */
export function completed(engine: Pick<Engine, 'parse'>, roster: Worker[], partial: string, text: string, low: number): string | null {
  const next = plain(text);
  // The new words must only say what happened. Any name in them (known or not) makes it a line of its own: joining
  // "राजू" with "अभिषेक आया" would mark the wrong person.
  const alone = engine.parse(next, roster);
  if (alone.unknownNames.length || alone.actions.some((a) => a.kind !== 'attendance' || !a.implicit) || alone.ambiguities.length) return null;
  if (next.split(' ').some((w) => !NOT_NAMES.has(w) && engine.parse(`${w} आया`, roster).unknownNames.length > 0)) return null;
  const tries = [`${partial} ${next}`];
  if (MONEY.test(partial)) tries.unshift(partial.replace(MONEY, /\d|सौ|हजार|हज़ार|sau|hazaar/.test(next) ? `${next} रुपए $1` : `${next} $1`));
  else tries.push(`${partial} को ${next}`);
  const before = engine.parse(`${partial} आया`, roster).actions.length;
  return (
    tries.find((t) => {
      const r = engine.parse(t, roster);
      return usable(r, low) && r.confidence >= 0.8 && !r.unknownNames.length && r.actions.filter((a) => a.kind !== 'attendance' || !a.implicit).length <= Math.max(1, before);
    }) ?? null
  );
}
