# Architecture

Every statement here names the file that proves it. "Planned" means not built.

## One sentence, end to end

| Step | What happens | File |
|---|---|---|
| 1. Hear | Chrome hi-IN speech, Sarvam if a key is set, or typed / dictated text | `src/web/speech/voice.ts`, `recognition.ts`, `sarvam.ts` |
| 2. Choose | Up to five guesses from the recogniser; the first one the engine understands wins. Common mis-hearings are repaired, the app's own voice is dropped | `src/web/speech/hear.ts` |
| 3. Decide what it is | A recognised question (answered, not saved), an entry, a reply to an open question, or the missing half of the line before it | `src/web/session.ts` (`routeText`), `src/web/talk.ts` |
| 4. Parse | Names, numbers, days, money, corrections and the day itself become typed actions with a confidence | `src/engine/parse.ts`, `numbers.ts`, `roster.ts`, `corrections.ts`, `days.ts` |
| 5. Ask | Two workers match, an amount is missing, a name is unknown, or two days are in one sentence: it asks or refuses | `src/engine/types.ts` (`Ambiguity`, `dayIssue`), `src/web/talk.ts` (`hintFor`) |
| 6. Read back | The actions are turned into Hindi and spoken. The screen shows the same facts | `src/engine/speak.ts`, `src/web/speech/natural.ts` |
| 7. Confirm | Only "haan" (spoken or tapped) saves. "Nahi" discards | `src/engine/reply.ts`, `src/web/session.ts` |
| 8. Save | All entries of the sentence in one transaction, with the sentence as understood (after repairs and joining). A retry with the same `saveId` adds nothing | `server/db.ts` (`createEntries`), `src/web/store/` |
| 9. Pay | Days, rate, advances and payments become a spoken total and a payslip that lists each one with its date and words | `src/engine/hisaab.ts`, `speak.ts` (`payslipText`) |

## Why rules and not a model

- A wage should not be invented. Rules can misread a line, and "sab aaye" fills the whole crew on purpose, but the same words give the same result, unclear lines are often refused, and nothing is saved before the read-back and "haan".
- It runs on the phone: no key, no cost per sentence, no wait for a network answer after the words are recognised.
- It is testable. 594 sentences have an exact expected result; partial credit is not given (`docs/ACCURACY.md`).

One timing on a Windows laptop with Node, not a phone and not a benchmark in the repo: about 2.5 ms a sentence with 18 workers, 11 ms with 240, 41 ms with 1,000. `pnpm build` prints the size of the web app (about 119 KB compressed).

## Data model

| Record | Fields | Rule |
|---|---|---|
| Worker | id, name, Hindi name, aliases, daily rate, role, phone | Deleting a worker also deletes that worker's entries. A changed rate also applies to earlier days |
| Entry | id, date, action, transcript, source, createdAt | Never edited in place (the API can delete one). For attendance on one date the latest entry wins; advances and payments add up |
| Action | attendance (0, 0.5, 1, 1.5 or 2 days), advance, payment | Amounts are whole rupees |

The work day of an entry is fixed when the sentence is parsed, not when it is saved, so a save after midnight keeps its day (`dateForResult`).

## What it remembers

Memory has two directions, and both have a fixed size (`src/web/memory.ts`, `test/web/memory.test.ts`).

| | Horizontal: the conversation | Vertical: one worker over time |
|---|---|---|
| Holds | The last 6 confirmed lines or questions | One profile per worker: days and absences in 30 days, balance, last and usual advance, last day seen |
| Made from | What was just confirmed with "haan" | The ledger, when it is needed |
| Lets you say | "usko 500 aur do", "Suresh ko bhi", "uska hisaab" | "Raju ne is mahine kitne din kiye?", "aakhri advance kab?" |
| Protects | Asks "kiski baat hai?" when nobody, or more than one person, could be meant | Points out money far from usual before "haan"; never blocks |
| Forgets | After 5 quiet minutes, or the 7th line | Nothing: the ledger stays, the profile is worked out again |

Also remembered: the open question, a half line ("Raju", then "aadha din"; a name in the second line always starts a new line), and a spelling the contractor taught ("Raju hi hai" adds it to that worker's names).

**Why the context does not grow.** `contextSheet` writes today, the conversation and up to five profiles in at most 1,200 characters. A test feeds it five years of one worker's days and checks the limit. No model is used today; this sheet is the input an optional one would get.

Memory never saves anything. The ledger is the only truth, and whatever memory suggests goes through the same read-back and "haan". "wispr-flow" as a saved source is a guess from how the text arrived: pasted text gets the same label.

## When things go wrong

| Failure | What happens | Test |
|---|---|---|
| Mis-heard name | Phonetic and fuzzy match, then the read-back; two matches ask which one | `test/engine/roster.test.ts` |
| "Aaj" and "kal" in one sentence, or a coming day | Refused, nothing saved | `test/engine/days.test.ts` |
| Unknown name | A line about only an unknown name saves nothing and offers a pre-filled crew form. In a mixed line the unknown name can be dropped; the read-back names only who will be saved | `test/web/talk.test.ts` |
| "Usko 500 diya" with nobody to point at | Asks for the name, nothing saved | `test/web/memory.test.ts` |
| Two lines in a row not understood | The mic closes instead of looping | `test/web/talk.test.ts` |
| Save answer lost, then retry | Saved once | `test/server/api.test.ts`, `test/web/local-store.test.ts` |
| No mic, or mic refused | Typing works through the same engine | `test/e2e/` |
| No server | The same app runs on browser storage | `test/e2e/static.spec.ts` |
| Crew of 240 | One save of 240 entries; lists get search, filters and "more" | `test/server/api.test.ts`, `test/web/list.test.ts` |

## Privacy and security

- Chrome speech sends audio to Google; Sarvam receives audio and text only when a key is set. Online browser voices (Google in Chrome, Microsoft in Edge) receive the text they read aloud. The app itself sends nothing else off the device or server, except the payslip the contractor chooses to send.
- The Sarvam key stays on the server (`server/sarvam.ts`). The server validates every field and rejects unknown workers, bad dates and oversized bodies (`server/validate.ts`).
- There is no login: one contractor per install. Do not put the server on the open internet.
- A quoted line can name other workers.

## Limits, and what comes next (planned)

1. The weekly total does not carry forward advances older than 7 days; the "Sab" view does. A running balance is next.
2. One contractor per server, SQLite. Many contractors need login and a tenant id on every row, then Postgres.
3. Browser storage is rewritten on every save and has a limit of about 5 MB. IndexedDB and an installable offline app are planned.
4. Real-speech accuracy is not measured. The parser is, on typed lines.
5. The record is one-sided. Planned: the worker hears the same record and says haan or nahi, a disputed day is settled by both, and neither can change an agreed day alone.
