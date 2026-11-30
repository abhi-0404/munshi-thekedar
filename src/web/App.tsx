import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { engine } from '../engine/index.ts';
import type { Worker, Entry } from '../engine/types.ts';
import { DEMO_CONTRACTOR } from '../shared/demo.ts';
import { buildCards, countStatuses } from './cards.ts';
import { CardGrid } from './components/CardGrid.tsx';
import { CrewView } from './components/CrewView.tsx';
import { DemoPanel } from './components/DemoPanel.tsx';
import { Header, Tabs, type Tab } from './components/Header.tsx';
import { HisaabView, type HisaabSelection } from './components/HisaabView.tsx';
import { MicButton, MicPanel, statusText } from './components/MicPanel.tsx';
import { ReviewPanel } from './components/ReviewPanel.tsx';
import { dayWord, formatDateShort, periodRange, summaryTodayHi, todayISO, type Period } from './format.ts';
import { isReviewPhase, type Nav } from './session.ts';
import { configureTts, speak } from './speech/tts.ts';
import { createVoiceInput } from './speech/voice.ts';
import { pickStore, type Health, type Store } from './store/index.ts';
import { useVoiceFlow } from './useVoiceFlow.ts';

/** The device's local date, refreshed when the tab comes back to the foreground after midnight. */
function useToday(): string {
  const [today, setToday] = useState(() => todayISO());
  useEffect(() => {
    const refresh = () => setToday(todayISO());
    document.addEventListener('visibilitychange', refresh);
    const t = setInterval(refresh, 60_000);
    return () => {
      document.removeEventListener('visibilitychange', refresh);
      clearInterval(t);
    };
  }, []);
  return today;
}

export function App() {
  const [store, setStore] = useState<Store | null>(null);
  const [health, setHealth] = useState<Health | null>(null);

  useEffect(() => {
    let alive = true;
    void pickStore().then(async (s) => {
      const h = await s.health().catch(() => null);
      if (!alive) return;
      configureTts({ sarvam: !!h?.sarvam });
      setHealth(h);
      setStore(s);
    });
    return () => {
      alive = false;
    };
  }, []);

  if (!store) {
    return (
      <div className="boot" role="status">
        <span className="brand-mark" aria-hidden="true">
          म
        </span>
        <p>Munshi khul raha hai...</p>
      </div>
    );
  }
  return <Main store={store} health={health} />;
}

function Main({ store, health }: { store: Store; health: Health | null }) {
  const today = useToday();
  const [tab, setTab] = useState<Tab>('aaj');
  const [roster, setRoster] = useState<Worker[]>([]);
  const [todayEntries, setTodayEntries] = useState<Entry[]>([]);
  const [contractor, setContractor] = useState(DEMO_CONTRACTOR);
  const [version, setVersion] = useState(0);
  const [loadError, setLoadError] = useState('');
  const [hSel, setHSel] = useState<HisaabSelection>({ workerId: '', period: 'week' });

  const voice = useMemo(() => createVoiceInput(!!health?.sarvam), [health]);

  const reload = useCallback(async () => {
    try {
      const [w, e, s] = await Promise.all([store.workers(), store.entries(today, today), store.settings().catch(() => null)]);
      setRoster(w);
      setTodayEntries(e);
      if (s?.contractorName) setContractor(s.contractorName);
      setHSel((cur) => (cur.workerId && w.some((x) => x.id === cur.workerId) ? cur : { ...cur, workerId: w[0]?.id ?? '' }));
      setVersion((v) => v + 1);
      setLoadError('');
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Data nahi mila');
    }
  }, [store, today]);

  useEffect(() => {
    void reload();
  }, [reload]);

  const cardsRef = useRef<ReturnType<typeof buildCards>>([]);
  const rosterRef = useRef(roster);
  rosterRef.current = roster;

  const onNav = useCallback(
    (nav: Nav) => {
      if (nav.kind === 'summary-today') {
        void speak(summaryTodayHi(countStatuses(cardsRef.current)));
        return;
      }
      const worker = rosterRef.current.find((w) => w.id === nav.workerId);
      setHSel({ workerId: nav.workerId, period: nav.period as Period });
      setTab('hisaab');
      if (!worker) return;
      const { from, to } = periodRange(nav.period, today);
      void store
        .entries(from, to)
        .then((entries) => speak(engine.speakHisaab(engine.computeHisaab(worker, entries, from, to), worker)))
        .catch(() => {});
    },
    [store, today],
  );

  const flow = useVoiceFlow({
    engine,
    store,
    voice,
    roster,
    today,
    onSaved: async () => {
      await reload();
    },
    onNav,
  });
  const { state } = flow;

  // A pending entry always shows on the Aaj tab.
  useEffect(() => {
    if (isReviewPhase(state.phase)) setTab('aaj');
  }, [state.phase]);

  // A pending entry about a past day ("kal ...") shows that day's cards, not today's: today's grid is untouched
  // by it, and the saved value of that day (if any) is shown struck through when the new one replaces it.
  const pending = isReviewPhase(state.phase) ? state.result : null;
  const pastOffset = pending?.dayOffset && state.date ? pending.dayOffset : null;
  const pastDate = pastOffset ? state.date : null;
  const [pastDay, setPastDay] = useState<{ date: string; entries: Entry[] } | null>(null);
  useEffect(() => {
    if (!pastDate) return;
    let alive = true;
    void store
      .entries(pastDate, pastDate)
      .then((entries) => {
        if (alive) setPastDay({ date: pastDate, entries });
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [store, pastDate, version]);

  const todayCards = useMemo(() => buildCards(roster, todayEntries, pastOffset ? null : pending), [roster, todayEntries, pending, pastOffset]);
  const pastCards = useMemo(
    () => (pastDate ? buildCards(roster, pastDay?.date === pastDate ? pastDay.entries : [], pending) : null),
    [roster, pastDate, pastDay, pending],
  );
  const cards = pastCards ?? todayCards;
  cardsRef.current = todayCards;

  const resetDemo = useCallback(async () => {
    flow.cancel();
    await store.reset();
    await reload();
  }, [flow, store, reload]);

  const dockVisible = tab !== 'aaj' && (state.phase !== 'idle' || flow.micOn);

  return (
    <div className="app">
      <Header speech={voice.source} health={health} storage={store.kind} />
      <Tabs tab={tab} onChange={setTab} />

      <main className="main">
        {loadError && (
          <p className="warn" role="alert">
            {loadError}{' '}
            <button type="button" className="btn btn-quiet btn-small" onClick={() => void reload()}>
              Dobara
            </button>
          </p>
        )}

        <div id="panel-aaj" role="tabpanel" aria-labelledby="tab-aaj" hidden={tab !== 'aaj'}>
          <MicPanel state={state} interim={flow.interim} micOn={flow.micOn} onToggleMic={flow.toggleMic} onSubmit={flow.submitText} />
          <ReviewPanel
            state={state}
            roster={roster}
            engine={engine}
            micOn={flow.micOn}
            onYes={() => flow.answer({ kind: 'yes' })}
            onNo={() => flow.answer({ kind: 'no' })}
            onPick={flow.pickCandidate}
            onRetry={flow.retry}
            onDismiss={flow.cancel}
          />
          <h2 className="section-title">
            {pastOffset ? dayWord(pastOffset) : 'Aaj'} ki hazri <span className="sub">{formatDateShort(pastDate ?? today)}</span>
          </h2>
          <CardGrid cards={cards} label={pastOffset ? `${dayWord(pastOffset)} ka hisaab` : undefined} />
          <DemoPanel onSample={(t) => flow.submitText(t, 'typed')} onReset={resetDemo} disabled={state.phase === 'saving'} />
        </div>

        <div id="panel-hisaab" role="tabpanel" aria-labelledby="tab-hisaab" hidden={tab !== 'hisaab'}>
          {tab === 'hisaab' && (
            <HisaabView
              roster={roster}
              store={store}
              engine={engine}
              today={today}
              contractorName={contractor}
              selection={hSel}
              onSelect={setHSel}
              version={version}
            />
          )}
        </div>

        <div id="panel-crew" role="tabpanel" aria-labelledby="tab-crew" hidden={tab !== 'crew'}>
          {tab === 'crew' && <CrewView roster={roster} store={store} onChanged={() => void reload()} />}
        </div>
      </main>

      {tab !== 'aaj' && (
        <div className={`dock ${dockVisible ? 'dock-open' : ''}`}>
          {dockVisible && (
            <div className="dock-text" role="status" aria-live="polite">
              {flow.interim || statusText(state, flow.micOn)}
            </div>
          )}
          <MicButton small micOn={flow.micOn} phase={state.phase} onClick={flow.toggleMic} />
        </div>
      )}
    </div>
  );
}
