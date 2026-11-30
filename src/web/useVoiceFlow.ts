// Side effects for the voice flow. The reducer in session.ts decides WHAT phase we are in; this hook
// does the speaking, listening and saving that belongs to each phase, and feeds results back as events.
import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import type { Engine, ParseResult, Reply, Worker } from '../engine/types.ts';
import { todayISO, type PastDayOffset } from './format.ts';
import {
  dayIssueText,
  initialSession,
  isWrittenSource,
  LOW_CONFIDENCE,
  reduce,
  resultToEntries,
  routeText,
  type Nav,
  type SessionState,
  type Source,
} from './session.ts';
import { NOT_SUPPORTED_MESSAGE } from './speech/recognition.ts';
import { hasPronoun } from './memory.ts';
import { bestGuess, bestReply, isEcho, repair } from './speech/hear.ts';
import { cancelSpeech, isSpeaking, lastSpoken, speak } from './speech/tts.ts';
import type { ListenMode, VoiceInput } from './speech/voice.ts';
import { newSaveId, type Store } from './store/index.ts';

// Spoken lines (Devanagari so the hi-IN voice reads them well).
export const SAY_LOW_CONFIDENCE = 'समझ नहीं आया, दोबारा बोलिए।';
export const SAY_DISCARDED = 'ठीक है, दोबारा बोलिए।';
export const SAY_YES_OR_NO = 'हाँ या नहीं बोलिए।';
export const SAY_PICK_ONE = 'समझ नहीं आया।';
export const SAY_SAVED = 'ठीक है, सेव हो गया।';
/** Saved for a past day: the spoken line names it. */
export const SAY_SAVED_DAY: Record<PastDayOffset, string> = {
  [-1]: 'ठीक है, कल की हाज़िरी सेव हो गई।',
  [-2]: 'ठीक है, परसों की हाज़िरी सेव हो गई।',
};

/** Quiet gap after the app stops talking, so the reply mic does not hear the tail of the speech. */
/** After this long without a word the conversation starts fresh. */
export const FORGET_MS = 5 * 60_000;

export const MIC_OPEN_DELAY_MS = 400;
const pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export interface FlowEnv {
  engine: Engine;
  store: Store;
  voice: VoiceInput;
  roster: Worker[];
  today: string;
  onSaved(): Promise<void>;
  onNav(nav: Nav): void;
  /** A short warning about unusual money in a result, '' when there is none. */
  caution(result: ParseResult): string;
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
  const [state, dispatch] = useReducer(reduce, initialSession, (init) => ({ ...init, micSupported: env.voice.supported }));
  const [interim, setInterim] = useState('');
  const [micOn, setMicOn] = useState(false);
  const envRef = useRef(env);
  envRef.current = env;
  const stateRef = useRef(state);
  stateRef.current = state;
  const sessRef = useRef<{ stop(): void; abort(): void } | null>(null);
  // Identifies speech started by this hook, so cleanup never cuts off speech started elsewhere.
  const ownerRef = useRef<object>({});
  const saveRef = useRef<{ result: ParseResult; id: string } | null>(null);

  // The conversation is forgotten after a quiet gap, so "उसको" never points at someone from an hour ago.
  const lastHeard = useRef(Date.now());

  /** Routes recognised or typed text: a reply while a question is open, otherwise a new utterance. */
  const route = useCallback((text: string, source: Source, mode: ListenMode) => {
    const { engine, roster } = envRef.current;
    const stale = Date.now() - lastHeard.current > FORGET_MS;
    lastHeard.current = Date.now();
    if (stale) dispatch({ type: 'forget' });
    const now = stale ? { ...stateRef.current, turns: [], hint: null } : stateRef.current;
    // The work day is fixed here, when the text is parsed: a save that runs past midnight keeps it.
    dispatch(routeText(engine, roster, now, text, source, mode, todayISO()));
  }, []);

  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const e = envRef.current;
    const s = state;
    const owner = ownerRef.current;
    const say = (text: string) => speak(text, owner);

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
        onResult: (text, source, guesses) => {
          if (!alive) return;
          sessRef.current = null;
          setMicOn(false);
          setInterim('');
          const env = envRef.current;
          const now = stateRef.current;
          const heard = (guesses?.length ? guesses : [text]).map((g) => g.trim()).filter((g) => g && !isEcho(g, lastSpoken()));
          const names = now.ambiguity?.candidateIds.map((id) => env.roster.find((w) => w.id === id)).filter((w): w is Worker => !!w) ?? [];
          const clean = mode === 'reply' ? bestReply(env.engine, names, heard) : now.turns.length && heard[0] && hasPronoun(heard[0]) ? repair(heard[0]) : bestGuess(env.engine, env.roster, heard, LOW_CONFIDENCE);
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
          if (s.notice === 'low-confidence') await say(s.hint?.say ?? SAY_LOW_CONFIDENCE);
          else if (s.notice === 'discarded') await say(SAY_DISCARDED);
          else if (s.notice === 'day-issue' && s.result) await say(dayIssueText(e.engine, s.result, e.roster));
          if (alive) {
            await pause(MIC_OPEN_DELAY_MS);
            if (alive) open('free');
          }
          break;
        }
        case 'idle': {
          // Two lines in a row that could not be used: say what would work, and wait for a tap.
          if (s.notice === 'low-confidence' && s.hint && !isWrittenSource(s.source)) await say(s.hint.say);
          // Typed text with a day problem: nothing saved, the instruction is spoken and shown.
          if (s.notice === 'day-issue' && s.result) await say(dayIssueText(e.engine, s.result, e.roster));
          break;
        }
        case 'reviewing': {
          if (!s.result) break;
          await say(`${e.caution(s.result)} ${e.engine.readBack(s.result, e.roster)}`.trim());
          if (alive) dispatch({ type: 'readback-done' });
          break;
        }
        case 'asking-which': {
          if (!s.ambiguity || !s.autoListen) break;
          const lead = s.notice === 'unclear' ? SAY_PICK_ONE + ' ' : '';
          await say(lead + e.engine.askWhich(s.ambiguity, e.roster));
          if (alive) await pause(MIC_OPEN_DELAY_MS);
          if (alive) open('reply');
          break;
        }
        case 'confirming': {
          if (!s.autoListen) break;
          if (s.notice === 'unclear') await say(SAY_YES_OR_NO);
          if (alive) await pause(MIC_OPEN_DELAY_MS);
          if (alive) open('reply');
          break;
        }
        case 'saving': {
          if (!s.result) break;
          try {
            // One id per confirmed result: a retry after a lost answer must not add an advance twice.
            if (saveRef.current?.result !== s.result) saveRef.current = { result: s.result, id: newSaveId() };
            await e.store.addEntries(resultToEntries(s.result, s.date || e.today, s.transcript, s.source), saveRef.current.id);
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
          void say(s.result?.dayOffset ? SAY_SAVED_DAY[s.result.dayOffset] : SAY_SAVED);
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
      cancelSpeech(owner); // only speech this hook started
      setMicOn(false);
      setInterim('');
    };
  }, [state.seq, route]);

  // The voice source can change after load (the server reports whether Sarvam is configured).
  const micSupported = env.voice.supported;
  useEffect(() => {
    dispatch({ type: 'mic-support', supported: micSupported });
  }, [micSupported]);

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
    // A pending entry is never thrown away by the mic button: while the app is still talking, tapping
    // only stops the speech, and the flow carries on to listen for the reply.
    if (s.phase === 'reviewing' || ((s.phase === 'asking-which' || s.phase === 'confirming') && isSpeaking())) {
      cancelSpeech();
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
      if (clean) route(repair(clean), source, 'free');
    }, [route]),
    answer: useCallback((reply: Reply) => dispatch({ type: 'reply', reply }), []),
    pickCandidate: useCallback((workerId: string) => dispatch({ type: 'reply', reply: { kind: 'choice', workerId } }), []),
    cancel: useCallback(() => dispatch({ type: 'cancel' }), []),
    retry: useCallback(() => dispatch({ type: 'retry' }), []),
  };
}
