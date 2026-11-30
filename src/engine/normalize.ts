// Text normalisation for the Munshi engine: Devanagari -> simple Latin, tokenising, phonetic keys, Jaro-Winkler.
// Pure TypeScript, no dependencies, no DOM, no Node APIs.

// ---------------------------------------------------------------------------
// Devanagari -> Latin
// ---------------------------------------------------------------------------

const CONSONANTS: Record<string, string> = {
  'क': 'k', 'ख': 'kh', 'ग': 'g', 'घ': 'gh', 'ङ': 'n',
  'च': 'ch', 'छ': 'chh', 'ज': 'j', 'झ': 'jh', 'ञ': 'n',
  'ट': 't', 'ठ': 'th', 'ड': 'd', 'ढ': 'dh', 'ण': 'n',
  'त': 't', 'थ': 'th', 'द': 'd', 'ध': 'dh', 'न': 'n',
  'प': 'p', 'फ': 'ph', 'ब': 'b', 'भ': 'bh', 'म': 'm',
  'य': 'y', 'र': 'r', 'ल': 'l', 'ळ': 'l', 'व': 'v',
  'श': 'sh', 'ष': 'sh', 'स': 's', 'ह': 'h',
};

// Consonant + nukta (U+093C). Pre-composed forms are decomposed by NFD first.
const NUKTA: Record<string, string> = {
  'क': 'q', 'ख': 'kh', 'ग': 'gh', 'ज': 'z', 'ड': 'r', 'ढ': 'rh', 'फ': 'f', 'य': 'y',
};

const INDEPENDENT_VOWELS: Record<string, string> = {
  'अ': 'a', 'आ': 'aa', 'इ': 'i', 'ई': 'i', 'उ': 'u', 'ऊ': 'u', 'ऋ': 'ri',
  'ए': 'e', 'ऐ': 'ai', 'ऑ': 'o', 'ओ': 'o', 'औ': 'au', 'ऍ': 'e',
};

const MATRAS: Record<string, string> = {
  'ा': 'aa', 'ि': 'i', 'ी': 'i', 'ु': 'u', 'ू': 'u', 'ृ': 'ri',
  'े': 'e', 'ै': 'ai', 'ॉ': 'o', 'ो': 'o', 'ौ': 'au', 'ॅ': 'e',
};

const HALANT = '्';
const NUKTA_MARK = '़';
const ANUSVARA = 'ं';
const CHANDRABINDU = 'ँ';
const VISARGA = 'ः';

const DEVANAGARI_DIGITS = '०१२३४५६७८९';

function isDevanagari(ch: string): boolean {
  const c = ch.charCodeAt(0);
  return (c >= 0x0900 && c <= 0x097f) || c === 0x200c || c === 0x200d;
}

interface Unit {
  /** Latin for the consonant cluster ('' for an independent vowel). */
  c: string;
  /** Latin vowel, '' when none. */
  v: string;
  /** True while the vowel is just the inherent schwa (may be deleted). */
  schwa: boolean;
}

function transliterateWord(word: string): string {
  const units: Unit[] = [];
  const chars = Array.from(word).filter((ch) => ch !== '‌' && ch !== '‍');
  let i = 0;
  while (i < chars.length) {
    const ch = chars[i]!;
    const digit = DEVANAGARI_DIGITS.indexOf(ch);
    if (digit >= 0) {
      units.push({ c: String(digit), v: '', schwa: false });
      i++;
      continue;
    }
    if (ch === '।' || ch === '॥') {
      units.push({ c: '.', v: '', schwa: false });
      i++;
      continue;
    }
    if (INDEPENDENT_VOWELS[ch] !== undefined) {
      let v = INDEPENDENT_VOWELS[ch]!;
      const prev = units[units.length - 1];
      // आए -> aaye, आई -> aayee: glide between a vowel and a following front vowel.
      if (prev && prev.v !== '' && (v === 'e' || v === 'i' || v === 'ai')) v = 'y' + v;
      let nasal = '';
      let j = i + 1;
      while (j < chars.length && (chars[j] === ANUSVARA || chars[j] === CHANDRABINDU || chars[j] === VISARGA)) {
        nasal += chars[j] === VISARGA ? 'h' : 'n';
        j++;
      }
      units.push({ c: '', v: v + nasal, schwa: false });
      i = j;
      continue;
    }
    if (CONSONANTS[ch] !== undefined) {
      // Read a cluster: C (nukta)? (halant C (nukta)?)*
      let cluster = '';
      let j = i;
      let dead = false;
      for (;;) {
        const base = chars[j]!;
        let latin = CONSONANTS[base]!;
        j++;
        if (chars[j] === NUKTA_MARK) {
          latin = NUKTA[base] ?? latin;
          j++;
        }
        cluster += latin;
        if (chars[j] === HALANT) {
          j++;
          if (j < chars.length && CONSONANTS[chars[j]!] !== undefined) {
            if (cluster === 'j' && chars[j] === 'ञ') {
              // ज्ञ -> gy
              cluster = 'gy';
              j++;
              dead = false;
              break;
            }
            continue;
          }
          dead = true;
        }
        break;
      }
      let v = '';
      let schwa = false;
      if (!dead) {
        const m = chars[j];
        if (m !== undefined && MATRAS[m] !== undefined) {
          v = MATRAS[m]!;
          j++;
        } else {
          v = 'a';
          schwa = true;
        }
        let nasal = '';
        while (j < chars.length && (chars[j] === ANUSVARA || chars[j] === CHANDRABINDU || chars[j] === VISARGA)) {
          nasal += chars[j] === VISARGA ? 'h' : 'n';
          j++;
        }
        if (nasal) {
          v += nasal;
          schwa = false;
        }
      }
      units.push({ c: cluster, v, schwa });
      i = j;
      continue;
    }
    // Stray anusvara / matra / unknown mark: ignore.
    i++;
  }

  // Schwa deletion. Final first, then medial right to left.
  const last = units.length - 1;
  const hasWordFinalSchwa = last > 0 && units[last]!.schwa;
  if (hasWordFinalSchwa) units[last]!.v = '';
  else if (last >= 1 && units[last]!.v === 'aa') units[last]!.v = 'a';
  for (let k = last - 1; k >= 1; k--) {
    const u = units[k]!;
    if (!u.schwa) continue;
    const prev = units[k - 1]!;
    const next = units[k + 1]!;
    if (prev.v !== '' && next.v !== '' && next.c !== '') u.v = '';
  }
  return units.map((u) => u.c + u.v).join('');
}

/** Transliterate any Devanagari in `text` to simple Latin; everything else passes through unchanged. */
export function transliterate(text: string): string {
  const s = text.normalize('NFD');
  let out = '';
  let buf = '';
  for (const ch of s) {
    if (isDevanagari(ch)) {
      buf += ch;
    } else {
      if (buf) {
        out += transliterateWord(buf);
        buf = '';
      }
      out += ch;
    }
  }
  if (buf) out += transliterateWord(buf);
  return out.replace(/[̀-ͯ]/g, '');
}

// ---------------------------------------------------------------------------
// Phonetic keys and similarity
// ---------------------------------------------------------------------------

/**
 * Coarse phonetic key. Collapses aa/a, ee/i, oo/u, sh/s, chh/ch/c, v/w, z/j, ph/f, ou/au,
 * double letters and a trailing a/h. "Ramesh", "रमेश" and "Rmesh" end up near each other.
 */
export function phoneticKey(word: string): string {
  let s = transliterate(word).toLowerCase().replace(/[^a-z]/g, '');
  if (!s) return '';
  s = s
    .replace(/ph/g, 'f')
    .replace(/sh/g, 's')
    .replace(/chh?/g, 'c')
    .replace(/q/g, 'k')
    .replace(/z/g, 'j')
    .replace(/w/g, 'v')
    .replace(/ou/g, 'au')
    .replace(/aa+/g, 'a')
    .replace(/ee+|ii+/g, 'i')
    .replace(/oo+|uu+/g, 'u')
    .replace(/(.)\1+/g, '$1');
  while (s.length > 2 && (s.endsWith('a') || /[aeiou]h$/.test(s))) s = s.slice(0, -1);
  return s;
}

/** Consonant skeleton of a phonetic key (vowels removed). */
export function skeleton(key: string): string {
  return key.replace(/[aeiou]/g, '');
}

export function jaroWinkler(a: string, b: string): number {
  if (a === b) return a.length === 0 ? 0 : 1;
  if (!a.length || !b.length) return 0;
  const range = Math.max(0, Math.floor(Math.max(a.length, b.length) / 2) - 1);
  const am: boolean[] = new Array(a.length).fill(false);
  const bm: boolean[] = new Array(b.length).fill(false);
  let matches = 0;
  for (let i = 0; i < a.length; i++) {
    const lo = Math.max(0, i - range);
    const hi = Math.min(b.length - 1, i + range);
    for (let j = lo; j <= hi; j++) {
      if (!bm[j] && a[i] === b[j]) {
        am[i] = true;
        bm[j] = true;
        matches++;
        break;
      }
    }
  }
  if (matches === 0) return 0;
  let t = 0;
  let k = 0;
  for (let i = 0; i < a.length; i++) {
    if (!am[i]) continue;
    while (!bm[k]) k++;
    if (a[i] !== b[k]) t++;
    k++;
  }
  const m = matches;
  const jaro = (m / a.length + m / b.length + (m - t / 2) / m) / 3;
  let prefix = 0;
  for (let i = 0; i < Math.min(4, a.length, b.length); i++) {
    if (a[i] === b[i]) prefix++;
    else break;
  }
  return jaro + prefix * 0.1 * (1 - jaro);
}

// ---------------------------------------------------------------------------
// Tokenising
// ---------------------------------------------------------------------------

/** Soft boundary (comma, ellipsis, "?", "!"): names stay pending across it. */
export const SOFT = ',';
/** Hard boundary (full stop, danda): ends the sentence. */
export const HARD = '.';
/** Currency marker for "₹", "rs", "rupaye", "rupees". */
export const RS = 'rs';

const CURRENCY_KEYS = new Set(['rs', 'rupae', 'rupay', 'rupaye', 'rupe', 'rupeye', 'rupees', 'rupee', 'rupya', 'rupaiye', 'rupiya', 'rupaya', 'inr', 'rupye', 'rupayen'].map(phoneticKey));

/** Fillers that carry no meaning in an entry ("umm", "acha", "haan to"). Compared by phonetic key. */
const FILLER_WORDS = [
  'um', 'umm', 'uh', 'uhh', 'uhm', 'hmm', 'hm', 'mm', 'mmm', 'er', 'erm', 'ah', 'aah', 'oh',
  'acha', 'achha', 'accha', 'achcha', 'अच्छा', 'उम्म', 'हम्म', 'अं', 'उम',
  'haan', 'haa', 'han', 'ha', 'ji', 'jee', 'haanji', 'हाँ', 'हां', 'जी',
  'toh', 'to', 'so', 'okay', 'ok', 'yaar', 'yar', 'dekho', 'suno', 'like', 'well', 'basically', 'right',
];
const FILLER_KEYS = new Set(FILLER_WORDS.map(phoneticKey));

export function isFiller(token: string): boolean {
  return FILLER_KEYS.has(phoneticKey(token));
}

function joinThousands(s: string): string {
  let prev = '';
  let cur = s;
  while (prev !== cur) {
    prev = cur;
    cur = cur
      .replace(/(\d),(?=\d{2},\d{3}(?!\d))/g, '$1')
      .replace(/(\d),(?=\d{3}(?!\d))/g, '$1');
  }
  return cur;
}

/**
 * Split an utterance into tokens: lower-case Latin words, digit strings, and the markers
 * SOFT (",", "...", "?", "!"), HARD (".", "।") and RS (currency). Devanagari is transliterated first.
 */
export function tokenize(text: string): string[] {
  const s = joinThousands(transliterate(text).toLowerCase().replace(/[’‘]/g, "'").replace(/(\d)\s*½/g, '$1.5').replace(/½/g, ' 0.5 ').replace(/₹/g, ' rs ').replace(/\bchh?o[dr]\s*(ke|kar)\b/g, 'chhodkar'));
  const re = /\d+(?:\.\d+)?|[a-z]+(?:'[a-z]+)?|\.{2,}|…|[.]|[,;:!?]/g;
  const out: string[] = [];
  const push = (t: string) => {
    const prev = out[out.length - 1];
    if (t === SOFT || t === HARD) {
      if (prev === RS && t === HARD) return; // "Rs. 500"
      if (prev === SOFT || prev === HARD) {
        // keep the stronger boundary
        if (t === HARD) out[out.length - 1] = HARD;
        return;
      }
      if (out.length === 0) return;
    }
    if (t === RS && prev === RS) return;
    out.push(t);
  };
  for (const m of s.matchAll(re)) {
    const t = m[0];
    if (t === '.') push(HARD);
    else if (t === '…' || t.startsWith('..') || t === ',' || t === ';' || t === ':' || t === '!' || t === '?') push(SOFT);
    else if (/^[a-z]/.test(t) && CURRENCY_KEYS.has(phoneticKey(t))) push(RS);
    else push(t);
  }
  while (out.length && (out[out.length - 1] === SOFT || out[out.length - 1] === HARD)) out.pop();
  return out;
}

export function isBoundary(token: string | undefined): boolean {
  return token === SOFT || token === HARD;
}

/** Normalised text: transliterated, lower-case, no punctuation, no fillers, no currency marks. */
export function normalizeText(text: string): string {
  return tokenize(text)
    .filter((t) => !isBoundary(t) && t !== RS && !isFiller(t))
    .join(' ');
}
