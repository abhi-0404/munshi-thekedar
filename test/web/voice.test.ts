import { beforeEach, describe, expect, it, vi } from 'vitest';

const web = vi.fn();
const sarvam = vi.fn();

vi.mock('../../src/web/speech/recognition.ts', () => ({
  isRecognitionSupported: () => true,
  NOT_SUPPORTED_MESSAGE: 'not supported',
  startRecognition: (...args: unknown[]) => web(...args),
}));
vi.mock('../../src/web/speech/sarvam.ts', () => ({
  isSarvamRecordingSupported: () => true,
  startSarvamRecording: (...args: unknown[]) => sarvam(...args),
}));

import { createVoiceInput, SARVAM_RETRY_MESSAGE } from '../../src/web/speech/voice.ts';

const session = { stop() {}, abort() {} };

describe('createVoiceInput when a Sarvam recording fails', () => {
  beforeEach(() => {
    web.mockReset().mockReturnValue(session);
    sarvam.mockReset().mockReturnValue(session);
  });

  it('asks the person to speak again instead of silently starting web speech', () => {
    const onError = vi.fn();
    const voice = createVoiceInput(true);
    voice.listen('free', { onInterim() {}, onResult() {}, onError });
    const handlers = sarvam.mock.calls[0][1] as { onError(code: string, message: string): void };
    handlers.onError('sarvam-failed', 'stt down');
    expect(onError).toHaveBeenCalledWith('sarvam-failed', SARVAM_RETRY_MESSAGE);
    expect(web).not.toHaveBeenCalled();
  });

  it('uses web speech for the next recording', () => {
    const voice = createVoiceInput(true);
    voice.listen('free', { onInterim() {}, onResult() {}, onError() {} });
    (sarvam.mock.calls[0][1] as { onError(c: string, m: string): void }).onError('sarvam-failed', 'x');
    voice.listen('reply', { onInterim() {}, onResult() {}, onError() {} });
    expect(web).toHaveBeenCalledTimes(1);
    expect(sarvam).toHaveBeenCalledTimes(1);
  });

  it('passes other errors (permission) through unchanged and keeps using Sarvam', () => {
    const onError = vi.fn();
    const voice = createVoiceInput(true);
    voice.listen('free', { onInterim() {}, onResult() {}, onError });
    (sarvam.mock.calls[0][1] as { onError(c: string, m: string): void }).onError('not-allowed', 'mic band');
    expect(onError).toHaveBeenCalledWith('not-allowed', 'mic band');
    voice.listen('free', { onInterim() {}, onResult() {}, onError });
    expect(sarvam).toHaveBeenCalledTimes(2);
  });
});
