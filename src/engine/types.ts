// Munshi engine contract. Pure TypeScript, no dependencies, no DOM, no Node APIs.
// Runs unchanged in the browser (Vite), in Node 22.18+/24 (type stripping) and in Vitest.
// Rule: erasable syntax only (no enums, no namespaces, no parameter properties); import with .ts extensions.

/** A worker on the contractor's roster. */
export interface Worker {
  id: string;
  /** Display name in Latin script, e.g. "Ramesh Kumar". */
  name: string;
  /** Optional Devanagari name, e.g. "रमेश कुमार". Used for read-back and matching. */
  nameHi?: string;
  /** Extra spoken forms, e.g. ["Kumar wala", "Ramu"]. */
  aliases?: string[];
  /** Daily wage in rupees for one full day (1 hazri). */
  dailyRate: number;
  /** e.g. "mistri", "beldar". */
  role?: string;
  /** E.164 without +, e.g. "919812345678". Used for wa.me payslips. */
  phone?: string;
}

/** Days credited for one attendance mark: 0 absent, 0.5 half, 1 full, 1.5 dedh hazri, 2 double. */
export type Days = 0 | 0.5 | 1 | 1.5 | 2;

/** A value the user replaced mid-sentence ("aadha din... nahi nahi, poora din"). Drives the strike-through UI. */
export interface Correction<T> {
  from: T;
  to: T;
  /** The cue that triggered it, e.g. "nahi nahi", "matlab", "I mean". */
  cue: string;
}

export type Action =
  | {
      kind: 'attendance';
      workerId: string;
      days: Days;
      /** True when set by "sab aaye" / "everyone came" rather than said by name. */
      implicit?: boolean;
      correction?: Correction<Days>;
    }
  | { kind: 'advance'; workerId: string; amount: number; correction?: Correction<number> }
  | { kind: 'payment'; workerId: string; amount: number; correction?: Correction<number> };

/** A spoken name that matches more than one roster worker ("Ramesh" -> Ramesh Yadav / Ramesh Kumar). */
export interface Ambiguity {
  /** The name as heard, normalised to Latin. */
  heard: string;
  /** Candidate worker ids, best first. */
  candidateIds: string[];
  /** The action waiting for the answer, with workerId left empty (""). */
  pending: Action;
}

export type Query =
  | { kind: 'hisaab'; workerId: string; period: 'week' | 'today' | 'all' }
  | { kind: 'hisaab-ambiguous'; heard: string; candidateIds: string[]; period: 'week' | 'today' | 'all' }
  | { kind: 'summary-today' };

export interface ParseResult {
  /** The input after normalisation (Devanagari transliterated, lower-case, fillers removed). */
  normalized: string;
  actions: Action[];
  ambiguities: Ambiguity[];
  /** Spoken names that matched nobody on the roster. */
  unknownNames: string[];
  /** Set when the utterance is a question rather than an entry. */
  query?: Query;
  /** Which past work day the whole utterance is about: -1 "kal" (yesterday), -2 "parso". Absent means today. */
  dayOffset?: -1 | -2;
  /**
   * Set when the day cannot be trusted, so nothing may be saved and actions/ambiguities are empty.
   * 'mixed': more than one day in one utterance. 'future': about a coming day ("kal se nahi aayega").
   */
  dayIssue?: 'mixed' | 'future';
  /** 0..1, heuristic. Below 0.6 the UI asks the user to repeat. */
  confidence: number;
}

/** Result of interpreting a short reply such as "haan", "nahi", "Kumar wala". */
export type Reply = { kind: 'yes' } | { kind: 'no' } | { kind: 'choice'; workerId: string } | { kind: 'unclear' };

/** A saved ledger entry (one action plus its audit trail). */
export interface Entry {
  id: string;
  /** ISO date of the work day, YYYY-MM-DD. */
  date: string;
  action: Action;
  /** The raw utterance exactly as recognised. Quoted on the payslip. */
  transcript: string;
  /** Where the text came from. */
  source: 'web-speech' | 'sarvam' | 'typed' | 'wispr-flow';
  createdAt: string;
}

export interface Hisaab {
  workerId: string;
  from: string;
  to: string;
  days: number;
  dailyRate: number;
  gross: number;
  advances: number;
  payments: number;
  /** gross - advances - payments. */
  net: number;
  /** One line per day for the payslip, oldest first. */
  lines: { date: string; days: number; transcript: string }[];
  /** Every advance and payment in the period, oldest first, so the worker can check each one. */
  money?: { date: string; kind: 'advance' | 'payment'; amount: number; transcript: string }[];
}

/** Public API implemented in src/engine/index.ts. */
export interface Engine {
  parse(utterance: string, roster: Worker[]): ParseResult;
  parseReply(text: string, candidates: Worker[]): Reply;
  computeHisaab(worker: Worker, entries: Entry[], from: string, to: string): Hisaab;
  /** Hindi (Devanagari) sentence for speechSynthesis hi-IN, ending in "सही है?". */
  readBack(result: ParseResult, roster: Worker[]): string;
  /** Hindi question for an ambiguity, e.g. "दो रमेश हैं। रमेश यादव या रमेश कुमार?" */
  askWhich(amb: Ambiguity, roster: Worker[]): string;
  /** Hindi spoken summary of a Hisaab. */
  speakHisaab(h: Hisaab, worker: Worker): string;
  /** Plain-text WhatsApp payslip (Hinglish, Latin script) quoting each day's spoken line. */
  payslipText(h: Hisaab, worker: Worker, contractorName: string): string;
}
