// Side effects for the voice flow. The reducer in session.ts decides WHAT phase we are in; this hook
// does the speaking, listening and saving that belongs to each phase, and feeds results back as events.
import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import type { Engine, Reply, Worker } from '../engine/types.ts';
import {
  initialSession,
  LOW_CONFIDENCE,
  reduce,
  resultToEntries,
  type Nav,
  type SessionState,
  type Source,
} from './session.ts';
import { NOT_SUPPORTED_MESSAGE } from './speech/recognition.ts';
import { cancelSpeech, speak } from './speech/tts.ts';
import type { ListenMode, VoiceInput } from './speech/voice.ts';
import type { Store } from './store/index.ts';

// Spoken lines (Devanagari so the hi-IN voice reads them well).
export const SAY_LOW_CONFIDENCE = 'समझ नहीं आया, दोबारा बोलिए।';
export const SAY_DISCARDED = 'ठीक है, दोबारा बोलिए।';
export const SAY_YES_OR_NO = 'हाँ या नहीं बोलिए।';
export const SAY_PICK_ONE = 'समझ नहीं आया।';
export const SAY_SAVED = 'ठीक है, सेव हो गया।';

export interface FlowEnv {
  engine: Engine;
  store: Store;
  voice: VoiceInput;
  roster: Worker[];
  today: string;
  onSaved(): Promise<void>;
  onNav(nav: Nav): void;
}

export interface VoiceFlow {
  state: SessionState;
  interim: string;
  micOn: boolean;
  toggleMic(): void;
  /** Text from the box (typed or Wispr Flow) or a sample chip: runs through the same pipeline as speech. */
  submitText(text: string, source: Source): void;
  answer(reply: Reply): void;
  pickCandidate(workerId: string): void;
  cancel(): void;
  retry(): void;
}

export function useVoiceFlow(env: FlowEnv): VoiceFlow {
  const [state, dispatch] = useReducer(reduce, initialSession);
  const [interim, setInterim] = useState('');
  const [micOn, setMicOn] = useState(false);
  const envRef = useRef(env);
  envRef.current = env;
  const stateRef = useRef(state);
  stateRef.current = state;
  const sessRef = useRef<{ stop(): void; abort(): void } | null>(null);

  /** Routes recognised or typed text: a reply while a question is open, otherwise a new utterance. */
  const route = useCallback((text: string, source: Source, mode: ListenMode) => {
    const { engine, roster } = envRef.current;
    const s = stateRef.current;
    const waiting = s.phase === 'asking-which' || s.phase === 'confirming' || s.phase === 'reviewing';
    if (waiting) {
      const candidates: Worker[] =
        s.phase === 'asking-which' && s.ambiguity
          ? s.ambiguity.candidateIds.map((id) => roster.find((w) => w.id === id)).filter((w): w is Worker => !!w)
          : [];
      const reply = engine.parseReply(text, candidates);
      if (reply.kind !== 'unclear') {
        dispatch({ type: 'reply', reply });
        return;
      }
      // Not an answer: it may be a fresh sentence ("Pappu ki dedh hazri"), unless the mic was only listening for a reply.
      const fresh = engine.parse(text, roster);
      const usable = fresh.confidence >= LOW_CONFIDENCE && (fresh.actions.length > 0 || fresh.ambiguities.length > 0 || !!fresh.query);
      if (usable && (mode === 'free' || source === 'typed' || source === 'wispr-flow')) {
        dispatch({ type: 'utterance', text, source, result: fresh });
        return;
      }
      dispatch({ type: 'reply', reply });
      return;
    }
    dispatch({ type: 'utterance', text, source, result: engine.parse(text, roster) });
  }, []);

  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const e = envRef.current;
    const s = state;

    const open = (mode: ListenMode) => {
      if (!e.voice.supported) {
        if (mode === 'free') dispatch({ type: 'mic-error', message: NOT_SUPPORTED_MESSAGE });
        return;
      }
      setMicOn(true);
      sessRef.current = e.voice.listen(mode, {
        onInterim: (t) => {
          if (alive) setInterim(t);
        },
        onResult: (text, source) => {
          if (!alive) return;
          sessRef.current = null;
          setMicOn(false);
          setInterim('');
          const clean = text.trim();
          if (clean) route(clean, source, mode);
          else dispatch({ type: 'heard-nothing' });
        },
        onError: (_code, message) => {
          if (!alive) return;
          sessRef.current = null;
          setMicOn(false);
          setInterim('');
          dispatch({ type: 'mic-error', message });
        },
      });
    };

    void (async () => {
      switch (s.phase) {
        case 'listening': {
          if (s.notice === 'low-confidence') await speak(SAY_LOW_CONFIDENCE);
          else if (s.notice === 'discarded') await speak(SAY_DISCARDED);
          if (alive) open('free');
          break;
        }
        case 'reviewing': {
          if (!s.result) break;
          await speak(e.engine.readBack(s.result, e.roster));
          if (alive) dispatch({ type: 'readback-done' });
          break;
        }
        case 'asking-which': {
          if (!s.ambiguity || !s.autoListen) break;
          const lead = s.notice === 'unclear' ? SAY_PICK_ONE + ' ' : '';
          await speak(lead + e.engine.askWhich(s.ambiguity, e.roster));
          if (alive) open('reply');
          break;
        }
        case 'confirming': {
          if (!s.autoListen) break;
          if (s.notice === 'unclear') await speak(SAY_YES_OR_NO);
          if (alive) open('reply');
          break;
        }
        case 'saving': {
          if (!s.result) break;
          try {
            await e.store.addEntries(resultToEntries(s.result, e.today, s.transcript, s.source));
            if (!alive) break;
            await e.onSaved();
            if (!alive) break;
            dispatch({ type: 'save-ok' });
          } catch (err) {
            if (alive) dispatch({ type: 'save-failed', message: err instanceof Error ? err.message : 'Save nahi ho paya.' });
          }
          break;
        }
        case 'saved': {
          void speak(SAY_SAVED);
          timer = setTimeout(() => {
            if (alive) dispatch({ type: 'reset' });
          }, 5000);
          break;
        }
        default:
          break;
      }
    })();

    return () => {
      alive = false;
      clearTimeout(timer);
      sessRef.current?.abort();
      sessRef.current = null;
      cancelSpeech();
      setMicOn(false);
      setInterim('');
    };
  }, [state.seq, route]);

  // Queries (hisaab, summary) hand control to the app, once.
  useEffect(() => {
    if (!state.nav) return;
    envRef.current.onNav(state.nav);
    dispatch({ type: 'nav-done' });
  }, [state.nav]);

  const toggleMic = useCallback(() => {
    const s = stateRef.current;
    if (sessRef.current) {
      sessRef.current.stop();
      return;
    }
    if (s.phase === 'asking-which' || s.phase === 'confirming') dispatch({ type: 'relisten' });
    else if (s.phase === 'listening') dispatch({ type: 'cancel' });
    else dispatch({ type: 'start' });
  }, []);

  return {
    state,
    interim,
    micOn,
    toggleMic,
    submitText: useCallback((text: string, source: Source) => {
      const clean = text.trim();
      if (clean) route(clean, source, 'free');
    }, [route]),
    answer: useCallback((reply: Reply) => dispatch({ type: 'reply', reply }), []),
    pickCandidate: useCallback((workerId: string) => dispatch({ type: 'reply', reply: { kind: 'choice', workerId } }), []),
    cancel: useCallback(() => dispatch({ type: 'cancel' }), []),
    retry: useCallback(() => dispatch({ type: 'retry' }), []),
  };
}
