import { describe, expect, it } from 'vitest';
import {
  collectTranscript,
  describeError,
  INSECURE_MIC_MESSAGE,
  type SpeechResultsLike,
} from '../../src/web/speech/recognition.ts';

type Chunk = [text: string, isFinal: boolean, confidence?: number];
function results(chunks: Chunk[]): SpeechResultsLike {
  const r = chunks.map(([transcript, isFinal, confidence]) => Object.assign([{ transcript, confidence }], { isFinal }));
  return Object.assign(r, { length: r.length }) as unknown as SpeechResultsLike;
}

describe('collectTranscript (desktop)', () => {
  it('joins chunks with single spaces and reports a final', () => {
    expect(collectTranscript(results([['Pappu dedh', true, 0.9], [' aur Manoj aadha', false]]), false)).toEqual({
      text: 'Pappu dedh aur Manoj aadha',
      hasFinal: true,
    });
  });
  it('reports no final while only interim', () => {
    expect(collectTranscript(results([['Pappu', false]]), false).hasFinal).toBe(false);
  });
  it('empty results give empty text', () => {
    expect(collectTranscript(results([]), false)).toEqual({ text: '', hasFinal: false });
  });
});

describe('collectTranscript (Android continuous mode)', () => {
  it('skips repeated finals with confidence 0', () => {
    const r = results([['Suresh poora din', true, 0.88], ['Suresh poora din', true, 0]]);
    expect(collectTranscript(r, true).text).toBe('Suresh poora din');
  });

  it('keeps zero-confidence finals when the device never reports confidence', () => {
    const r = results([['Suresh poora din', true, 0], ['aur Raju chhutti', true, 0]]);
    expect(collectTranscript(r, true).text).toBe('Suresh poora din aur Raju chhutti');
  });

  it('replaces the text so far when a chunk extends it', () => {
    const r = results([['Suresh', true, 0.8], ['Suresh poora', true, 0.8], ['Suresh poora din', true, 0.8]]);
    expect(collectTranscript(r, true).text).toBe('Suresh poora din');
  });

  it('skips a chunk the text already ends with', () => {
    const r = results([['Pappu dedh hazri', true, 0.9], ['dedh hazri', true, 0.9]]);
    expect(collectTranscript(r, true).text).toBe('Pappu dedh hazri');
  });

  it('still appends genuinely new chunks', () => {
    const r = results([['Pappu dedh hazri', true, 0.9], ['aur Manoj aadha din', true, 0.9]]);
    expect(collectTranscript(r, true).text).toBe('Pappu dedh hazri aur Manoj aadha din');
  });

  it('keeps an interim tail (confidence 0, not final) after the finals', () => {
    const r = results([['Pappu dedh hazri', true, 0.9], ['aur Manoj', false, 0]]);
    expect(collectTranscript(r, true)).toEqual({ text: 'Pappu dedh hazri aur Manoj', hasFinal: true });
  });
});

describe('describeError', () => {
  it('says mic needs https or localhost on an insecure origin', () => {
    expect(describeError('not-allowed', false).message).toBe(INSECURE_MIC_MESSAGE);
    expect(describeError('service-not-allowed', false).message).toBe(
      'Mic sirf https ya localhost par chalta hai. Live site kholiye, ya neeche likhiye.',
    );
  });
  it('keeps the permission message on a secure origin', () => {
    expect(describeError('not-allowed', true).message).toContain('ijazat');
  });
  it('other errors do not depend on the origin', () => {
    expect(describeError('network', false).code).toBe('network');
    expect(describeError('audio-capture', false).code).toBe('no-mic');
  });
});
