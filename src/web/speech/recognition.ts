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
  /** Final transcript. May be '' when nothing was heard. */
  onFinal(text: string): void;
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
interface SpeechAlternativeLike {
  transcript: string;
}
interface SpeechResultLike {
  readonly length: number;
  readonly isFinal: boolean;
  [index: number]: SpeechAlternativeLike;
}
interface SpeechEventLike {
  results: { readonly length: number; [index: number]: SpeechResultLike };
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

/** Friendly Hinglish message for a Web Speech error name. */
export function describeError(error: string): { code: RecognitionErrorCode; message: string } {
  switch (error) {
    case 'not-allowed':
    case 'service-not-allowed':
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

/** Joins every result chunk. Rebuilt from index 0 each time, so Android's repeated chunks never double up. */
export function collectTranscript(results: SpeechEventLike['results']): { text: string; hasFinal: boolean } {
  let text = '';
  let hasFinal = false;
  for (let i = 0; i < results.length; i++) {
    const r = results[i];
    const part = r[0]?.transcript ?? '';
    text += (text && part && !text.endsWith(' ') && !part.startsWith(' ') ? ' ' : '') + part;
    if (r.isFinal) hasFinal = true;
  }
  return { text: text.trim(), hasFinal };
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
  rec.maxAlternatives = 1;

  let text = '';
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
    else h.onFinal(text);
  }

  rec.onresult = (e) => {
    const got = collectTranscript(e.results);
    text = got.text;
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
