import { describe, expect, it } from 'vitest';
import { engine } from '../../src/engine/index.ts';
import { DEMO_ROSTER as R } from '../../src/shared/demo.ts';
import { buildCards } from '../../src/web/cards.ts';
import { initialSession, LOW_CONFIDENCE as LOW, reduce, routeText, type SessionState } from '../../src/web/session.ts';
import { bestGuess, bestReply, isEcho, repair } from '../../src/web/speech/hear.ts';
import { collectGuesses } from '../../src/web/speech/recognition.ts';
import { aboutOf, answer, answerAbout, askOf, completed, hintFor } from '../../src/web/talk.ts';
import type { Action, Entry } from '../../src/engine/types.ts';

const TODAY = '2026-11-30';
const ev = (text: string, s: SessionState = initialSession) => routeText(engine, R, s, text, 'web-speech', 'free', TODAY);
const say = (s: SessionState, text: string) => reduce(s, ev(text, s));
const entry = (action: Action, i: number): Entry => ({ id: `e${i}`, date: TODAY, action, transcript: 'x', source: 'typed', createdAt: `${TODAY}T10:00:0${i}Z` });

describe('questions are answered, never saved', () => {
  it.each([
    ['हेलो', 'hello'], ['नमस्ते', 'hello'], ['hello munshi', 'hello'], ['तुम क्या कर सकते हो', 'help'], ['आज कौन नहीं आया', 'absent'],
    ['कौन छुट्टी पर है', 'absent'], ['आज कौन कौन आया', 'present'], ['kaun nahi aaya', 'absent'], ['किसको एडवांस दिया', 'advance'],
    ['मुझे हिसाब बताओ', 'whose-hisaab'], ['कुल कितना देना है', 'total'], ['इस हफ्ते का हिसाब', 'total'], ['आज तारीख क्या है', 'day'],
    ['कितने बजे हैं', 'time'], ['तुम कौन हो', 'you'], ['थैंक यू', 'thanks'], ['भारत का प्रधानमंत्री कौन है', 'outside'], ['आज मौसम कैसे है', 'outside'],
    ['किसकी हाजिरी बाकी है', 'left'],
  ])('%s', (text, ask) => {
    expect(ev(text)).toMatchObject({ type: 'talk', ask });
    const s = say(initialSession, text);
    expect(s).toMatchObject({ phase: 'idle', result: null, nav: { kind: 'talk', ask } });
  });

  it.each(['राजू आया क्या', 'क्या राजू आया', 'Raju aaya kya?', 'राजू आज आया?', 'क्या राजू आज छुट्टी पर है'])('%s asks about Raju and marks nothing', (text) => {
    expect(ev(text)).toMatchObject({ type: 'about', about: { ask: 'status', workerId: 'w04' } });
  });

  it('rate of one worker', () => {
    expect(aboutOf(engine, R, 'राजू का रेट')).toEqual({ ask: 'rate', workerId: 'w04' });
    expect(answerAbout({ ask: 'rate', workerId: 'w04' }, buildCards(R, [], null))).toContain('रुपये रोज़');
  });

  it.each(['राजू आया', 'आज सब आए, बस राजू छुट्टी पे है', 'रमेश को डेढ़ हज़ार एडवांस दिया', 'Raju aadha din', 'राजू आधा दिन और सुरेश छुट्टी'])('%s is still an entry', (text) => {
    expect(ev(text).type).toBe('utterance');
    expect(say(initialSession, text).phase).not.toBe('idle');
  });

  it('answers come from the saved day', () => {
    const cards = buildCards(R, [entry({ kind: 'attendance', workerId: 'w04', days: 0 }, 0), entry({ kind: 'attendance', workerId: 'w03', days: 1 }, 1), entry({ kind: 'advance', workerId: 'w02', amount: 1500 }, 2)], null);
    expect(answer('absent', cards)).toContain('राजू');
    expect(answer('present', cards)).toContain('सुरेश');
    expect(answer('advance', cards)).toContain('एक हज़ार पाँच सौ');
    expect(answer('left', cards)).toContain('16');
    expect(answerAbout({ ask: 'status', workerId: 'w04' }, cards)).toContain('छुट्टी');
    expect(answer('absent', buildCards(R, [], null))).toContain('अभी');
  });
});

describe('a line that is not enough gets a next step', () => {
  it('a name alone: asks what to write, and the next words complete it', () => {
    let s = say(initialSession, 'राजू');
    expect(s).toMatchObject({ phase: 'listening', notice: 'low-confidence', hint: { kind: 'what-about', partial: 'राजू' } });
    s = say(s, 'आधा दिन');
    expect(s.phase).toBe('reviewing');
    expect(s.result?.actions).toMatchObject([{ workerId: 'w04', days: 0.5 }]);
  });

  it('money with no amount: asks how much', () => {
    const s = say(initialSession, 'राजू को पैसे दिए');
    expect(s.hint).toMatchObject({ kind: 'how-much' });
    expect(say(s, 'पाँच सौ').result?.actions).toMatchObject([{ kind: 'payment', workerId: 'w04', amount: 500 }]);
  });

  it('a name not on the crew: says so and offers to add it', () => {
    const s = say(initialSession, 'अभिषेक आया');
    expect(s.hint).toMatchObject({ kind: 'unknown-name', name: 'Abhishek' });
    expect(s.hint?.say).toContain('अभिषेक');
  });

  it('a pronoun is not a name', () => {
    const r = engine.parse('मुझे पानी दो', R);
    expect(hintFor(engine, R, 'मुझे पानी दो', r, LOW).kind).not.toBe('unknown-name');
  });

  it.each(['अभिषेक आया', 'Abhishek aaya', 'सुरेश आया', 'अभिषेक आधा दिन', 'दिनेश को 500 दिया', 'रमेश आया'])('"राजू" then "%s" never writes anything for Raju', (next) => {
    const s = say(say(initialSession, 'राजू'), next);
    const touched = [...(s.result?.actions ?? [])].filter((a) => a.workerId === 'w04');
    expect(touched).toEqual([]);
  });

  it.each([['आया', 1], ['पूरा दिन', 1], ['छुट्टी', 0], ['नहीं आया', 0], ['डेढ़ हाजिरी', 1.5], ['aadha din', 0.5]])('"राजू" then "%s" completes it', (next, days) => {
    expect(say(say(initialSession, 'राजू'), next as string).result?.actions).toMatchObject([{ workerId: 'w04', days }]);
  });

  it('"राजू" then "पाँच सौ एडवांस" completes it', () => {
    expect(say(say(initialSession, 'राजू'), 'पाँच सौ एडवांस').result?.actions).toMatchObject([{ kind: 'advance', workerId: 'w04', amount: 500 }]);
  });

  it('does not loop: the second unusable line closes the mic', () => {
    const one = say(initialSession, 'टमाटर आलू गोभी');
    expect(one.phase).toBe('listening');
    expect(say(one, 'टमाटर आलू गोभी').phase).toBe('idle');
  });

  it('words that do not complete the line are not forced into it', () => {
    expect(completed(engine, R, 'राजू', 'टमाटर', LOW)).toBeNull();
  });
});

describe('hearing', () => {
  it.each([
    ['आज सवा आए बस राजू छुट्टी पे है', 17],
    ['आज सबा है बस राजू छुट्टी पे है', 17],
  ])('%s is "sab aaye"', (text, n) => {
    expect(engine.parse(repair(text), R).actions.filter((a) => a.kind === 'attendance' && a.days === 1)).toHaveLength(n);
  });
  it.each([['पप्पू की देर हाजिरी', 1.5], ['राजू ने काम किया', 1], ['विक्रम पूरे दिन था', 1]])('%s is %d day', (text, days) => {
    expect(engine.parse(repair(text), R).actions).toMatchObject([{ days }]);
  });
  it('leaves good lines alone', () => {
    for (const t of ['राजू आधे दिन काम किया', 'आज सब आए', 'Raju aadha din']) expect(repair(t)).toBe(t);
  });

  it('uses another guess when the first one makes no sense, and keeps the first when it does', () => {
    expect(bestGuess(engine, R, ['राज्यों आधार दिन', 'राजू आधा दिन'], LOW)).toBe('राजू आधा दिन');
    expect(bestGuess(engine, R, ['राजू आधा दिन', 'सुरेश आधा दिन'], LOW)).toBe('राजू आधा दिन');
    expect(bestReply(engine, [], ['हवा', 'हाँ'])).toBe('हाँ');
  });

  it('collects the guesses of one phrase, best first', () => {
    const results = { length: 1, 0: { isFinal: true, length: 2, 0: { transcript: 'राज्यों आधा दिन', confidence: 0.6 }, 1: { transcript: 'राजू आधा दिन' } } };
    expect(collectGuesses(results, false)).toEqual(['राज्यों आधा दिन', 'राजू आधा दिन']);
  });

  it("drops the app's own voice, not a short answer", () => {
    expect(isEcho('समझ नहीं आया दोबारा', 'समझ नहीं आया, दोबारा बोलिए।')).toBe(true);
    expect(isEcho('सही है', 'राजू आधा दिन। सही है?')).toBe(false);
    expect(isEcho('राजू आधा दिन', 'कितने रुपये?')).toBe(false);
  });
});
