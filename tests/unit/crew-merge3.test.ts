import { describe, expect, it } from 'vitest';
import { hunks, merge3, mergeParts, splitLines } from '@/lib/crew/merge3';
import type { ChangedFile } from '@/lib/crew/types';

const lines = (...l: string[]) => l.map((x) => `${x}\n`).join('');
const b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64');
const text = (f: ChangedFile | undefined) => Buffer.from(f?.content ?? '', 'base64').toString('utf8');
const file = (path: string, content: string, status: ChangedFile['status'] = 'modified'): ChangedFile => ({ path, status, content: status === 'deleted' ? '' : b64(content), mode: '100644' });

describe('hunks', () => {
  it('rebuilds the other side from the base', () => {
    const a = splitLines(lines('a', 'b', 'c', 'd', 'e'));
    const b = splitLines(lines('a', 'x', 'c', 'e', 'f'));
    const hs = hunks(a, b)!;
    let out: string[] = [];
    let pos = 0;
    for (const h of hs) {
      out = [...out, ...a.slice(pos, h.start), ...h.lines];
      pos = h.end;
    }
    out = [...out, ...a.slice(pos)];
    expect(out).toEqual(b);
  });

  it('always rebuilds the other side (random texts, fixed seed)', () => {
    let seed = 7;
    const rnd = (n: number) => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed % n;
    };
    for (let round = 0; round < 300; round++) {
      const a = Array.from({ length: rnd(12) }, () => `${rnd(4)}\n`);
      const b = Array.from({ length: rnd(12) }, () => `${rnd(4)}\n`);
      const hs = hunks(a, b)!;
      let out: string[] = [];
      let pos = 0;
      for (const h of hs) {
        expect(h.start).toBeGreaterThanOrEqual(pos);
        out = [...out, ...a.slice(pos, h.start), ...h.lines];
        pos = h.end;
      }
      expect([...out, ...a.slice(pos)]).toEqual(b);
    }
  });

  it('is empty for equal texts and gives up past the distance cap', () => {
    const a = splitLines(lines('a', 'b'));
    expect(hunks(a, a)).toEqual([]);
    const many = Array.from({ length: 50 }, (_, i) => `${i}\n`);
    expect(hunks(many, many.map((l) => `x${l}`), 10)).toBeNull();
  });
});

describe('merge3', () => {
  const base = lines('one', 'two', 'three', 'four', 'five', 'six');

  it('takes changes on different lines from both sides', () => {
    const a = lines('ONE', 'two', 'three', 'four', 'five', 'six');
    const b = lines('one', 'two', 'three', 'four', 'five', 'SIX', 'seven');
    expect(merge3(base, a, b)).toBe(lines('ONE', 'two', 'three', 'four', 'five', 'SIX', 'seven'));
  });

  it('is a conflict when both change the same line differently', () => {
    expect(merge3(base, lines('one', 'TWO', 'three', 'four', 'five', 'six'), lines('one', 'deux', 'three', 'four', 'five', 'six'))).toBeNull();
  });

  it('is a conflict when both insert different lines at the same place, like git', () => {
    expect(merge3(base, lines('one', 'two', 'a', 'three', 'four', 'five', 'six'), lines('one', 'two', 'b', 'three', 'four', 'five', 'six'))).toBeNull();
  });

  it('accepts the same change made on both sides', () => {
    const same = lines('one', 'two', 'THREE', 'four', 'five', 'six');
    expect(merge3(base, same, lines('one', 'two', 'THREE', 'four', 'five', 'SIX'))).toBe(lines('one', 'two', 'THREE', 'four', 'five', 'SIX'));
  });

  it('keeps a last line without a newline', () => {
    expect(merge3('a\nb\nc', 'A\nb\nc', 'a\nb\nC')).toBe('A\nb\nC');
  });
});

describe('mergeParts', () => {
  const base = lines('# Project', '', 'Intro.', '', '## Usage', '', 'Run it.', '', '## License', '', 'MIT.');
  const readBase = async (path: string) => (path === 'README.md' ? base : null);

  it('joins files from different parts and merges a file two parts edited in different places', async () => {
    const one = base.replace('Intro.', 'Intro, longer.');
    const two = base.replace('MIT.', 'Apache-2.0.');
    const r = await mergeParts(
      [
        { part: 1, files: [file('README.md', one), file('src/a.ts', 'export const a = 1;\n', 'added')] },
        { part: 2, files: [file('README.md', two), file('src/b.ts', 'export const b = 2;\n', 'added')] },
      ],
      readBase,
    );
    expect(r.conflicts).toEqual([]);
    expect(r.files.map((f) => f.path)).toEqual(['README.md', 'src/a.ts', 'src/b.ts']);
    expect(text(r.files[0])).toBe(base.replace('Intro.', 'Intro, longer.').replace('MIT.', 'Apache-2.0.'));
  });

  it('reports the file and the parts when they clash, and does not read the base for files only one part touched', async () => {
    const asked: string[] = [];
    const r = await mergeParts(
      [
        { part: 1, files: [file('README.md', base.replace('Run it.', 'Run it with npm.')), file('only.md', 'x\n', 'added')] },
        { part: 2, files: [file('README.md', base.replace('Run it.', 'Run it with pnpm.'))] },
        { part: 3, files: [file('README.md', base.replace('Intro.', 'Hi.'))] },
      ],
      async (p) => {
        asked.push(p);
        return readBase(p);
      },
    );
    expect(asked).toEqual(['README.md']);
    expect(r.conflicts).toEqual([{ path: 'README.md', parts: [1, 2, 3] }]);
    expect(r.files.map((f) => f.path)).toEqual(['only.md']);
  });

  it('is a conflict when one part deletes a file another changed, or when the base cannot be read', async () => {
    const del = await mergeParts(
      [
        { part: 1, files: [file('README.md', '', 'deleted')] },
        { part: 2, files: [file('README.md', base.replace('MIT.', 'BSD.'))] },
      ],
      readBase,
    );
    expect(del.conflicts.map((c) => c.path)).toEqual(['README.md']);
    const noBase = await mergeParts(
      [
        { part: 1, files: [file('big.json', '{"a":1}\n')] },
        { part: 2, files: [file('big.json', '{"a":2}\n')] },
      ],
      readBase,
    );
    expect(noBase.conflicts).toEqual([{ path: 'big.json', parts: [1, 2] }]);
  });

  it('keeps identical changes once, deleted ones included', async () => {
    const r = await mergeParts(
      [
        { part: 1, files: [file('old.md', '', 'deleted'), file('README.md', base.replace('MIT.', 'BSD.'))] },
        { part: 2, files: [file('old.md', '', 'deleted'), file('README.md', base.replace('MIT.', 'BSD.'))] },
      ],
      readBase,
    );
    expect(r.conflicts).toEqual([]);
    expect(r.files.map((f) => [f.path, f.status])).toEqual([
      ['README.md', 'modified'],
      ['old.md', 'deleted'],
    ]);
  });
});
