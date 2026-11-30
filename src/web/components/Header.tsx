import { useEffect, useState, type CSSProperties } from 'react';
import type { Health } from '../store/index.ts';
import type { SpeechSource } from '../speech/voice.ts';
import { nextVoice, voiceCount } from '../speech/tts.ts';
import { initialTheme, switchTheme, type Theme } from '../theme.ts';
import { Icon, type IconName } from './Icon.tsx';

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

/** Only where the browser has more than one Hindi voice: tap to hear the next one. */
function VoiceButton() {
  const [count, setCount] = useState(() => voiceCount());
  useEffect(() => {
    const synth = window.speechSynthesis as SpeechSynthesis | undefined;
    const update = () => setCount(voiceCount());
    synth?.addEventListener?.('voiceschanged', update);
    const t = setTimeout(update, 1500);
    return () => {
      synth?.removeEventListener?.('voiceschanged', update);
      clearTimeout(t);
    };
  }, []);
  if (count < 2) return null;
  return (
    <button type="button" className="btn btn-icon theme-btn" aria-label="Awaaz badlein" title="Awaaz badlein" onClick={() => nextVoice()}>
      <Icon name="sound" />
    </button>
  );
}

function ThemeButton() {
  const [theme, setTheme] = useState<Theme>(() => initialTheme());
  const next: Theme = theme === 'dark' ? 'light' : 'dark';
  return (
    <button
      type="button"
      className="btn btn-icon theme-btn"
      aria-label={next === 'dark' ? 'Dark mode' : 'Light mode'}
      onClick={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        switchTheme(next, r.left + r.width / 2, r.top + r.height / 2);
        setTheme(next);
      }}
    >
      <Icon name={next === 'dark' ? 'moon' : 'sun'} />
    </button>
  );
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
          <span className="sr-only">Awaaz: </span>
          {SPEECH_LABEL[speech]}
        </li>
        {sarvamMissing && <li className="chip chip-muted">Sarvam: key not set</li>}
        {storage && (
          <li className="chip chip-muted">
            <span className="sr-only">Storage: </span>
            {storage === 'server' ? 'Server' : 'This phone only'}
          </li>
        )}
      </ul>
      <VoiceButton />
      <ThemeButton />
    </header>
  );
}

const TABS: { id: Tab; hi: string; en: string; icon: IconName }[] = [
  { id: 'aaj', hi: 'Aaj', en: 'Today', icon: 'today' },
  { id: 'hisaab', hi: 'Hisaab', en: 'Payday', icon: 'rupee' },
  { id: 'crew', hi: 'Crew', en: 'Workers', icon: 'crew' },
];

export function Tabs({ tab, onChange }: { tab: Tab; onChange: (t: Tab) => void }) {
  return (
    <nav className="tabs" role="tablist" aria-label="Sections" style={{ '--tab': TABS.findIndex((t) => t.id === tab) } as CSSProperties}>
      {TABS.map((t) => (
        <button
          key={t.id}
          role="tab"
          id={`tab-${t.id}`}
          aria-selected={tab === t.id}
          aria-controls={`panel-${t.id}`}
          className={`tab ${tab === t.id ? 'tab-on' : ''}`}
          title={t.en}
          onClick={() => onChange(t.id)}
        >
          <Icon name={t.icon} />
          {t.hi}
          <span className="sr-only"> {t.en}</span>
        </button>
      ))}
    </nav>
  );
}
