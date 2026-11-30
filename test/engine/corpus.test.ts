import { describe, expect, it } from 'vitest';
import { evaluateCorpus, loadCorpus } from '../../scripts/accuracy.ts';
import type { ItemResult } from '../../scripts/accuracy.ts';
import { DEMO_ROSTER } from '../../src/shared/demo.ts';

const corpus = loadCorpus();
const { results, accuracy } = evaluateCorpus(corpus);

function describeFailure(r: ItemResult): string {
  return `${r.item.id} [${r.item.category}/${r.item.script}] ${JSON.stringify(r.item.text)} missing=${JSON.stringify(r.missing.slice(0, 3))} extra=${JSON.stringify(r.extra.slice(0, 3))} ${r.notes.join('; ')}`;
}

describe('corpus', () => {
  it('has at least 150 utterances in all three scripts and every required category', () => {
    expect(corpus.length).toBeGreaterThanOrEqual(150);
    expect(new Set(corpus.map((c) => c.script))).toEqual(new Set(['latin', 'devanagari', 'mixed']));
    const cats = new Set(corpus.map((c) => c.category));
    for (const c of ['attendance', 'sab-aaye', 'advance', 'payment', 'correction', 'query', 'noisy', 'misspelling', 'negative', 'ambiguity']) {
      expect(cats.has(c), c).toBe(true);
    }
    expect(corpus.filter((c) => c.category === 'negative').length).toBeGreaterThanOrEqual(10);
  });

  it('has unique ids and only roster workers in the expectations', () => {
    expect(new Set(corpus.map((c) => c.id)).size).toBe(corpus.length);
    const ids = new Set(DEMO_ROSTER.map((w) => w.id));
    for (const c of corpus) for (const a of c.expected.actions) expect(ids.has(a.workerId), c.id).toBe(true);
  });

  it('batch E covers past days, future and mixed days, the rest absent and nobody, in all three scripts', () => {
    const e = corpus.filter((c) => c.batch === 'E');
    expect(e.length).toBeGreaterThanOrEqual(50);
    expect(new Set(e.map((c) => c.script))).toEqual(new Set(['latin', 'devanagari', 'mixed']));
    expect(e.some((c) => c.expected.dayOffset === -1)).toBe(true);
    expect(e.some((c) => c.expected.dayOffset === -2)).toBe(true);
    expect(e.some((c) => c.expected.dayIssue === 'future')).toBe(true);
    expect(e.some((c) => c.expected.dayIssue === 'mixed')).toBe(true);
    expect(e.some((c) => c.expected.actions.some((a) => a.implicit && a.days === 0))).toBe(true);
    expect(e.filter((c) => c.category === 'negative').length).toBeGreaterThanOrEqual(5);
  });

  it('every dayIssue item expects nothing to be saved', () => {
    for (const c of corpus) if (c.expected.dayIssue) expect(c.expected.actions, c.id).toEqual([]);
  });

  it('overall exact-match accuracy is at least 0.90', () => {
    const failures = results.filter((r) => !r.ok);
    if (failures.length) console.log(`Corpus failures (${failures.length}/${results.length}):\n` + failures.map(describeFailure).join('\n'));
    expect(accuracy).toBeGreaterThanOrEqual(0.9);
  });

  it.each(['attendance', 'sab-aaye', 'advance', 'payment', 'correction', 'query', 'noisy', 'misspelling', 'negative', 'ambiguity'])('category %s is at least 0.85', (cat) => {
    const rs = results.filter((r) => r.item.category === cat);
    const acc = rs.filter((r) => r.ok).length / rs.length;
    if (acc < 0.85) console.log(rs.filter((r) => !r.ok).map(describeFailure).join('\n'));
    expect(acc).toBeGreaterThanOrEqual(0.85);
  });

  it.each(['latin', 'devanagari', 'mixed'])('script %s is at least 0.85', (script) => {
    const rs = results.filter((r) => r.item.script === script);
    expect(rs.filter((r) => r.ok).length / rs.length).toBeGreaterThanOrEqual(0.85);
  });
});
