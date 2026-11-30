import { useState } from 'react';

/** The exact sentences from the demo script, so judges without a mic can run the real pipeline. */
export const SAMPLE_LINES: { label: string; text: string }[] = [
  { label: 'Sab aaye, Suresh correction', text: 'Aaj sab aaye, bas Raju chhutti pe hai, Suresh aadha din... nahi nahi, Suresh poora din.' },
  { label: 'Ramesh advance (kaun sa?)', text: 'Ramesh ko dedh hazaar advance diya.' },
  { label: 'Wispr Flow style line', text: 'Pappu ki dedh hazri, aur Manoj aadha din.' },
  { label: 'Hisaab', text: 'Ramesh Kumar ka hafte ka hisaab.' },
  { label: 'Kal ki hazri', text: 'Kal Raju aadha din aaya tha.' },
];

interface DemoPanelProps {
  onSample: (text: string) => void;
  onReset: () => Promise<void>;
  disabled: boolean;
}

export function DemoPanel({ onSample, onReset, disabled }: DemoPanelProps) {
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  async function reset() {
    setBusy(true);
    setDone(false);
    try {
      await onReset();
      setDone(true);
      setTimeout(() => setDone(false), 2500);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="demo" aria-label="Demo">
      <h2>
        Demo <span className="sub">no mic? try a sample line</span>
      </h2>
      <div className="demo-chips">
        {SAMPLE_LINES.map((s) => (
          <button key={s.text} type="button" className="chip-btn" onClick={() => onSample(s.text)} disabled={disabled} title={s.text}>
            <span className="chip-btn-label">{s.label}</span>
            <span className="chip-btn-text">{s.text}</span>
          </button>
        ))}
      </div>
      <button type="button" className="btn btn-quiet" onClick={() => void reset()} disabled={busy || disabled}>
        {done ? 'Sample hafta wapas aa gaya' : 'Reset sample week'}
      </button>
    </section>
  );
}
