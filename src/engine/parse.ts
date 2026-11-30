// Rules parser: a Hinglish (Roman, Devanagari or mixed) utterance -> attendance, advances, payments, queries.
// Left to right scan over normalised tokens. Names collect as "pending" until a status or an amount arrives.

import type { Action, Ambiguity, Correction, Days, ParseResult, Query, Worker } from './types.ts';
import { HARD, SOFT, RS, isBoundary, isFiller, phoneticKey, tokenize } from './normalize.ts';
import { isAadhaToken, isDedhToken, isMultiplierToken, isNumberToken, parseNumberAt } from './numbers.ts';
import { absentPhraseLength, isCameToken, isNahiToken, makeCorrection, matchCue } from './corrections.ts';
import { buildIndex, matchNameAt } from './roster.ts';
import type { NameMatch } from './roster.ts';
import { DAY_WORDS, analyseDays, futureToPresent, saysPast } from './days.ts';
import type { TraceSpan } from './days.ts';

const K = phoneticKey;
const ks = (words: string[]): Set<string> => new Set(words.map(K));

// ---------------------------------------------------------------------------
// Lexicon
// ---------------------------------------------------------------------------

const NAHI = ['nahi', 'nahin', 'nahee', 'नहीं', 'नही', 'na', 'naa'];
const CAME = [
  'aaya', 'aaye', 'aayi', 'aya', 'aye', 'ayi', 'आया', 'आये', 'आए', 'आई', 'aae', 'aai', 'aayee', 'hazir', 'haazir', 'हाज़िर', 'हाजिर', 'present',
  'aata', 'aate', 'aati', 'prejent', 'prezent', 'उपस्थित', 'upasthit', 'प्रेजेंट', 'प्रेज़ेंट',
];
const GAYE = ['gaye', 'gaya', 'gayi', 'gae', 'gai', 'gye', 'गए', 'गये', 'गया', 'गई'];
const HAZRI = [
  'hazri', 'hazari', 'hajri', 'hajiri', 'hazeri', 'hazree', 'haazri', 'haziri', 'hazaree', 'हाज़री', 'हाजिरी', 'हाज़िरी', 'हाजरी', 'hazri',
];
const DIN = ['din', 'दिन', 'day', 'days', 'shift', 'shifts'];
const POORA = ['poora', 'pura', 'poori', 'puri', 'पूरा', 'पुरा', 'पूरी', 'puraa'];

const HAZRI_KEYS = ks(HAZRI);
const DIN_KEYS = ks(DIN);

interface StatusPattern {
  seq: Set<string>[];
  days: Days;
  guard?: 'noMult' | 'aayaNahi';
  /** Plain "aaya / present": says nothing about how long, so a later "aadha din" refines it. */
  generic?: boolean;
}

function pat(days: Days, guard: StatusPattern['guard'], ...elems: Array<string | string[]>): StatusPattern {
  return { seq: elems.map((e) => ks(Array.isArray(e) ? e : [e])), days, guard };
}

const STATUS_PATTERNS: StatusPattern[] = [
  pat(0, undefined, NAHI, ['aa', 'आ'], GAYE),
  pat(0, undefined, NAHI, CAME),
  pat(0, 'aayaNahi', CAME, ['hi', 'ही'], NAHI),
  pat(0, 'aayaNahi', CAME, NAHI),
  pat(0, undefined, ['did', 'didn', 'could', 'couldn'], ['not', 't'], ['come', 'came']),
  pat(0, undefined, ["isn't", 'isnt', "aren't", "won't", 'wont', "haven't", 'hasnt', "hadn't", "didn't", 'didnt', "wasn't", 'wasnt', "couldn't", 'couldnt', "hasn't", 'hasnt', 'never', 'not'], ['come', 'came', 'present', 'here']),
  pat(0, undefined, ['gair', 'ghair', 'gayr'], ['hazir', 'haazir', 'हाज़िर']),
  pat(0, undefined, ['hazir', 'haazir', 'हाज़िर'], NAHI),
  pat(0, undefined, ['gayab', 'gaayab', 'गायब', 'ghayab']),
  pat(0, undefined, ['chhutti', 'chutti', 'chhuti', 'छुट्टी', 'chhutty', 'chuti']),
  pat(0, undefined, ['absent', 'ab-sent', 'अबसेंट', 'एब्सेंट', 'ऐब्सेंट', 'अनुपस्थित', 'anupasthit', 'गैरहाजिर']),
  pat(0, undefined, ['leave', 'लीव', 'off', 'ऑफ']),
  pat(1.5, undefined, ['dedh', 'derh', 'dedha', 'डेढ़', 'डेढ'], HAZRI),
  pat(1.5, undefined, ['dedh', 'derh', 'dedha', 'डेढ़', 'डेढ'], DIN),
  pat(1.5, 'noMult', ['dedh', 'derh', 'dedha', 'डेढ़', 'डेढ']),
  pat(2, undefined, ['do', 'दो', 'doo'], HAZRI),
  pat(2, undefined, ['double', 'doubel', 'dabal', 'डबल'], HAZRI),
  pat(2, undefined, ['double', 'doubel', 'dabal', 'डबल']),
  pat(1, undefined, ['ek', 'एक'], HAZRI),
  pat(1, undefined, POORA, DIN),
  pat(1, undefined, ['full', 'फुल', 'फूल'], DIN),
  pat(1, undefined, ['full', 'फुल', 'फूल']),
  pat(1, undefined, POORA),
  pat(0.5, undefined, ['aadha', 'adha', 'aadhe', 'आधा', 'आधी', 'आधे', 'aadhi', 'adhi'], DIN),
  pat(0.5, undefined, ['aadhi', 'adhi', 'आधी'], HAZRI),
  pat(0.5, undefined, ['half', 'haaf', 'haf', 'हाफ', 'हॉफ'], DIN),
  pat(0.5, undefined, ['half', 'haaf', 'haf', 'हाफ', 'हॉफ'], ['de', 'डे']),
  pat(0.5, undefined, ['half', 'haaf', 'haf', 'हाफ', 'हॉफ']),
  pat(0.5, 'noMult', ['aadha', 'adha', 'aadhe', 'आधा', 'आधी', 'आधे', 'aadhi', 'adhi']),
  { ...pat(1, undefined, ['aa', 'आ'], GAYE), generic: true },
  { ...pat(1, undefined, CAME), generic: true },
  { ...pat(1, undefined, ['came', 'come']), generic: true },
  { ...pat(1, undefined, HAZRI), generic: true },
].sort((a, b) => b.seq.length - a.seq.length);

export interface StatusMatch {
  days: Days;
  end: number;
  generic: boolean;
}

const EN_DAY_WORDS = new Set(['day', 'days', 'shift', 'shifts']);

/** English dictation: "one and a half days", "1 and a half day", "one day", "two days" (not "two days ago"). */
function englishDaysAt(tokens: string[], i: number): StatusMatch | null {
  const n = tokens[i];
  const base = n === 'one' || n === '1' ? 1 : n === 'two' || n === '2' ? 2 : 0;
  if (!base) return null;
  let j = i + 1;
  let days: Days = base === 1 ? 1 : 2;
  if (base === 1 && tokens[j] === 'and') {
    let k = j + 1;
    if (tokens[k] === 'a') k++;
    if (tokens[k] !== 'half') return null;
    days = 1.5;
    j = k + 1;
  }
  const d = tokens[j];
  if (d === undefined || !EN_DAY_WORDS.has(d)) return null;
  if (tokens[j + 1] === 'ago') return null;
  return { days, end: j + 1, generic: false };
}

/** Attendance word or phrase at token i ("poora din", "nahi aaya", "dedh hazri", "chhutti"). */
export function matchStatusAt(tokens: string[], i: number): StatusMatch | null {
  if (tokens[i] === 'of' || tokens[i] === 'at') return null; // same keys as "off" and "aata"
  const en = englishDaysAt(tokens, i);
  if (en) return en;
  // "1.5 hazri", "2 hazri", "1 din": a plain number of days
  const first = tokens[i];
  if (first !== undefined && /^\d+(\.\d+)?$/.test(first) && tokens[i + 1] !== undefined && (HAZRI_KEYS.has(K(tokens[i + 1]!)) || DIN_KEYS.has(K(tokens[i + 1]!)))) {
    const v = Number(first);
    if (v === 0.5 || v === 1 || v === 1.5 || v === 2) return { days: v, end: i + 2, generic: false };
  }
  for (const p of STATUS_PATTERNS) {
    if (i + p.seq.length > tokens.length) continue;
    let ok = true;
    for (let j = 0; j < p.seq.length; j++) {
      const t = tokens[i + j];
      if (t === undefined || isBoundary(t) || !/^[a-z]/.test(t) || !p.seq[j]!.has(K(t))) {
        ok = false;
        break;
      }
    }
    if (!ok) continue;
    const end = i + p.seq.length;
    if (p.guard === 'noMult') {
      const nx = tokens[end];
      if (isMultiplierToken(nx)) continue;
      // "aadha ghanta", "dedh kilo": a quantity of something else
      if (nx !== undefined && !isBoundary(nx) && UNIT_AFTER_NUMBER.has(K(nx)) && K(nx) !== K('din')) continue;
    }
    if (p.guard === 'aayaNahi') {
      // "Raju aaya nahi" = absent, but "aaya nahi nahi poora din" / "aaya nahi aadha din" is a correction.
      const nx = tokens[end];
      if (nx !== undefined && !isBoundary(nx)) {
        if (isNahiToken(nx)) continue;
        if (matchStatusAt(tokens, end) || parseNumberAt(tokens, end)) continue;
      }
    }
    // "chhutti mangte hain", "chhutti ke baad": talk about a holiday, not a day off
    if (p.days === 0 && (/^(maa?ng|chah)/.test(tokens[end] ?? '') || /^(ke|baad)$/.test(tokens[end] ?? ''))) continue;
    return { days: p.days, end, generic: p.generic === true };
  }
  return null;
}

const ADVANCE_KW = ks([
  'advance', 'advans', 'adwance', 'एडवांस', 'अडवांस', 'edvans', 'udhaar', 'udhar', 'uddhar', 'उधार', 'kharchi', 'kharcha', 'खर्ची', 'खर्चा',
  'peshgi', 'adv', 'loan',
]);
const PAYMENT_KW = ks([
  'payment', 'pement', 'paymant', 'पेमेंट', 'bhugtan', 'bhugtaan', 'भुगतान', 'paid', 'pay', 'salary', 'tankhwah', 'tankha',
  'mazdoori', 'मज़दूरी', 'settle', 'settlement', 'chukaya', 'chukta',
]);
/** "Raju ne 500 liya", "Raju took 500": the worker took it, an advance when no other word says what it is. */
const TOOK = ks(['took', 'liya', 'lia', 'liye', 'लिया', 'लिए', 'लिये']);
const NOT_GIVEN = ks([
  'chahiye', 'chahie', 'chaahiye', 'चाहिए', 'चाहिये', 'maang', 'maanga', 'maange', 'maangta', 'माँग', 'मांग', 'wants', 'want', 'wanted', 'asked', 'asking',
  'needs', 'need',
]);
const NEGATIONS = /^(not|never|cannot|neither|nor|didnt|wasnt|isnt|hasnt|havent|wont|dont|.*n't)$/;
const WEAK_PAY = ks(['gave', 'give', 'given', 'diya', 'diye', 'दिया', 'दिये', 'दिए', 'dediya', 'dediye']);
const HISAAB = ks(['hisaab', 'hisab', 'हिसाब', 'payslip', 'slip', 'statement']);
const SUMMARY = ks(['summary', 'summry', 'samari', 'समरी', 'saransh', 'सारांश', 'samary', 'sammary']);
const KITNE = ks(['kitne', 'kitna', 'kitni', 'कितने']);
const PERIOD_WEEK = ks(['hafte', 'hafta', 'haftey', 'हफ्ते', 'हफ़्ता', 'हफ्ता', 'week', 'weekly', 'saptah']);
const PERIOD_TODAY = ks(['aaj', 'today', 'आज']);
const PERIOD_ALL = ks(['poora', 'pura', 'poori', 'saara', 'sara', 'total', 'all', 'kul', 'overall', 'abtak', 'पूरा', 'सारा', 'टोटल', 'sabhi']);
const EXCEPT_WORDS = ks(['एक्सेप्ट', 'chhod', 'chod', 'chhodke', 'chodke', 'siva', 'sivaa', 'apart', 'छोड़', 'छोड़के', 'सिवा', 'except', 'chhodkar', 'chodkar', 'alawa', 'alaawa', 'siwaye', 'sivay', 'sivaay', 'bina', 'without', 'excluding', 'छोड़कर', 'अलावा', 'सिवाय', 'bas', 'sirf', 'केवल', 'बस', 'only']);
/** At the start of a list of names: "sirf Raju aur Suresh aaye" = only these came. */
const ONLY_WORDS = ks(['sirf', 'bas', 'keval', 'केवल', 'सिर्फ', 'बस', 'only', 'just']);
const ONLY_HI = ks(['hi', 'ही']);
/** After a name: "Raju ko chhodkar sab aaye", "Raju ke alawa sab aaye". The names before it are the exceptions. */
const POST_EXCEPT = ks(['chhod', 'chod', 'chhodke', 'chodke', 'chhodkar', 'siva', 'sivaa', 'छोड़', 'छोड़के', 'छोड़', 'सिवा', 'chhodkar', 'chodkar', 'alawa', 'alaawa', 'siwaye', 'sivay', 'sivaay', 'bina', 'छोड़कर', 'अलावा', 'सिवाय', 'बिना']);
const ALL_WORDS = ks(['sab', 'sabhi', 'saare', 'sare', 'sabko', 'everyone', 'everybody', 'all', 'ऑल', 'baaki', 'baki', 'baakee', 'rest', 'सब', 'सभी', 'सारे', 'बाकी', 'sabki', 'sabka']);
const ALL_SKIP = ks([
  'koi', 'koyi', 'कोई', 'time', 'se', 'ki', 'ka',
  'log', 'logon', 'ne', 'bhi', 'aaj', 'ko', 'hain', 'hai', 'the', 'ho', 'today', 'are', 'were', 'is', 'ke', 'sab', 'sabhi', 'saare', 'mazdoor',
  'mazdooron', 'sathi', 'wale', 'hum', 'kaam', 'workers', 'worker', 'worked', 'a', 'was', 'has', 'have', 'of', 'them', 'else', 'team', 'pe', 'par', 'karne', 'लोग', 'लोगों', 'ने', 'भी', 'आज', 'हैं', 'है', 'थे', 'मज़दूर', 'kal', 'people',
]);
const UNIT_AFTER_NUMBER = ks([
  'log', 'logon', 'aadmi', 'aadmiyon', 'admi', 'mazdoor', 'mazdooron', 'baje', 'bajke', 'ghante', 'ghanta', 'minute', 'minat', 'mins',
  'tarikh', 'tareekh', 'taareekh', 'din', 'dino', 'hafte', 'mahine', 'mahina', 'saal', 'kilo', 'bori', 'trolley', 'truck', 'gaadi', 'bag',
  'bags', 'people', 'men', 'workers', 'days', 'hours', 'hour', 'clock', 'mazdur', 'जन', 'लोग', 'बजे', 'दिन', 'घंटे', 'number', 'nambar',
  'tarah', 'baar', 'bar', 'page', 'ghar', 'room', 'floor', 'tola', 'meter', 'feet',
]);

/** Ordinary function words: never names, never "unknown name" candidates. */
const STOP = ks([
  'sent', 'left', 'early', 'home', 'sick', 'noon', 'handed',
  'ko', 'ka', 'ki', 'ke', 'ne', 'se', 'me', 'mein', 'men', 'mei', 'pe', 'par', 'per', 'hai', 'hain', 'hoon', 'ho', 'hu', 'tha', 'thi', 'the',
  'hua', 'hui', 'hue', 'raha', 'rahe', 'rahi', 'gaya', 'gayi', 'gaye', 'kiya', 'kiye', 'kar', 'karo', 'kare', 'karna', 'karke', 'de', 'dena',
  'aur', 'and', 'ya', 'or', 'bhi', 'bas', 'sirf', 'lekin', 'magar', 'aaj', 'kal', 'abhi', 'ab', 'yeh', 'ye', 'woh', 'wo', 'is', 'us', 'isko',
  'usko', 'iske', 'uske', 'wala', 'wale', 'wali', 'log', 'logon', 'sab', 'sabhi', 'saath', 'tak', 'liye', 'lie', 'liya', 'kaam', 'kya', 'kyun',
  'kab', 'kaun', 'kahan', 'kitna', 'kitne', 'kuch', 'koi', 'hum', 'main', 'mai', 'mera', 'meri', 'mere', 'tum', 'aap', 'apna', 'apni', 'unka',
  'unki', 'unke', 'iska', 'iski', 'dono', 'teeno', 'bahut', 'zyada', 'jyada', 'thoda', 'thodi', 'bilkul', 'a', 'are', 'was', 'were', 'today',
  'yesterday', 'tomorrow', 'of', 'on', 'at', 'in', 'for', 'with', 'by', 'please', 'pls', 'bhaiya', 'bhai', 'भाई', 'भइया', 'worked', 'saheb', 'sahab', 'sir', 'madam',
  'mazdoor', 'mazdooron', 'worker', 'workers', 'paise', 'paisa', 'rs', 'na', 'naa', 'wahi', 'jaise', 'jab', 'tab', 'agar', 'bhaiyya', 'saab',
  'the', 'to', 'that', 'this', 'it', 'he', 'she', 'they', 'his', 'her', 'came', 'come', 'gone', 'went', 'ghar', 'site', 'wahan', 'yahan', 'jo',
  'tha', 'rahega', 'rahenge', 'hoga', 'honge', 'kal', 'parso', 'phir', 'fir', 'aise', 'waise', 'sath', 'sang', 'mil', 'milega', 'kaise', 'kyunki',
  'kyu', 'isliye', 'jaldi', 'dhire', 'din', 'raat', 'subah', 'dopahar',
  'को', 'का', 'की', 'के', 'ने', 'से', 'में', 'पे', 'पर', 'है', 'हैं', 'था', 'थी', 'थे', 'हुआ', 'हुई', 'और', 'भी', 'बस', 'सिर्फ', 'लेकिन', 'आज',
  'कल', 'अभी', 'अब', 'ये', 'वो', 'इस', 'उस', 'वाला', 'वाले', 'वाली', 'लोग', 'सब', 'सभी', 'साथ', 'तक', 'लिए', 'काम', 'क्या', 'कुछ', 'कोई',
  'ही', 'तो', 'कर', 'किया', 'गया', 'गई', 'गये', 'रहा', 'रहे', 'रही',
  'bhool', 'bhul', 'likho', 'likhna', 'likhwana', 'likhna', 'likh', 'lagao', 'lagana', 'attendance', 'entry', 'late', 'bol', 'bola', 'boli', 'theek', 'chalo', 'chale',
]);

/** "sirf subah Raju aaya": only-words about the time of day, not about who came. */
const TIME_WORDS = ks(['subah', 'dopahar', 'shaam', 'raat', 'savere', 'abhi', 'baad', 'pehle', 'late', 'der', 'jaldi', 'thoda', 'thodi', 'kuch']);
const BHAI = ks(['bhai', 'भाई', 'bhaiya', 'bhaiyya']);
/** "abhi tak sirf Raju aaya": the day is still going on, so nobody is absent yet. */
const ABHI = ks(['abhi', 'अभी']);
const BAS = ks(['bas', 'बस']);
const DAY_LEAD = ks(['aaj', 'kal', 'parso', 'today', 'yesterday', 'आज', 'कल', 'परसों', 'bite', 'beete']);
const KI = ks(['ki', 'की']);
const SURNAMES = ks(['kumar', 'singh', 'lal', 'devi', 'bai', 'yadav', 'sharma', 'verma', 'patel', 'khan', 'ram', 'कुमार', 'सिंह', 'लाल', 'देवी', 'बाई', 'यादव', 'खान']);
const NOBODY_START = ks(['koi', 'koyi', 'कोई', 'ek']);
const NOBODY_NOUN = ks(['banda', 'bande', 'aadmi', 'admi', 'mazdoor', 'insaan', 'worker', 'one', 'person']);
const WORK_WORDS = ks(['kaam', 'kam', 'site', 'काम']);
const BAND = ks(['band', 'bandh', 'बंद']);
const NOBODY_FILL = ks(['bilkul', 'poora', 'pura']);
const STATE_VERBS = ks(['tha', 'thi', 'the', 'hai', 'hain', 'raha', 'rahi']);
const ALL_NOT_GROUP = ks(['baaki', 'baki', 'rest', 'बाकी', 'baakee']);
const IMPERATIVE_PREV = ks(['de', 'kar', 'le', 'bata', 'bhej', 'rakh', 'likh', 'dekh', 'ruk', 'sun']);
const BALANCE = ks(['baaki', 'baki', 'dena', 'dene', 'bakaya', 'bacha', 'balance', 'hua']);

const CUE_AND_MISC = ks(['matlab', 'sorry', 'actually', 'arre', 'arey', 'galti', 'mean', 'i', 'balki', 'no', 'wait', 'minute', 'ek', 'rupaye']);

const KNOWN = new Set<string>();
for (const s of [
  STOP, ADVANCE_KW, PAYMENT_KW, WEAK_PAY, HISAAB, SUMMARY, KITNE, PERIOD_WEEK, PERIOD_TODAY, PERIOD_ALL, EXCEPT_WORDS, ALL_WORDS, ALL_SKIP,
  UNIT_AFTER_NUMBER, CUE_AND_MISC,
]) for (const w of s) KNOWN.add(w);
for (const p of STATUS_PATTERNS) for (const set of p.seq) for (const w of set) KNOWN.add(w);
for (const w of DAY_WORDS) KNOWN.add(w);

function isKnownWord(token: string): boolean {
  return KNOWN.has(K(token)) || isNumberToken(token) || isFiller(token) || isNahiToken(token) || isCameToken(token);
}

// ---------------------------------------------------------------------------
// Parser state
// ---------------------------------------------------------------------------

type Subject =
  | { t: 'w'; worker: Worker; score: number }
  | { t: 'a'; heard: string; cands: Worker[] }
  | { t: 'u'; heard: string };

interface Slot {
  type: 'att' | 'money';
  subject: Subject | null;
  days?: Days;
  amount?: number;
  kind: 'advance' | 'payment' | null;
  weak: boolean;
  /** Attendance only: said as a bare "aaya / present" (no day count, no "nahi aaya"). */
  generic?: boolean;
  sentence: number;
  /** Token index where the value ended (used to attach dangling slots to a following name). */
  endIdx: number;
  corr?: { from: number; to: number; cue: string };
}

type RestKind = 'all' | 'rest' | 'only' | 'none' | 'band';

interface Pending {
  subject: Subject;
  exceptMode: boolean;
  bound: boolean;
  idx: number;
  /** Followed by "ne": the one who did it ("Raju ne Suresh ko 500 diye"), not who got it. */
  agent: boolean;
  /** Followed by "ko": the one who got it. */
  taker?: boolean;
}

function subjectKey(s: Subject): string {
  if (s.t === 'w') return 'w:' + s.worker.id;
  if (s.t === 'a') return 'a:' + K(s.heard);
  return 'u:' + K(s.heard);
}

function capitalise(s: string): string {
  return s ? s[0]!.toUpperCase() + s.slice(1) : s;
}

function makeSubject(m: NameMatch): Subject {
  if (m.candidates.length === 1) return { t: 'w', worker: m.candidates[0]!.worker, score: m.score };
  return { t: 'a', heard: m.heard, cands: m.candidates.map((c) => c.worker) };
}

function periodOf(tokens: string[]): 'week' | 'today' | 'all' {
  if (tokens.some((t) => PERIOD_WEEK.has(K(t)))) return 'week';
  if (tokens.some((t) => PERIOD_TODAY.has(K(t)))) return 'today';
  if (tokens.some((t) => PERIOD_ALL.has(K(t)))) return 'all';
  return 'week';
}

// ---------------------------------------------------------------------------
// parse()
// ---------------------------------------------------------------------------

interface Run {
  result: ParseResult;
  /** What was found where, for the day analysis (see days.ts). */
  trace: TraceSpan[];
}

function parseTokens(tokens: string[], roster: Worker[]): Run {
  const normalized = tokens.filter((t) => !isBoundary(t)).join(' ');
  const index = buildIndex(roster);
  const nameOpts = { reserved: isKnownWord };
  const used: boolean[] = tokens.map(() => false);
  const mark = (a: number, b: number) => {
    for (let x = a; x < b; x++) used[x] = true;
  };
  const done = (result: ParseResult): Run => ({ result, trace: [] });
  if (!tokens.some((t) => !isBoundary(t))) return done({ normalized, actions: [], ambiguities: [], unknownNames: [], confidence: 0 });

  // ---- Queries -----------------------------------------------------------
  let hisIdx = tokens.findIndex((t) => HISAAB.has(K(t)));
  if (hisIdx < 0 && tokens.some((t) => KITNE.has(K(t)))) hisIdx = tokens.findIndex((t) => BALANCE.has(K(t)));
  // English: "Ramesh Kumar's weekly account", "how much do I owe Ramesh" (with an amount it is an entry, not a question)
  if (hisIdx < 0 && !tokens.some((t) => /^\d/.test(t))) hisIdx = tokens.findIndex((t) => t === 'account' || t === 'owe' || t === 'owed');
  if (hisIdx >= 0) {
    const period = periodOf(tokens);
    let found: NameMatch | null = null;
    for (let i = 0; i < tokens.length && !found; i++) found = matchNameAt(tokens, i, index, nameOpts);
    if (found) {
      const query: Query =
        found.candidates.length > 1
          ? { kind: 'hisaab-ambiguous', heard: found.heard, candidateIds: found.candidates.map((c) => c.worker.id), period }
          : { kind: 'hisaab', workerId: found.candidates[0]!.worker.id, period };
      return done({ normalized, actions: [], ambiguities: [], unknownNames: [], query, confidence: found.score >= 0.95 ? 0.95 : 0.85 });
    }
    const unk = tokens.slice(0, hisIdx).find((t) => /^[a-z]{3,}$/.test(t) && !isKnownWord(t));
    return done({ normalized, actions: [], ambiguities: [], unknownNames: unk ? [capitalise(unk)] : [], confidence: 0.3 });
  }
  if (
    tokens.some((t) => SUMMARY.has(K(t))) ||
    (tokens.some((t) => KITNE.has(K(t))) && tokens.some((t, i) => matchStatusAt(tokens, i)?.days === 1 && !isBoundary(t)))
  ) {
    return done({ normalized, actions: [], ambiguities: [], unknownNames: [], query: { kind: 'summary-today' }, confidence: 0.9 });
  }

  // ---- Entries -----------------------------------------------------------
  const slots: Slot[] = [];
  const unknownNames: string[] = [];
  let sentence = 0;
  let pending: Pending[] = [];
  let corr: { cue: string } | null = null;
  let pendingKind: 'advance' | 'payment' | null = null;
  let pendingWeak = false;
  let lastSubject: Subject | null = null;
  let lastUnknown: { token: string; idx: number } | null = null;
  let exceptMode = false;
  /** The except word was "except / chhodkar" (its names are the exceptions), not "bas" (which opens a clause of its own). */
  let exceptStrict = false;
  /** Days given to everyone not named ("sab aaye" = 1, "baaki chhutti" / "koi nahi aaya" = 0); null = nobody is filled in. */
  let restFill: 0 | 1 | null = null;
  let restConflict = false;
  /** Where the "rest" came from: "baaki" needs somebody marked, "kaam band" must stand alone. */
  let restKind = 'all' as RestKind;
  let restPos = -1;
  /** Something was heard that cannot be trusted ("sab nahi aaye"): ask the user to repeat instead of saving a part. */
  let doubt = false;
  const looseNeg: string[] = [];
  const leftNames: Pending['subject'][] = [];
  /** Facts whose slot was later overwritten or refined, kept so the day analysis sees every one of them. */
  const extraSpans: TraceSpan[] = [];
  /** The rest of this sentence's days, so a name after "bas / except" that gets no status of its own gets the opposite. */
  let sentRest: 0 | 1 | null = null;
  /** "sirf Raju aur Suresh aaye": the sentence starts with an only-word, so a plain "aaye" means only those came. */
  let onlyArmed = false;
  const allSpans: number[] = [];
  const nameSpans: number[] = [];
  let unknownAfterName = false;
  let fuzzyHits = 0;
  /** The last name matched, to see a second one right next to it ("Deepak Kumar", "Kumar wala Ramesh"). */
  let prevName = null as NameMatch | null;
  let lastStatusEnd = -10;
  let lastStatusSlot: Slot | null = null;

  const exceptEnds = new Set<number>();
  const sentSlots = () => slots.filter((s) => s.sentence === sentence);
  const lastSlotOfType = (type: Slot['type']): Slot | undefined => {
    for (let x = slots.length - 1; x >= 0; x--) if (slots[x]!.type === type && slots[x]!.subject) return slots[x];
    return undefined;
  };
  const findSlot = (subj: Subject, type: Slot['type']): Slot | undefined => {
    const key = subjectKey(subj);
    for (let x = slots.length - 1; x >= 0; x--) {
      const s = slots[x]!;
      if (s.type === type && s.subject && subjectKey(s.subject) === key) return s;
    }
    return undefined;
  };
  const noteUnknown = (heard: string) => {
    const n = capitalise(heard);
    if (!unknownNames.includes(n)) unknownNames.push(n);
  };

  const setRest = (days: 0 | 1, kind: RestKind, pos: number, corrected = false) => {
    if (corrected) restConflict = false;
    else if (restFill !== null && restFill !== days) restConflict = true;
    restKind = kind;
    restPos = pos;
    restFill = days;
    sentRest = days;
  };

  const addAtt = (subj: Subject | null, days: Days, endIdx: number, generic = false): Slot => {
    if (subj) {
      const ex = findSlot(subj, 'att');
      if (ex) {
        extraSpans.push({ pos: ex.endIdx, kind: 'att', fact: true });
        ex.days = days; // repeated mention without a cue: last one wins
        ex.endIdx = endIdx;
        ex.generic = generic;
        return ex;
      }
    }
    const s: Slot = { type: 'att', subject: subj, days, kind: null, weak: false, generic, sentence, endIdx };
    slots.push(s);
    return s;
  };
  const addMoney = (subj: Subject | null, amount: number, endIdx: number): Slot => {
    const s: Slot = { type: 'money', subject: subj, amount, kind: pendingKind, weak: pendingWeak, sentence, endIdx };
    slots.push(s);
    return s;
  };
  const applyCorr = (slot: Slot, value: number, cue: string) => {
    const from = slot.type === 'att' ? slot.days! : slot.amount!;
    if (slot.type === 'att') slot.days = value as Days;
    else slot.amount = value;
    const c = makeCorrection<number>(from, value, cue);
    if (c) slot.corr = c;
    if (slot.subject) lastSubject = slot.subject;
  };

  /** Token index just after a pending name. */
  const nameEndOf = (p: Pending): number => nameSpans.find((e) => e > p.idx) ?? -1;

  const endSentence = () => {
    const mine = sentSlots();
    // dangling amounts attach to the last subject of the sentence ("Pappu ki dedh hazri aur 300 advance")
    // (only when a keyword said what it is; a bare number stays unattached)
    const unboundPending = pending.filter((p) => !p.bound);
    for (const s of mine) {
      if (s.type !== 'money' || s.subject || s.corr) continue;
      if (!s.kind && !s.weak) continue;
      if (lastSubject) s.subject = lastSubject;
      else if (unboundPending.length) s.subject = unboundPending[unboundPending.length - 1]!.subject;
    }
    // kinds
    const money = mine.filter((s) => s.type === 'money');
    money.forEach((s, ix) => {
      if (s.kind) return;
      if (s.weak) {
        s.kind = 'payment';
        return;
      }
      for (let b = ix - 1; b >= 0 && !s.kind; b--) s.kind = money[b]!.kind;
      for (let f = ix + 1; f < money.length && !s.kind; f++) s.kind = money[f]!.kind;
    });
    // "sab aaye ... except Raju": unbound names after an except word are absent
    if (sentRest !== null) for (const p of pending) if (p.exceptMode && !p.bound) addAtt(p.subject, sentRest === 1 ? 0 : 1, p.idx + 1);
    // "teen log aaye Raju Suresh Pappu": names left over with no status of their own must not vanish silently
    if (mine.some((s) => s.subject)) for (const p of pending) if (!p.bound) leftNames.push(p.subject);
    pending = [];
    corr = null;
    pendingKind = null;
    pendingWeak = false;
    lastSubject = null;
    lastUnknown = null;
    exceptMode = false;
    sentRest = null;
    onlyArmed = false;
    lastStatusEnd = -10;
    lastStatusSlot = null;
    sentence++;
  };

  const onStatus = (days: Days, start: number, end: number, generic = false) => {
    if (corr) {
      const cue = corr.cue;
      corr = null;
      if (pending.length) {
        for (const p of pending) {
          const ex = findSlot(p.subject, 'att');
          if (ex) applyCorr(ex, days, cue);
          else {
            // "Raju aaya nahi nahi Suresh aaya": Suresh as well, or instead of Raju? Ask again
            if (lastSlotOfType('att')?.days === days) doubt = true;
            addAtt(p.subject, days, end, generic);
          }
          p.bound = true;
          lastSubject = p.subject;
        }
        pending = [];
      } else {
        const t = lastSlotOfType('att');
        if (t) applyCorr(t, days, cue);
      }
      return;
    }
    if (pending.length) {
      for (const p of pending) {
        addAtt(p.subject, days, end, generic);
        p.bound = true;
        lastSubject = p.subject;
      }
      pending = [];
      lastUnknown = null;
      return;
    }
    if (lastUnknown && lastUnknown.idx >= start - 2) {
      noteUnknown(lastUnknown.token);
      lastUnknown = null;
      return;
    }
    addAtt(null, days, end, generic);
  };

  const onAmount = (rawValue: number, end: number, more: number[] = []) => {
    onlyArmed = false;
    const value = Math.round(rawValue); // whole rupees: the server only accepts integers
    if (corr) {
      const cue = corr.cue;
      corr = null;
      if (pending.length) {
        for (const p of pending) {
          const ex = findSlot(p.subject, 'money');
          if (ex) applyCorr(ex, value, cue);
          else {
            if (lastSlotOfType('money')?.amount === value) doubt = true;
            addMoney(p.subject, value, end);
          }
          p.bound = true;
          lastSubject = p.subject;
        }
        pending = [];
      } else {
        const t = lastSlotOfType('money');
        if (t) applyCorr(t, value, cue);
        else addMoney(null, value, end);
      }
      pendingKind = null;
      pendingWeak = false;
      return;
    }
    if (pending.length) {
      // "Raju ne Suresh ko 500 advance diya": the amount is Suresh's, Raju is only the one who gave it
      // ("Raju aur Suresh ne 500 liya" has nobody after the "ne", so it is both of theirs)
      if (sentRest !== null && pending.length > 1 && pending[0]!.exceptMode) {
        const ex = pending.slice(0, -1);
        if (!exceptStrict) doubt = true; // "sab aaye bas Raju aur Suresh ne 500 liya"
        for (const p of ex) addAtt(p.subject, sentRest === 1 ? 0 : 1, p.idx + 1);
        pending = pending.slice(-1);
      }
      const ne = pending.map((p) => p.agent).lastIndexOf(true);
      let targets = pending.slice(ne + 1);
      if (!targets.length) {
        const ko = pending.map((p) => p.taker === true).lastIndexOf(true);
        targets = ko >= 0 ? pending.slice(0, ko + 1) : pending;
      }
      // "Raju gave 500": he is the giver and nobody is named who got it
      if (ne >= 0 && targets === pending && tokens[nameEndOf(pending[pending.length - 1]!)] === 'gave') doubt = true;
      const values = [value, ...more];
      if (more.length && values.length !== targets.length) doubt = true;
      targets.forEach((p, n) => {
        addMoney(p.subject, values.length === targets.length ? values[n]! : value, end);
        p.bound = true;
        lastSubject = p.subject;
      });
      pending = [];
      lastUnknown = null;
    } else if (lastUnknown && lastUnknown.idx >= end - 5 && tokens[lastUnknown.idx + 1] === 'ko') {
      noteUnknown(lastUnknown.token);
      lastUnknown = null;
    } else {
      addMoney(null, value, end);
    }
    pendingKind = null;
    pendingWeak = false;
  };

  /** Does something that can carry a correction (status, amount, name) follow within a few tokens? */
  const valueFollows = (from: number): boolean => {
    let j = from;
    for (let steps = 0; steps < 5 && j < tokens.length; steps++) {
      const t = tokens[j]!;
      if (t === HARD) return false;
      if (t === SOFT) {
        j++;
        continue;
      }
      if (matchStatusAt(tokens, j) || parseNumberAt(tokens, j)) return true;
      if (matchNameAt(tokens, j, index, nameOpts)) return true;
      if (KNOWN.has(K(t))) {
        j++;
        continue;
      }
      return false;
    }
    return false;
  };

  /** "sab aaye" (days 1) or "baaki sab chhutti" / "sab nahi aaye" (days 0): the end index and what everyone got, else null. */
  const allWordAt = (i: number): { end: number; days: 0 | 1; notAll: boolean } | null => {
    if (!ALL_WORDS.has(K(tokens[i]!))) return null;
    let j = i + 1;
    let partCount = false;
    for (let steps = 0; steps < 4 && j < tokens.length; steps++) {
      const t = tokens[j]!;
      if (t === SOFT) {
        j++;
        continue;
      }
      if (isBoundary(t)) return null;
      // "sab 18 log aaye": a count is fine when it is the whole crew
      if (/^\d+$/.test(t) && UNIT_AFTER_NUMBER.has(K(tokens[j + 1] ?? ''))) {
        if (Number(t) !== roster.length) partCount = true;
        j += 2;
        continue;
      }
      const st = matchStatusAt(tokens, j);
      if (st && (st.days === 1 || st.days === 0)) {
        // "sab nahi aaye" says not all came, not that nobody did ("baaki sab nahi aaye" is the rest)
        if (st.days === 0 && /^(maa?ng|chah)/.test(tokens[st.end] ?? '')) return null; // "sab chhutti mangte hain"
        const words = tokens.slice(i, st.end);
        const notAll = st.days === 0 && !words.some((w) => ALL_NOT_GROUP.has(K(w))) && words.some((w) => isNahiToken(w) || /^(not|never|.*n't|didnt|wasnt|t)$/.test(w));
        return { end: st.end, days: st.days, notAll: notAll || partCount };
      }
      if (ALL_SKIP.has(K(t)) || ALL_WORDS.has(K(t))) {
        j++;
        continue;
      }
      return null;
    }
    return null;
  };

  /** "koi nahi aaya", "ek bhi nahi aaya", "kaam band tha": nobody came. Returns the end index, else -1. */
  const nobodyAt = (i: number): number => {
    if (pending.some((p) => !p.exceptMode)) return -1;
    const k = K(tokens[i]!);
    if (NOBODY_START.has(k)) {
      let j = i + 1;
      if (K(tokens[i]!) === K('ek')) {
        if (K(tokens[j] ?? '') !== K('bhi')) return -1;
        j++;
      } else if (K(tokens[j] ?? '') === K('bhi')) j++;
      while (j < tokens.length && NOBODY_NOUN.has(K(tokens[j]!))) j++;
      const st = matchStatusAt(tokens, j);
      if (!st || st.days !== 0) return -1;
      // "koi chhutti nahi" is no holiday, not nobody: the phrase itself must say nahi / absent
      const span = tokens.slice(j, st.end);
      // ("koi absent nahi" is the opposite: the nahi must belong to the coming)
      if (!span.some((w) => isNahiToken(w))) return -1;
      return st.end;
    }
    if (WORK_WORDS.has(k)) {
      let j = i + 1;
      while (j < tokens.length && NOBODY_FILL.has(K(tokens[j]!))) j++;
      if (!BAND.has(K(tokens[j] ?? ''))) return -1;
      // only as a clause of its own: "kaam band ho gaya", "5 baje kaam band", "kaam band hone se pehle" are about a working day
      let s = i - 1;
      while (s >= 0 && !isBoundary(tokens[s]) && DAY_LEAD.has(K(tokens[s]!))) s--;
      if (s >= 0 && !isBoundary(tokens[s])) return -1;
      let e = j + 1;
      while (e < tokens.length && !isBoundary(tokens[e]) && STATE_VERBS.has(K(tokens[e]!))) e++;
      while (e < tokens.length && !isBoundary(tokens[e]) && DAY_LEAD.has(K(tokens[e]!))) e++;
      if (e < tokens.length && !isBoundary(tokens[e])) return -1;
      return e;
    }
    return -1;
  };

  const ongoing = tokens.some((w) => ABHI.has(K(w)));
  let i = 0;
  while (i < tokens.length) {
    const t = tokens[i]!;
    if (t === HARD) {
      endSentence();
      i++;
      continue;
    }
    if (t === SOFT) {
      // "Raju ko savere nahi bulaya, Pappu ka 300 advance": a name followed by other words is not part of a list of names
      if (pending.length && unknownAfterName) pending = [];
      unknownAfterName = false;
      i++;
      continue;
    }

    // everyone came / the rest are absent
    const all = allWordAt(i);
    if (all && pending.length >= 2 && !corr && !ALL_NOT_GROUP.has(K(t)) && !pending.some((p) => p.exceptMode)) {
      // "Vikram, Mohan, Ajay sab aaye": "sab" is those names, not the whole crew
      mark(i, all.end);
      onStatus(all.days, i, all.end);
      lastStatusEnd = all.end;
      i = all.end;
      continue;
    }
    if (all) {
      if (all.notAll) doubt = true;
      else setRest(all.days, tokens.slice(i, all.end).some((w) => ALL_NOT_GROUP.has(K(w))) ? 'rest' : 'all', i, corr !== null);
      corr = null;
      allSpans.push(all.end);
      mark(i, all.end);
      i = all.end;
      continue;
    }
    // nobody came
    const nobody = nobodyAt(i);
    if (nobody >= 0) {
      setRest(0, WORK_WORDS.has(K(t)) ? 'band' : 'none', i, corr !== null);
      corr = null;
      allSpans.push(nobody);
      mark(i, nobody);
      i = nobody;
      continue;
    }

    // attendance word or phrase
    const st = matchStatusAt(tokens, i);
    // "kal ki hazri lagao", "aaj ki hazri": the register, not somebody's day
    if (st && st.generic && HAZRI_KEYS.has(K(t)) && KI.has(K(tokens[i - 1] ?? '')) && (i === 1 || isBoundary(tokens[i - 2]) || DAY_LEAD.has(K(tokens[i - 2] ?? '')))) {
      mark(i, st.end);
      i = st.end;
      continue;
    }
    if (st && pending.length && pending[pending.length - 1]!.subject.t === 'u') {
      // "Suresh ka bhai nahi aaya": his status goes to nobody on the crew
      const own = pending.pop()!;
      if (own.subject.t === 'u') noteUnknown(own.subject.heard);
      if (!pending.length) {
        mark(i, st.end);
        lastStatusEnd = -10;
        i = st.end;
        continue;
      }
    }
    // "everyone except Raju came": the status is the rest's, the names stay exceptions
    if (st && st.days === 1 && !corr && sentRest === null && pending.length && pending.every((p) => p.exceptMode)) {
      let b = i;
      while (b > 0 && tokens[b - 1] !== HARD) b--;
      if (tokens.slice(b, i).some((w) => ALL_WORDS.has(K(w)))) {
        setRest(1, 'all', i);
        allSpans.push(st.end);
        mark(i, st.end);
        i = st.end;
        continue;
      }
    }
    // "sab aaye except Raju, Suresh half day": the except names are the rest's opposite, only the last name gets this status
    if (st && sentRest !== null && st.days !== 1 - sentRest && pending.length > 1 && pending.some((p) => p.exceptMode) && exceptStrict && !sentSlots().some((s) => s.type === 'att')) doubt = true;
    if (st) {
      mark(i, st.end);
      const redundant =
        !corr && pending.length === 0 && lastStatusEnd >= 0 && i - lastStatusEnd <= 1 && !DAY_LEAD.has(K(tokens[lastStatusEnd] ?? ''));
      // "sirf Raju aur Suresh aaye" / "Raju aur Suresh hi aaye": a plain "aaye" after only-words means only those came
      const onlyThese =
        !redundant && (!corr || onlyArmed) && !ongoing && pending.length >= 1 && st.generic && st.days === 1 && !HAZRI_KEYS.has(K(tokens[i]!)) &&
        (onlyArmed || (ONLY_HI.has(K(tokens[i - 1] ?? '')) && nameSpans[nameSpans.length - 1] === i - 1 && !slots.some((x) => x.type === 'att')));
      onlyArmed = false;
      const corrected = corr !== null;
      if (!redundant) {
        onStatus(st.days, i, st.end, st.generic);
        lastStatusSlot = lastSlotOfType('att') ?? null;
      }
      if (onlyThese) {
        setRest(0, 'only', i, corrected);
        allSpans.push(st.end);
      }
      if (redundant && !st.generic) extraSpans.push({ pos: st.end, kind: 'att', fact: true });
      if (redundant && !st.generic && lastStatusSlot && lastStatusSlot.days !== st.days) lastStatusSlot.days = st.days; // "aaya, aadha din"
      lastStatusEnd = st.end;
      i = st.end;
      continue;
    }

    // "Raju nahi nahi Suresh aaya": the name itself is corrected
    if (pending.length && !pending[pending.length - 1]!.exceptMode && !corr && !absentPhraseLength(tokens, i)) {
      const cue = matchCue(tokens, i);
      const j = cue && tokens[cue.end] === SOFT ? cue.end + 1 : (cue?.end ?? 0);
      if (cue && (cue.cue.includes(' ') || !isNahiToken(cue.cue)) && nameSpans[nameSpans.length - 1] === (tokens[i - 1] === SOFT ? i - 1 : i) && j < tokens.length && matchNameAt(tokens, j, index, nameOpts)) {
        pending.pop();
        mark(i, cue.end);
        i = cue.end;
        continue;
      }
    }

    // self-correction cue
    if ((slots.length > 0 || restFill !== null) && !absentPhraseLength(tokens, i)) {
      const cue = matchCue(tokens, i);
      if (cue && (valueFollows(cue.end) || (cue.end < tokens.length && (allWordAt(cue.end) !== null || nobodyAt(cue.end) >= 0)))) {
        mark(i, cue.end);
        corr = { cue: cue.cue };
        i = cue.end;
        continue;
      }
      if (cue) {
        mark(i, cue.end);
        i = cue.end;
        continue;
      }
    }

    // amounts ("de do" / "kar do" is the verb, not the number 2)
    if (parseNumberAt(tokens, i)) onlyArmed = false;
    const num = IMPERATIVE_PREV.has(K(tokens[i - 1] ?? '')) && K(t) === K('do') ? null : parseNumberAt(tokens, i);
    if (num && num.end === i + 1 && tokens[i + 1] === t && (parseNumberAt(tokens, i + 1)?.end ?? 0) > i + 2) {
      mark(i, i + 1); // "paanch paanch sau" = five hundred each
      i++;
      continue;
    }
    if (num) {
      mark(i, num.end);
      const nextTok = tokens[num.end];
      if (nextTok !== undefined && !isBoundary(nextTok) && UNIT_AFTER_NUMBER.has(K(nextTok))) {
        mark(num.end, num.end + 1);
        i = num.end + 1;
        continue;
      }
      // "Raju aur Suresh ne 500 500 liya": one amount each
      const more: number[] = [];
      let numEnd = num.end;
      if (pending.length <= 1 && parseNumberAt(tokens, numEnd) && !matchStatusAt(tokens, numEnd)) doubt = true; // "1000 500", "5 00"
      if (pending.length > 1) {
        for (let nx = parseNumberAt(tokens, numEnd); nx; nx = parseNumberAt(tokens, numEnd)) {
          more.push(Math.round(nx.value));
          mark(numEnd, nx.end);
          numEnd = nx.end;
        }
      }
      onAmount(num.value, numEnd, more);
      i = numEnd;
      continue;
    }

    // kind keywords
    const key = K(t);
    if (ADVANCE_KW.has(key) || PAYMENT_KW.has(key)) {
      mark(i, i + 1);
      onlyArmed = false;
      const kind = ADVANCE_KW.has(key) ? 'advance' : 'payment';
      let hit = false;
      for (const s of sentSlots()) {
        if (s.type === 'money' && s.kind === null) {
          s.kind = kind;
          hit = true;
        }
      }
      if (!hit) pendingKind = kind;
      i++;
      continue;
    }
    if (TOOK.has(key) && K(tokens[i - 1] ?? '') !== K('ke')) {
      // only with the worker as the one who took: "Raju ne 500 liya", "Raju took 500"; "Raju se liya" is something else
      mark(i, i + 1);
      const agentNamed = t === 'took' ? nameSpans.includes(i) : tokens.slice(0, i).some((w, ix) => K(w) === K('ne') && nameSpans.includes(ix));
      const target = sentSlots().filter((s) => s.type === 'money' && s.kind === null);
      if (agentNamed && target.length) for (const s of target) s.kind = 'advance';
      else if (agentNamed && t === 'took') pendingKind = 'advance';
      i++;
      continue;
    }
    // "500 de do"
    if (key === K('de') && K(tokens[i + 1] ?? '') === K('do')) {
      const target = sentSlots().filter((s) => s.type === 'money' && s.kind === null);
      if (target.length) {
        for (const s of target) s.weak = true;
        mark(i, i + 2);
        i += 2;
        continue;
      }
    }
    if (WEAK_PAY.has(key) && !(key === K('liye') && K(tokens[i - 1] ?? '') === K('ke'))) {
      mark(i, i + 1);
      const target = [...sentSlots()].reverse().find((s) => s.type === 'money' && s.kind === null);
      // "Raju aur Suresh ko 500 diya": one amount, so the verb belongs to both
      if (target) for (const s of sentSlots()) if (s === target || (s.type === 'money' && s.kind === null && s.endIdx === target.endIdx)) s.weak = true;
      if (target) {
        i++;
        continue;
      }
      pendingWeak = true;
      i++;
      continue;
    }

    // names
    const nm = t === 'shaam' ? null : matchNameAt(tokens, i, index, nameOpts); // "shaam ko" = in the evening
    if (nm) {
      const before: NameMatch | null = prevName !== null && prevName.end === nm.start ? prevName : null;
      prevName = nm;
      if (before && before.candidates.length === 1) {
        const one = before.candidates[0]!;
        // "Kumar wala Ramesh": the same man, said surname first
        if (nm.candidates.some((c) => c.worker === one.worker)) {
          mark(nm.start, nm.end);
          nameSpans.push(nm.end);
          i = nm.end;
          continue;
        }
        // "Deepak Kumar" when Deepak has another surname: one man or two? Ask again
        if (nm.candidates.every((c) => c.kind === 'last' || c.kind === 'hi-last') || SURNAMES.has(K(nm.heard))) doubt = true;
      }
      mark(nm.start, nm.end);
      nameSpans.push(nm.end);
      unknownAfterName = false;
      if (nm.score < 0.95) fuzzyHits++;
      const subject = makeSubject(nm);
      lastUnknown = null;
      // attach a dangling status or amount that came just before the name ("advance 500 Pappu ko", "aaya Suresh")
      let attached = false;
      for (const s of slots) {
        if (s.sentence !== sentence || s.subject) continue;
        if (s.type === 'money' && !s.kind && !s.weak) continue;
        // "17 log aaye Raju nahi aaya": the name has its own status right after it, the earlier one is not his
        if (s.type === 'att' && (absentPhraseLength(tokens, nm.end) || matchStatusAt(tokens, nm.end))) continue;
        const limit = s.type === 'att' ? 2 : 4;
        const between = tokens.slice(s.endIdx, nm.start).filter((w) => !/^(a|the|day|of|for|to)$/.test(w)).length; // "half a day for Manoj"
        if (between <= limit && !tokens.slice(s.endIdx, nm.start).some(isBoundary)) {
          s.subject = subject;
          lastSubject = subject;
          attached = true;
        }
      }
      if (exceptMode) exceptEnds.add(nm.end);
      if (!attached) pending.push({ subject, exceptMode, bound: false, idx: nm.start, agent: K(tokens[nm.end] ?? '') === K('ne') || tokens[nm.end] === 'gave', taker: K(tokens[nm.end] ?? '') === K('ko') });
      i = nm.end;
      continue;
    }

    if (EXCEPT_WORDS.has(key)) {
      mark(i, i + 1);
      exceptStrict = !ONLY_WORDS.has(key);
      // "bas" is mostly a filler ("bas ho gaya") or a bus, so it counts only as the first word with a name right after it
      const lead = tokens.slice(0, i).every((w) => !isBoundary(w) && DAY_LEAD.has(K(w)));
      const armable = BAS.has(key) ? (lead || corr !== null) && matchNameAt(tokens, i + 1, index, nameOpts) !== null : !ongoing;
      if (ONLY_WORDS.has(key) && armable && pending.length === 0 && (corr !== null || (restFill === null && !slots.length))) onlyArmed = true;
      // "Raju ko chhodkar sab aaye": no name follows, so the names just before are the exceptions
      let nextName = false;
      if (POST_EXCEPT.has(key)) {
        let j = i + 1;
        while (j < tokens.length && j <= i + 3 && (tokens[j] === SOFT || K(tokens[j]!) === K('ko') || K(tokens[j]!) === K('ke'))) j++;
        nextName = j < tokens.length && !isBoundary(tokens[j]!) && matchNameAt(tokens, j, index, nameOpts) !== null;
        const postKo = [K('ko'), K('ke')].includes(K(tokens[i - 1] ?? '')) && pending.length > 0;
        if (postKo) nextName = false;
        if (!nextName) for (const p of pending) if (!p.bound) p.exceptMode = true;
      }
      if (!POST_EXCEPT.has(key) || nextName) exceptMode = true;
      i++;
      continue;
    }

    if (NEGATIONS.test(t) || t === 'na') looseNeg.push(t);
    // unknown word: a possible unknown name, or a noun after "X ka" that cancels the pending name
    if (/^[a-z]{3,}$/.test(t) && !isKnownWord(t)) {
      onlyArmed = false;
      if (pending.length) unknownAfterName = true;
      const prev = tokens[i - 1];
      const prevKey = prev ? K(prev) : '';
      if ((prevKey === K('ka') || prevKey === K('ki') || prevKey === K('ke')) && pending.length && pending[pending.length - 1]!.idx === i - 2) {
        pending.pop();
      } else {
        if (!/^(at|by|in|on)$/.test(prev ?? '')) lastUnknown = { token: t, idx: i };
      }
    } else if (KNOWN.has(key)) {
      mark(i, i + 1);
      if (TIME_WORDS.has(key)) onlyArmed = false;
      // "Suresh ka bhai aaya": the brother, not Suresh
      const pk = K(tokens[i - 1] ?? '');
      if (BHAI.has(key) && (pk === K('ka') || pk === K('ki') || pk === K('ke')) && pending.length && i - 1 === nameSpans[nameSpans.length - 1]) {
        const own = pending.pop()!;
        // "Raju ka bhai Suresh aaya": the name that follows is the one; otherwise he is nobody on the crew
        if (!matchNameAt(tokens, i + 1, index, nameOpts)) {
          const heard = tokens.slice(own.idx, i + 1).join(' ');
          pending.push({ subject: { t: 'u', heard }, exceptMode: false, bound: false, idx: own.idx, agent: false });
        }
      }
    }
    i++;
  }
  endSentence();

  // "Raju nahi, Suresh aaya": a bare nahi right after a name is not a full status
  tokens.forEach((w, ix) => {
    if (!isNahiToken(w) && w !== 'neither' && w !== 'nor') return;
    const nx = tokens[ix + 1];
    if (w === 'neither' || w === 'nor') doubt = true;
    else if (nameSpans.includes(ix) && exceptEnds.has(ix) === false && (nx === undefined || isBoundary(nx) || matchNameAt(tokens, ix + 1, index, nameOpts)) && !isNahiToken(nx === SOFT ? tokens[ix + 2] : nx)) doubt = true;
    // "500 nahi diya", "absent nahi hai"
    else if (nx !== undefined && /^(li|di|dena|maang|laga|lage|hai|tha)/.test(nx) && slots.length) doubt = true;
  });
  // "wants 500 advance", "500 chahiye": not given yet
  if (tokens.some((w) => NOT_GIVEN.has(K(w))) && slots.some((s) => s.type === 'money')) doubt = true;
  // "hazri mat lagana", "hazri kaat do": a request about the register, not a day worked
  const register = tokens.some((x) => HAZRI_KEYS.has(K(x)));
  if (register && tokens.some((w, ix) => w === 'mat' || (K(w) === K('kaat') && /^(do|dena|de|lo)$/.test(tokens[ix + 1] ?? '')))) doubt = true;
  if (tokens.some((w, ix) => isNahiToken(w) && HAZRI_KEYS.has(K(tokens[ix - 1] ?? '')) && !isNahiToken(tokens[ix + 1] === SOFT ? tokens[ix + 2] : tokens[ix + 1]) && !matchStatusAt(tokens, ix))) doubt = true;
  // a "not" that no status phrase used up ("did not.", "not absent", "didn't give"): what it denies is not certain
  const nas = tokens.filter((w) => w === 'na').length;
  if (looseNeg.some((w) => w !== 'na' || nas > 1)) doubt = true;

  // ---- Build the result ---------------------------------------------------
  const actions: Action[] = [];
  const ambiguities: Ambiguity[] = [];
  const attWorkers = new Set<string>();
  const attAmbiguous = new Set<string>();
  for (const s of slots) {
    if (!s.subject) continue;
    if (s.type === 'money' && !s.kind) continue;
    if (s.subject.t === 'u') {
      noteUnknown(s.subject.heard);
      continue;
    }
    let action: Action;
    if (s.type === 'att') {
      const c = s.corr as Correction<Days> | undefined;
      action = { kind: 'attendance', workerId: s.subject.t === 'w' ? s.subject.worker.id : '', days: s.days! };
      if (c) action.correction = c;
    } else {
      const c = s.corr as Correction<number> | undefined;
      action = { kind: s.kind!, workerId: s.subject.t === 'w' ? s.subject.worker.id : '', amount: s.amount! };
      if (c) action.correction = c;
    }
    if (s.subject.t === 'w') {
      actions.push(action);
      if (s.type === 'att' && attWorkers.has(s.subject.worker.id)) doubt = true; // two different marks for one man
      if (s.type === 'att') attWorkers.add(s.subject.worker.id);
    } else {
      ambiguities.push({ heard: s.subject.heard, candidateIds: s.subject.cands.map((w) => w.id), pending: action });
      if (s.type === 'att') for (const w of s.subject.cands) attAmbiguous.add(w.id);
    }
  }
  // everyone not named gets the rest's day, except the candidates of a pending ambiguity (they may be one of the named)
  // and, for "absent", when a name was not recognised (it could be one of the crew who did come)
  const named = attWorkers.size > 0 || attAmbiguous.size > 0;
  if (restFill !== null && restConflict) doubt = true;
  // a day count with nobody to give it to, next to other facts: something was missed
  if (slots.some((s) => s.type === 'att' && !s.subject && !s.generic && s.days !== 0 && s.days !== 1) && (named || restFill !== null)) doubt = true;
  const acted = new Set(actions.map((a) => a.workerId));
  if (leftNames.some((s) => s.t === 'w' && !acted.has(s.worker.id))) doubt = true;
  if (restFill === 0) {
    // "baaki chhutti" needs somebody who is not the rest; "kaam band tha" and a worker who came contradict each other
    if (restKind === 'rest' && !named) doubt = true;
    if (restKind === 'band' && named) doubt = true;
    // a word nobody knows next to "aur", a name or "aaya" may be one of the crew who did come
    tokens.forEach((w, ix) => {
      if (used[ix] || isBoundary(w) || !/^[a-z]{3,}$/.test(w) || isKnownWord(w)) return;
      const near = [tokens[ix - 1], tokens[ix + 1]];
      const listed = near.some((n) => n !== undefined && (K(n) === K('aur') || n === 'and')) || nameSpans.includes(ix) || matchNameAt(tokens, ix + 1, index, nameOpts) !== null;
      if (listed || isCameToken(tokens[ix + 1])) noteUnknown(w);
    });
  }
  if (restFill !== null && !restConflict && !doubt && !(restFill === 0 && unknownNames.length)) {
    // (for "absent" any ambiguity counts, also an advance: "Ramesh ko 500 advance, baaki chhutti" must not mark either Ramesh absent)
    const unsure = new Set<string>();
    if (restFill === 0) for (const a of ambiguities) for (const id of a.candidateIds) unsure.add(id);
    // "Raju aaya, Pappu ko 200 advance, baaki chhutti": Pappu was named before the rest
    if (restFill === 0 && restKind === 'rest') for (const s of slots) if (s.type === 'money' && s.subject?.t === 'w' && s.endIdx <= restPos) unsure.add(s.subject.worker.id);
    for (const w of roster) {
      if (attWorkers.has(w.id) || attAmbiguous.has(w.id) || unsure.has(w.id)) continue;
      actions.push({ kind: 'attendance', workerId: w.id, days: restFill, implicit: true });
    }
  }

  // ---- Confidence ---------------------------------------------------------
  const words = tokens.map((t, ix) => ({ t, ix })).filter((x) => !isBoundary(x.t));
  const leftover = words.filter((x) => !used[x.ix] && !isKnownWord(x.t)).length;
  let confidence: number;
  if (!actions.length && !ambiguities.length) {
    confidence = unknownNames.length ? 0.3 : 0.1;
  } else {
    confidence = 0.95 - 0.5 * (leftover / Math.max(1, words.length)) - 0.25 * unknownNames.length - 0.05 * ambiguities.length - Math.min(0.15, 0.05 * fuzzyHits);
  }
  if (doubt) confidence = Math.min(confidence, 0.4);
  confidence = Math.max(0.05, Math.min(0.99, Math.round(confidence * 100) / 100));

  const trace: TraceSpan[] = slots.map((s) => ({
    pos: s.endIdx,
    kind: s.type === 'att' ? 'att' : 'money',
    fact: s.type === 'att' ? (!!s.subject && s.subject.t !== 'u') || s.generic !== true : s.kind !== null || s.weak,
    weak: s.type === 'att' && s.generic === true && !s.subject,
  }));
  trace.push(...extraSpans);
  for (const pos of allSpans) trace.push({ pos, kind: 'all', fact: true });
  for (const pos of nameSpans) trace.push({ pos, kind: 'name', fact: false });
  return { result: { normalized, actions, ambiguities, unknownNames, confidence }, trace };
}

const COMING = new Set(['come', 'came', 'coming']);

/** Bring English (and a few Hindi) ways of saying a thing to the one form the scan knows. */
function canonical(input: string[]): string[] {
  const out: string[] = [];
  const last = (): string => out[out.length - 1] ?? '';
  for (let i = 0; i < input.length; i++) {
    const t = input[i]!;
    const n = input[i + 1] ?? '';
    const came = input.slice(i + 1, i + 5).findIndex((w) => COMING.has(w) || w === 'present');
    if ((t === 'other' && n === 'than') || (t === 'apart' && n === 'from')) {
      out.push('except');
      i++;
    } else if (t === 'but' && ALL_WORDS.has(K(last()))) out.push('except');
    else if ((t === 'nobody' || (t === 'no' && n === 'one')) && came >= 0) {
      out.push('koi', 'nahi', 'aaya');
      i += came + 1;
    } else if (/^(whole|entire|poori|puri|poora|pura|saari|sari)$/.test(t) && /^(team|tim|teem|crew)$/.test(n)) {
      if (last() === 'the') out.pop();
      out.push('sab');
      i++;
    } else if (t === 'whole' && n === 'day') {
      if (last() === 'the') out.pop();
      out.push('full');
    } else if (t === 'here' && /^(is|are|was|were|not|isn't|aren't|wasn't)$/.test(last())) out.push('present');
    else if (t === 'coming' && /^(not|isn't|aren't|wasn't)$/.test(last())) out.push('came');
    else if (t === 'work' && /^(not|didn't|didnt)$/.test(last())) out.push('came');
    else if (t === 'worked') {
      // "worked today" is a day; "worked half a day", "worked 2 hours" say how long
      let said = false;
      for (let k = 1; k <= 4 && input[i + k] !== undefined && !isBoundary(input[i + k]); k++) {
        if (input[i + k] === 'whole' || parseNumberAt(input, i + k) || matchStatusAt(input, i + k)) said = true;
      }
      out.push(said ? t : 'came');
    } else out.push(t);
  }
  return out;
}

export function parse(utterance: string, roster: Worker[]): ParseResult {
  const tokens = canonical(tokenize(utterance).filter((t) => t !== RS && (isBoundary(t) || t === 'aana' || !isFiller(t))));
  const base = parseTokens(tokens, roster);
  if (base.result.query) return base.result;
  const day = analyseDays(tokens, base.trace, {
    futureTrace: () => parseTokens(futureToPresent(tokens), roster).trace,
    isKnown: isKnownWord,
  });
  if (day.kind === 'none') return base.result;
  if (day.kind === 'issue') {
    return { normalized: base.result.normalized, actions: [], ambiguities: [], unknownNames: [], dayIssue: day.issue, confidence: 0.9 };
  }
  const past = parseTokens(day.tokens, roster).result;
  if (!past.actions.length && !past.ambiguities.length) return base.result;
  // "kal kaam band hai", "kal sab chhutti": yesterday or tomorrow? Never mark a whole crew absent on a guess
  if (!saysPast(tokens) && past.actions.some((a) => a.kind === 'attendance' && a.implicit && a.days === 0)) {
    return { normalized: base.result.normalized, actions: [], ambiguities: [], unknownNames: [], dayIssue: 'mixed', confidence: 0.9 };
  }
  return { ...past, normalized: base.result.normalized, dayOffset: day.offset };
}

