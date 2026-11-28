import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEMO_ROSTER } from '../../src/shared/demo.ts';
import { makeSeed } from '../../src/shared/seed.ts';
import { normalizePhone } from '../../src/web/format.ts';
import { ApiStore, NO_RESPONSE_MESSAGE } from '../../src/web/store/apiStore.ts';

describe('normalizePhone', () => {
  it('prefixes 91 to a plain 10 digit number', () => {
    expect(normalizePhone('98123 45678')).toBe('919812345678');
    expect(normalizePhone('+91 98123-45678')).toBe('919812345678');
  });
  it('strips leading zeros (trunk prefix) before deciding', () => {
    expect(normalizePhone('09812345678')).toBe('919812345678');
    expect(normalizePhone('0091 9812345678')).toBe('919812345678');
  });
  it('keeps a number that already has a country code', () => {
    expect(normalizePhone('919812345678')).toBe('919812345678');
  });
  it('empty is fine, junk is rejected', () => {
    expect(normalizePhone('')).toBe('');
    expect(normalizePhone('  - ')).toBe('');
    expect(normalizePhone('12345')).toBeNull();
    expect(normalizePhone('1'.repeat(16))).toBeNull();
  });
});

describe('demo roster', () => {
  it('has no phone numbers (made-up numbers could belong to real people)', () => {
    expect(DEMO_ROSTER.every((w) => w.phone === undefined)).toBe(true);
    expect(makeSeed('2026-11-28').workers.every((w) => w.phone === undefined)).toBe(true);
  });
});

describe('ApiStore network failures', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('turns a network or timeout error into the Hinglish message', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new DOMException('timed out', 'TimeoutError')));
    await expect(new ApiStore().addEntries([])).rejects.toThrow(NO_RESPONSE_MESSAGE);
    expect(NO_RESPONSE_MESSAGE).toBe('Server se jawab nahi aaya. Dobara try kijiye.');
  });

  it('passes an abort signal to fetch so a hung server is cut off', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('[]', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    await new ApiStore().workers();
    const init = fetchMock.mock.calls[0][1] as RequestInit;
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it('still reports server errors with their own message', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: 'bad entry' }), { status: 400 })));
    await expect(new ApiStore().addEntries([])).rejects.toThrow('bad entry');
  });
});
