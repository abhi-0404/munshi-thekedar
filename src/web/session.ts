// Pure state machine for the voice flow. No speech, no fetch, no React: side effects live in useVoiceFlow.ts,
// which reacts to the phase this reducer returns.
//
//   idle -> listening -> reviewing -> confirming -> saving -> saved
//                 |          ^  (asking-which, once per unclear name)
//                 +-> idle (query: hisaab / summary)       any phase -> error
//
import { hasPronoun, remember, resolveAlso, resolvePronoun, turnOf, type Turn } from './memory.ts';
import { aboutOf, askOf, completed, hintFor, isQuestion, type About, type Ask, type Hint } from './talk.ts';
import type { Action, Ambiguity, Engine, Entry, ParseResult, Reply, Worker } from '../engine/types.ts';
import { addDays, todayISO, type Period } from './format.ts';

export type Source = Entry['source'];
export type NewEntry = Omit<Entry, 'id' | 'createdAt'>;

export type Phase = 'idle' | 'listening' | 'reviewing' | 'asking-which' | 'confirming' | 'saving' | 'saved' | 'error';

export type Notice = 'low-confidence' | 'unclear' | 'discarded' | 'nothing-heard' | 'day-issue' | null;

/** Where the UI should go after a query. */
export type Nav = { kind: 'hisaab'; workerId: string; period: Period } | { kind: 'summary-today' } | { kind: 'talk'; ask: Ask } | { kind: 'about'; about: About };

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
  /**
   * The work day (YYYY-MM-DD) of `result`, fixed when the utterance was parsed (local today + dayOffset), not
   * when it is saved. It lives next to `result`, so the ambiguity question, retry and a save that runs past
   * midnight all keep it. '' when nothing is pending.
   */
  date: string;
  /** The ambiguity being asked about (first of result.ambiguities, or a synthetic one for a query). */
  ambiguity: Ambiguity | null;
  /** Set when `ambiguity` belongs to a hisaab query rather than an entry. */
  queryPeriod: Period | null;
  notice: Notice;
  unclearCount: number;
  /** Whether the mic should open by itself to hear a reply. */
  autoListen: boolean;
  /** False in a typing-only browser (no Web Speech): the flow never tries to open the mic by itself there. */
  micSupported: boolean;
  nav: Nav | null;
  error: string | null;
  savedCount: number;
  /** What to say or do next after a line that was not enough. Kept until a line works, so it can be completed. */
  hint: Hint | null;
  /** Spoken lines in a row that could not be used: after two the mic stops opening by itself. */
  lowCount: number;
  /** The last few confirmed lines and questions (see memory.ts). Survives resets, never grows past MAX_TURNS. */
  turns: Turn[];
}

export const initialSession: SessionState = {
  phase: 'idle',
  seq: 0,
  transcript: '',
  source: 'typed',
  result: null,
  date: '',
  ambiguity: null,
  queryPeriod: null,
  notice: null,
  unclearCount: 0,
  autoListen: true,
  micSupported: true,
  nav: null,
  error: null,
  savedCount: 0,
  hint: null,
  lowCount: 0,
  turns: [],
};

export type SessionEvent =
  | { type: 'start' }
  | { type: 'relisten' }
  | { type: 'mic-support'; supported: boolean }
  /** `date` is the work day the result is about, worked out when the text was parsed (see dateForResult). */
  | { type: 'utterance'; text: string; source: Source; result: ParseResult; date: string; hint?: Hint }
  /** A question or a greeting: answered, never saved. */
  | { type: 'talk'; text: string; source: Source; ask: Ask }
  | { type: 'about'; text: string; source: Source; about: About }
  | { type: 'reply'; reply: Reply }
  | { type: 'readback-done' }
  | { type: 'heard-nothing' }
  | { type: 'mic-error'; message: string }
  | { type: 'save-ok' }
  | { type: 'save-failed'; message: string }
  | { type: 'retry' }
  | { type: 'nav-done' }
  | { type: 'cancel' }
  | { type: 'reset' }
  /** A long quiet gap: the conversation is over. */
  | { type: 'forget' };

function bump(s: SessionState, patch: Partial<SessionState>): SessionState {
  return { ...s, ...patch, seq: s.seq + 1 };
}

/** A clean state (nothing pending) with a fresh seq. */
function fresh(s: SessionState, patch: Partial<SessionState> = {}): SessionState {
  return { ...initialSession, micSupported: s.micSupported, turns: s.turns, ...patch, seq: s.seq + 1 };
}

function isActionable(r: ParseResult): boolean {
  return r.actions.length > 0 || r.ambiguities.length > 0;
}

/** Text that came from the box or a chip (the person chose to send it), not from the mic. */
export function isWrittenSource(source: Source): boolean {
  return source === 'typed' || source === 'wispr-flow';
}

/**
 * A sentence the engine understood well enough to act on (or answer, for a query). A day problem ("kal aur parso
 * dono", "kal se nahi aayega") is understood too: it is a new sentence that must not be read as a short reply.
 */
export function isUsableSentence(r: ParseResult): boolean {
  if (r.dayIssue) return true;
  return r.confidence >= LOW_CONFIDENCE && (r.actions.length > 0 || r.ambiguities.length > 0 || !!r.query);
}

/** The work day an utterance is about: local `today` plus the engine's dayOffset (-1 kal, -2 parso, absent = today). */
export function dateForResult(result: Pick<ParseResult, 'dayOffset'>, today: string): string {
  return addDays(today, result.dayOffset ?? 0);
}

/** Spoken fallback (Devanagari) when engine.readBack gives nothing for a day problem. */
export const DAY_ISSUE_FALLBACK: Record<'mixed' | 'future', string> = {
  mixed: 'एक बार में एक ही दिन बताइए, सिर्फ़ आज, कल या परसों।',
  future: 'आने वाले दिन की हाज़िरी अभी नहीं लग सकती। आज, कल या परसों की बोलिए।',
};

/** The instruction for a day problem: the engine's Hindi read-back, or the fallback when it is empty. */
export function dayIssueText(engine: Pick<Engine, 'readBack'>, result: ParseResult, roster: Worker[]): string {
  try {
    const text = engine.readBack(result, roster).trim();
    if (text) return text;
  } catch {
    // fall through to the fixed sentence
  }
  return DAY_ISSUE_FALLBACK[result.dayIssue ?? 'mixed'];
}

/** More than this many words is a sentence, not a "haan" / "nahi" / name reply. */
export const MAX_REPLY_WORDS = 3;

function wordCount(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

export interface RouteState {
  phase: Phase;
  ambiguity: Ambiguity | null;
  hint?: Hint | null;
  turns?: Turn[];
}

/**
 * Decides what recognised or typed text means. While an entry is pending (reviewing, asking-which,
 * confirming) short text is a reply ("haan", "nahi", "Kumar wala"), but a whole new sentence is not:
 *  - typed / Wispr Flow / chip text that parses as a usable sentence of more than 3 words REPLACES the
 *    pending entry (so "...nahi nahi..." inside a long dictation never discards, and "Ok, Deepak aadha
 *    din" never saves the old entry and drops the new sentence);
 *  - the same text heard on the mic while waiting for a reply is only "unclear", never a new entry.
 * `mode` is 'free' for an open (non-reply) recording.
 */
export function routeText(
  engine: Pick<Engine, 'parse' | 'parseReply'>,
  roster: Worker[],
  s: RouteState,
  text: string,
  source: Source,
  mode: 'free' | 'reply',
  /** The device's local date when the text is parsed. The work day is fixed here, not at save time. */
  today: string = todayISO(),
): SessionEvent {
  const waiting = s.phase === 'asking-which' || s.phase === 'confirming' || s.phase === 'reviewing';
  if (!waiting) {
    const turns = s.turns ?? [];
    // "उसका हिसाब", "उसको 500 और दो": the one person being talked about
    const said = text;
    text = resolvePronoun(engine, said, turns, roster) ?? resolveAlso(said, turns, roster) ?? said;
    const about = aboutOf(engine, roster, text);
    if (about) return { type: 'about', text, source, about };
    const result = engine.parse(text, roster);
    // "kya Raju aur Suresh aaye?" asks. It must not be read as an entry.
    if (isQuestion(engine, roster, said) && !result.query) return { type: 'talk', text: said, source, ask: askOf(said) ?? 'outside' };
    // a pronoun with nobody to point at: ask, do not guess
    if (text === said && hasPronoun(said) && !isUsableSentence(result)) {
      return { type: 'utterance', text: said, source, result, date: dateForResult(result, today), hint: { kind: 'who', say: 'किसकी बात है? नाम के साथ पूरी बात बोलिए।' } };
    }
    if (isUsableSentence(result)) return { type: 'utterance', text, source, result, date: dateForResult(result, today) };
    const ask = askOf(text);
    if (ask) return { type: 'talk', text, source, ask };
    // "राजू" ... "आधा दिन": the words complete the line before them
    const whole = s.hint?.partial ? completed(engine, roster, s.hint.partial, text, LOW_CONFIDENCE) : null;
    if (whole) {
      const r = engine.parse(whole, roster);
      return { type: 'utterance', text: whole, source, result: r, date: dateForResult(r, today) };
    }
    return { type: 'utterance', text, source, result, date: dateForResult(result, today), hint: hintFor(engine, roster, text, result, LOW_CONFIDENCE) };
  }

  const fresh = engine.parse(text, roster);
  const date = dateForResult(fresh, today);
  const usable = isUsableSentence(fresh);
  const canReplace = mode === 'free' || isWrittenSource(source);
  if (usable && wordCount(text) > MAX_REPLY_WORDS) {
    if (canReplace) return { type: 'utterance', text, source, result: fresh, date };
    return { type: 'reply', reply: { kind: 'unclear' } };
  }
  const candidates: Worker[] =
    s.phase === 'asking-which' && s.ambiguity
      ? s.ambiguity.candidateIds.map((id) => roster.find((w) => w.id === id)).filter((w): w is Worker => !!w)
      : [];
  const reply = engine.parseReply(text, candidates);
  if (reply.kind !== 'unclear') return { type: 'reply', reply };
  // Not an answer: it may be a short fresh sentence ("Pappu dedh"), unless the mic was only listening for a reply.
  if (usable && canReplace) return { type: 'utterance', text, source, result: fresh, date };
  return { type: 'reply', reply };
}

/** Entries to persist for a confirmed result. One Entry per action, all sharing the utterance. */
export function resultToEntries(result: ParseResult, date: string, transcript: string, source: Source): NewEntry[] {
  return result.actions.map((action: Action) => ({ date, action, transcript, source }));
}

/** Phases in which a result is on screen waiting for a decision. */
export function isReviewPhase(p: Phase): boolean {
  return p === 'reviewing' || p === 'asking-which' || p === 'confirming' || p === 'saving';
}

/**
 * Candidates for an unclear name in roster order (Ramesh Yadav w01 before Ramesh Kumar w02). The roster
 * the app loads is sorted by name, so the engine hands candidates back alphabetically; ids keep the
 * order the crew was added in. Web layer only: the engine is untouched. The spoken question and the
 * choice buttons both read this order.
 */
export function inRosterOrder(ids: string[]): string[] {
  const sorted = [...ids].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  return sorted.every((id, i) => id === ids[i]) ? ids : sorted;
}

function orderAmbiguities(result: ParseResult): ParseResult {
  if (result.ambiguities.length === 0 && result.query?.kind !== 'hisaab-ambiguous') return result;
  const q = result.query;
  return {
    ...result,
    ambiguities: result.ambiguities.map((a) => {
      const candidateIds = inRosterOrder(a.candidateIds);
      return candidateIds === a.candidateIds ? a : { ...a, candidateIds };
    }),
    ...(q?.kind === 'hisaab-ambiguous' ? { query: { ...q, candidateIds: inRosterOrder(q.candidateIds) } } : {}),
  };
}

function onUtterance(s: SessionState, text: string, source: Source, rawResult: ParseResult, date: string, hint: Hint | null): SessionState {
  const result = orderAmbiguities(rawResult);
  const base: Partial<SessionState> = {
    transcript: text,
    source,
    result,
    date,
    ambiguity: null,
    queryPeriod: null,
    notice: null,
    unclearCount: 0,
    autoListen: true,
    nav: null,
    error: null,
    savedCount: 0,
    hint: null,
    lowCount: 0,
  };
  const q = result.query;
  if (q) {
    if (q.kind === 'hisaab') {
      return bump(s, { ...base, phase: 'idle', result: null, date: '', nav: { kind: 'hisaab', workerId: q.workerId, period: q.period }, turns: remember(s.turns, { workerIds: [q.workerId] }) });
    }
    if (q.kind === 'summary-today') {
      return bump(s, { ...base, phase: 'idle', result: null, date: '', nav: { kind: 'summary-today' } });
    }
    // hisaab-ambiguous: ask which worker, then go to that worker's hisaab.
    const ambiguity: Ambiguity = {
      heard: q.heard,
      candidateIds: q.candidateIds,
      pending: { kind: 'attendance', workerId: '', days: 1 },
    };
    return bump(s, { ...base, date: '', phase: 'asking-which', ambiguity, queryPeriod: q.period });
  }
  if (result.dayIssue) {
    // The day cannot be trusted: nothing is kept to save, the instruction is spoken and shown, and the mic stays usable
    // (it opens again when the line was spoken; for typed text the box is simply ready for the next line).
    const reopen = !isWrittenSource(source) && s.micSupported;
    return bump(s, { ...base, result: { ...result, actions: [], ambiguities: [] }, date: '', phase: reopen ? 'listening' : 'idle', notice: 'day-issue' });
  }
  if (result.confidence < LOW_CONFIDENCE || !isActionable(result)) {
    // Written text the engine could not use: say so and wait. Do not open the mic, the person is typing.
    if (isWrittenSource(source)) return bump(s, { ...base, hint, turns: [], phase: 'idle', notice: 'low-confidence' });
    // Typing-only browser: there is no mic to keep open, wait for the next line.
    if (!s.micSupported) return bump(s, { ...base, hint, turns: [], phase: 'idle', notice: 'low-confidence' });
    // Spoken: say what is missing and keep the mic open, but never loop: after two such lines wait for a tap.
    const lowCount = s.lowCount + 1;
    return bump(s, { ...base, hint, turns: [], lowCount, phase: lowCount < (hint?.partial ? MAX_UNCLEAR + 1 : MAX_UNCLEAR) ? 'listening' : 'idle', notice: 'low-confidence' });
  }
  if (result.ambiguities.length > 0) {
    return bump(s, { ...base, phase: 'asking-which', ambiguity: result.ambiguities[0] });
  }
  return bump(s, { ...base, phase: 'reviewing' });
}

function onUnclear(s: SessionState): SessionState {
  const unclearCount = s.unclearCount + 1;
  return bump(s, { notice: 'unclear', unclearCount, autoListen: unclearCount < MAX_UNCLEAR, error: null });
}

function onDiscard(s: SessionState): SessionState {
  return bump(s, {
    // Typing-only browser: never reopen the mic, go idle and let the status line say "dobara likhiye ya boliye".
    phase: s.micSupported ? 'listening' : 'idle',
    notice: 'discarded',
    turns: [],
    result: null,
    date: '',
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
      date: '',
      ambiguity: null,
      nav: { kind: 'hisaab', workerId, period: s.queryPeriod },
      turns: remember(s.turns, { workerIds: [workerId] }),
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
      // the half-line before it is kept, so "राजू" ... "आधा दिन" also works across a tap
      return fresh(s, { phase: 'listening', hint: s.hint });
    case 'relisten':
      if (s.phase !== 'asking-which' && s.phase !== 'confirming') return s;
      return bump(s, { autoListen: true, unclearCount: 0, notice: null, error: null });
    case 'mic-support':
      return s.micSupported === e.supported ? s : { ...s, micSupported: e.supported };
    case 'utterance':
      if (s.phase === 'saving') return s;
      return onUtterance(s, e.text, e.source, e.result, e.date, e.hint ?? null);
    case 'talk':
      if (s.phase === 'saving') return s;
      return fresh(s, { transcript: e.text, source: e.source, nav: { kind: 'talk', ask: e.ask } });
    case 'about':
      if (s.phase === 'saving') return s;
      return fresh(s, { transcript: e.text, source: e.source, nav: { kind: 'about', about: e.about }, turns: remember(s.turns, { workerIds: [e.about.workerId] }) });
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
      if (s.phase === 'listening') return bump(s, { phase: 'error', error: e.message, result: null, date: '' });
      if (s.phase === 'asking-which' || s.phase === 'confirming') return { ...s, autoListen: false, error: e.message };
      return s;
    case 'save-ok':
      if (s.phase !== 'saving') return s;
      return bump(s, { phase: 'saved', savedCount: s.result?.actions.length ?? 0, ambiguity: null, error: null, turns: s.result ? remember(s.turns, turnOf(s.result)) : s.turns });
    case 'save-failed':
      if (s.phase !== 'saving') return s;
      return bump(s, { phase: 'error', error: e.message });
    case 'retry':
      if (s.phase === 'error' && s.result && isActionable(s.result)) return bump(s, { phase: 'saving', error: null });
      return fresh(s);
    case 'nav-done':
      return s.nav ? { ...s, nav: null } : s;
    case 'forget':
      return s.turns.length ? { ...s, turns: [], hint: null } : s;
    case 'cancel':
    case 'reset':
      return fresh(s);
  }
}
