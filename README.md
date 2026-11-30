# Munshi: bolo din, saaf hisaab

**A labour contractor says his whole crew's day in one Hinglish sentence, says "haan", and every worker can get a payslip that quotes the line recorded for each day.**
No API key needed: `docker compose up`, then open http://localhost:8080.

- Live demo (browser-only mode, no server): https://abhi-0404.github.io/munshi-thekedar/
- How it is built, what it remembers and how it fails: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- Theme: Livelihoods and small business. Scaler x Wispr Flow "India Runs on Voice", Round 2.

<p>
  <img src="docs/img/cards-readback.png" width="240" alt="Hindi read-back with Haan and Nahi buttons, and the crew cards filled in from one sentence">
  <img src="docs/img/hisaab.png" width="240" alt="Payday hisaab for Ramesh Kumar: 6.5 days, advance deducted, Rs 3,050 to pay">
</p>

## The problem
Santosh is a composite persona built from public reporting, not an interviewed customer. He runs 18 daily-wage workers on two sites in Indore. Every evening he writes attendance and cash advances in a paper diary. On Saturday the diary and the workers' memory disagree: *"Saheb, maine chhe din kiye the." "Diary mein paanch likha hai."* Any contractor paying a crew from a diary can face this argument on payday. Typing 18 names on a phone at the end of a dusty day is exactly why they still use a diary. Munshi changes one habit only: Santosh already says the day out loud, now he says it to the phone. The 30-second evening entry is the daily habit, and Saturday's payslip is the payoff.

## The one core flow (spoken; the mic and WhatsApp are one tap each)
1. Tap the mic and speak the whole day: *"Aaj sab aaye, bas Raju chhutti pe hai, Suresh aadha din... nahi nahi, Suresh poora din."*
2. All 18 cards fill in at once. Raju turns red, and Suresh's *aadha* is struck through and replaced by *poora din*.
3. Munshi reads it back in Hindi: *"आज सत्रह लोग पूरा दिन, राजू छुट्टी। सही है?"* You say **"haan"** and it is saved.
4. *"Ramesh ko dedh hazaar advance diya."* There are two Rameshes, so Munshi asks *"दो रमेश हैं। रमेश यादव या रमेश कुमार?"* and you answer *"Kumar wala"*.
5. On payday you say *"Ramesh Kumar ka hafte ka hisaab."* "This week" is the last 7 days including today, so it gives the same answer on any weekday. On the sample crew, after the steps above, Ramesh Kumar has 6.5 days at Rs 700 = Rs 4,550, minus the Rs 1,500 advance = **Rs 3,050 to pay** (5.5 days and Rs 2,350 if today's line is not saved yet). Munshi speaks the days, rate, advance and net amount. One tap on "WhatsApp payslip" opens WhatsApp with the **payslip** ready; he chooses the contact and sends. It lists each day and each advance with its date and spoken line. Note that a quoted line can name other workers too.

## How it maps to the brief

| Brief | Munshi | Where to check |
|---|---|---|
| Main task done by speaking | Attendance, advances and the payday total by voice, saved only after "haan". Mic start and WhatsApp send are taps; crew setup is a form | Aaj tab, demo video |
| Something people do today by typing or forms | The hazri diary and muster sheet | The problem above |
| One core flow, end to end | speak, then cards, then read-back, then "haan", then hisaab, then payslip | `test/web/session.test.ts` |
| Starts with no secret keys | Browser speech plus a rules engine. Sarvam features show "Sarvam: key not set" | `docker compose up` on a fresh clone |
| Messy, code-mixed speech | Devanagari and Roman Hinglish, Hindi number words, mid-sentence corrections | `docs/ACCURACY.md` |
| One narrow use case | From the crew's spoken day to the payslip | The core flow above |
| Works with Wispr Flow | Any text box accepts dictated text, and it runs through the same parser as the mic; not yet measured with Wispr Flow | Text box on the Aaj tab |
| A few real users should finish the task unaided | Not done yet | Not yet checked, below |

## Run it
```bash
docker compose up            # http://localhost:8080, no .env needed
```
Without Docker (Node 22.18+ or 24, pnpm):
```bash
pnpm install
pnpm build && pnpm start     # http://localhost:8080
pnpm test                    # 1515 unit and API tests
pnpm test:e2e                # 45 Playwright browser tests (phone and desktop)
node scripts/accuracy.ts     # regenerates docs/ACCURACY.md
```
Optional: copy `.env.example` to `.env` and set `SARVAM_API_KEY` to use Sarvam Saaras speech-to-text and Bulbul text-to-speech. Every variable is optional.

Use Chrome (Android or desktop) and allow the microphone. The browser only allows the mic on **https or localhost**: on a phone, open the live site above (or `adb reverse tcp:8080 tcp:8080` and use http://localhost:8080). A plain `http://<laptop-ip>:8080` address will not get the mic. If speech is not available (for example on iPhone Safari), type or dictate with Wispr Flow into the text box, or tap the underlined example line. The sample crew and week come back from the Crew tab (Reset sample week).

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
- Nothing is saved without a spoken or tapped "haan", and every entry keeps the sentence Munshi understood. Common mis-hearings are corrected and half lines joined before saving, so a quote can differ slightly from the exact words.
- "Kal" and "parso" save to the right date, with the day shown before "haan". Two days in one sentence, or a coming day, are refused.
- A retried save never records an advance twice.
- Common questions are answered without saving: "Aaj kaun nahi aaya?", "Raju aaya kya?", "Kul kitna dena hai?". A question word at the start or end ("kya Raju aur Suresh aaye?") is never read as an entry. Anything outside the crew's work gets a short "I keep attendance, advances and pay" (there is no general chatbot).
- **Memory in two directions, both of fixed size.** Conversation: "usko 500 aur do", "Suresh ko bhi". One worker over time: "Raju ne is mahine kitne din kiye?", and a warning when money is far from his usual. See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).
- A half line gets a follow-up question, and the next words complete it. For an unknown name, one tap opens the crew form with the name filled in.
- Chrome's other guesses are tried when its first one makes no sense.
- If a name is ambiguous, Munshi asks instead of guessing. If a line is not enough, it says what is missing; after two such lines it stops and waits.
- No LLM is required. Optional cloud speech never blocks the core flow.

## Proof
- **1560 automated tests**: 1158 engine, 64 server API, 293 web flow, plus 45 Playwright browser tests at phone (360px) and desktop size, including the browser-only live-site mode. All run in CI on every push, along with a fresh-clone `docker compose up` check.
- **Parser accuracy** on a 594-sentence Hinglish corpus (Roman, Devanagari and mixed, with the two-Ramesh roster): 591 of 594 exact on the current corpus. First runs on later batches: B 93.9%, C 92.9%, F 88.3%. Two batches aimed at known gaps or unbuilt features scored far lower at first (D 4/34 = 11.8%, E 16/79 = 20.3%) and are now regression sets. **Our estimate for typed lines of supported kinds is about 90%.** New phrasings can score much lower. See [docs/ACCURACY.md](docs/ACCURACY.md).
- **A miss is not always a wrong save.** Batch F first run: 7 misses in 60; 2 would have saved a wrong value, 1 saved only part of the line, 4 saved nothing. Batch G first run: 1 wrong save in 50 (written by the author of the fixes, so it flatters the parser). These are parser results before the "haan" step.
- All corpus text is typed. Real speech recognition adds its own errors, which is why read-back and "haan" exist.

## Not yet checked
- No one outside the team has used it unaided yet.
- Long-term use on low-end Android phones (only tested on recent Chrome).
- Real-speech accuracy through Chrome hi-IN and Wispr Flow on a set of recorded clips.
- Sarvam speech-to-text and text-to-speech against the live API (the request shapes follow Sarvam's docs and are tested with a fake server).

## Known limits
- Weekly hisaab counts only the last 7 days. Unrecovered older advances are not carried forward; the "Sab" (all time) view includes them.
- The contractor's name is "Santosh Patel" (sample) on every payslip; the API can change it, the app has no field yet.
- A saved advance or payment cannot be undone in the app (only `DELETE /api/entries/:id`). Saying attendance again replaces that day.
- Changing a worker's rate recalculates earlier days too.
- In browser-only mode, if storage is full, a save can look successful but be lost.
- Known parser gaps: only today, "kal" and "parso" are understood as days (one day per sentence, anything else is refused, not guessed), and amounts without a word like advance or diye are dropped. These are listed in `docs/ACCURACY.md`.

## Project layout
```
src/engine/    Hinglish parser, hisaab, Hindi read-back (pure TS)
src/web/       React app: mic, cards, review, hisaab, crew, questions and answers
src/shared/    demo crew and sample week (shared by server and browser store)
server/        node:http + node:sqlite API, static files, Sarvam adapter
test/          engine, server and web tests; corpus.json
docs/          architecture, API contract, accuracy report, deck, demo script
```

## Who pays, and what it depends on
- **Pricing:** free up to 10 workers. Pro is Rs 99 a month for more than 10 workers and saved payslip history (planned; billing is not built yet). Later, referral fees from wage-advance and microloan partners who lend against verified attendance.
- **Dependencies:** Chrome speech (free, no SLA, audio is processed by Google) can be replaced by typing, dictation or Sarvam. Sarvam is off without a key; usage caps are planned, not built. If the WhatsApp link fails, the Copy button works today; a share sheet is planned. The server is one contractor per install with no login, so keep it off the open internet.
- **Related apps:** Haazri, RozHisab and Pakki Zubaan are worker-side records. [Hazri Khata](https://github.com/Animesh0764/hackathon-hazri-khata) is also employer-side. Munshi's focus is a construction crew marked in one sentence, with a payslip quoting the contractor's words.

---
Team Billionaire. Code by Abhishek Kumar.
