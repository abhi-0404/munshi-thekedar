// Sarvam AI client: speech-to-text (Saaras) and text-to-speech (Bulbul). Optional, key from SARVAM_API_KEY.
// Docs: https://docs.sarvam.ai/api-reference-docs/speech-to-text/transcribe
//       https://docs.sarvam.ai/api-reference-docs/text-to-speech/convert
// The key is only ever sent in the api-subscription-key header and is never logged.

export const SARVAM_STT_URL = 'https://api.sarvam.ai/speech-to-text';
export const SARVAM_TTS_URL = 'https://api.sarvam.ai/text-to-speech';
export const SARVAM_KEY_HEADER = 'api-subscription-key';
/** Saaras v3 with mode "codemix": English words in Latin script, Hindi in Devanagari. Docs list v4 as the newer default. */
export const STT_MODEL = 'saaras:v4';
export const STT_MODE = 'codemix';
export const TTS_MODEL = 'bulbul:v3';
export const TTS_SPEAKER = 'shubh';
export const TTS_SAMPLE_RATE = 22050;
export const TTS_MAX_CHARS = 2500;
export const TIMEOUT_MS = 10_000;

/** Raised when Sarvam fails, times out or answers with something unusable. The route turns it into 502. */
export class UpstreamError extends Error {
  status: number | undefined;
  constructor(message: string, status?: number) {
    super(message);
    this.name = 'UpstreamError';
    this.status = status;
  }
}

export interface Sarvam {
  enabled: boolean;
  /** Returns the transcript for one recording. */
  stt(audio: Uint8Array, contentType: string, lang: string): Promise<string>;
  /** Returns WAV bytes. */
  tts(text: string, lang: string): Promise<Uint8Array>;
}

/** audio/webm;codecs=opus -> { type: "audio/webm", ext: "webm" } */
export function audioKind(contentType: string): { type: string; ext: string } | undefined {
  const type = contentType.split(';')[0].trim().toLowerCase();
  const map: Record<string, string> = {
    'audio/webm': 'webm',
    'audio/wav': 'wav',
    'audio/x-wav': 'wav',
    'audio/wave': 'wav',
    'audio/ogg': 'ogg',
    'audio/mpeg': 'mp3',
    'audio/mp4': 'm4a',
    'audio/aac': 'aac',
    'audio/flac': 'flac',
  };
  return map[type] ? { type: type === 'audio/x-wav' || type === 'audio/wave' ? 'audio/wav' : type, ext: map[type] } : undefined;
}

export function createSarvam(key: string | undefined, fetchImpl: typeof fetch = fetch): Sarvam {
  const apiKey = key?.trim() || undefined;

  async function call(url: string, init: RequestInit): Promise<Response> {
    let res: Response;
    try {
      res = await fetchImpl(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch (err) {
      const timedOut = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
      throw new UpstreamError(timedOut ? 'sarvam request timed out' : 'sarvam request failed');
    }
    if (!res.ok) {
      await res.body?.cancel().catch(() => {});
      throw new UpstreamError(`sarvam answered ${res.status}`, res.status);
    }
    return res;
  }

  return {
    enabled: apiKey !== undefined,
    async stt(audio, contentType, lang) {
      if (!apiKey) throw new UpstreamError('key not set');
      const kind = audioKind(contentType) ?? { type: 'audio/wav', ext: 'wav' };
      const form = new FormData();
      form.append('file', new Blob([audio as BlobPart], { type: kind.type }), `audio.${kind.ext}`);
      form.append('model', STT_MODEL);
      form.append('mode', STT_MODE);
      form.append('language_code', lang);
      const res = await call(SARVAM_STT_URL, { method: 'POST', headers: { [SARVAM_KEY_HEADER]: apiKey }, body: form });
      const data = (await res.json().catch(() => null)) as { transcript?: unknown } | null;
      if (!data || typeof data.transcript !== 'string') throw new UpstreamError('sarvam returned no transcript');
      return data.transcript.trim();
    },
    async tts(text, lang) {
      if (!apiKey) throw new UpstreamError('key not set');
      const res = await call(SARVAM_TTS_URL, {
        method: 'POST',
        headers: { [SARVAM_KEY_HEADER]: apiKey, 'content-type': 'application/json' },
        // Sarvam's field is language_code (not target_language_code). Output is WAV by default.
        body: JSON.stringify({
          text,
          language_code: lang,
          model: TTS_MODEL,
          speaker: TTS_SPEAKER,
          speech_sample_rate: TTS_SAMPLE_RATE,
          output_audio_codec: 'wav',
        }),
      });
      const data = (await res.json().catch(() => null)) as { audios?: unknown } | null;
      const first = data && Array.isArray(data.audios) ? data.audios[0] : undefined;
      if (typeof first !== 'string' || first === '') throw new UpstreamError('sarvam returned no audio');
      return Buffer.from(first, 'base64');
    },
  };
}
