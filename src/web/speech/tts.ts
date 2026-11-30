// Text to speech: Sarvam audio from /api/tts when available, otherwise speechSynthesis (hi-IN).
// speak() resolves when the speech ends, is cancelled, or fails, so callers can always await it.
import { API_BASE } from '../store/apiStore.ts';
import { conversational, hindiVoices, isNeural, spokenParts, vary, type SpokenPart } from './natural.ts';

let useSarvam = false;
let cancelCurrent: (() => void) | null = null;
let voiceCache: SpeechSynthesisVoice | null | undefined;
// Chrome can garbage collect an utterance that is still speaking and then never fire onend, so the
// live utterance is held at module level until it finishes.
let liveUtterance: SpeechSynthesisUtterance | null = null;
let polling: ReturnType<typeof setInterval> | undefined;
let speakingSarvam = false;
/** The browser speech in progress. It covers the short pauses between sentences too. */
let run: { stopped: boolean } | null = null;
/** Who started the speech that is playing now (see cancelSpeech). */
let currentOwner: object | null = null;

let lastText = '';
/** The last line the app spoke, as it was spoken (so the mic can tell its own echo from the person). */
export function lastSpoken(): string {
  return lastText;
}

/** True while a browser or Sarvam voice is speaking (or queued to speak). */
export function isSpeaking(): boolean {
  if (speakingSarvam || liveUtterance || run) return true;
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

const VOICE_KEY = 'munshi-voice';
function savedVoice(): string | null {
  try {
    return localStorage.getItem(VOICE_KEY);
  } catch {
    return null;
  }
}

/** How many Hindi voices this browser offers (0 or 1 means there is nothing to choose). */
export function voiceCount(): number {
  return isTtsSupported() ? hindiVoices(window.speechSynthesis.getVoices()).length : 0;
}

/** Switches to the next Hindi voice, remembers it on this device and says hello in it. Returns its name. */
export function nextVoice(): string {
  const list = hindiVoices(window.speechSynthesis.getVoices());
  const at = list.findIndex((v) => v.name === pickVoice()?.name);
  const voice = list[(at + 1) % list.length];
  if (!voice) return '';
  try {
    localStorage.setItem(VOICE_KEY, voice.name);
  } catch {
    // storage blocked: the choice lasts until the page closes
  }
  voiceCache = voice;
  void speak('नमस्ते, मैं मुंशी हूँ। आज की हाज़िरी बोलिए।');
  return voice.name;
}

function pickVoice(): SpeechSynthesisVoice | null {
  if (voiceCache) return voiceCache;
  if (!isTtsSupported()) return null;
  const voices = window.speechSynthesis.getVoices();
  if (voices.length === 0) return null;
  const list = hindiVoices(voices);
  voiceCache = list.find((v) => v.name === savedVoice()) ?? list[0] ?? null;
  return voiceCache;
}

if (isTtsSupported()) {
  // Voices load asynchronously in Chrome.
  window.speechSynthesis.addEventListener?.('voiceschanged', () => {
    voiceCache = undefined;
    pickVoice();
  });
}

function speakPart({ text, rate, pitch }: SpokenPart): Promise<void> {
  return new Promise((resolve) => {
    if (!isTtsSupported()) {
      resolve();
      return;
    }
    const synth = window.speechSynthesis;
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'hi-IN';
    const voice = pickVoice();
    u.rate = rate;
    u.pitch = isNeural(voice) ? 1 : pitch;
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

async function speakBrowser(text: string): Promise<void> {
  const mine = { stopped: false };
  run = mine;
  try {
    const parts = spokenParts(text);
    for (const part of parts) {
      if (mine.stopped) return;
      await speakPart(part);
      if (part !== parts[parts.length - 1] && !mine.stopped && isTtsSupported()) {
        // An online voice already needs about half a second to start the next sentence.
        const online = pickVoice()?.localService === false;
        await new Promise((r) => setTimeout(r, online ? 0 : part.pause));
      }
    }
  } finally {
    if (run === mine) run = null;
  }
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
      body: JSON.stringify({ text: conversational(text), lang: 'hi-IN' }),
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
  if (run) run.stopped = true;
  run = null;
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
export async function speak(line: string, owner?: object): Promise<void> {
  if (!line.trim()) return;
  const text = vary(line);
  cancelSpeech();
  currentOwner = owner ?? null;
  lastText = conversational(text);
  if (useSarvam && (await speakSarvam(text))) return;
  await speakBrowser(text);
}
