// Text to speech: Sarvam audio from /api/tts when available, otherwise speechSynthesis (hi-IN).
// speak() resolves when the speech ends, is cancelled, or fails, so callers can always await it.
import { API_BASE } from '../store/apiStore.ts';

let useSarvam = false;
let cancelCurrent: (() => void) | null = null;
let voiceCache: SpeechSynthesisVoice | null | undefined;
// Chrome can garbage collect an utterance that is still speaking and then never fire onend, so the
// live utterance is held at module level until it finishes.
let liveUtterance: SpeechSynthesisUtterance | null = null;
let polling: ReturnType<typeof setInterval> | undefined;
let speakingSarvam = false;
/** Who started the speech that is playing now (see cancelSpeech). */
let currentOwner: object | null = null;

/** True while a browser or Sarvam voice is speaking (or queued to speak). */
export function isSpeaking(): boolean {
  if (speakingSarvam || liveUtterance) return true;
  if (!isTtsSupported()) return false;
  const synth = window.speechSynthesis;
  return synth.speaking || synth.pending;
}

export function configureTts(opts: { sarvam: boolean }): void {
  useSarvam = opts.sarvam;
}

export function isTtsSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

function pickVoice(): SpeechSynthesisVoice | null {
  if (voiceCache) return voiceCache;
  if (!isTtsSupported()) return null;
  const voices = window.speechSynthesis.getVoices();
  if (voices.length === 0) return null;
  const norm = (v: SpeechSynthesisVoice) => v.lang.replace('_', '-').toLowerCase();
  voiceCache = voices.find((v) => norm(v) === 'hi-in') ?? voices.find((v) => norm(v).startsWith('hi')) ?? null;
  return voiceCache;
}

if (isTtsSupported()) {
  // Voices load asynchronously in Chrome.
  window.speechSynthesis.addEventListener?.('voiceschanged', () => {
    voiceCache = undefined;
    pickVoice();
  });
}

function speakBrowser(text: string): Promise<void> {
  return new Promise((resolve) => {
    if (!isTtsSupported()) {
      resolve();
      return;
    }
    const synth = window.speechSynthesis;
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'hi-IN';
    u.rate = 0.95;
    const voice = pickVoice();
    if (voice) u.voice = voice;
    let done = false;
    let started = false;
    // Last resort: a generous upper bound so the flow can never stall.
    const fallback = setTimeout(() => finish(), 4000 + text.length * 130);
    function finish(): void {
      if (done) return;
      done = true;
      clearTimeout(fallback);
      clearInterval(polling);
      if (liveUtterance === u) liveUtterance = null;
      if (cancelCurrent === cancel) cancelCurrent = null;
      resolve();
    }
    function cancel(): void {
      if (synth.speaking || synth.pending) synth.cancel();
      finish();
    }
    cancelCurrent = cancel;
    liveUtterance = u;
    u.onstart = () => {
      started = true;
    };
    u.onend = finish;
    u.onerror = finish;
    // onend is unreliable in Chrome: also watch synth.speaking / pending.
    clearInterval(polling);
    polling = setInterval(() => {
      if (synth.speaking || synth.pending) started = true;
      else if (started) finish();
    }, 250);
    if (synth.speaking || synth.pending) synth.cancel();
    synth.speak(u);
  });
}

async function speakSarvam(text: string): Promise<boolean> {
  let audio: HTMLAudioElement | null = null;
  let url = '';
  let cancelled = false;
  const cancel = () => {
    cancelled = true;
    audio?.pause();
  };
  cancelCurrent = cancel;
  speakingSarvam = true;
  try {
    const res = await fetch(`${API_BASE}/tts`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text, lang: 'hi-IN' }),
    });
    if (!res.ok) return false;
    const blob = await res.blob();
    if (cancelled) return true;
    url = URL.createObjectURL(blob);
    audio = new Audio(url);
    await new Promise<void>((resolve, reject) => {
      if (!audio) return reject(new Error('no audio'));
      audio.onended = () => resolve();
      audio.onpause = () => resolve();
      audio.onerror = () => reject(new Error('audio error'));
      audio.play().catch(reject);
    });
    return true;
  } catch {
    return cancelled;
  } finally {
    if (url) URL.revokeObjectURL(url);
    if (cancelCurrent === cancel) {
      cancelCurrent = null;
      speakingSarvam = false;
    }
  }
}

/**
 * Stops speech. With an `owner`, only stops it if that owner started the speech that is playing, so a
 * component cleaning up never cuts off speech started by someone else (e.g. "Bolkar sunao").
 */
export function cancelSpeech(owner?: object): void {
  if (owner && currentOwner !== owner) return;
  currentOwner = null;
  const c = cancelCurrent;
  cancelCurrent = null;
  c?.();
  speakingSarvam = false;
  if (isTtsSupported()) {
    const synth = window.speechSynthesis;
    if (synth.speaking || synth.pending) synth.cancel();
  }
}

/** Speaks `text` and resolves when finished (or cancelled). Never rejects. */
export async function speak(text: string, owner?: object): Promise<void> {
  if (!text.trim()) return;
  cancelSpeech();
  currentOwner = owner ?? null;
  if (useSarvam && (await speakSarvam(text))) return;
  await speakBrowser(text);
}
