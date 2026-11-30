import { useRef, useState } from 'react';
import type { SessionState, Source } from '../session.ts';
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
      if (s.notice === 'low-confidence') return 'Samajh nahi aaya, dobara boliye';
      if (s.notice === 'discarded') return 'Theek hai, dobara likhiye ya boliye';
      return 'Bolne ke liye mic dabaiye';
    case 'listening':
      if (micOn) return 'Sun raha hoon... bol chuke ho to mic dabaiye';
      if (s.notice === 'day-issue') return dayIssueStatus(s);
      if (s.notice === 'low-confidence') return 'Samajh nahi aaya, dobara boliye';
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
  small?: boolean;
}

export function MicButton({ micOn, phase, onClick, small }: MicButtonProps) {
  const busy = phase === 'saving';
  const label = micOn ? 'Mic band karo' : 'Mic chalu karo, bolkar hazri lagao';
  return (
    <button
      type="button"
      className={`mic ${small ? 'mic-small' : ''} ${micOn ? 'mic-on' : ''}`}
      onClick={onClick}
      disabled={busy}
      aria-pressed={micOn}
      aria-label={label}
    >
      <span className="mic-ring" aria-hidden="true" />
      <svg viewBox="0 0 24 24" className="mic-icon" aria-hidden="true">
        {micOn ? (
          <rect x="6" y="6" width="12" height="12" rx="2.5" fill="currentColor" />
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
}

export function MicPanel({ state, interim, micOn, onToggleMic, onSubmit }: MicPanelProps) {
  const [text, setText] = useState('');
  const [flowOn, setFlowOn] = useState(false);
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
    onSubmit(clean, flowOn || burst.current ? 'wispr-flow' : 'typed');
    setText('');
    burst.current = false;
  }

  return (
    <section className="mic-panel" aria-label="Bolkar hazri lagayein">
      <MicButton micOn={micOn} phase={state.phase} onClick={onToggleMic} />
      <div className="status" role="status" aria-live="polite">
        <span className="status-text">{statusText(state, micOn)}</span>
      </div>
      <div className={`heard ${interim ? 'heard-live' : ''}`} aria-live="polite" aria-atomic="true">
        {heard ? <q>{heard}</q> : <span className="heard-empty">Aapki baat yahan dikhegi</span>}
      </div>

      <div className="typebox">
        <label htmlFor="typed" className="typebox-label">
          Ya yahan likhein / Wispr Flow se bolein
          <span className="sub">Type here or dictate with Wispr Flow</span>
        </label>
        <textarea
          id="typed"
          rows={2}
          value={text}
          placeholder="Pappu ki dedh hazri, aur Manoj aadha din"
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              send();
            }
          }}
        />
        <div className="typebox-row">
          <label className="toggle">
            <input type="checkbox" checked={flowOn} onChange={(e) => setFlowOn(e.target.checked)} />
            <span>Wispr Flow</span>
          </label>
          <button type="button" className="btn btn-primary" onClick={send} disabled={!text.trim() || busy}>
            Send
          </button>
        </div>
      </div>
    </section>
  );
}
