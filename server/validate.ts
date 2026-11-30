// Hand-written request validation. Every function returns a clean copy (unknown fields are dropped)
// or a list of human-readable errors that the API sends back as `details`.
import type { Action, Correction, Days, Entry, Worker } from '../src/engine/types.ts';
import { addDays } from '../src/shared/seed.ts';

export type Result<T> = { ok: true; value: T } | { ok: false; errors: string[] };

export type NewWorker = Omit<Worker, 'id'>;
export type NewEntry = Omit<Entry, 'id' | 'createdAt'>;

export const ENTRY_SOURCES = ['web-speech', 'sarvam', 'typed', 'wispr-flow'] as const;
export const ALLOWED_DAYS: readonly number[] = [0, 0.5, 1, 1.5, 2];
export const MAX_NAME = 60;
export const MAX_RATE = 100000;
export const MAX_AMOUNT = 1000000;
export const MAX_TRANSCRIPT = 2000;
export const MAX_ENTRIES_PER_POST = 1000;
/** Oldest work day accepted (the app's "all time" range starts here). */
export const MIN_ENTRY_DATE = '2000-01-01';
/** A device in a time zone ahead of the server may already be on tomorrow's date: one day ahead is the limit. */
export const MAX_DAYS_AHEAD = 1;

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** A client-made id for one save, so a retry can be recognised. No underscore: it separates the row number. */
export function isSaveId(v: unknown): v is string {
  return typeof v === 'string' && /^[A-Za-z0-9-]{8,64}$/.test(v);
}

/** True for a real calendar date written YYYY-MM-DD. */
export function isIsoDate(s: unknown): s is string {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

function finish<T>(errors: string[], value: T): Result<T> {
  return errors.length ? { ok: false, errors } : { ok: true, value };
}

function optionalString(o: Record<string, unknown>, key: string, max: number, errors: string[]): string | undefined {
  const v = o[key];
  if (v === undefined || v === null || v === '') return undefined;
  if (typeof v !== 'string') {
    errors.push(`${key} must be a string`);
    return undefined;
  }
  if (v.length > max) errors.push(`${key} must be at most ${max} characters`);
  return v;
}

export function validateWorkerInput(body: unknown): Result<NewWorker> {
  if (!isObject(body)) return { ok: false, errors: ['body must be a JSON object'] };
  const errors: string[] = [];

  let name = '';
  if (typeof body.name !== 'string' || body.name.trim() === '') errors.push('name is required and must be a non-empty string');
  else {
    name = body.name.trim();
    if (name.length > MAX_NAME) errors.push(`name must be at most ${MAX_NAME} characters`);
  }

  const rate = body.dailyRate;
  if (typeof rate !== 'number' || !Number.isInteger(rate) || rate < 1 || rate > MAX_RATE) {
    errors.push(`dailyRate must be an integer from 1 to ${MAX_RATE}`);
  }

  const value: NewWorker = { name, dailyRate: typeof rate === 'number' ? rate : 0 };

  const nameHi = optionalString(body, 'nameHi', MAX_NAME, errors);
  if (nameHi !== undefined) value.nameHi = nameHi.trim();
  const role = optionalString(body, 'role', 40, errors);
  if (role !== undefined) value.role = role.trim();

  const phone = optionalString(body, 'phone', 15, errors);
  if (phone !== undefined) {
    if (!/^\d{8,15}$/.test(phone)) errors.push('phone must be 8 to 15 digits, E.164 without +');
    else value.phone = phone;
  }

  if (body.aliases !== undefined && body.aliases !== null) {
    if (!Array.isArray(body.aliases) || body.aliases.length > 20) errors.push('aliases must be an array of at most 20 strings');
    else if (!body.aliases.every((a) => typeof a === 'string' && a.trim() !== '' && a.length <= MAX_NAME)) {
      errors.push(`each alias must be a non-empty string of at most ${MAX_NAME} characters`);
    } else if (body.aliases.length) value.aliases = body.aliases.map((a: string) => a.trim());
  }

  return finish(errors, value);
}

export function validateSettings(body: unknown): Result<{ contractorName: string }> {
  if (!isObject(body)) return { ok: false, errors: ['body must be a JSON object'] };
  const n = body.contractorName;
  if (typeof n !== 'string' || n.trim() === '') return { ok: false, errors: ['contractorName is required and must be a non-empty string'] };
  if (n.trim().length > MAX_NAME) return { ok: false, errors: [`contractorName must be at most ${MAX_NAME} characters`] };
  return { ok: true, value: { contractorName: n.trim() } };
}

function checkAmount(v: unknown, label: string, errors: string[]): number {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 1 || v > MAX_AMOUNT) {
    errors.push(`${label} must be an integer from 1 to ${MAX_AMOUNT}`);
    return 0;
  }
  return v;
}

function checkDays(v: unknown, label: string, errors: string[]): Days {
  if (typeof v !== 'number' || !ALLOWED_DAYS.includes(v)) {
    errors.push(`${label} must be one of ${ALLOWED_DAYS.join(', ')}`);
    return 0;
  }
  return v as Days;
}

function checkCorrection(raw: unknown, kind: 'days' | 'amount', p: string, errors: string[]): Correction<number> | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (!isObject(raw)) {
    errors.push(`${p}.correction must be an object`);
    return undefined;
  }
  const check = kind === 'days' ? checkDays : checkAmount;
  const from = check(raw.from, `${p}.correction.from`, errors);
  const to = check(raw.to, `${p}.correction.to`, errors);
  const cue = typeof raw.cue === 'string' && raw.cue.length <= 60 ? raw.cue : (errors.push(`${p}.correction.cue must be a string of at most 60 characters`), '');
  return { from, to, cue };
}

function validateAction(raw: unknown, workerExists: (id: string) => boolean, p: string, errors: string[]): Action | undefined {
  if (!isObject(raw)) {
    errors.push(`${p} must be an object`);
    return undefined;
  }
  const kind = raw.kind;
  if (kind !== 'attendance' && kind !== 'advance' && kind !== 'payment') {
    errors.push(`${p}.kind must be attendance, advance or payment`);
    return undefined;
  }
  const workerId = raw.workerId;
  if (typeof workerId !== 'string' || workerId === '') errors.push(`${p}.workerId is required`);
  else if (!workerExists(workerId)) errors.push(`${p}.workerId "${workerId.slice(0, 40)}" does not exist`);
  const id = typeof workerId === 'string' ? workerId : '';

  if (kind === 'attendance') {
    const days = checkDays(raw.days, `${p}.days`, errors);
    const action: Action = { kind, workerId: id, days };
    if (raw.implicit !== undefined) {
      if (typeof raw.implicit !== 'boolean') errors.push(`${p}.implicit must be a boolean`);
      else if (raw.implicit) action.implicit = true;
    }
    const c = checkCorrection(raw.correction, 'days', p, errors);
    if (c) action.correction = c as Correction<Days>;
    return action;
  }
  const amount = checkAmount(raw.amount, `${p}.amount`, errors);
  const action: Action = { kind, workerId: id, amount };
  const c = checkCorrection(raw.correction, 'amount', p, errors);
  if (c) action.correction = c;
  return action;
}

/**
 * A work day: a real YYYY-MM-DD date, any past day back to MIN_ENTRY_DATE (a contractor may mark "kal" or "parso"),
 * and at most MAX_DAYS_AHEAD after `today` (the server's local date) when `today` is given.
 */
function checkEntryDate(v: unknown, p: string, today: string | undefined, errors: string[]): string {
  if (!isIsoDate(v)) return (errors.push(`${p}.date must be a real date as YYYY-MM-DD`), '');
  if (v < MIN_ENTRY_DATE) errors.push(`${p}.date must not be before ${MIN_ENTRY_DATE}`);
  else if (today && v > addDays(today, MAX_DAYS_AHEAD)) errors.push(`${p}.date must not be more than ${MAX_DAYS_AHEAD} day after today (${today})`);
  return v;
}

function validateOneEntry(raw: unknown, workerExists: (id: string) => boolean, p: string, errors: string[], today?: string): NewEntry | undefined {
  if (!isObject(raw)) {
    errors.push(`${p} must be an object`);
    return undefined;
  }
  const date = checkEntryDate(raw.date, p, today, errors);
  const action = validateAction(raw.action, workerExists, `${p}.action`, errors);
  let transcript = '';
  if (typeof raw.transcript !== 'string') errors.push(`${p}.transcript must be a string`);
  else if (raw.transcript.length > MAX_TRANSCRIPT) errors.push(`${p}.transcript must be at most ${MAX_TRANSCRIPT} characters`);
  else transcript = raw.transcript;
  const source = ENTRY_SOURCES.find((s) => s === raw.source);
  if (!source) errors.push(`${p}.source must be one of ${ENTRY_SOURCES.join(', ')}`);
  if (!action || !source) return undefined;
  return { date, action, transcript, source };
}

export function validateEntryInput(raw: unknown, workerExists: (id: string) => boolean, today?: string): Result<NewEntry> {
  const errors: string[] = [];
  const value = validateOneEntry(raw, workerExists, 'entry', errors, today);
  return errors.length || !value ? { ok: false, errors: errors.length ? errors : ['invalid entry'] } : { ok: true, value };
}

/** Validates `{ entries: [...] }`. One bad entry fails the whole batch, with every problem listed. */
export function validateEntriesBody(body: unknown, workerExists: (id: string) => boolean, today?: string): Result<NewEntry[]> {
  if (!isObject(body) || !Array.isArray(body.entries)) return { ok: false, errors: ['body must be { entries: [...] }'] };
  if (body.entries.length === 0) return { ok: false, errors: ['entries must not be empty'] };
  if (body.entries.length > MAX_ENTRIES_PER_POST) return { ok: false, errors: [`at most ${MAX_ENTRIES_PER_POST} entries per request`] };
  const errors: string[] = [];
  const out: NewEntry[] = [];
  body.entries.forEach((raw: unknown, i: number) => {
    const e = validateOneEntry(raw, workerExists, `entries[${i}]`, errors, today);
    if (e) out.push(e);
  });
  return finish(errors, out);
}
