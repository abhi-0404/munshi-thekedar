// Pure state machine for the voice flow. No speech, no fetch, no React: side effects live in useVoiceFlow.ts,
// which reacts to the phase this reducer returns.
//
//   idle -> listening -> reviewing -> confirming -> saving -> saved
//                 |          ^  (asking-which, once per unclear name)
//                 +-> idle (query: hisaab / summary)       any phase -> error
//
import type { Action, Ambiguity, Entry, ParseResult, Reply } from '../engine/types.ts';
import type { Period } from './format.ts';

export type Source = Entry['source'];
export type NewEntry = Omit<Entry, 'id' | 'createdAt'>;

export type Phase = 'idle' | 'listening' | 'reviewing' | 'asking-which' | 'confirming' | 'saving' | 'saved' | 'error';

export type Notice = 'low-confidence' | 'unclear' | 'discarded' | 'nothing-heard' | null;

/** Where the UI should go after a query. */
export type Nav = { kind: 'hisaab'; workerId: string; period: Period } | { kind: 'summary-today' };

export const LOW_CONFIDENCE = 0.6;
/** After this many unclear replies in a row the app stops auto-listening and waits for the buttons. */
export const MAX_UNCLEAR = 2;

export interface SessionState {
  phase: Phase;
  /** Bumped on every transition that should (re)run the side effects for the phase. */
  seq: number;
  transcript: string;
  source: Source;
  /** The parse result being reviewed. Resolved ambiguities are folded into `actions`. */
  result: ParseResult | null;
  /** The ambiguity being asked about (first of result.ambiguities, or a synthetic one for a query). */
  ambiguity: Ambiguity | null;
  /** Set when `ambiguity` belongs to a hisaab query rather than an entry. */
  queryPeriod: Period | null;
  notice: Notice;
  unclearCount: number;
  /** Whether the mic should open by itself to hear a reply. */
  autoListen: boolean;
  nav: Nav | null;
  error: string | null;
  savedCount: number;
}

export const initialSession: SessionState = {
  phase: 'idle',
  seq: 0,
  transcript: '',
  source: 'typed',
  result: null,
  ambiguity: null,
  queryPeriod: null,
  notice: null,
  unclearCount: 0,
  autoListen: true,
  nav: null,
  error: null,
  savedCount: 0,
};

export type SessionEvent =
  | { type: 'start' }
  | { type: 'relisten' }
  | { type: 'utterance'; text: string; source: Source; result: ParseResult }
  | { type: 'reply'; reply: Reply }
  | { type: 'readback-done' }
  | { type: 'heard-nothing' }
  | { type: 'mic-error'; message: string }
  | { type: 'save-ok' }
  | { type: 'save-failed'; message: string }
  | { type: 'retry' }
  | { type: 'nav-done' }
  | { type: 'cancel' }
  | { type: 'reset' };

function bump(s: SessionState, patch: Partial<SessionState>): SessionState {
  return { ...s, ...patch, seq: s.seq + 1 };
}

/** A clean state (nothing pending) with a fresh seq. */
function fresh(s: SessionState, patch: Partial<SessionState> = {}): SessionState {
  return { ...initialSession, ...patch, seq: s.seq + 1 };
}

function isActionable(r: ParseResult): boolean {
  return r.actions.length > 0 || r.ambiguities.length > 0;
}

/** Entries to persist for a confirmed result. One Entry per action, all sharing the utterance. */
export function resultToEntries(result: ParseResult, date: string, transcript: string, source: Source): NewEntry[] {
  return result.actions.map((action: Action) => ({ date, action, transcript, source }));
}

/** Phases in which a result is on screen waiting for a decision. */
export function isReviewPhase(p: Phase): boolean {
  return p === 'reviewing' || p === 'asking-which' || p === 'confirming' || p === 'saving';
}

function onUtterance(s: SessionState, text: string, source: Source, result: ParseResult): SessionState {
  const base: Partial<SessionState> = {
    transcript: text,
    source,
    result,
    ambiguity: null,
    queryPeriod: null,
    notice: null,
    unclearCount: 0,
    autoListen: true,
    nav: null,
    error: null,
    savedCount: 0,
  };
  const q = result.query;
  if (q) {
    if (q.kind === 'hisaab') {
      return bump(s, { ...base, phase: 'idle', result: null, nav: { kind: 'hisaab', workerId: q.workerId, period: q.period } });
    }
    if (q.kind === 'summary-today') {
      return bump(s, { ...base, phase: 'idle', result: null, nav: { kind: 'summary-today' } });
    }
    // hisaab-ambiguous: ask which worker, then go to that worker's hisaab.
    const ambiguity: Ambiguity = {
      heard: q.heard,
      candidateIds: q.candidateIds,
      pending: { kind: 'attendance', workerId: '', days: 1 },
    };
    return bump(s, { ...base, phase: 'asking-which', ambiguity, queryPeriod: q.period });
  }
  if (result.confidence < LOW_CONFIDENCE || !isActionable(result)) {
    // Keep the mic open: the UI says "Samajh nahi aaya, dobara boliye".
    return bump(s, { ...base, phase: 'listening', notice: 'low-confidence' });
  }
  if (result.ambiguities.length > 0) {
    return bump(s, { ...base, phase: 'asking-which', ambiguity: result.ambiguities[0] });
  }
  return bump(s, { ...base, phase: 'reviewing' });
}

function onUnclear(s: SessionState): SessionState {
  const unclearCount = s.unclearCount + 1;
  return bump(s, { notice: 'unclear', unclearCount, autoListen: unclearCount < MAX_UNCLEAR });
}

function onDiscard(s: SessionState): SessionState {
  return bump(s, {
    phase: 'listening',
    notice: 'discarded',
    result: null,
    ambiguity: null,
    queryPeriod: null,
    unclearCount: 0,
    autoListen: true,
  });
}

function onChoice(s: SessionState, workerId: string): SessionState {
  const amb = s.ambiguity;
  if (!amb || !amb.candidateIds.includes(workerId)) return onUnclear(s);
  if (s.queryPeriod) {
    return bump(s, {
      phase: 'idle',
      result: null,
      ambiguity: null,
      nav: { kind: 'hisaab', workerId, period: s.queryPeriod },
      queryPeriod: null,
      notice: null,
      unclearCount: 0,
    });
  }
  if (!s.result) return onUnclear(s);
  const resolved = { ...amb.pending, workerId } as Action;
  const remaining = s.result.ambiguities.slice(1);
  const result: ParseResult = { ...s.result, actions: [...s.result.actions, resolved], ambiguities: remaining };
  if (remaining.length > 0) {
    return bump(s, { result, ambiguity: remaining[0], notice: null, unclearCount: 0, autoListen: true });
  }
  return bump(s, { phase: 'reviewing', result, ambiguity: null, notice: null, unclearCount: 0, autoListen: true });
}

function onReply(s: SessionState, reply: Reply): SessionState {
  switch (s.phase) {
    case 'asking-which':
      if (reply.kind === 'choice') return onChoice(s, reply.workerId);
      if (reply.kind === 'no') return onDiscard(s);
      return onUnclear(s);
    case 'reviewing':
    case 'confirming':
      if (reply.kind === 'yes') return bump(s, { phase: 'saving', notice: null, error: null });
      if (reply.kind === 'no') return onDiscard(s);
      // While the read-back is still playing, a stray reply is simply ignored.
      return s.phase === 'confirming' ? onUnclear(s) : s;
    default:
      return s;
  }
}

export function reduce(s: SessionState, e: SessionEvent): SessionState {
  switch (e.type) {
    case 'start':
      if (s.phase === 'saving') return s;
      return fresh(s, { phase: 'listening' });
    case 'relisten':
      if (s.phase !== 'asking-which' && s.phase !== 'confirming') return s;
      return bump(s, { autoListen: true, unclearCount: 0, notice: null });
    case 'utterance':
      if (s.phase === 'saving') return s;
      return onUtterance(s, e.text, e.source, e.result);
    case 'reply':
      return onReply(s, e.reply);
    case 'readback-done':
      if (s.phase !== 'reviewing') return s;
      return bump(s, { phase: 'confirming', autoListen: true, unclearCount: 0, notice: null });
    case 'heard-nothing':
      if (s.phase === 'listening') return bump(s, { phase: 'idle', notice: 'nothing-heard' });
      if (s.phase === 'asking-which' || s.phase === 'confirming') return { ...s, autoListen: false };
      return s;
    case 'mic-error':
      if (s.phase === 'listening') return bump(s, { phase: 'error', error: e.message, result: null });
      if (s.phase === 'asking-which' || s.phase === 'confirming') return { ...s, autoListen: false, error: e.message };
      return s;
    case 'save-ok':
      if (s.phase !== 'saving') return s;
      return bump(s, { phase: 'saved', savedCount: s.result?.actions.length ?? 0, ambiguity: null, error: null });
    case 'save-failed':
      if (s.phase !== 'saving') return s;
      return bump(s, { phase: 'error', error: e.message });
    case 'retry':
      if (s.phase === 'error' && s.result && isActionable(s.result)) return bump(s, { phase: 'saving', error: null });
      return fresh(s);
    case 'nav-done':
      return s.nav ? { ...s, nav: null } : s;
    case 'cancel':
    case 'reset':
      return fresh(s);
  }
}
