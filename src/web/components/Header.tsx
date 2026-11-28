import type { Health } from '../store/index.ts';
import type { SpeechSource } from '../speech/voice.ts';

export type Tab = 'aaj' | 'hisaab' | 'crew';

const SPEECH_LABEL: Record<SpeechSource, string> = {
  'web-speech': 'Chrome speech',
  sarvam: 'Sarvam',
  none: 'Typing only',
};

interface HeaderProps {
  speech: SpeechSource;
  health: Health | null;
  storage: 'server' | 'local' | null;
}

export function Header({ speech, health, storage }: HeaderProps) {
  const sarvamMissing = !health || !health.sarvam;
  return (
    <header className="header">
      <div className="brand">
        <span className="brand-mark" aria-hidden="true">
          म
        </span>
        <div>
          <h1>Munshi</h1>
          <p className="tagline">Bolo din, saaf hisaab</p>
        </div>
      </div>
      <ul className="chips" aria-label="Status">
        <li className={`chip ${speech === 'none' ? 'chip-warn' : 'chip-ok'}`}>
          <span className="chip-label">Awaaz</span> {SPEECH_LABEL[speech]}
        </li>
        {sarvamMissing && <li className="chip chip-muted">Sarvam: key not set</li>}
        {storage && (
          <li className="chip chip-muted">
            <span className="chip-label">Storage</span> {storage === 'server' ? 'Server' : 'This phone only'}
          </li>
        )}
      </ul>
    </header>
  );
}

const TABS: { id: Tab; hi: string; en: string }[] = [
  { id: 'aaj', hi: 'Aaj', en: 'Today' },
  { id: 'hisaab', hi: 'Hisaab', en: 'Payday' },
  { id: 'crew', hi: 'Crew', en: 'Workers' },
];

export function Tabs({ tab, onChange }: { tab: Tab; onChange: (t: Tab) => void }) {
  return (
    <nav className="tabs" role="tablist" aria-label="Sections">
      {TABS.map((t) => (
        <button
          key={t.id}
          role="tab"
          id={`tab-${t.id}`}
          aria-selected={tab === t.id}
          aria-controls={`panel-${t.id}`}
          className={`tab ${tab === t.id ? 'tab-on' : ''}`}
          onClick={() => onChange(t.id)}
        >
          <span className="tab-hi">{t.hi}</span>
          <span className="tab-en">{t.en}</span>
        </button>
      ))}
    </nav>
  );
}
