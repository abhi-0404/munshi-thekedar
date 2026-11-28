// Sarvam speech to text through the server: MediaRecorder -> POST /api/stt -> transcript.
// Same contract as recognition.ts (one onFinal or one onError per recording, nothing after abort).
import { API_BASE } from '../store/apiStore.ts';
import type { RecognitionHandlers, RecognitionOptions, RecognitionSession } from './recognition.ts';
import { DEFAULT_SILENCE_MS, describeError } from './recognition.ts';

export function isSarvamRecordingSupported(): boolean {
  return typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined';
}

const SPEECH_LEVEL = 0.02;
const NO_SPEECH_MS = 8000;

function pickMime(): string | undefined {
  for (const m of ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4']) {
    if (MediaRecorder.isTypeSupported(m)) return m;
  }
  return undefined;
}

export function startSarvamRecording(opts: RecognitionOptions, h: RecognitionHandlers): RecognitionSession {
  const silenceMs = opts.silenceMs ?? DEFAULT_SILENCE_MS;
  let recorder: MediaRecorder | null = null;
  let stream: MediaStream | null = null;
  let ctx: AudioContext | null = null;
  let poll: ReturnType<typeof setInterval> | undefined;
  let maxTimer: ReturnType<typeof setTimeout> | undefined;
  let aborted = false;
  let finished = false;
  const chunks: Blob[] = [];

  function cleanup(): void {
    clearInterval(poll);
    clearTimeout(maxTimer);
    stream?.getTracks().forEach((t) => t.stop());
    void ctx?.close().catch(() => {});
    stream = null;
    ctx = null;
  }
  function fail(message: string): void {
    if (finished || aborted) return;
    finished = true;
    cleanup();
    h.onError('sarvam-failed', message);
  }
  function stopRecorder(): void {
    if (recorder && recorder.state !== 'inactive') recorder.stop();
  }

  async function begin(): Promise<void> {
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch (e) {
      const name = (e as { name?: string }).name;
      if (finished || aborted) return;
      finished = true;
      cleanup();
      // On an insecure origin getUserMedia is missing or refused: say so, instead of "no mic".
      const insecure = typeof window !== 'undefined' && window.isSecureContext === false;
      if (name === 'NotAllowedError' || insecure) {
        const d = describeError('not-allowed');
        h.onError(d.code, d.message);
      } else h.onError('no-mic', 'Mic nahi mila. Mic jodiye ya neeche likhiye.');
      return;
    }
    if (aborted) {
      cleanup();
      return;
    }
    const mime = pickMime();
    recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    recorder.ondataavailable = (ev) => {
      if (ev.data.size > 0) chunks.push(ev.data);
    };
    recorder.onstop = () => {
      void upload(recorder?.mimeType || mime || 'audio/webm');
    };
    recorder.start();
    maxTimer = setTimeout(stopRecorder, opts.maxMs ?? 25000);

    // Stop by itself after a pause: watch the microphone level.
    try {
      ctx = new AudioContext();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      ctx.createMediaStreamSource(stream).connect(analyser);
      const buf = new Uint8Array(analyser.fftSize);
      const startedAt = Date.now();
      let lastVoice = 0;
      poll = setInterval(() => {
        analyser.getByteTimeDomainData(buf);
        let sum = 0;
        for (const v of buf) sum += ((v - 128) / 128) ** 2;
        const rms = Math.sqrt(sum / buf.length);
        const now = Date.now();
        if (rms > SPEECH_LEVEL) lastVoice = now;
        if (lastVoice && now - lastVoice > silenceMs) stopRecorder();
        else if (!lastVoice && now - startedAt > NO_SPEECH_MS) stopRecorder();
      }, 100);
    } catch {
      // No AudioContext: the maximum duration (or the stop button) ends the recording.
    }
  }

  async function upload(mime: string): Promise<void> {
    cleanup();
    if (aborted || finished) return;
    const blob = new Blob(chunks, { type: mime });
    if (blob.size < 1500) {
      finished = true;
      h.onFinal('');
      return;
    }
    try {
      const res = await fetch(`${API_BASE}/stt?lang=${encodeURIComponent(opts.lang ?? 'hi-IN')}`, {
        method: 'POST',
        headers: { 'content-type': mime.split(';')[0] },
        body: blob,
      });
      if (!res.ok) throw new Error(`stt ${res.status}`);
      const body = (await res.json()) as { transcript?: string };
      if (aborted || finished) return;
      finished = true;
      h.onFinal((body.transcript ?? '').trim());
    } catch {
      fail('Sarvam se awaaz nahi pehchani.');
    }
  }

  void begin();

  return {
    stop() {
      stopRecorder();
    },
    abort() {
      aborted = true;
      finished = true;
      stopRecorder();
      cleanup();
    },
  };
}
