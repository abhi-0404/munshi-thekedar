import { useState } from 'react';
import type { Worker } from '../../engine/types.ts';
import { formatRupee } from '../format.ts';
import type { Store, WorkerInput } from '../store/index.ts';

interface CrewViewProps {
  roster: Worker[];
  store: Store;
  onChanged: () => void;
}

interface Draft {
  id?: string;
  name: string;
  nameHi: string;
  aliases: string;
  role: string;
  dailyRate: string;
  phone: string;
}

const EMPTY: Draft = { name: '', nameHi: '', aliases: '', role: '', dailyRate: '', phone: '' };

function toDraft(w: Worker): Draft {
  return {
    id: w.id,
    name: w.name,
    nameHi: w.nameHi ?? '',
    aliases: (w.aliases ?? []).join(', '),
    role: w.role ?? '',
    dailyRate: String(w.dailyRate),
    phone: w.phone ?? '',
  };
}

/** Returns a worker input or an error message. Exported shape stays simple so it is easy to test. */
function toInput(d: Draft): WorkerInput | string {
  const name = d.name.trim();
  if (!name) return 'Naam likhiye.';
  const rate = Number(d.dailyRate);
  if (!Number.isFinite(rate) || rate <= 0) return 'Roz ka rate sahi likhiye (jaise 600).';
  const phone = d.phone.replace(/[^\d]/g, '');
  if (phone && (phone.length < 10 || phone.length > 15)) return 'Phone 10 digit ka hona chahiye (country code ke saath 91...).';
  const aliases = d.aliases
    .split(',')
    .map((a) => a.trim())
    .filter(Boolean);
  const input: WorkerInput = { name, dailyRate: rate };
  if (d.id) input.id = d.id;
  if (d.nameHi.trim()) input.nameHi = d.nameHi.trim();
  if (aliases.length) input.aliases = aliases;
  if (d.role.trim()) input.role = d.role.trim();
  if (phone) input.phone = phone.length === 10 ? `91${phone}` : phone;
  return input;
}

export function CrewView({ roster, store, onChanged }: CrewViewProps) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  function set<K extends keyof Draft>(key: K, value: Draft[K]) {
    setDraft((d) => (d ? { ...d, [key]: value } : d));
  }

  async function save() {
    if (!draft) return;
    const input = toInput(draft);
    if (typeof input === 'string') {
      setError(input);
      return;
    }
    setBusy(true);
    try {
      await store.saveWorker(input);
      setDraft(null);
      setError('');
      onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Save nahi ho paya.');
    } finally {
      setBusy(false);
    }
  }

  async function remove(w: Worker) {
    if (!window.confirm(`${w.name} ko hata dein? Iski hazri bhi hat jayegi.`)) return;
    try {
      await store.deleteWorker(w.id);
      setDraft(null);
      onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Hata nahi paya.');
    }
  }

  return (
    <div className="crew">
      <div className="crew-head">
        <p className="sub-lg">
          {roster.length} mazdoor <span className="sub">workers with daily rate</span>
        </p>
        <button type="button" className="btn btn-primary" onClick={() => { setDraft({ ...EMPTY }); setError(''); }}>
          + Naya mazdoor
        </button>
      </div>

      {draft && (
        <form
          className="form"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <h2>{draft.id ? 'Mazdoor badlein' : 'Naya mazdoor'}</h2>
          <label className="field">
            <span className="field-label">Naam <span className="sub">Name</span></span>
            <input value={draft.name} onChange={(e) => set('name', e.target.value)} autoComplete="off" required />
          </label>
          <label className="field">
            <span className="field-label">Hindi naam <span className="sub">optional</span></span>
            <input value={draft.nameHi} onChange={(e) => set('nameHi', e.target.value)} lang="hi" autoComplete="off" />
          </label>
          <div className="two">
            <label className="field">
              <span className="field-label">Roz ka rate <span className="sub">per day, Rs</span></span>
              <input value={draft.dailyRate} onChange={(e) => set('dailyRate', e.target.value)} inputMode="numeric" required />
            </label>
            <label className="field">
              <span className="field-label">Kaam <span className="sub">role</span></span>
              <input value={draft.role} onChange={(e) => set('role', e.target.value)} placeholder="mistri, beldar" />
            </label>
          </div>
          <label className="field">
            <span className="field-label">WhatsApp number <span className="sub">for payslip</span></span>
            <input value={draft.phone} onChange={(e) => set('phone', e.target.value)} inputMode="tel" placeholder="9812345678" />
          </label>
          <label className="field">
            <span className="field-label">Dusre naam <span className="sub">aliases, comma separated</span></span>
            <input value={draft.aliases} onChange={(e) => set('aliases', e.target.value)} placeholder="Kumar wala, Ramu" />
          </label>
          {error && (
            <p className="warn" role="alert">
              {error}
            </p>
          )}
          <div className="confirm-row">
            <button type="submit" className="btn btn-primary" disabled={busy}>
              Save karo
            </button>
            <button type="button" className="btn btn-quiet" onClick={() => { setDraft(null); setError(''); }}>
              Raho
            </button>
            {draft.id && (
              <button type="button" className="btn btn-danger" onClick={() => void remove(roster.find((w) => w.id === draft.id) as Worker)}>
                Hatao
              </button>
            )}
          </div>
        </form>
      )}

      {!draft && error && (
        <p className="warn" role="alert">
          {error}
        </p>
      )}

      <ul className="crew-list">
        {roster.map((w) => (
          <li key={w.id} className="crew-item">
            <div className="crew-main">
              <span className="crew-name">{w.name}</span>
              <span className="crew-meta">
                {[w.nameHi, w.role].filter(Boolean).join(' · ')}
              </span>
            </div>
            <span className="crew-rate">{formatRupee(w.dailyRate)}<span className="sub">/din</span></span>
            <button type="button" className="btn btn-quiet btn-small" onClick={() => { setDraft(toDraft(w)); setError(''); }} aria-label={`${w.name} badlein`}>
              Badlein
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
