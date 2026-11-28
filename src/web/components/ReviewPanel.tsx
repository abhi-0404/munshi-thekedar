import { useMemo } from 'react';
import type { Engine, Worker } from '../../engine/types.ts';
import { formatRupee } from '../format.ts';
import type { SessionState } from '../session.ts';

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
}

export function ReviewPanel({ state, roster, engine, micOn, onYes, onNo, onPick, onRetry, onDismiss }: ReviewPanelProps) {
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

  const unknown = result?.unknownNames ?? [];
  const lowConfidenceIdle = phase === 'idle' && state.notice === 'low-confidence';
  const showUnknown = unknown.length > 0 && (phase !== 'idle' || lowConfidenceIdle) && phase !== 'saved';
  const candidates =
    ambiguity?.candidateIds.map((id) => roster.find((w) => w.id === id)).filter((w): w is Worker => !!w) ?? [];

  if (phase === 'idle' && !lowConfidenceIdle) return null;

  return (
    <section className={`review review-${phase}`} aria-label="Check karke save karein">
      {showUnknown && (
        <div className="warn" role="alert">
          <b>Ye naam roster mein nahi mile:</b> {unknown.join(', ')}. Crew tab mein jodiye ya dobara boliye.
        </div>
      )}

      {phase === 'listening' && state.notice === 'low-confidence' && (
        <p className="note">Samajh nahi aaya, dobara boliye. Mic khula hai.</p>
      )}
      {lowConfidenceIdle && (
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
          <p className="sub">Which one? Tap a name{micOn ? ' or say it' : ''}.</p>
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
            Nahi, dobara bolunga
          </button>
        </div>
      )}

      {(phase === 'reviewing' || phase === 'confirming' || phase === 'saving') && (
        <div className="confirm">
          {readBack && (
            <p className="readback lang-hi" lang="hi">
              {readBack}
            </p>
          )}
          <div className="confirm-row">
            <button type="button" className="btn btn-yes" onClick={onYes} disabled={phase === 'saving'}>
              Haan, save
              <span className="btn-sub">Yes, save</span>
            </button>
            <button type="button" className="btn btn-no" onClick={onNo} disabled={phase === 'saving'}>
              Nahi
              <span className="btn-sub">No, re-record</span>
            </button>
          </div>
        </div>
      )}

      {phase === 'saved' && (
        <div className="saved" role="status">
          <span className="saved-tick" aria-hidden="true">
            ✓
          </span>
          <span>
            Save ho gaya: {state.savedCount} entry
            <span className="sub"> saved to the ledger</span>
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
