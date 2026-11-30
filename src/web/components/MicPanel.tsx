import { Icon } from './Icon.tsx';
import { useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { isReviewPhase, type SessionState, type Source } from '../session.ts';
import { looksLikeBurst } from '../format.ts';

/** Short status for a day problem the engine flagged: one day at a time, and no coming days. */
function dayIssueStatus(s: SessionState): string {
  return s.result?.dayIssue === 'future' ? 'Aane wale din ki hazri nahi lagti. Aaj, kal ya parso boliye' : 'Ek baar mein ek hi din boliye';
}

export function statusText(s: SessionState, micOn: boolean): string {
  switch (s.phase) {
    case 'idle':
      if (s.notice === 'day-issue') return dayIssueStatus(s);
      if (s.notice === 'nothing-heard') return 'Kuch sunai nahi diya. Mic dobara dabaiye.';
      if (s.notice === 'low-confidence') return s.hint && s.hint.kind !== 'example' ? 'Thoda aur bataiye' : 'Samajh nahi aaya, dobara boliye';
      if (s.notice === 'discarded') return 'Theek hai, dobara likhiye ya boliye';
      return 'Mic dabaiye aur boliye';
    case 'listening':
      if (micOn) return 'Sun raha hoon... bol chuke ho to mic dabaiye';
      if (s.notice === 'day-issue') return dayIssueStatus(s);
      if (s.notice === 'low-confidence') return s.hint && s.hint.kind !== 'example' ? 'Thoda aur bataiye' : 'Samajh nahi aaya, dobara boliye';
      if (s.notice === 'discarded') return 'Theek hai, dobara boliye';
      return 'Mic khul raha hai...';
    case 'reviewing':
      return 'Padh kar sunata hoon...';
    case 'asking-which':
      if (!micOn && s.error) return s.error;
      return micOn ? 'Kaun sa? Boliye ya neeche chuniye' : 'Kaun sa? Neeche chuniye';
    case 'confirming':
      if (!micOn && s.error) return s.error;
      return micOn ? 'Haan ya nahi boliye...' : 'Sahi hai? Haan ya Nahi dabaiye';
    case 'saving':
      return 'Save ho raha hai...';
    case 'saved':
      return 'Save ho gaya';
    case 'error':
      return s.error ?? 'Kuch gadbad ho gayi';
  }
}

interface MicButtonProps {
  micOn: boolean;
  phase: SessionState['phase'];
  onClick: () => void;
}

export function MicButton({ micOn, phase, onClick }: MicButtonProps) {
  const busy = phase === 'saving';
  const label = micOn ? 'Mic band karo' : 'Mic chalu karo, bolkar hazri lagao';
  return (
    <button
      type="button"
      className={`mic ${micOn ? 'mic-on' : phase === 'reviewing' ? 'mic-speaking' : ''}`}
      onClick={onClick}
      disabled={busy}
      aria-pressed={micOn}
      aria-label={label}
    >
      <span className="mic-ring" aria-hidden="true" />
      <svg viewBox="0 0 24 24" className="mic-icon" aria-hidden="true">
        {micOn ? (
          <rect x="6" y="6" width="12" height="12" rx="2.5" fill="currentColor" />
        ) : phase === 'reviewing' ? (
          <g className="mic-wave" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round">
            <path d="M4 10v4" />
            <path d="M8 7v10" />
            <path d="M12 4v16" />
            <path d="M16 7v10" />
            <path d="M20 10v4" />
          </g>
        ) : (
          <>
            <rect x="9" y="2.5" width="6" height="12" rx="3" fill="currentColor" />
            <path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3.5M8.5 21.5h7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </>
        )}
      </svg>
    </button>
  );
}

interface MicPanelProps {
  state: SessionState;
  interim: string;
  micOn: boolean;
  onToggleMic: () => void;
  onSubmit: (text: string, source: Source) => void;
  /** The read-back and the Haan / Nahi buttons: right under what was heard, so a phone shows them without scrolling. */
  children?: ReactNode;
  /** The answer to a question that was just asked. */
  answer?: string;
}

const WAVES = 33;

/** One tap shows a first-time user, or a judge with no mic, what a line does. */
const EXAMPLE = 'Aaj sab aaye, bas Raju chhutti pe hai';

export function MicPanel({ state, interim, micOn, onToggleMic, onSubmit, children, answer }: MicPanelProps) {
  const [text, setText] = useState('');
  const burst = useRef(false);
  const heard = interim || state.transcript;
  const busy = state.phase === 'saving';

  function onChange(next: string) {
    if (looksLikeBurst(text, next)) burst.current = true;
    setText(next);
  }

  function send() {
    const clean = text.trim();
    if (!clean || busy) return;
    onSubmit(clean, burst.current ? 'wispr-flow' : 'typed');
    setText('');
    burst.current = false;
  }

  return (
    <section className={`voice ${isReviewPhase(state.phase) ? 'voice-review' : ''} ${text.trim() ? 'voice-typing' : ''} ${micOn ? 'voice-listening' : state.phase === 'reviewing' ? 'voice-speaking' : ''}`} aria-label="Boliye">
      {answer && state.phase === 'idle' && (
        <p className="answer lang-hi" lang="hi" role="status">
          {answer}
        </p>
      )}
      {children}
      <div className="voice-top">
        <div className="status" role="status" aria-live="polite">
          <span className="status-text" key={statusText(state, micOn)}>
            {statusText(state, micOn)}
          </span>
        </div>
        <div className={`heard ${interim ? 'heard-live' : ''}`} aria-live="polite" aria-atomic="true">
          {heard ? (
            <q>{heard}</q>
          ) : (
            <button type="button" className="example" onClick={() => onSubmit(EXAMPLE, 'typed')}>
              {EXAMPLE}
            </button>
          )}
        </div>
      </div>
      <div className="voice-bar">
        <label htmlFor="typed" className="sr-only">
          Likhein ya Wispr Flow se bolein
        </label>
        <textarea
          id="typed"
          rows={1}
          value={text}
          placeholder="Likhein ya boliye"
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              send();
            }
          }}
        />
        <button type="button" className="btn btn-primary btn-icon voice-send" aria-label="Send" onClick={send} disabled={!text.trim() || busy}>
          <Icon name="send" />
        </button>
        <div className="waves" aria-hidden="true">
          {Array.from({ length: WAVES }, (_, i) => (
            <span key={i} style={{ '--i': i, '--h': (30 + ((i * 37) % 11) * 7) / 100 } as CSSProperties} />
          ))}
        </div>
        <MicButton micOn={micOn} phase={state.phase} onClick={onToggleMic} />
      </div>
    </section>
  );
}
