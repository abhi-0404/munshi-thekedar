import { addDays } from '../../shared/seed.ts';
import { Icon } from './Icon.tsx';
import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import type { Engine, Entry, Hisaab, Worker } from '../../engine/types.ts';
import { formatDateShort, formatDays, formatRange, formatRupee, periodRange, type Period } from '../format.ts';
import { speak } from '../speech/tts.ts';
import type { Store } from '../store/index.ts';

export interface HisaabSelection {
  workerId: string;
  period: Period;
}

interface HisaabViewProps {
  roster: Worker[];
  store: Store;
  engine: Engine;
  today: string;
  contractorName: string;
  selection: HisaabSelection;
  onSelect: (s: HisaabSelection) => void;
  /** Bumped when entries change so the numbers refresh. */
  version: number;
}

const PERIODS: { id: Period; hi: string; en: string }[] = [
  { id: 'week', hi: 'Is hafte', en: 'pichhle 7 din' },
  { id: 'today', hi: 'Aaj', en: '' },
  { id: 'all', hi: 'Sab', en: '' },
];

export function HisaabView({ roster, store, engine, today, contractorName, selection, onSelect, version }: HisaabViewProps) {
  const worker = roster.find((w) => w.id === selection.workerId) ?? roster[0];
  const { from, to } = periodRange(selection.period, today);
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [loadError, setLoadError] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let alive = true;
    setEntries(null);
    setLoadError('');
    store
      .entries(from, to)
      .then((e) => alive && setEntries(e))
      .catch((err: unknown) => alive && setLoadError(err instanceof Error ? err.message : 'Hisaab nahi mila'));
    return () => {
      alive = false;
    };
  }, [store, from, to, version]);

  const hisaab: Hisaab | null = useMemo(() => {
    if (!worker || !entries) return null;
    return engine.computeHisaab(worker, entries, from, to);
  }, [engine, worker, entries, from, to]);

  const slip = hisaab && worker ? engine.payslipText(hisaab, worker, contractorName) : '';
  const waHref = worker ? `https://wa.me/${worker.phone ?? ''}?text=${encodeURIComponent(slip)}` : '#';

  async function copy() {
    try {
      await navigator.clipboard.writeText(slip);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      window.prompt('Copy karein:', slip);
    }
  }

  if (!worker) return <p className="empty">Pehle Crew tab mein mazdoor jodiye.</p>;

  return (
    <div className="hisaab">
      <div className="field-row">
        <label className="field">
          <span className="field-label">
            Mazdoor
          </span>
          <select value={worker.id} onChange={(e) => onSelect({ ...selection, workerId: e.target.value })}>
            {roster.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
                {w.role ? ` (${w.role})` : ''}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="segmented" role="radiogroup" aria-label="Period">
        {PERIODS.map((p) => (
          <button
            key={p.id}
            type="button"
            role="radio"
            aria-checked={selection.period === p.id}
            className={`seg ${selection.period === p.id ? 'seg-on' : ''}`}
            onClick={() => onSelect({ ...selection, period: p.id })}
          >
            {p.hi}
            {p.en && <span className="sub">{p.en}</span>}
          </button>
        ))}
      </div>
      <p className="range">{formatRange(from, to)}</p>

      {loadError && (
        <p className="warn" role="alert">
          {loadError}
        </p>
      )}
      {!hisaab && !loadError && <p className="empty">Hisaab ban raha hai...</p>}

      {hisaab && (
        <>
          <div className="net" key={`${worker.id}-${selection.period}-${hisaab.net}`}>
            <span className="net-label">
              Dena hai
            </span>
            <span className="net-amount" role="status">{formatRupee(hisaab.net)}</span>
            {selection.period === 'week' && (
              <ul className="week" aria-label="Pichhle 7 din">
                {Array.from({ length: 7 }, (_, i) => {
                  const iso = addDays(from, i);
                  const days = hisaab.lines.find((l) => l.date === iso)?.days;
                  const mark = days === undefined ? '' : days === 0 ? '✕' : days === 0.5 ? '½' : days === 1 ? '✓' : days === 1.5 ? '1½' : '2';
                  const kind = days === undefined ? 'none' : days === 0 ? 'absent' : days === 0.5 ? 'half' : days === 1 ? 'full' : 'dedh';
                  return (
                    <li key={iso} style={{ '--i': i } as CSSProperties}>
                      <span aria-hidden="true">{formatDateShort(iso).slice(0, 2)}</span>
                      <span className={`dot dot-${kind}`} aria-label={`${formatDateShort(iso)}: ${days === undefined ? 'hazri nahi' : `${formatDays(days)} din`}`}>
                        {mark}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div className="action-row">
            <button type="button" className="btn btn-primary" onClick={() => void speak(engine.speakHisaab(hisaab, worker))}>
              <Icon name="sound" />
              Bolkar sunao
            </button>
            <a className="btn btn-wa" title={worker.phone ? `+${worker.phone}` : 'choose contact'} href={waHref} target="_blank" rel="noopener noreferrer">
              <Icon name="chat" />
              WhatsApp payslip
            </a>
            <button type="button" className="btn btn-quiet" onClick={() => void copy()}>
              <Icon name="copy" />
              {copied ? 'Copy ho gaya' : 'Copy'}
            </button>
          </div>

          <dl className="sheet" aria-live="polite">
            <div className="sheet-row">
              <dt>Din</dt>
              <dd>{formatDays(hisaab.days)}</dd>
            </div>
            <div className="sheet-row">
              <dt>Roz</dt>
              <dd>{formatRupee(hisaab.dailyRate)}</dd>
            </div>
            <div className="sheet-row">
              <dt>Kul kamai</dt>
              <dd>{formatRupee(hisaab.gross)}</dd>
            </div>
            <div className="sheet-row sheet-minus">
              <dt>Advance kata</dt>
              <dd>-{formatRupee(hisaab.advances)}</dd>
            </div>
            {hisaab.payments > 0 && (
              <div className="sheet-row sheet-minus">
                <dt>Pehle diya</dt>
                <dd>-{formatRupee(hisaab.payments)}</dd>
              </div>
            )}
          </dl>

          {hisaab.lines.length > 0 ? (
            <details className="days-list" open>
              <summary>Din ka byora ({hisaab.lines.length})</summary>
              <ul>
                {hisaab.lines.map((l, i) => (
                  <li key={`${l.date}-${i}`}>
                    <span className="dl-date">{formatDateShort(l.date)}</span>
                    <span className="dl-days">{formatDays(l.days)} din</span>
                    <q className="dl-said">{l.transcript}</q>
                  </li>
                ))}
              </ul>
            </details>
          ) : (
            <p className="empty">Is period mein koi hazri nahi.</p>
          )}

          {hisaab.money && hisaab.money.length > 0 && (
            <details className="days-list" open>
              <summary>Advance aur payment ({hisaab.money.length})</summary>
              <ul>
                {hisaab.money.map((m, i) => (
                  <li key={`${m.date}-${i}`}>
                    <span className="dl-date">{formatDateShort(m.date)}</span>
                    <span className="dl-days">{formatRupee(m.amount)} {m.kind}</span>
                    <q className="dl-said">{m.transcript}</q>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </>
      )}
    </div>
  );
}
