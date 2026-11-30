// Parser accuracy on test/corpus.json. Run: node scripts/accuracy.ts  (also writes docs/ACCURACY.md)
// Exact match per utterance: same set of actions (kind, worker, days or amount, implicit flag, correction from>to),
// same ambiguities (by phonetic key of the heard name), the same query, the same past day (dayOffset) and the same dayIssue.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { parse } from '../src/engine/index.ts';
import { phoneticKey } from '../src/engine/normalize.ts';
import { DEMO_ROSTER } from '../src/shared/demo.ts';
import type { Action, ParseResult, Query } from '../src/engine/types.ts';

export interface ExpectedAction {
  kind: 'attendance' | 'advance' | 'payment';
  workerId: string;
  days?: number;
  amount?: number;
  implicit?: boolean;
  correction?: { from: number; to: number };
}

export interface CorpusItem {
  id: string;
  text: string;
  script: 'latin' | 'devanagari' | 'mixed';
  category: string;
  batch: 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G';
  expected: {
    actions: ExpectedAction[];
    ambiguities: string[];
    query?: Query;
    unknownNames?: string[];
    /** Past day the utterance is about (-1 kal, -2 parso). Absent means today. Checked exactly. */
    dayOffset?: -1 | -2;
    /** Set when the day cannot be trusted; no actions are expected then. Checked exactly. */
    dayIssue?: 'mixed' | 'future';
  };
}

export interface ItemResult {
  item: CorpusItem;
  ok: boolean;
  result: ParseResult;
  missing: string[];
  extra: string[];
  notes: string[];
}

export function loadCorpus(): CorpusItem[] {
  return JSON.parse(readFileSync(new URL('../test/corpus.json', import.meta.url), 'utf8')) as CorpusItem[];
}

function sig(a: Action | ExpectedAction): string {
  const value = 'days' in a && a.days !== undefined ? a.days : 'amount' in a ? a.amount : '';
  const c = a.correction ? `${a.correction.from}>${a.correction.to}` : '';
  const implicit = 'implicit' in a && a.implicit ? 'implicit' : '';
  return `${a.kind}|${a.workerId}|${value}|${implicit}|${c}`;
}

export function evaluateItem(item: CorpusItem): ItemResult {
  const result = parse(item.text, DEMO_ROSTER);
  const exp = item.expected.actions.map(sig).sort();
  const got = result.actions.map(sig).sort();
  const missing = exp.filter((x) => !got.includes(x));
  const extra = got.filter((x) => !exp.includes(x));
  const notes: string[] = [];
  let ok = missing.length === 0 && extra.length === 0 && exp.length === got.length;
  const eh = item.expected.ambiguities.map(phoneticKey).sort();
  const gh = result.ambiguities.map((a) => phoneticKey(a.heard)).sort();
  if (JSON.stringify(eh) !== JSON.stringify(gh)) {
    ok = false;
    notes.push(`ambiguities expected [${item.expected.ambiguities.join(', ')}] got [${result.ambiguities.map((a) => a.heard).join(', ')}]`);
  }
  const eq = item.expected.query ? JSON.stringify(item.expected.query) : undefined;
  const gq = result.query ? JSON.stringify(result.query) : undefined;
  if (eq !== gq) {
    ok = false;
    notes.push(`query expected ${eq} got ${gq}`);
  }
  if (item.expected.dayOffset !== result.dayOffset) {
    ok = false;
    notes.push(`dayOffset expected ${item.expected.dayOffset ?? 'none'} got ${result.dayOffset ?? 'none'}`);
  }
  if (item.expected.dayIssue !== result.dayIssue) {
    ok = false;
    notes.push(`dayIssue expected ${item.expected.dayIssue ?? 'none'} got ${result.dayIssue ?? 'none'}`);
  }
  if (item.expected.unknownNames && JSON.stringify(item.expected.unknownNames) !== JSON.stringify(result.unknownNames)) {
    ok = false;
    notes.push(`unknownNames expected ${JSON.stringify(item.expected.unknownNames)} got ${JSON.stringify(result.unknownNames)}`);
  }
  return { item, ok, result, missing, extra, notes };
}

export function evaluateCorpus(items: CorpusItem[] = loadCorpus()): { results: ItemResult[]; accuracy: number } {
  const results = items.map(evaluateItem);
  const accuracy = results.filter((r) => r.ok).length / Math.max(1, results.length);
  return { results, accuracy };
}

function table(title: string, groups: Map<string, ItemResult[]>): string[] {
  const rows = [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  const out = [`| ${title} | Utterances | Exact match | Accuracy |`, '|---|---:|---:|---:|'];
  for (const [name, rs] of rows) {
    const ok = rs.filter((r) => r.ok).length;
    out.push(`| ${name} | ${rs.length} | ${ok} | ${((100 * ok) / rs.length).toFixed(1)}% |`);
  }
  return out;
}

function groupBy(results: ItemResult[], key: (r: ItemResult) => string): Map<string, ItemResult[]> {
  const m = new Map<string, ItemResult[]>();
  for (const r of results) {
    const k = key(r);
    if (!m.has(k)) m.set(k, []);
    m.get(k)!.push(r);
  }
  return m;
}

function describe(r: ItemResult): string {
  const parts = [...r.missing.map((m) => `missing ${m}`), ...r.extra.map((m) => `unexpected ${m}`), ...r.notes];
  return parts.slice(0, 4).join('; ') + (parts.length > 4 ? ` (+${parts.length - 4} more)` : '');
}

function main(): void {
  const { results, accuracy } = evaluateCorpus();
  const total = results.length;
  const ok = results.filter((r) => r.ok).length;
  const byCat = groupBy(results, (r) => r.item.category);
  const byScript = groupBy(results, (r) => r.item.script);
  const byBatch = groupBy(results, (r) => 'batch ' + r.item.batch);
  const failures = results.filter((r) => !r.ok);

  const md: string[] = [];
  md.push('# Parser accuracy');
  md.push('');
  md.push('Generated by `node scripts/accuracy.ts` from `test/corpus.json` (the demo roster of 18 workers, two of them called Ramesh).');
  md.push('');
  md.push(`**Overall: ${ok}/${total} utterances exact match (${(accuracy * 100).toFixed(1)}%).**`);
  md.push('');
  md.push('An utterance counts as correct only if the parser returns exactly the expected set of actions (worker, days or amount, implicit flag,');
  md.push('correction from/to), exactly the expected ambiguities, the expected query, the expected past day (dayOffset: kal, parso) and the expected');
  md.push('dayIssue (a day that cannot be trusted: mixed or future). Partial credit is not given.');
  md.push('');
  md.push(...table('Category', byCat));
  md.push('');
  md.push(...table('Script', byScript));
  md.push('');
  md.push(...table('Batch', byBatch));
  md.push('');
  md.push('## How honest is this number');
  md.push('');
  md.push('- Batch A was written before the parser, but the parser was then built and debugged against it, so it is a development set.');
  md.push('- Batch B (99 utterances) was written afterwards with different phrasing. First run, before any fix: 93/99 (93.9%).');
  md.push('  Six failures led to six general fixes (names followed by "sab aaye", "didn\'t come", "de do" read as the number 2,');
  md.push('  "kitna baaki" queries, amounts that grabbed the next name, "Sham" for Shyam). After the fixes it passes.');
  md.push('- Batch C (42 utterances) was written after that and run once before any tuning. First run: 39/42 (92.9%). The three failures');
  md.push('  ("aaya hi nahi", "late aaya, aadha din", "aadha ghanta") were then fixed generally.');
  md.push('- Batch D (33 utterances) was written after an independent review found gaps: "everyone came" variants ("Raju ko chhodkar sab aaye",');
  md.push('  "sab aa gaye", "sab prejent"), fractional amounts, and English day counts ("one and a half days"). It was deliberately aimed at those');
  md.push('  gaps, so the first run, before any fix, was poor: 4/34 (11.8%; one date case, "two days ago", was dropped afterwards as a known');
  md.push('  weakness, leaving 33). The fixes were general (post-name exception words, "aa gaye" and "prejent" as the present verb, whole-rupee');
  md.push('  rounding, English day counts), and batch D now passes. Treat batch D as a regression set, not as unseen data.');
  md.push('- Batch E (79 utterances) was written for the day and crew features that did not exist yet: past days ("kal", "parso", "bite kal",');
  md.push('  "yesterday"), future and mixed days (no save), "baaki chhutti" / "sirf Raju aur Suresh aaye" (the rest are absent), "koi nahi aaya" /');
  md.push('  "kaam band tha" (nobody came), plus negatives that only contain kal ("Kalu", "kal baarish hogi", "kal ka hisaab"). It was run once');
  md.push('  before any fix. First run: 16/79 (20.3%). The 16 that passed were mostly the negatives and "aaj" lines that need no new behaviour.');
  md.push('  One of the 63 failures was a wrong expectation in the test set ("nahi nahi aaj Suresh aadha din" also reports the correction 1 to 0.5);');
  md.push('  the engine was already right and the expectation was fixed. The rest were fixed generally (day markers and tense cues, a clause');
  md.push('  analysis for two days in one sentence, "baaki"/"sirf"/"koi nahi" fills) and batch E now passes. One older item changed:');
  md.push('  c252 ("Suresh ko kal paanch sau diye the") now expects dayOffset -1, because kal with a money word is the past.');
  md.push('- After that, about 170 fresh lines were probed by hand (not in the corpus) for saves on the wrong person, day or amount. They found');
  md.push('  nine real problems, all fixed generally: "pichhle hafte Raju aaya tha" was saved for today, "Suresh kal nahi aaya, aaj aaya" dropped');
  md.push('  today, "Raju ne Suresh ko 500 advance diya" gave Raju the advance too, a name before a comma took the amount meant for the next name,');
  md.push('  "kal Raju chhutti mangega" was read as the past, "kal ... aaj bhi nahi" and "kal ... parso poora din" lost the second day, and a');
  md.push('  promise ("kal aur dunga") blocked the entry for today. Their regression tests are in test/engine/days.test.ts.');
  md.push('- An independent review then ran about 350 fresh lines and found 13 kinds of wrong save: both workers in "Raju aur Suresh ne 500 liya",');
  md.push('  "koi absent nahi" and "sab nahi aaye" read as everyone absent, two days without a pause, a plan for tomorrow read as yesterday, "bas" as a');
  md.push('  filler marking the crew absent, "kaam band ho gaya", an unknown name in a list, "baaki chhutti" with nobody named, and more. All are fixed,');
  md.push('  mostly by refusing (nothing saved, say it again) when the day, the person or "the rest" is not certain. The lines are tests in');
  md.push('  test/engine/review.test.ts. One batch E item changed: c448 ("baaki chhutti" alone) now saves nothing, because workers saved');
  md.push('  a moment earlier would have been marked absent.');
  md.push('- Batch F (60 utterances, old and new features mixed) was written after those fixes and run once before any tuning.');
  md.push('  First run: 53/60 (88.3%). Of the seven failures two would have saved a wrong value ("paanch paanch sau" as 5 rupees, and a');
  md.push('  missed "galti se bol diya" correction), one saved the named workers but not the rest, and four saved nothing.');
  md.push('  Four were then fixed generally; three that save nothing are left failing.');
  md.push('- A second independent review (about 800 lines) then found 15 kinds of wrong saves, mostly in English and in Chrome style Devanagari.');
  md.push('  All are fixed or refused; the lines are in test/engine/review2.test.ts.');
  md.push('- Batch G (50 utterances: 25 as Wispr Flow writes them, 25 as Chrome hi-IN writes them) was written after those fixes and run once');
  md.push('  before any tuning. First run: 49/50 exact (98.0%), 1 wrong save, 0 refusals. The miss ("Manoj left at noon, so half a day for Manoj"');
  md.push('  kept a full day) was then fixed generally. The batch was written by the author of those fixes, who knows what the parser');
  md.push('  supports, so it flatters the parser; a stranger would score lower.');
  md.push('- So the honest expectation on unseen Hinglish of the older kinds is about 88% to 93% (batches B, C and F; batch G is higher but kinder), not 100%; brand-new features score far lower on first contact');
  md.push('  (batch E: 20.3%) until the cases they expose are generalised.');
  md.push('- All text is typed. Real speech recognition adds its own errors (mis-heard names, dropped words);');
  md.push('  real-speech accuracy through Chrome and Wispr Flow has not been measured yet.');
  md.push('- This table tests `engine.parse` only. Repairs and choosing between recogniser guesses (`src/web/speech/hear.ts`) have separate tests.');
  md.push('');
  md.push('## Failures in the current run');
  md.push('');
  if (!failures.length) md.push('None.');
  for (const f of failures) md.push(`- ${f.item.id} [${f.item.category}] \`${f.item.text}\`: ${describe(f)}`);
  md.push('');
  md.push('## Known weaknesses');
  md.push('');
  md.push('- Only today, kal and parso are dates. "Pichhle hafte", a weekday, "5 tarikh ko" or "do din pehle" are not understood as dates: the');
  md.push('  utterance is refused as a mixed day (nothing is saved) instead of being saved for today.');
  md.push('- One utterance is one day. "Kal Raju aadha din, aaj Suresh poora din" is refused (mixed), not split. A day correction ("kal... nahi nahi, aaj")');
  md.push('  is only followed when the cue stands right before the new day word; "Raju kal se nahi aaya" (since yesterday) is refused as mixed.');
  md.push('- "Aaj Raju nahi aayega" (a future verb with "aaj") is not understood and saves nothing; only kal and parso trigger the future check.');
  md.push('- A present habit ("Raju aaj kal late aata hai") is still saved as present, and "advance 500 Raju ko, 300 Suresh ko" drops the second pair.');
  md.push('- "Baaki chhutti" and "sirf Raju aur Suresh aaye" fill the rest of the crew only with a verb or status after them; "baaki nahi" alone and');
  md.push('  a list with an unrecognised name ("sirf Gulab aur Raju aaye") mark nobody absent, on purpose.');
  md.push('- An amount needs a word that says what it is (advance, udhaar, kharchi, payment, bhugtan, diye); a bare "Sunita ko 350" is dropped.');
  md.push('- Names that are not on the roster and are spelled very differently from it are reported as unknown or missed.');
  md.push('- Hard cases the corpus does not cover: a name followed by a noun the parser knows ("Raju ka kaam aaya").');
  md.push('- Numbers above lakh and mixed "sau"/"hazaar" orders ("do sau ek hazaar") are not parsed.');
  md.push('');
  mkdirSync(new URL('../docs/', import.meta.url), { recursive: true });
  writeFileSync(new URL('../docs/ACCURACY.md', import.meta.url), md.join('\n'));

  const pad = (s: string, n: number) => s.padEnd(n);
  const print = (title: string, groups: Map<string, ItemResult[]>) => {
    console.log(`\n${pad(title, 14)} ${pad('n', 5)} ${pad('ok', 5)} accuracy`);
    for (const [name, rs] of [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
      const k = rs.filter((r) => r.ok).length;
      console.log(`${pad(name, 14)} ${pad(String(rs.length), 5)} ${pad(String(k), 5)} ${((100 * k) / rs.length).toFixed(1)}%`);
    }
  };
  print('category', byCat);
  print('script', byScript);
  print('batch', byBatch);
  console.log(`\nOverall: ${ok}/${total} = ${(accuracy * 100).toFixed(1)}%`);
  for (const f of failures) console.log(`FAIL ${f.item.id} ${JSON.stringify(f.item.text)}: ${describe(f)}`);
  console.log('Wrote docs/ACCURACY.md');
}

if (import.meta.main) main();
