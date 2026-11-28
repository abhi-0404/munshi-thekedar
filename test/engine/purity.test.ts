import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const LONG_DASHES = new RegExp('[' + String.fromCharCode(0x2013, 0x2014) + ']');

const dir = new URL('../../src/engine/', import.meta.url);
const files = readdirSync(dir).filter((f) => f.endsWith('.ts'));
const sources = files.map((f) => [f, readFileSync(new URL(f, dir), 'utf8')] as const);

describe('src/engine stays portable and clean', () => {
  it.each(sources)('%s has no Node, DOM or package imports', (_f, src) => {
    expect(src).not.toMatch(/from\s+['"]node:/);
    expect(src).not.toMatch(/\brequire\(/);
    expect(src).not.toMatch(/\b(window|document|localStorage|navigator)\./);
    const imports = [...src.matchAll(/from\s+['"]([^'"]+)['"]/g)].map((m) => m[1]!);
    for (const i of imports) expect(i.startsWith('./') && i.endsWith('.ts'), `${_f} imports ${i}`).toBe(true);
  });

  it.each(sources)('%s uses erasable syntax only', (_f, src) => {
    expect(src).not.toMatch(/^\s*(export\s+)?(const\s+)?enum\s/m);
    expect(src).not.toMatch(/^\s*(export\s+)?(declare\s+)?namespace\s/m);
    expect(src).not.toMatch(/constructor\s*\(\s*(public|private|protected|readonly)\s/);
  });

  it.each(sources)('%s has no em or en dashes', (_f, src) => {
    expect(src).not.toMatch(LONG_DASHES);
  });

  it('the corpus and the accuracy report have no em or en dashes either', () => {
    expect(readFileSync(new URL('../corpus.json', import.meta.url), 'utf8')).not.toMatch(LONG_DASHES);
    expect(readFileSync(new URL('../../scripts/accuracy.ts', import.meta.url), 'utf8')).not.toMatch(LONG_DASHES);
  });
});
