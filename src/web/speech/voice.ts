// One voice-input object for the app: Sarvam when the server has a key, Chrome speech otherwise,
// and Chrome speech as the fallback when a Sarvam recording fails.
import type { Entry } from '../../engine/types.ts';
import {
  isRecognitionSupported,
  NOT_SUPPORTED_MESSAGE,
  startRecognition,
  type RecognitionErrorCode,
  type RecognitionSession,
} from './recognition.ts';
import { isSarvamRecordingSupported, startSarvamRecording } from './sarvam.ts';

export type SpeechSource = 'sarvam' | 'web-speech' | 'none';
export type ListenMode = 'free' | 'reply';

export interface ListenHandlers {
  onInterim(text: string): void;
  onResult(text: string, source: Entry['source']): void;
  onError(code: RecognitionErrorCode, message: string): void;
}

export interface VoiceInput {
  source: SpeechSource;
  supported: boolean;
  listen(mode: ListenMode, h: ListenHandlers): RecognitionSession;
}

const MODE_OPTIONS = {
  free: { silenceMs: 2500, maxMs: 25000 },
  // Replies are one or two words: stop sooner and at the first final phrase.
  reply: { silenceMs: 1200, maxMs: 9000, stopOnFinal: true },
} as const;

export function createVoiceInput(sarvamAvailable: boolean): VoiceInput {
  const web = isRecognitionSupported();
  const sarvam = sarvamAvailable && isSarvamRecordingSupported();
  const source: SpeechSource = sarvam ? 'sarvam' : web ? 'web-speech' : 'none';

  return {
    source,
    supported: source !== 'none',
    listen(mode, h) {
      const opts = { lang: 'hi-IN', ...MODE_OPTIONS[mode] };
      if (source === 'none') {
        queueMicrotask(() => h.onError('unsupported', NOT_SUPPORTED_MESSAGE));
        return { stop() {}, abort() {} };
      }
      const startWeb = () =>
        startRecognition(opts, {
          onInterim: h.onInterim,
          onFinal: (t) => h.onResult(t, 'web-speech'),
          onError: h.onError,
        });
      if (source === 'web-speech') return startWeb();

      let current: RecognitionSession = startSarvamRecording(opts, {
        onInterim: h.onInterim,
        onFinal: (t) => h.onResult(t, 'sarvam'),
        onError: (code, message) => {
          if (code === 'sarvam-failed' && web) current = startWeb();
          else h.onError(code, message);
        },
      });
      return {
        stop: () => current.stop(),
        abort: () => current.abort(),
      };
    },
  };
}
