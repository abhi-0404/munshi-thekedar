import { useState, type ReactNode } from 'react';

interface EmptyCrewProps {
  title: string;
  text: string;
  onAdd: () => void;
  onSample: () => Promise<void>;
  children?: ReactNode;
}

/** Shown wherever there is nothing yet: what this place is for, and the two ways to fill it. */
export function EmptyCrew({ title, text, onAdd, onSample }: EmptyCrewProps) {
  const [busy, setBusy] = useState(false);
  return (
    <section className="zero" aria-label={title}>
      <svg className="zero-art" viewBox="0 0 148 100" fill="none" aria-hidden="true">
        <path className="zero-dome" d="M26 78a48 48 0 0 1 96 0" />
        <path className="zero-rib" d="M60 32V18a6 6 0 0 1 6-6h16a6 6 0 0 1 6 6v14M60 30v26M88 30v26" strokeWidth="4" strokeLinecap="round" />
        <rect className="zero-brim" x="10" y="76" width="128" height="14" rx="7" />
      </svg>
      <h2>{title}</h2>
      <p>{text}</p>
      <button type="button" className="btn btn-primary btn-big" onClick={onAdd}>
        Pehla mazdoor jodiye
      </button>
      <button
        type="button"
        className="btn btn-quiet"
        disabled={busy}
        onClick={() => {
          setBusy(true);
          void onSample().finally(() => setBusy(false));
        }}
      >
        Sample crew se dekhein
      </button>
    </section>
  );
}
