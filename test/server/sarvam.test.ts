import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import { createServer } from '../../server/index.ts';
import { SARVAM_KEY_HEADER, SARVAM_STT_URL, SARVAM_TTS_URL, audioKind } from '../../server/sarvam.ts';

interface Call {
  url: string;
  headers: Headers;
  body: unknown;
}

let server: Server | undefined;
afterEach(async () => {
  if (server) await new Promise<void>((r) => server!.close(() => r()));
  server = undefined;
});

async function start(fakeFetch: typeof fetch): Promise<string> {
  server = createServer({ dbPath: ':memory:', distDir: '/x', sarvamKey: 'test-key-123', fetchImpl: fakeFetch });
  await new Promise<void>((r) => server!.listen(0, '127.0.0.1', r));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

function fake(calls: Call[], respond: () => Response): typeof fetch {
  return (async (url: string, init: RequestInit) => {
    calls.push({ url, headers: new Headers(init.headers), body: init.body });
    return respond();
  }) as unknown as typeof fetch;
}

describe('sarvam with a key', () => {
  it('health reports sarvam true', async () => {
    const base = await start(fake([], () => new Response('{}')));
    expect(((await (await fetch(base + '/api/health')).json()) as { sarvam: boolean }).sarvam).toBe(true);
  });

  it('stt forwards multipart audio to Saaras with codemix mode and returns the transcript', async () => {
    const calls: Call[] = [];
    const base = await start(fake(calls, () => Response.json({ request_id: 'r1', transcript: ' Ramesh Kumar aaya ', language_code: 'hi-IN' })));
    const res = await fetch(base + '/api/stt?lang=hi-IN', { method: 'POST', headers: { 'content-type': 'audio/webm;codecs=opus' }, body: new Uint8Array([1, 2, 3, 4]) });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ transcript: 'Ramesh Kumar aaya' });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(SARVAM_STT_URL);
    expect(calls[0].headers.get(SARVAM_KEY_HEADER)).toBe('test-key-123');
    const form = calls[0].body as FormData;
    expect(form.get('model')).toBe('saaras:v4');
    expect(form.get('mode')).toBe('codemix');
    expect(form.get('language_code')).toBe('hi-IN');
    const file = form.get('file') as File;
    expect(file.size).toBe(4);
    expect(file.name).toBe('audio.webm');
  });

  it('stt rejects an unsupported content type, an empty body and a bad lang', async () => {
    const base = await start(fake([], () => Response.json({ transcript: 'x' })));
    const t = await fetch(base + '/api/stt', { method: 'POST', headers: { 'content-type': 'text/plain' }, body: 'hello' });
    expect(t.status).toBe(400);
    const e = await fetch(base + '/api/stt', { method: 'POST', headers: { 'content-type': 'audio/wav' } });
    expect(e.status).toBe(400);
    const l = await fetch(base + '/api/stt?lang=../x', { method: 'POST', headers: { 'content-type': 'audio/wav' }, body: new Uint8Array([1]) });
    expect(l.status).toBe(400);
  });

  it('stt rejects audio over 5 MB with 413', async () => {
    const base = await start(fake([], () => Response.json({ transcript: 'x' })));
    const res = await fetch(base + '/api/stt', { method: 'POST', headers: { 'content-type': 'audio/wav' }, body: new Uint8Array(5 * 1024 * 1024 + 1) });
    expect(res.status).toBe(413);
  });

  it('stt answers 502 when Sarvam fails, without leaking the key', async () => {
    const base = await start(fake([], () => new Response('boom', { status: 500 })));
    const res = await fetch(base + '/api/stt', { method: 'POST', headers: { 'content-type': 'audio/wav' }, body: new Uint8Array([1]) });
    expect(res.status).toBe(502);
    const text = await res.text();
    expect(text).toBe('{"error":"upstream error"}');
    expect(text).not.toContain('test-key-123');
  });

  it('stt answers 502 when the network call throws', async () => {
    const base = await start((async () => {
      throw new Error('ECONNRESET');
    }) as unknown as typeof fetch);
    const res = await fetch(base + '/api/stt', { method: 'POST', headers: { 'content-type': 'audio/wav' }, body: new Uint8Array([1]) });
    expect(res.status).toBe(502);
  });

  it('tts calls Bulbul v3 with hi-IN and returns the decoded wav', async () => {
    const calls: Call[] = [];
    const wav = Buffer.from('RIFF....WAVEfmt ');
    const base = await start(fake(calls, () => Response.json({ request_id: 'r2', audios: [wav.toString('base64')] })));
    const res = await fetch(base + '/api/tts', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: 'रमेश कुमार, साढ़े पाँच दिन', lang: 'hi-IN' }) });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('audio/wav');
    expect(Buffer.from(await res.arrayBuffer()).equals(wav)).toBe(true);
    expect(calls[0].url).toBe(SARVAM_TTS_URL);
    expect(calls[0].headers.get(SARVAM_KEY_HEADER)).toBe('test-key-123');
    const sent = JSON.parse(calls[0].body as string);
    expect(sent).toMatchObject({ language_code: 'hi-IN', model: 'bulbul:v3', text: 'रमेश कुमार, साढ़े पाँच दिन' });
  });

  it('tts validates the text and answers 502 when no audio comes back', async () => {
    const base = await start(fake([], () => Response.json({ audios: [] })));
    const post = (body: unknown) => fetch(base + '/api/tts', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    expect((await post({})).status).toBe(400);
    expect((await post({ text: 'a'.repeat(2501) })).status).toBe(400);
    expect((await post({ text: 'ok', lang: 'en-IN' })).status).toBe(400);
    expect((await post({ text: 'ok' })).status).toBe(502);
  });
});

describe('audioKind', () => {
  it('strips codec parameters and maps known types', () => {
    expect(audioKind('audio/webm;codecs=opus')).toEqual({ type: 'audio/webm', ext: 'webm' });
    expect(audioKind('audio/x-wav')).toEqual({ type: 'audio/wav', ext: 'wav' });
    expect(audioKind('application/json')).toBeUndefined();
  });
});
