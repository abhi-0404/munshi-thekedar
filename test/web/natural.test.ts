import { describe, expect, it } from 'vitest';
import { conversational, hindiVoices, spokenParts, voiceScore } from '../../src/web/speech/natural.ts';

describe('conversational', () => {
  it.each([
    ['आज सत्रह लोग पूरा दिन, राजू छुट्टी। सही है?', 'आज सत्रह लोग पूरा दिन, राजू छुट्टी पर। सही है?'],
    ['रमेश कुमार, एक हज़ार पाँच सौ एडवांस। सही है?', 'रमेश कुमार को एक हज़ार पाँच सौ का एडवांस। सही है?'],
    ['राजू, पाँच सौ का भुगतान। सही है?', 'राजू को पाँच सौ का भुगतान। सही है?'],
    ['पप्पू डेढ़ हाज़िरी, मनोज, तीन सौ एडवांस। सही है?', 'पप्पू डेढ़ हाज़िरी, मनोज को तीन सौ का एडवांस। सही है?'],
    [
      'साढ़े छह दिन, सात सौ रोज़, चार हज़ार पाँच सौ पचास। एडवांस एक हज़ार पाँच सौ कटा। देना है तीन हज़ार पचास।',
      'साढ़े छह दिन का काम, सात सौ रोज़ के हिसाब से, कुल चार हज़ार पाँच सौ पचास रुपये। इसमें से एक हज़ार पाँच सौ एडवांस कटा। तो अब देना है, तीन हज़ार पचास रुपये।',
    ],
    ['दो रमेश हैं। रमेश यादव या रमेश कुमार?', 'दो रमेश हैं। रमेश यादव या रमेश कुमार?'],
    ['ठीक है, सेव हो गया।', 'ठीक है, सेव हो गया।'],
  ])('%s', (from, to) => expect(conversational(from)).toBe(to));
});

describe('spokenParts', () => {
  it('one part per sentence, the question a little higher, amounts a little slower', () => {
    const parts = spokenParts('रमेश कुमार, एक हज़ार पाँच सौ एडवांस। सही है?');
    expect(parts).toHaveLength(2);
    expect(parts[0]!.rate).toBeLessThan(parts[1]!.rate);
    expect(parts[1]!.pitch).toBeGreaterThan(parts[0]!.pitch);
  });

  it('plain text without an end mark is still spoken', () => {
    expect(spokenParts('namaste').map((p) => p.text)).toEqual(['namaste']);
  });
});

describe('voiceScore', () => {
  const v = (name: string, lang: string, localService: boolean) => ({ name, lang, localService });

  it('prefers neural, then Google, then a device voice, and never another language', () => {
    const device = voiceScore(v('Microsoft Hemant', 'hi-IN', true));
    const google = voiceScore(v('Google Hindi', 'hi-IN', false));
    const neural = voiceScore(v('Microsoft Swara Online (Natural)', 'hi-IN', false));
    expect(neural).toBeGreaterThan(google);
    expect(google).toBeGreaterThan(device);
    expect(voiceScore(v('eSpeak Hindi', 'hi_IN', true))).toBeLessThan(device);
    expect(voiceScore(v('eSpeak Hindi', 'hi', true))).toBeGreaterThan(0);
    expect(voiceScore(v('Google Bahasa Indonesia', 'id-ID', false))).toBe(-1);
  });

  it('offers the neural voices only, when there are any, most natural first', () => {
    const list = [v('Microsoft Kalpana', 'hi-IN', true), v('Microsoft Swara Online (Natural)', 'hi-IN', false), v('Google Indonesia', 'id-ID', false), v('Microsoft Madhur Online (Natural)', 'hi-IN', false)];
    expect(hindiVoices(list).map((x) => x.name)).toEqual(['Microsoft Swara Online (Natural)', 'Microsoft Madhur Online (Natural)']);
    expect(hindiVoices([list[0]!, list[2]!]).map((x) => x.name)).toEqual(['Microsoft Kalpana']);
  });
});
