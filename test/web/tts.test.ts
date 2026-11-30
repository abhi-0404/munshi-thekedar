import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

class FakeUtterance {
  onend: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onstart: (() => void) | null = null;
  text: string;
  constructor(text: string) {
    this.text = text;
  }
}

function installSynth() {
  const synth = {
    speaking: false,
    pending: false,
    cancelCalls: 0,
    spoken: [] as FakeUtterance[],
    speak(u: FakeUtterance) {
      this.spoken.push(u);
      this.speaking = true;
    },
    cancel() {
      this.cancelCalls++;
      this.speaking = false;
      this.pending = false;
    },
    getVoices: () => [],
    addEventListener: () => {},
  };
  vi.stubGlobal('window', { speechSynthesis: synth });
  vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance);
  return synth;
}

describe('tts', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.resetModules();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('resolves via the speaking poll when onend never fires', async () => {
    const synth = installSynth();
    const tts = await import('../../src/web/speech/tts.ts');
    let done = false;
    void tts.speak('namaste').then(() => (done = true));
    await vi.advanceTimersByTimeAsync(300);
    expect(tts.isSpeaking()).toBe(true);
    expect(done).toBe(false);
    synth.speaking = false; // the browser finished but never called onend
    await vi.advanceTimersByTimeAsync(300);
    expect(done).toBe(true);
    expect(tts.isSpeaking()).toBe(false);
  });

  it('only cancels the synth when it is speaking or pending', async () => {
    const synth = installSynth();
    const tts = await import('../../src/web/speech/tts.ts');
    tts.cancelSpeech();
    expect(synth.cancelCalls).toBe(0);
    void tts.speak('ek');
    expect(synth.cancelCalls).toBe(0); // idle before the first line
    await vi.advanceTimersByTimeAsync(10);
    tts.cancelSpeech();
    expect(synth.cancelCalls).toBe(1);
  });

  it('cancelSpeech(owner) leaves speech started by someone else alone', async () => {
    const synth = installSynth();
    const tts = await import('../../src/web/speech/tts.ts');
    const flow = {};
    void tts.speak('hisaab sunao'); // started by the Hisaab view, no owner
    await vi.advanceTimersByTimeAsync(10);
    tts.cancelSpeech(flow); // the voice flow cleans up
    expect(synth.cancelCalls).toBe(0);
    expect(tts.isSpeaking()).toBe(true);

    void tts.speak('readback', flow);
    await vi.advanceTimersByTimeAsync(10);
    const before = synth.cancelCalls;
    tts.cancelSpeech(flow);
    expect(synth.cancelCalls).toBe(before + 1);
  });

  it('isSpeaking is false when speech synthesis does not exist', async () => {
    vi.stubGlobal('window', {});
    const tts = await import('../../src/web/speech/tts.ts');
    expect(tts.isSpeaking()).toBe(false);
    await expect(tts.speak('x')).resolves.toBeUndefined();
  });

  it('speaks sentence by sentence and stays "speaking" in the pause between them', async () => {
    const synth = installSynth();
    const tts = await import('../../src/web/speech/tts.ts');
    let done = false;
    void tts.speak('आज सत्रह लोग पूरा दिन, राजू छुट्टी। सही है?').then(() => (done = true));
    await vi.advanceTimersByTimeAsync(10);
    expect(synth.spoken.map((u) => u.text)).toEqual(['आज सत्रह लोग पूरा दिन, राजू छुट्टी पर।']);
    synth.speaking = false;
    synth.spoken[0]!.onend?.();
    await vi.advanceTimersByTimeAsync(50);
    expect(tts.isSpeaking()).toBe(true);
    await vi.advanceTimersByTimeAsync(300);
    expect(synth.spoken[1]!.text).toBe('सही है?');
    synth.speaking = false;
    synth.spoken[1]!.onend?.();
    await vi.advanceTimersByTimeAsync(50);
    expect(done).toBe(true);
    expect(tts.isSpeaking()).toBe(false);
  });

  it('cancelling in the pause stops the remaining sentences', async () => {
    const synth = installSynth();
    const tts = await import('../../src/web/speech/tts.ts');
    void tts.speak('एक। दो।');
    await vi.advanceTimersByTimeAsync(10);
    synth.speaking = false;
    synth.spoken[0]!.onend?.();
    await vi.advanceTimersByTimeAsync(20);
    tts.cancelSpeech();
    await vi.advanceTimersByTimeAsync(2000);
    expect(synth.spoken).toHaveLength(1);
    expect(tts.isSpeaking()).toBe(false);
  });
});
