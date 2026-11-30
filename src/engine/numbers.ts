// Hindi / Hinglish / English number words and digits -> numbers, with token spans.
// Works on the tokens produced by normalize.ts (Devanagari is already transliterated).

import { phoneticKey, tokenize, isBoundary, RS } from './normalize.ts';

export interface NumberMatch {
  value: number;
  /** First token index. */
  start: number;
  /** One past the last token index. */
  end: number;
}

/** Hindi 0-99 in Devanagari (also used by speak.ts to say numbers). */
export const HINDI_0_99: readonly string[] = [
  'शून्य', 'एक', 'दो', 'तीन', 'चार', 'पाँच', 'छह', 'सात', 'आठ', 'नौ',
  'दस', 'ग्यारह', 'बारह', 'तेरह', 'चौदह', 'पंद्रह', 'सोलह', 'सत्रह', 'अठारह', 'उन्नीस',
  'बीस', 'इक्कीस', 'बाईस', 'तेईस', 'चौबीस', 'पच्चीस', 'छब्बीस', 'सत्ताईस', 'अट्ठाईस', 'उनतीस',
  'तीस', 'इकतीस', 'बत्तीस', 'तैंतीस', 'चौंतीस', 'पैंतीस', 'छत्तीस', 'सैंतीस', 'अड़तीस', 'उनतालीस',
  'चालीस', 'इकतालीस', 'बयालीस', 'तैंतालीस', 'चौवालीस', 'पैंतालीस', 'छियालीस', 'सैंतालीस', 'अड़तालीस', 'उनचास',
  'पचास', 'इक्यावन', 'बावन', 'तिरपन', 'चौवन', 'पचपन', 'छप्पन', 'सत्तावन', 'अट्ठावन', 'उनसठ',
  'साठ', 'इकसठ', 'बासठ', 'तिरसठ', 'चौंसठ', 'पैंसठ', 'छियासठ', 'सड़सठ', 'अड़सठ', 'उनहत्तर',
  'सत्तर', 'इकहत्तर', 'बहत्तर', 'तिहत्तर', 'चौहत्तर', 'पचहत्तर', 'छिहत्तर', 'सतहत्तर', 'अठहत्तर', 'उनासी',
  'अस्सी', 'इक्यासी', 'बयासी', 'तिरासी', 'चौरासी', 'पचासी', 'छियासी', 'सत्तासी', 'अट्ठासी', 'नवासी',
  'नब्बे', 'इक्यानवे', 'बानवे', 'तिरानवे', 'चौरानवे', 'पचानवे', 'छियानवे', 'सत्तानवे', 'अट्ठानवे', 'निन्यानवे',
];

/** One canonical Roman spelling per number 0-100 (100 = "sau"). Tests check each parses to its index. */
export const HINDI_0_100_ROMAN: readonly string[] = [
  'shunya', 'ek', 'do', 'teen', 'chaar', 'paanch', 'chhe', 'saat', 'aath', 'nau',
  'das', 'gyarah', 'barah', 'terah', 'chaudah', 'pandrah', 'solah', 'satrah', 'atharah', 'unnis',
  'bees', 'ikkis', 'baais', 'teis', 'chaubis', 'pachchis', 'chhabbis', 'sattais', 'atthais', 'untis',
  'tees', 'ikattis', 'battis', 'taintis', 'chauntis', 'paintis', 'chhattis', 'saintis', 'adtis', 'untalis',
  'chalis', 'iktalis', 'bayalis', 'taintalis', 'chauvalis', 'paintalis', 'chhiyalis', 'saintalis', 'adtalis', 'unchas',
  'pachas', 'ikyavan', 'bavan', 'tirpan', 'chauvan', 'pachpan', 'chhappan', 'sattavan', 'atthavan', 'unsath',
  'saath', 'iksath', 'basath', 'tirsath', 'chausath', 'painsath', 'chhiyasath', 'sadsath', 'adsath', 'unhattar',
  'sattar', 'ikhattar', 'bahattar', 'tihattar', 'chauhattar', 'pachhattar', 'chhihattar', 'satahattar', 'athhattar', 'unyasi',
  'assi', 'ikyasi', 'bayasi', 'tirasi', 'chaurasi', 'pachasi', 'chhiyasi', 'sattasi', 'atthasi', 'navasi',
  'nabbe', 'ikyanve', 'baanve', 'tiranve', 'chauranve', 'pachanve', 'chhiyanve', 'sattanve', 'atthanve', 'ninyanve',
  'sau',
];

// Extra spellings seen from speech recognisers and in typed Hinglish.
const SMALL_ALIASES: Record<number, string[]> = {
  0: ['zero', 'shoonya', 'jero'],
  1: ['one', 'ik'],
  2: ['two', 'doo'],
  3: ['three', 'tin'],
  4: ['four', 'char', 'chaar', 'chor'],
  5: ['five', 'panch', 'pach', 'paach'],
  6: ['six', 'chhah', 'chhai', 'chah', 'che', 'chhey', 'chheh', 'chhe', 'छः', 'छे'],
  7: ['seven', 'sat', 'सात'],
  8: ['eight', 'ath', 'aat', 'आठ'],
  9: ['nine', 'nao', 'nou'],
  10: ['ten', 'dus'],
  11: ['eleven', 'gyaarah', 'giyarah', 'igyarah', 'gyara', 'gyarha'],
  12: ['twelve', 'baarah', 'bara', 'barha'],
  13: ['thirteen', 'tera', 'terha'],
  14: ['fourteen', 'chaudaah', 'chaudha', 'choudah'],
  15: ['fifteen', 'pandra', 'pandrha'],
  16: ['sixteen', 'sola', 'solha'],
  17: ['seventeen', 'satra', 'satarah', 'satrha'],
  18: ['eighteen', 'athara', 'athaarah', 'atthara', 'atharha'],
  19: ['nineteen', 'unnees', 'unis', 'unees'],
  20: ['twenty', 'bis', 'beess'],
  21: ['ikkees', 'ekis', 'ikis', 'ikkis'],
  22: ['baaees', 'bais', 'baees', 'bayis'],
  23: ['tais', 'teyis', 'tayis', 'teees'],
  24: ['chaubees', 'chobis', 'chaubis'],
  25: ['pachees', 'pachis', 'pacchis', 'pachchees'],
  26: ['chhabbees', 'chabbis'],
  27: ['sattaees', 'satais', 'sattaeis'],
  28: ['athais', 'athaais', 'atthaees'],
  29: ['unatis', 'untees', 'unatees', 'unattis'],
  30: ['thirty', 'tis'],
  31: ['ikatis', 'iktis', 'ikatees', 'ikattees'],
  32: ['battees', 'batis'],
  33: ['tentis', 'taitis'],
  34: ['chautis'],
  35: ['pentis', 'paitis'],
  36: ['chhatis', 'chattis'],
  37: ['saitis'],
  38: ['artis', 'adatis', 'adatees', 'adtees'],
  39: ['unchalis', 'untaalis', 'untalees'],
  40: ['forty', 'chaalis', 'chaliis'],
  41: ['ikatalis', 'iktaalis'],
  42: ['beyalis', 'bayaalis'],
  43: ['tentalis'],
  44: ['chavalis', 'chauwalis'],
  45: ['pentalis'],
  46: ['chiyalis'],
  47: ['saintaalis', 'saitalis'],
  48: ['artalis'],
  49: ['unanchas', 'unnachas', 'unchaas'],
  50: ['fifty', 'pachaas', 'pachaash'],
  51: ['ikyawan', 'ikyaavan'],
  52: ['baavan', 'bawan'],
  53: ['trepan', 'tirpen'],
  54: ['chauwan', 'chavvan'],
  55: ['pachpan'],
  56: ['chappan'],
  57: ['sattawan'],
  58: ['atthawan', 'athavan'],
  59: ['unasath', 'unsaath'],
  60: ['sixty', 'sath', 'saathh'],
  61: ['iksaath'],
  62: ['baasath', 'bausath'],
  63: ['tirsaath'],
  64: ['chaunsath'],
  65: ['paisath'],
  66: ['chiyasath'],
  67: ['sadsath'],
  68: ['arsath'],
  69: ['unahattar', 'unhatar'],
  70: ['seventy', 'satar', 'sattar'],
  71: ['ikahattar'],
  72: ['bahatar'],
  73: ['tihatar'],
  74: ['chauhatar'],
  75: ['pachattar', 'pachhatar'],
  76: ['chhihatar'],
  77: ['satattar'],
  78: ['athattar'],
  79: ['unasi', 'unnasi'],
  80: ['eighty', 'asi'],
  81: ['ikyaasi'],
  82: ['beyasi'],
  83: ['tiraasi'],
  84: ['chaurasi'],
  85: ['pachaasi'],
  86: ['chiyasi'],
  87: ['sattaasi'],
  88: ['athasi'],
  89: ['nawasi', 'navaasi'],
  90: ['ninety', 'nabbe'],
  91: ['ikyanbe'],
  92: ['banve', 'banbe'],
  93: ['tiranbe'],
  94: ['chauranbe'],
  95: ['pachanbe'],
  96: ['chiyanve'],
  97: ['sattanbe'],
  98: ['athanve'],
  99: ['ninanve', 'nianve'],
};

const SMALL = new Map<string, number>();
function addSmall(word: string, n: number): void {
  const k = phoneticKey(word);
  if (k && !SMALL.has(k)) SMALL.set(k, n);
}
// Canonical forms first so they win any key clash.
HINDI_0_99.forEach((w, n) => addSmall(w, n));
HINDI_0_100_ROMAN.slice(0, 100).forEach((w, n) => addSmall(w, n));
for (const [n, list] of Object.entries(SMALL_ALIASES)) for (const w of list) addSmall(w, Number(n));
// Common short or noisy forms that the key collapse would otherwise miss.
addSmall('ग्यारा', 11);
addSmall('बारा', 12);
addSmall('तेरा', 13);
// English numbers as Chrome hi-IN writes them (the short ones that sound like Hindi words are left out).
const EN_DEVANAGARI: Array<[string, number]> = [['थ्री', 3], ['फाइव', 5], ['सिक्स', 6], ['सेवन', 7], ['एट', 8], ['नाइन', 9], ['ट्वेंटी', 20], ['थर्टी', 30], ['फोर्टी', 40], ['फिफ्टी', 50], ['सिक्सटी', 60], ['सेवेंटी', 70], ['एटी', 80], ['नाइंटी', 90]];
for (const [w, n] of EN_DEVANAGARI) addSmall(w, n);

// Words that are multipliers. "hazaar" is 1000; "hazri" (attendance) has a different key on purpose.
const MULTIPLIERS = new Map<string, number>();
for (const w of ['sau', 'saw', 'सौ', 'hundred', 'sao', 'हंड्रेड']) MULTIPLIERS.set(phoneticKey(w), 100);
for (const w of ['hazaar', 'hazar', 'hajar', 'hajaar', 'हज़ार', 'हजार', 'thousand', 'थाउजेंड', 'थाउज़ेंड', 'k', 'hazzar', 'hazaaar']) MULTIPLIERS.set(phoneticKey(w), 1000);
for (const w of ['lakh', 'lac', 'lakhs', 'lacs', 'लाख', 'lack']) MULTIPLIERS.set(phoneticKey(w), 100000);
for (const w of ['crore', 'karod', 'करोड़', 'cr']) MULTIPLIERS.set(phoneticKey(w), 10000000);

const DEDH = new Set(['dedh', 'derh', 'dedha', 'deadh', 'dedh', 'डेढ़', 'डेढ', 'dhed', 'dehd', 'डेड'].map(phoneticKey));
const DHAI = new Set(['dhai', 'dhaai', 'dhayi', 'dhaee', 'dhaii', 'ढाई', 'dhaye', 'dhae'].map(phoneticKey));
const SAADHE = new Set(['saadhe', 'sadhe', 'saarhe', 'sade', 'saade', 'साढ़े', 'साढे', 'साड़े', 'sarhe', 'saadhey', 'sadhey', 'sadhe'].map(phoneticKey));
const SAVA = new Set(['sava', 'sawa', 'सवा', 'savaa'].map(phoneticKey));
const PAUNE = new Set(['paune', 'pone', 'paun', 'paunay', 'पौने', 'पौन', 'poune', 'poun'].map(phoneticKey));
const AADHA = new Set(['aadha', 'adha', 'aadhi', 'adhi', 'आधा', 'आधी', 'आधे', 'aadhe', 'adhe'].map(phoneticKey));

const EN_TENS = new Map<string, number>();
for (const [w, n] of [['twenty', 20], ['thirty', 30], ['forty', 40], ['fifty', 50], ['sixty', 60], ['seventy', 70], ['eighty', 80], ['ninety', 90]] as const) EN_TENS.set(w, n);
const EN_UNITS = new Map<string, number>();
for (const [w, n] of [['one', 1], ['two', 2], ['three', 3], ['four', 4], ['five', 5], ['six', 6], ['seven', 7], ['eight', 8], ['nine', 9]] as const) EN_UNITS.set(w, n);

/** True when the token is a number word, digit string or fraction word (used to avoid treating it as a name). */
export function isNumberToken(token: string): boolean {
  if (/^\d+(\.\d+)?$/.test(token)) return true;
  const k = phoneticKey(token);
  return (
    SMALL.has(k) ||
    MULTIPLIERS.has(k) ||
    DEDH.has(k) ||
    DHAI.has(k) ||
    SAADHE.has(k) ||
    SAVA.has(k) ||
    PAUNE.has(k) ||
    AADHA.has(k)
  );
}

export function isMultiplierToken(token: string | undefined): boolean {
  return token !== undefined && /^[a-z]/.test(token) && MULTIPLIERS.has(phoneticKey(token));
}

export function multiplierValue(token: string | undefined): number | undefined {
  if (token === undefined || !/^[a-z]/.test(token)) return undefined;
  return MULTIPLIERS.get(phoneticKey(token));
}

export function isDedhToken(token: string | undefined): boolean {
  return token !== undefined && DEDH.has(phoneticKey(token));
}

export function isAadhaToken(token: string | undefined): boolean {
  return token !== undefined && AADHA.has(phoneticKey(token));
}

interface Atom {
  value: number;
  end: number;
}

/** Tea, not six: "chai" sounds like "chhah" ("sau rupaye chai ke" is 100, not 106); English "at" is not "aath". */
const TEA = new Set(['chai', 'chaai', 'chaay', 'cha', 'chaye', 'chaaye', 'at']);

function smallWord(t: string | undefined): number | undefined {
  if (t === undefined || !/^[a-z]/.test(t)) return undefined;
  if (t === 'k' || TEA.has(t)) return undefined;
  return SMALL.get(phoneticKey(t));
}

function atomAt(tokens: string[], i: number): Atom | null {
  const t = tokens[i];
  if (t === undefined || isBoundary(t)) return null;
  if (/^\d+(\.\d+)?$/.test(t)) return { value: Number(t), end: i + 1 };
  if (!/^[a-z]/.test(t) || TEA.has(t)) return null;
  // English "twenty five"
  const en = EN_TENS.get(t);
  if (en !== undefined) {
    const u = EN_UNITS.get(tokens[i + 1] ?? '');
    if (u !== undefined) return { value: en + u, end: i + 2 };
    return { value: en, end: i + 1 };
  }
  const k = phoneticKey(t);
  if (DEDH.has(k)) return { value: 1.5, end: i + 1 };
  if (DHAI.has(k)) return { value: 2.5, end: i + 1 };
  if (SAADHE.has(k)) {
    const nxt = atomAt(tokens, i + 1);
    if (nxt && nxt.value < 1000 && !isMultiplierToken(tokens[i + 1])) return { value: nxt.value + 0.5, end: nxt.end };
    return null;
  }
  if (SAVA.has(k)) {
    const nxt = atomAt(tokens, i + 1);
    if (nxt && Number.isInteger(nxt.value) && nxt.value > 1 && nxt.value < 1000 && !isMultiplierToken(tokens[i + 1])) {
      return { value: nxt.value + 0.25, end: nxt.end };
    }
    return { value: 1.25, end: i + 1 };
  }
  if (PAUNE.has(k)) {
    const nxt = atomAt(tokens, i + 1);
    if (nxt && Number.isInteger(nxt.value) && nxt.value >= 1 && nxt.value < 1000 && !isMultiplierToken(tokens[i + 1])) {
      return { value: nxt.value - 0.25, end: nxt.end };
    }
    return { value: 0.75, end: i + 1 };
  }
  if (AADHA.has(k)) return { value: 0.5, end: i + 1 };
  const s = SMALL.get(k);
  if (s !== undefined) return { value: s, end: i + 1 };
  return null;
}

function round2(x: number): number {
  return Math.round(x * 100) / 100;
}

/**
 * Parse a number starting at token `start`. Handles digits ("1500", "1.5"), Hindi and English
 * words, multipliers (sau, hazaar, lakh) and fractions (dedh, dhai, saadhe X, sava X, paune X, aadha).
 * Currency markers (rs) around it are not part of the span.
 */
export function parseNumberAt(tokens: string[], start: number): NumberMatch | null {
  let i = start;
  let total = 0;
  let lastMult = Infinity;
  let any = false;
  if (/^(one|1)$/.test(tokens[start] ?? '') && tokens[start + 1] === 'and') {
    const h = tokens[start + 2] === 'a' ? start + 3 : start + 2;
    const m = tokens[h] === 'half' ? multiplierValue(tokens[h + 1]) : undefined;
    if (m !== undefined) return { value: 1.5 * m, start, end: h + 2 };
  }
  while (i < tokens.length) {
    const t = tokens[i]!;
    if (any && t === 'and' && atomAt(tokens, i + 1)) {
      i++;
      continue;
    }
    const a = atomAt(tokens, i);
    if (a) {
      const m = multiplierValue(tokens[a.end]);
      if (m !== undefined) {
        if (m >= lastMult) break;
        total += a.value * m;
        lastMult = m;
        i = a.end + 1;
        any = true;
        continue;
      }
      if (!any) {
        total = a.value;
        i = a.end;
        any = true;
        break;
      }
      if (a.value < lastMult && !(a.value >= 100 && lastMult <= 100)) {
        total += a.value;
        i = a.end;
      }
      break;
    }
    const m = multiplierValue(t);
    if (m !== undefined && !any) {
      total = m;
      lastMult = m;
      i++;
      any = true;
      continue;
    }
    break;
  }
  if (!any) return null;
  return { value: round2(total), start, end: i };
}

/** All non-overlapping numbers in a token list. */
export function findNumbers(tokens: string[]): NumberMatch[] {
  const out: NumberMatch[] = [];
  let i = 0;
  while (i < tokens.length) {
    const m = parseNumberAt(tokens, i);
    if (m) {
      out.push(m);
      i = m.end;
    } else i++;
  }
  return out;
}

/** Parse a whole phrase ("dedh hazaar", "₹1,500", "डेढ़ हज़ार") to a number, or null if it is not purely a number. */
export function parseNumberWords(text: string): number | null {
  const tokens = tokenize(text).filter((t) => t !== RS && !isBoundary(t));
  if (!tokens.length) return null;
  const m = parseNumberAt(tokens, 0);
  if (!m || m.end !== tokens.length) return null;
  return m.value;
}
