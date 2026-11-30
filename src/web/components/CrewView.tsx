import { useState } from 'react';
import type { Worker } from '../../engine/types.ts';
import { formatRupee, normalizePhone } from '../format.ts';
import type { Store, WorkerInput } from '../store/index.ts';
import { MANY, PAGE, matches } from '../list.ts';
import { Icon } from './Icon.tsx';

interface CrewViewProps {
  roster: Worker[];
  store: Store;
  onChanged: () => void;
  /** Opens the form straight away (from "Pehla mazdoor jodiye"). */
  startAdding?: boolean;
  /** A name the mic heard that is not on the crew yet. */
  startName?: string;
  /** Puts the sample crew and week back (replaces everything). */
  onSample: () => Promise<void>;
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
  const phone = normalizePhone(d.phone);
  if (phone === null) return 'Phone 10 digit ka hona chahiye (country code ke saath 91...).';
  const aliases = d.aliases
    .split(',')
    .map((a) => a.trim())
    .filter(Boolean);
  const input: WorkerInput = { name, dailyRate: rate };
  if (d.id) input.id = d.id;
  if (d.nameHi.trim()) input.nameHi = d.nameHi.trim();
  if (aliases.length) input.aliases = aliases;
  if (d.role.trim()) input.role = d.role.trim();
  if (phone) input.phone = phone;
  return input;
}

export function CrewView({ roster, store, onChanged, startAdding, startName, onSample }: CrewViewProps) {
  const [draft, setDraft] = useState<Draft | null>(startAdding ? { ...EMPTY, name: startName ?? '' } : null);
  const [query, setQuery] = useState('');
  const [shown, setShown] = useState(PAGE);
  const many = roster.length > MANY;
  const found = many ? roster.filter((w) => matches(w.name, w.nameHi, query)) : roster;
  const visible = many ? found.slice(0, shown) : found;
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

  const [sample, setSample] = useState<'idle' | 'sure' | 'busy' | 'done'>('idle');
  async function reset() {
    if (sample === 'idle' && roster.length > 0) {
      setSample('sure');
      return;
    }
    setSample('busy');
    await onSample();
    setSample('done');
    setTimeout(() => setSample('idle'), 2500);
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
          {roster.length} mazdoor
        </p>
        <button type="button" className="btn btn-primary" onClick={() => { setDraft({ ...EMPTY }); setError(''); }}>
          <Icon name="plus" />
          Naya mazdoor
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
            <input value={draft.phone} onChange={(e) => set('phone', e.target.value)} inputMode="tel" placeholder="10 digit number" />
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

      {many && (
        <input
          type="search"
          className="search"
          aria-label="Naam khojein"
          placeholder="Naam khojein"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setShown(PAGE);
          }}
        />
      )}
      {roster.length === 0 && !draft && <p className="none">Jodte hi naam yahan dikhega</p>}
      {many && found.length === 0 && <p className="none">Is naam ka koi nahi mila</p>}

      <ul className="crew-list" hidden={visible.length === 0}>
        {visible.map((w) => (
          <li key={w.id} className="crew-item">
            <div className="crew-main">
              <span className="crew-name">{w.name}</span>
              <span className="crew-meta">
                {[w.nameHi, w.role].filter(Boolean).join(' · ')}
              </span>
            </div>
            <span className="crew-rate">{formatRupee(w.dailyRate)}<span className="sub">/din</span></span>
            <button type="button" className="btn btn-quiet btn-icon" onClick={() => { setDraft(toDraft(w)); setError(''); }} aria-label={`${w.name} badlein`}>
              <Icon name="pencil" />
            </button>
          </li>
        ))}
      </ul>
      {found.length > visible.length && (
        <button type="button" className="btn btn-quiet btn-more" onClick={() => setShown(shown + PAGE)}>
          {found.length - visible.length} aur dikhao
        </button>
      )}

      <button type="button" className="btn btn-quiet" disabled={sample === 'busy'} onClick={() => void reset()}>
        <Icon name="back" />
        {sample === 'done' ? 'Sample hafta wapas aa gaya' : sample === 'sure' ? 'Sab badal jayega. Pakka?' : 'Reset sample week'}
      </button>
    </div>
  );
}
