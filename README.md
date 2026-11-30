# Munshi: bolo din, saaf hisaab

**A labour contractor speaks his crew's day in Hinglish, and every worker gets a clear payslip on payday.**
No API key needed: `docker compose up`, then open http://localhost:8080.

- Live demo (browser-only mode, no server): https://abhi-0404.github.io/munshi-thekedar/
- Theme: Livelihoods and small business. Scaler x Wispr Flow "India Runs on Voice", Round 2.

## The problem
Santosh runs a crew of 18 daily-wage workers on two sites in Indore. Every evening he writes attendance and cash advances in a paper diary. On Saturday the diary and the workers' memory disagree: *"Saheb, maine chhe din kiye the." "Diary mein paanch likha hai."* Small contractors across India have this fight every single week. Typing 18 names on a phone at the end of a dusty day is exactly why they still use a diary. Munshi changes one habit only: Santosh already says the day out loud, now he says it to the phone. The 30-second evening entry is the daily habit, and Saturday's payslip is the payoff.

## The one core flow (all by voice)
1. Tap the mic and speak the whole day: *"Aaj sab aaye, bas Raju chhutti pe hai, Suresh aadha din... nahi nahi, Suresh poora din."*
2. All 18 cards fill in at once. Raju turns red, and Suresh's *aadha* is struck through and replaced by *poora din*.
3. Munshi reads it back in Hindi: *"आज सत्रह लोग पूरा दिन, राजू छुट्टी। सही है?"* You say **"haan"** and it is saved.
4. *"Ramesh ko dedh hazaar advance diya."* There are two Rameshes, so Munshi asks *"दो रमेश हैं। रमेश यादव या रमेश कुमार?"* and you answer *"Kumar wala"*.
5. On payday you say *"Ramesh Kumar ka hafte ka hisaab."* "This week" is the last 7 days including today, so it gives the same answer on any weekday. On the sample crew, after the steps above, Ramesh Kumar has 6.5 days at Rs 700 = Rs 4,550, minus the Rs 1,500 advance = **Rs 3,050 to pay** (5.5 days and Rs 2,350 if today's line is not saved yet). Munshi speaks the days, rate, advance and net amount, and sends a **WhatsApp payslip** that quotes each day's spoken line.

## How it maps to the brief

| Brief | Munshi | Where to check |
|---|---|---|
| Main task done by speaking | Attendance, advances and payday all by voice, saved only after a spoken "haan" | Aaj tab, demo video |
| Something people do today by typing or forms | The hazri diary and muster sheet | The problem above |
| One core flow, end to end | speak, then cards, then read-back, then "haan", then hisaab, then payslip | `test/web/session.test.ts` |
| Starts with no secret keys | Browser speech plus a rules engine. Sarvam features show "Sarvam: key not set" | `docker compose up` on a fresh clone |
| Messy, code-mixed speech | Devanagari and Roman Hinglish, Hindi number words, mid-sentence corrections | `docs/ACCURACY.md` |
| Works with Wispr Flow | Any text box in the app accepts Wispr Flow dictation, and it runs through the same parser as the mic | Demo video |

## Run it
```bash
docker compose up            # http://localhost:8080, no .env needed
```
Without Docker (Node 22.18+ or 24, pnpm):
```bash
pnpm install
pnpm build && pnpm start     # http://localhost:8080
pnpm test                    # 1249 unit and API tests
pnpm test:e2e                # 42 Playwright browser tests (phone and desktop)
node scripts/accuracy.ts     # regenerates docs/ACCURACY.md
```
Optional: copy `.env.example` to `.env` and set `SARVAM_API_KEY` to use Sarvam Saaras speech-to-text and Bulbul text-to-speech. Every variable is optional.

Use Chrome (Android or desktop) and allow the microphone. The browser only allows the mic on **https or localhost**: on a phone, open the live site above (or `adb reverse tcp:8080 tcp:8080` and use http://localhost:8080). A plain `http://<laptop-ip>:8080` address will not get the mic. If speech is not available (for example on iPhone Safari), type or dictate with Wispr Flow into the text box, or tap a Demo button. The **Demo** chips at the bottom of the Aaj tab run the exact demo sentences through the real pipeline.

## How it works
```
mic (Chrome Web Speech, hi-IN)  -or-  Sarvam Saaras (if key)  -or-  typed / Wispr Flow text
                     |
                     v
  src/engine (pure TypeScript, no dependencies, same code in browser and server)
   normalize: Devanagari to Latin, fillers, phonetic keys
   numbers:   dedh, dhai, saadhe, sava, paune, sau, hazaar, digits
   corrections: "nahi nahi", "matlab", "I mean" replace the last value
   roster:    fuzzy and phonetic name matching, asks when two workers match
   parse:     attendance, "sab aaye, bas ...", advances, payments, hisaab queries
                     |
                     v
  read-back in Hindi (speechSynthesis or Sarvam Bulbul)  ->  "haan" / "nahi"
                     |
                     v
  server: node:http + node:sqlite, zero npm runtime dependencies
  (or browser localStorage when there is no server, as on the live demo)
```
- Nothing is saved without a spoken or tapped "haan", and every entry keeps its raw transcript.
- "Kal" and "parso" save to the right date, with the day shown before "haan". Two days in one sentence, or a coming day, are refused.
- A retried save never records an advance twice.
- If a name is ambiguous, Munshi asks instead of guessing. If confidence is low, it says *"Samajh nahi aaya, dobara boliye"*.
- No LLM is required. Optional cloud speech never blocks the core flow.

## Proof
- **1291 automated tests**: 1032 engine, 63 server API, 154 web flow, plus 42 Playwright browser tests at phone (360px) and desktop size, including the browser-only live-site mode. All run in CI on every push, along with a fresh-clone `docker compose up` check.
- **Parser accuracy** on a 544-sentence Hinglish corpus (Roman, Devanagari and mixed, with the two-Ramesh roster): 541 of 544 exact on the current corpus. **The honest figure is about 90%:** on batches written after the parser was built, the first runs scored 93.9%, 92.9% and, after the past-day features, 88.3%. One more batch was written before those features existed (first run 20.3%) and is a development set. See [docs/ACCURACY.md](docs/ACCURACY.md).
- All corpus text is typed. Real speech recognition adds its own errors, which is why read-back and "haan" exist.

## Not yet checked
- Real-speech accuracy through Chrome hi-IN and Wispr Flow on a set of recorded clips.
- Sarvam speech-to-text and text-to-speech against the live API (the request shapes follow Sarvam's docs and are tested with a fake server).
- Long-term use on low-end Android phones (only tested on recent Chrome).
- Known parser gaps: only today, "kal" and "parso" are understood as days (one day per sentence, anything else is refused, not guessed), and amounts without a word like advance or diye are dropped. These are listed in `docs/ACCURACY.md`.

## Project layout
```
src/engine/    Hinglish parser, hisaab, Hindi read-back (pure TS)
src/web/       React app: mic, cards, review, hisaab, crew, demo chips
src/shared/    demo crew and sample week (shared by server and browser store)
server/        node:http + node:sqlite API, static files, Sarvam adapter
test/          engine, server and web tests; corpus.json
docs/          API contract, accuracy report, deck, demo script
```

## Who pays, and what it depends on
- **Pricing:** free up to 10 workers. Pro is Rs 99 a month for more than 10 workers and saved payslip history (planned; billing is not built yet). Later, referral fees from wage-advance and microloan partners who lend against verified attendance.
- **Dependencies:** Chrome speech can be replaced by typing, Wispr Flow or Sarvam. Sarvam is optional and capped. WhatsApp links can be replaced by the share sheet. Hosting is a single Docker image on a small VPS.
- **Related apps:** Haazri, RozHisab and Pakki Zubaan are worker-side records. Munshi is the contractor side, the one who pays, and the two are complementary.

---
Built by Abhishek Kumar.
