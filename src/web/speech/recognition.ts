// Thin typed wrapper over the browser's speech recognition (webkitSpeechRecognition / SpeechRecognition).
// Contract: every call to startRecognition ends with EXACTLY ONE of onFinal(text) or onError(...),
// unless abort() was called (then nothing fires).

export type RecognitionErrorCode =
  | 'not-allowed'
  | 'no-mic'
  | 'network'
  | 'unsupported'
  | 'sarvam-failed'
  | 'other';

export interface RecognitionHandlers {
  onInterim?(text: string): void;
  /** Final transcript, best guess first, then the recogniser's other guesses. May be '' when nothing was heard. */
  onFinal(text: string, guesses?: string[]): void;
  onError(code: RecognitionErrorCode, message: string): void;
}

export interface RecognitionOptions {
  lang?: string;
  /** Stop this long after the last words. Default 2500 ms. */
  silenceMs?: number;
  /** Hard cap on one recording. Default 25 s. */
  maxMs?: number;
  /** Stop at the first final phrase (short replies like "haan"). */
  stopOnFinal?: boolean;
}

export interface RecognitionSession {
  /** Stop listening and deliver what was heard so far. */
  stop(): void;
  /** Stop and deliver nothing. */
  abort(): void;
}

export const DEFAULT_SILENCE_MS = 2500;

// The DOM lib has no types for the Web Speech recognition API, so describe the part we use.
export interface SpeechAlternativeLike {
  transcript: string;
  confidence?: number;
}
export interface SpeechResultLike {
  readonly length: number;
  readonly isFinal: boolean;
  [index: number]: SpeechAlternativeLike;
}
export interface SpeechResultsLike {
  readonly length: number;
  [index: number]: SpeechResultLike;
}
interface SpeechEventLike {
  results: SpeechResultsLike;
}
interface SpeechErrorLike {
  error: string;
}
interface RecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((e: SpeechEventLike) => void) | null;
  onerror: ((e: SpeechErrorLike) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
type RecognitionCtor = new () => RecognitionLike;

function getCtor(): RecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function isRecognitionSupported(): boolean {
  return getCtor() !== null;
}

export const NOT_SUPPORTED_MESSAGE =
  'Is browser mein bolna nahi chalta. Chrome use kijiye, ya neeche likhiye / Wispr Flow se bolein.';

export const INSECURE_MIC_MESSAGE = 'Mic sirf https ya localhost par chalta hai. Live site kholiye, ya neeche likhiye.';

function isSecureNow(): boolean {
  return typeof window === 'undefined' || window.isSecureContext !== false;
}

/** Friendly Hinglish message for a Web Speech error name. `secure` defaults to the page's real context. */
export function describeError(error: string, secure: boolean = isSecureNow()): { code: RecognitionErrorCode; message: string } {
  switch (error) {
    case 'not-allowed':
    case 'service-not-allowed':
      if (!secure) return { code: 'not-allowed', message: INSECURE_MIC_MESSAGE };
      return { code: 'not-allowed', message: 'Mic ki ijazat nahi mili. Browser mein mic allow kijiye, ya neeche likhiye.' };
    case 'audio-capture':
      return { code: 'no-mic', message: 'Mic nahi mila. Mic jodiye ya neeche likhiye.' };
    case 'network':
      return { code: 'network', message: 'Internet ki dikkat hai, bolna abhi nahi chalega. Neeche likhiye.' };
    case 'language-not-supported':
      return { code: 'unsupported', message: 'Is phone par Hindi bolna supported nahi hai. Neeche likhiye.' };
    default:
      return { code: 'other', message: 'Awaaz sunne mein dikkat aayi. Dobara try kijiye.' };
  }
}

function isAndroid(): boolean {
  return typeof navigator !== 'undefined' && /android/i.test(navigator.userAgent);
}

/**
 * Joins the result chunks into one transcript. Rebuilt from index 0 each time. Android Chrome in
 * continuous mode can repeat or extend earlier final chunks, so on Android we:
 *  - skip final chunks with confidence 0 (the repeats), as long as some other final has a real confidence;
 *  - replace the text so far when a chunk starts with it (an extended repeat), and skip a chunk the
 *    text so far already ends with (an exact repeat).
 */
export function collectTranscript(
  results: SpeechResultsLike,
  android: boolean = isAndroid(),
): { text: string; hasFinal: boolean } {
  let hasFinal = false;
  let anyConfident = false;
  for (let i = 0; i < results.length; i++) {
    if (results[i].isFinal) {
      hasFinal = true;
      if ((results[i][0]?.confidence ?? 0) > 0) anyConfident = true;
    }
  }
  let text = '';
  for (let i = 0; i < results.length; i++) {
    const r = results[i];
    const alt = r[0];
    const part = (alt?.transcript ?? '').trim();
    if (!part) continue;
    if (android) {
      if (r.isFinal && anyConfident && (alt?.confidence ?? 0) === 0) continue;
      if (text && part.startsWith(text)) {
        text = part;
        continue;
      }
      if (text.endsWith(part)) continue;
    }
    text += (text ? ' ' : '') + part;
  }
  return { text: text.trim(), hasFinal };
}

export const MAX_GUESSES = 5;

/**
 * The whole utterance in up to five versions: the best guess, then the same utterance with one phrase swapped for one of
 * its other guesses. Names and number words are where the first guess is most often wrong.
 */
export function collectGuesses(results: SpeechResultsLike, android: boolean = isAndroid()): string[] {
  const best = collectTranscript(results, android).text;
  const out = best ? [best] : [];
  for (let i = 0; i < results.length && out.length < MAX_GUESSES; i++) {
    const r = results[i];
    const first = (r[0]?.transcript ?? '').trim();
    for (let k = 1; k < r.length && out.length < MAX_GUESSES; k++) {
      const other = (r[k]?.transcript ?? '').trim();
      if (!first || !other) continue;
      const text = best.replace(first, other);
      if (!out.includes(text)) out.push(text);
    }
  }
  return out;
}

export function startRecognition(opts: RecognitionOptions, h: RecognitionHandlers): RecognitionSession {
  const Ctor = getCtor();
  if (!Ctor) {
    queueMicrotask(() => h.onError('unsupported', NOT_SUPPORTED_MESSAGE));
    return { stop() {}, abort() {} };
  }
  const silenceMs = opts.silenceMs ?? DEFAULT_SILENCE_MS;
  const rec = new Ctor();
  rec.lang = opts.lang ?? 'hi-IN';
  rec.continuous = !opts.stopOnFinal;
  rec.interimResults = true;
  rec.maxAlternatives = MAX_GUESSES;

  let text = '';
  let guesses: string[] = [];
  let done = false;
  let aborted = false;
  let failed: { code: RecognitionErrorCode; message: string } | null = null;
  let silenceTimer: ReturnType<typeof setTimeout> | undefined;
  const maxTimer = setTimeout(() => safeStop(), opts.maxMs ?? 25000);

  function clearTimers(): void {
    clearTimeout(silenceTimer);
    clearTimeout(maxTimer);
  }
  function safeStop(): void {
    try {
      rec.stop();
    } catch {
      // already stopped
    }
  }
  function finish(): void {
    if (done) return;
    done = true;
    clearTimers();
    if (aborted) return;
    if (failed && !text) h.onError(failed.code, failed.message);
    else h.onFinal(text, guesses);
  }

  rec.onresult = (e) => {
    const got = collectTranscript(e.results);
    text = got.text;
    guesses = collectGuesses(e.results);
    h.onInterim?.(text);
    clearTimeout(silenceTimer);
    if (opts.stopOnFinal && got.hasFinal) {
      safeStop();
      return;
    }
    silenceTimer = setTimeout(safeStop, silenceMs);
  };
  rec.onerror = (e) => {
    // "no-speech" and "aborted" just mean nothing was said: end quietly with an empty transcript.
    if (e.error === 'no-speech' || e.error === 'aborted') return;
    failed = describeError(e.error);
  };
  rec.onend = finish;

  try {
    rec.start();
  } catch {
    failed = describeError('other');
    finish();
  }

  return {
    stop() {
      safeStop();
      // Some browsers never fire onend after stop(); make sure we still finish.
      setTimeout(finish, 1500);
    },
    abort() {
      aborted = true;
      try {
        rec.abort();
      } catch {
        // already stopped
      }
      finish();
    },
  };
}
