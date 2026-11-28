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
| POST | /api/entries | `{ entries: Array<Omit<Entry,'id'|'createdAt'>> }` | `Entry[]` (201), all-or-nothing in one transaction |
| DELETE | /api/entries/:id | - | 204 |
| POST | /api/demo/reset | - | `{ workers: Worker[], entries: Entry[] }` reseeds the demo crew and sample week |
| POST | /api/stt?lang=hi-IN | raw audio (`audio/webm` or `audio/wav`) | `{ transcript: string }`, or 501 `{ error: "key not set" }` |
| POST | /api/tts | `{ text: string, lang?: "hi-IN" }` | `audio/wav` bytes, or 501 `{ error: "key not set" }` |

Errors: 400 `{ error: string, details?: string[] }` for validation, 404 `{ error: "not found" }`.
Validation is hand-written (no schema library). Body size limit 5 MB (audio), 100 KB for JSON.
On first start with an empty database the server seeds the demo roster and sample week automatically.
Static: everything not under /api serves `dist/` with SPA fallback to `dist/index.html`.
