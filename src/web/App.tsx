import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { engine } from '../engine/index.ts';
import type { Worker, Entry } from '../engine/types.ts';
import { DEMO_CONTRACTOR } from '../shared/demo.ts';
import { buildCards, countStatuses } from './cards.ts';
import { CardGrid } from './components/CardGrid.tsx';
import { CrewView } from './components/CrewView.tsx';
import { EmptyCrew } from './components/EmptyCrew.tsx';
import { Header, Tabs, type Tab } from './components/Header.tsx';
import { HisaabView, type HisaabSelection } from './components/HisaabView.tsx';
import { MicPanel } from './components/MicPanel.tsx';
import { ReviewPanel } from './components/ReviewPanel.tsx';
import { dayWord, formatDateShort, periodRange, summaryTodayHi, todayISO, type Period } from './format.ts';
import { isReviewPhase, type Nav } from './session.ts';
import { configureTts, speak } from './speech/tts.ts';
import { answerVertical, cautionFor, profileOf, type Profile } from './memory.ts';
import { answer as answerFor, answerAbout } from './talk.ts';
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
  const [loaded, setLoaded] = useState(false);
  const [adding, setAdding] = useState(0);
  const [newName, setNewName] = useState('');
  const [answer, setAnswer] = useState('');
  const [retryLine, setRetryLine] = useState('');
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
      setLoaded(true);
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
      if (nav.kind !== 'hisaab') {
        const tell = (text: string) => {
          setAnswer(text);
          void speak(text);
        };
        const cards = cardsRef.current;
        if (nav.kind === 'summary-today') tell(summaryTodayHi(countStatuses(cards)));
        else if (nav.kind === 'about') {
          const { ask, workerId } = nav.about;
          const w = rosterRef.current.find((x) => x.id === workerId);
          if (ask === 'status' || ask === 'rate' || !w) tell(answerAbout(nav.about, cards));
          else
            void store
              .entries()
              .then((entries) => tell(answerVertical(ask, w, profileOf(engine, w, entries, today), today)))
              .catch(() => {});
        }
        else if (nav.ask === 'total') {
          const { from, to } = periodRange('week', today);
          void store
            .entries(from, to)
            .then((entries) => tell(answerFor('total', cards, new Date(), rosterRef.current.reduce((sum, w) => sum + Math.max(0, engine.computeHisaab(w, entries, from, to).net), 0))))
            .catch(() => {});
        } else tell(answerFor(nav.ask, cards));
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

  // Vertical memory: the ledger is read once per change, and each worker becomes one small profile when needed.
  const ledger = useRef<Entry[]>([]);
  useEffect(() => {
    let alive = true;
    void store
      .entries()
      .then((e) => {
        if (alive) ledger.current = e;
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [store, version]);
  const profile = useCallback(
    (id: string): Profile | null => {
      const w = rosterRef.current.find((x) => x.id === id);
      return w ? profileOf(engine, w, ledger.current, today) : null;
    },
    [today],
  );

  const flow = useVoiceFlow({
    caution: (result) => cautionFor(result.actions, rosterRef.current, profile),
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

  // Tapping a demo line far down the page must still bring the question into view.
  const reviewing = isReviewPhase(state.phase);
  useEffect(() => {
    if (!reviewing) return;
    const timer = setTimeout(() => document.querySelector('.review')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 60);
    return () => clearTimeout(timer);
  }, [reviewing, state.result]);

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

  useEffect(() => {
    if (state.phase !== 'idle' || state.notice) setAnswer('');
  }, [state.phase, state.notice]);

  // Nobody on the crew yet: every tab says what to do first.
  const zero = loaded && roster.length === 0;
  const addName = useCallback((name: string) => {
    setNewName(name);
    setTab('crew');
    setAdding((n) => n + 1);
  }, []);
  // "Raju hi hai": the spelling the mic heard becomes one of this worker's names, and the line is tried again.
  const learnName = useCallback(
    async (id: string, heard: string, line: string) => {
      const w = rosterRef.current.find((x) => x.id === id);
      if (!w) return;
      try {
        await store.saveWorker({ ...w, aliases: [...new Set([...(w.aliases ?? []), heard])].slice(-20) });
        await reload();
        setRetryLine(line);
      } catch (err) {
        setLoadError(err instanceof Error ? err.message : 'Naam save nahi hua');
      }
    },
    [store, reload],
  );
  useEffect(() => {
    if (!retryLine) return;
    setRetryLine('');
    flow.submitText(retryLine, 'typed');
  }, [retryLine, flow]);
  const addFirst = useCallback(() => {
    setNewName('');
    setTab('crew');
    setAdding((n) => n + 1);
  }, []);

  return (
    <div className="app">
      <Header speech={voice.source} health={health} storage={store.kind} />
      <Tabs tab={tab} onChange={setTab} />

      <div className="shell">
        {!zero && (
          <MicPanel state={state} interim={flow.interim} micOn={flow.micOn} onToggleMic={flow.toggleMic} onSubmit={flow.submitText} answer={answer}>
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
              onLearn={(id, heard) => {
                const line = state.transcript;
                flow.cancel();
                void learnName(id, heard, line);
              }}
              caution={pending ? cautionFor(pending.actions, roster, profile) : ''}
              onAddName={(name) => {
                flow.cancel();
                addName(name);
              }}
            />
          </MicPanel>
        )}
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
            {zero && (
              <EmptyCrew title="Pehle apni crew jodiye" text="Ek baar naam aur roz ka rate. Phir bas bolkar hazri." onAdd={addFirst} onSample={resetDemo} />
            )}
            <div hidden={zero}>
              <section className="crew-today" aria-label="Crew">
                <h2 className="section-title">
                  {pastOffset ? dayWord(pastOffset) : 'Aaj'} ki hazri <span className="sub">{formatDateShort(pastDate ?? today)}</span>
                </h2>
                <CardGrid cards={cards} label={pastOffset ? `${dayWord(pastOffset)} ka hisaab` : undefined} />
              </section>
            </div>
          </div>

          <div id="panel-hisaab" role="tabpanel" aria-labelledby="tab-hisaab" hidden={tab !== 'hisaab'}>
            {tab === 'hisaab' && zero && (
              <EmptyCrew title="Abhi koi hisaab nahi" text="Crew jodiye aur ek din ki hazri boliye. Hisaab yahan ban jayega." onAdd={addFirst} onSample={resetDemo} />
            )}
            {tab === 'hisaab' && !zero && (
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
            {tab === 'crew' && <CrewView key={adding} onSample={resetDemo} startName={newName} startAdding={adding > 0 && (zero || !!newName)} roster={roster} store={store} onChanged={() => void reload()} />}
          </div>
        </main>
      </div>
    </div>
  );
}
