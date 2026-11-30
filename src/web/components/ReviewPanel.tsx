import { Icon } from './Icon.tsx';
import { useMemo } from 'react';
import type { Engine, Worker } from '../../engine/types.ts';
import { dayWordEn, formatPastDay, formatRupee, type PastDayOffset } from '../format.ts';
import { dayIssueText, type SessionState } from '../session.ts';

const DAY_ISSUE_EN: Record<'mixed' | 'future', string> = {
  mixed: 'One day at a time. Nothing was saved.',
  future: 'A coming day cannot be marked. Nothing was saved.',
};

/** Shown when the pending entry is about a day that is not today ("Kal, Sat 28 Nov"). */
function DayBadge({ offset, date }: { offset: PastDayOffset; date: string }) {
  return (
    <p className="day-badge" role="status" data-testid="day-badge">
      <span className="sr-only">Dhyan dein, ye hazri </span>
      <b className="day-badge-day">{formatPastDay(offset, date)}</b>
      <span className="sr-only"> ki hai, aaj ki nahi.</span>
      <span className="day-badge-note" aria-hidden="true">
        aaj nahi
      </span>
    </p>
  );
}

interface ReviewPanelProps {
  state: SessionState;
  roster: Worker[];
  engine: Engine;
  micOn: boolean;
  onYes: () => void;
  onNo: () => void;
  onPick: (workerId: string) => void;
  onRetry: () => void;
  onDismiss: () => void;
  /** Opens the crew form with this name filled in. */
  onAddName?: (name: string) => void;
  /** The name heard is this worker's: remember it. */
  onLearn?: (workerId: string, heard: string) => void;
  /** A warning about unusual money. */
  caution?: string;
}

export function ReviewPanel({ state, roster, engine, micOn, onYes, onNo, onPick, onRetry, onDismiss, onAddName, onLearn, caution }: ReviewPanelProps) {
  const { phase, result, ambiguity } = state;

  const readBack = useMemo(() => {
    if (!result || (phase !== 'reviewing' && phase !== 'confirming' && phase !== 'saving')) return '';
    try {
      return engine.readBack(result, roster);
    } catch {
      return '';
    }
  }, [engine, phase, result, roster]);

  const question = useMemo(() => {
    if (phase !== 'asking-which' || !ambiguity) return '';
    try {
      return engine.askWhich(ambiguity, roster);
    } catch {
      return '';
    }
  }, [engine, phase, ambiguity, roster]);

  const dayIssue = state.notice === 'day-issue' && (phase === 'idle' || phase === 'listening') ? (result?.dayIssue ?? null) : null;
  const dayIssueSay = useMemo(() => (dayIssue && result ? dayIssueText(engine, result, roster) : ''), [engine, dayIssue, result, roster]);
  const pastOffset = result?.dayOffset && state.date && phase !== 'idle' && phase !== 'listening' ? result.dayOffset : null;

  const unknown = result?.unknownNames ?? [];
  const lowConfidenceIdle = phase === 'idle' && state.notice === 'low-confidence';
  const showUnknown = unknown.length > 0 && state.hint?.kind !== 'unknown-name' && (phase !== 'idle' || lowConfidenceIdle) && phase !== 'saved';
  const candidates =
    ambiguity?.candidateIds.map((id) => roster.find((w) => w.id === id)).filter((w): w is Worker => !!w) ?? [];

  if (phase === 'idle' && !lowConfidenceIdle && !dayIssue) return null;

  return (
    <section className={`review review-${phase}`} aria-label="Check karke save karein">
      {pastOffset && phase !== 'saved' && <DayBadge offset={pastOffset} date={state.date} />}

      {dayIssue && (
        <div className="warn" role="alert">
          <p className="lang-hi" lang="hi">
            {dayIssueSay}
          </p>
          <span className="sub">{DAY_ISSUE_EN[dayIssue]}</span>
        </div>
      )}

      {showUnknown && (
        <div className="warn" role="alert">
          <b>Ye naam roster mein nahi mile:</b> {unknown.join(', ')}. Crew tab mein jodiye ya dobara boliye.
        </div>
      )}

      {state.notice === 'low-confidence' && state.hint && state.hint.kind !== 'example' && (
        <div className="hint">
          <p className="readback lang-hi" lang="hi">
            {state.hint.say}
          </p>
          {state.hint.name && state.hint.maybe && onLearn && (
            <button type="button" className="btn btn-yes" onClick={() => onLearn(state.hint?.maybe?.id ?? '', state.hint?.name ?? '')}>
              {state.hint.maybe.name} hi hai
            </button>
          )}
          {state.hint.name && onAddName && (
            <button type="button" className="btn btn-primary" onClick={() => onAddName(state.hint?.name ?? '')}>
              <Icon name="plus" />
              {state.hint.name} ko jodiye
            </button>
          )}
        </div>
      )}
      {phase === 'listening' && state.notice === 'low-confidence' && (!state.hint || state.hint.kind === 'example') && (
        <p className="note">Samajh nahi aaya, dobara boliye. Jaise "Raju aadha din".</p>
      )}
      {lowConfidenceIdle && (!state.hint || state.hint.kind === 'example') && (
        <p className="note">
          Samajh nahi aaya. Naam aur din saaf likhiye, jaise "Pappu dedh hazri".
          <span className="sub">Could not understand that line. Try again.</span>
        </p>
      )}

      {phase === 'asking-which' && (
        <div className="ask">
          <p className="ask-q lang-hi" lang="hi">
            {question || `${ambiguity?.heard ?? ''}: kaun sa?`}
          </p>
          <p className="sr-only">Which one? Tap a name{micOn ? ' or say it' : ''}.</p>
          <div className="choices">
            {candidates.map((w) => (
              <button key={w.id} type="button" className="btn btn-choice" onClick={() => onPick(w.id)}>
                <span className="choice-name">{w.name}</span>
                <span className="choice-sub">
                  {[w.role, formatRupee(w.dailyRate) + '/din'].filter(Boolean).join(' · ')}
                </span>
              </button>
            ))}
          </div>
          <button type="button" className="btn btn-quiet" onClick={onNo}>
            <Icon name="back" />
            Nahi, dobara bolunga
          </button>
        </div>
      )}

      {(phase === 'reviewing' || phase === 'confirming' || phase === 'saving') && (
        <div className="confirm">
          {caution && (
            <p className="warn caution lang-hi" lang="hi">
              {caution}
            </p>
          )}
          {readBack && (
            <p className="readback lang-hi" lang="hi">
              {readBack}
            </p>
          )}
          <div className="confirm-row">
            <button type="button" className="btn btn-yes" onClick={onYes} disabled={phase === 'saving'}>
              <Icon name="check" />
              Haan, save
            </button>
            <button type="button" className="btn btn-no" onClick={onNo} disabled={phase === 'saving'}>
              <Icon name="cross" />
              Nahi
            </button>
          </div>
        </div>
      )}

      {phase === 'saved' && (
        <div className="saved" role="status">
          <span className="saved-tick" aria-hidden="true">
            <Icon name="check" />
          </span>
          <span>
            {pastOffset ? (
              <>
                Save ho gaya: {formatPastDay(pastOffset, state.date)} ki {state.savedCount} entry
                <span className="sub"> saved for {dayWordEn(pastOffset)}, not today</span>
              </>
            ) : (
              <>
                Save ho gaya: {state.savedCount} entry
              </>
            )}
          </span>
          <button type="button" className="btn btn-quiet" onClick={onDismiss}>
            Theek hai
          </button>
        </div>
      )}

      {phase === 'error' && (
        <div className="error" role="alert">
          <p>{state.error ?? 'Kuch gadbad ho gayi.'}</p>
          <div className="confirm-row">
            {state.result && (
              <button type="button" className="btn btn-primary" onClick={onRetry}>
                Dobara try karo
              </button>
            )}
            <button type="button" className="btn btn-quiet" onClick={onDismiss}>
              Chhodo
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
