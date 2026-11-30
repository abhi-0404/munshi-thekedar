// HTTP routes for /api. The contract is docs/API.md.
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Store } from './db.ts';
import { UpstreamError, TTS_MAX_CHARS, audioKind } from './sarvam.ts';
import type { Sarvam } from './sarvam.ts';
import { isIsoDate, isSaveId, validateEntriesBody, validateSettings, validateWorkerInput } from './validate.ts';

export const JSON_LIMIT = 100 * 1024;
/** "Sab aaye" on a big crew is one entry per worker. */
export const ENTRIES_LIMIT = 1024 * 1024;
export const AUDIO_LIMIT = 5 * 1024 * 1024;

export interface RouteContext {
  store: Store;
  sarvam: Sarvam;
  version: string;
  /** Today's date as YYYY-MM-DD in local time. Injectable for tests. */
  today: () => string;
}

class HttpError extends Error {
  status: number;
  details: string[] | undefined;
  constructor(status: number, message: string, details?: string[]) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const text = JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(text),
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  });
  res.end(text);
}

function sendEmpty(res: ServerResponse, status: number): void {
  res.writeHead(status, { 'cache-control': 'no-store' });
  res.end();
}

async function readBody(req: IncomingMessage, limit: number): Promise<Buffer> {
  const declared = Number(req.headers['content-length']);
  if (Number.isFinite(declared) && declared > limit) throw new HttpError(413, 'payload too large');
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > limit) throw new HttpError(413, 'payload too large');
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks);
}

async function readJson(req: IncomingMessage, limit = JSON_LIMIT): Promise<unknown> {
  const raw = await readBody(req, limit);
  try {
    return JSON.parse(raw.toString('utf8'));
  } catch {
    throw new HttpError(400, 'invalid JSON', ['body is not valid JSON']);
  }
}

function methodNotAllowed(res: ServerResponse, allow: string): void {
  res.setHeader('allow', allow);
  sendJson(res, 405, { error: 'method not allowed' });
}

/** Handles one /api request. Never throws: every failure becomes a JSON error response. */
export async function handleApi(ctx: RouteContext, req: IncomingMessage, res: ServerResponse, pathname: string, query: URLSearchParams): Promise<void> {
  try {
    await route(ctx, req, res, pathname, query);
  } catch (err) {
    if (res.headersSent) return void res.destroy();
    if (err instanceof HttpError) return sendJson(res, err.status, err.details ? { error: err.message, details: err.details } : { error: err.message });
    if (err instanceof UpstreamError) {
      console.error('upstream error:', err.message);
      return sendJson(res, 502, { error: 'upstream error' });
    }
    // Never leak internals: log the message server-side only.
    console.error('internal error:', err instanceof Error ? err.message : 'unknown');
    sendJson(res, 500, { error: 'internal error' });
  }
}

async function route(ctx: RouteContext, req: IncomingMessage, res: ServerResponse, pathname: string, query: URLSearchParams): Promise<void> {
  const { store, sarvam } = ctx;
  const method = req.method ?? 'GET';
  const parts = pathname.replace(/\/+$/, '').split('/').slice(2).map((p) => {
    try {
      return decodeURIComponent(p);
    } catch {
      throw new HttpError(400, 'bad request');
    }
  });
  const [head, id] = parts;

  if (parts.length === 1 && head === 'health') {
    if (method !== 'GET') return methodNotAllowed(res, 'GET');
    return sendJson(res, 200, { ok: true, sarvam: sarvam.enabled, version: ctx.version });
  }

  if (parts.length === 1 && head === 'settings') {
    if (method === 'GET') return sendJson(res, 200, { contractorName: store.getContractorName() });
    if (method === 'PUT') {
      const v = validateSettings(await readJson(req));
      if (!v.ok) throw new HttpError(400, 'validation failed', v.errors);
      return sendJson(res, 200, { contractorName: store.setContractorName(v.value.contractorName) });
    }
    return methodNotAllowed(res, 'GET, PUT');
  }

  if (head === 'workers' && parts.length === 1) {
    if (method === 'GET') return sendJson(res, 200, store.listWorkers());
    if (method === 'POST') {
      const v = validateWorkerInput(await readJson(req));
      if (!v.ok) throw new HttpError(400, 'validation failed', v.errors);
      return sendJson(res, 201, store.createWorker(v.value));
    }
    return methodNotAllowed(res, 'GET, POST');
  }

  if (head === 'workers' && parts.length === 2 && id) {
    if (method === 'PUT') {
      const v = validateWorkerInput(await readJson(req));
      if (!v.ok) throw new HttpError(400, 'validation failed', v.errors);
      const w = store.updateWorker(id, v.value);
      return w ? sendJson(res, 200, w) : sendJson(res, 404, { error: 'not found' });
    }
    if (method === 'DELETE') return store.deleteWorker(id) ? sendEmpty(res, 204) : sendJson(res, 404, { error: 'not found' });
    return methodNotAllowed(res, 'PUT, DELETE');
  }

  if (head === 'entries' && parts.length === 1) {
    if (method === 'GET') {
      const from = query.get('from') ?? undefined;
      const to = query.get('to') ?? undefined;
      const errors: string[] = [];
      if (from !== undefined && !isIsoDate(from)) errors.push('from must be YYYY-MM-DD');
      if (to !== undefined && !isIsoDate(to)) errors.push('to must be YYYY-MM-DD');
      if (errors.length) throw new HttpError(400, 'validation failed', errors);
      return sendJson(res, 200, store.listEntries(from, to));
    }
    if (method === 'POST') {
      const body = await readJson(req, ENTRIES_LIMIT);
      const v = validateEntriesBody(body, (wid) => store.workerExists(wid), ctx.today());
      if (!v.ok) throw new HttpError(400, 'validation failed', v.errors);
      const saveId = (body as { saveId?: unknown }).saveId;
      if (saveId !== undefined && !isSaveId(saveId)) throw new HttpError(400, 'validation failed', ['saveId must be 8 to 64 letters, digits or hyphens']);
      return sendJson(res, 201, store.createEntries(v.value, saveId));
    }
    return methodNotAllowed(res, 'GET, POST');
  }

  if (head === 'entries' && parts.length === 2 && id) {
    if (method !== 'DELETE') return methodNotAllowed(res, 'DELETE');
    return store.deleteEntry(id) ? sendEmpty(res, 204) : sendJson(res, 404, { error: 'not found' });
  }

  if (head === 'demo' && parts[1] === 'reset' && parts.length === 2) {
    if (method !== 'POST') return methodNotAllowed(res, 'POST');
    return sendJson(res, 200, store.resetDemo(ctx.today()));
  }

  if (parts.length === 1 && head === 'stt') {
    if (method !== 'POST') return methodNotAllowed(res, 'POST');
    if (!sarvam.enabled) {
      req.resume();
      return sendJson(res, 501, { error: 'key not set' });
    }
    const lang = query.get('lang') ?? 'hi-IN';
    if (!/^(unknown|[a-z]{2,3}-[A-Z]{2})$/.test(lang)) throw new HttpError(400, 'validation failed', ['lang must be a BCP-47 code such as hi-IN']);
    const contentType = String(req.headers['content-type'] ?? '');
    if (!audioKind(contentType)) throw new HttpError(400, 'validation failed', ['content-type must be audio/webm or audio/wav']);
    const audio = await readBody(req, AUDIO_LIMIT);
    if (audio.length === 0) throw new HttpError(400, 'validation failed', ['audio body is empty']);
    return sendJson(res, 200, { transcript: await sarvam.stt(audio, contentType, lang) });
  }

  if (parts.length === 1 && head === 'tts') {
    if (method !== 'POST') return methodNotAllowed(res, 'POST');
    if (!sarvam.enabled) {
      req.resume();
      return sendJson(res, 501, { error: 'key not set' });
    }
    const body = await readJson(req);
    const b = (typeof body === 'object' && body !== null ? body : {}) as Record<string, unknown>;
    const errors: string[] = [];
    if (typeof b.text !== 'string' || b.text.trim() === '') errors.push('text is required and must be a non-empty string');
    else if (b.text.length > TTS_MAX_CHARS) errors.push(`text must be at most ${TTS_MAX_CHARS} characters`);
    if (b.lang !== undefined && b.lang !== 'hi-IN') errors.push('lang must be hi-IN');
    if (errors.length) throw new HttpError(400, 'validation failed', errors);
    const wav = await sarvam.tts(b.text as string, 'hi-IN');
    res.writeHead(200, { 'content-type': 'audio/wav', 'content-length': wav.length, 'cache-control': 'no-store' });
    return void res.end(wav);
  }

  sendJson(res, 404, { error: 'not found' });
}
