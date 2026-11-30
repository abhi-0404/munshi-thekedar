# Munshi HTTP API (contract between server/ and src/web/)

All JSON. Base path `/api`. The server is `node:http` + `node:sqlite`, no npm runtime dependencies.
Types come from `src/engine/types.ts` (Worker, Entry, Action).

| Method | Path | Body | Response |
|---|---|---|---|
| GET | /api/health | - | `{ ok: true, sarvam: boolean, version: string }` |
| GET | /api/settings | - | `{ contractorName: string }` |
| PUT | /api/settings | `{ contractorName }` | `{ contractorName }` |
| GET | /api/workers | - | `Worker[]` (ordered by name) |
| POST | /api/workers | `Omit<Worker,'id'>` | `Worker` (201) |
| PUT | /api/workers/:id | `Omit<Worker,'id'>` | `Worker` |
| DELETE | /api/workers/:id | - | 204 |
| GET | /api/entries?from=YYYY-MM-DD&to=YYYY-MM-DD | - | `Entry[]` (date asc, createdAt asc); both params optional |
| POST | /api/entries | `{ entries: Array<Omit<Entry,'id'|'createdAt'>>, saveId?: string }` | `Entry[]` (201), all-or-nothing in one transaction. A repeated `saveId` returns the first save, so a retry never adds twice |
| DELETE | /api/entries/:id | - | 204 |
| POST | /api/demo/reset | - | `{ workers: Worker[], entries: Entry[] }` reseeds the demo crew and sample week |
| POST | /api/stt?lang=hi-IN | raw audio (`audio/webm` or `audio/wav`) | `{ transcript: string }`, or 501 `{ error: "key not set" }` |
| POST | /api/tts | `{ text: string, lang?: "hi-IN" }` | `audio/wav` bytes, or 501 `{ error: "key not set" }` |

Entry dates: `date` is the work day, `YYYY-MM-DD` and a real calendar date. A past day is accepted, so a contractor can
mark "kal" or "parso" after the fact (any date from 2000-01-01 on). A date more than 1 day after the server's local today is
rejected with 400 (one day of slack covers a phone whose time zone is ahead of the server). Several attendance entries for the
same worker and date are all stored; the latest `createdAt` wins when the hisaab and the cards are built (they do not add up).
Advances and payments on the same date do add up. One bad entry fails the whole batch (all-or-nothing).

Errors: 400 `{ error: string, details?: string[] }` for validation, 404 `{ error: "not found" }`.
Validation is hand-written (no schema library). Body limits: audio 5 MB, `POST /api/entries` 1 MB (up to 1000 entries), other JSON 100 KB. Larger bodies get 413, a wrong method 405, a speech call without a key 501, a Sarvam failure 502, an unexpected error 500. `saveId` is 8 to 64 letters, digits or hyphens.
On first start with an empty database the server seeds the demo roster and sample week automatically.
Static: everything not under /api serves `dist/` with SPA fallback to `dist/index.html`.
