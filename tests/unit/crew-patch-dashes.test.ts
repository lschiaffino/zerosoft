import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { parsePatch } from '@/lib/crew/types';

// Un diff real de git: una línea borrada que empieza con "-- " sale como "--- …" y una agregada que empieza con
// "++ " sale como "+++ …". Son líneas del cuerpo, no las cabeceras del archivo.
let dir = '';
afterEach(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
  dir = '';
});

function gitDiff(before: string, after: string, name = 'q.sql'): string {
  dir = mkdtempSync(join(tmpdir(), 'crew-patch-'));
  const git = (...args: string[]) =>
    execFileSync('git', ['-c', 'user.email=t@t', '-c', 'user.name=t', '-c', 'core.quotePath=false', ...args], { cwd: dir, encoding: 'utf8' });
  git('init', '-q');
  writeFileSync(join(dir, name), before);
  git('add', '.');
  git('commit', '-qm', 'base');
  writeFileSync(join(dir, name), after);
  return git('diff', 'HEAD');
}

describe('Crew parsePatch: líneas que parecen cabeceras', () => {
  it('no pierde una línea borrada que empieza con "-- " ni corre los números', () => {
    const patch = gitDiff('select 1;\n-- old comment\nselect 2;\nselect 3;\n', 'select 1;\nselect 2;\nselect 3;\n');
    const [f] = parsePatch(patch);
    expect(f.deletions).toBe(1);
    const del = f.lines.find((l) => l.kind === 'del');
    expect(del).toMatchObject({ text: '-- old comment', oldNo: 2, newNo: null });
    const after = f.lines.filter((l) => l.kind === 'ctx').map((l) => [l.text, l.oldNo, l.newNo]);
    expect(after).toEqual([
      ['select 1;', 1, 1],
      ['select 2;', 3, 2],
      ['select 3;', 4, 3],
    ]);
  });

  it('no pierde una línea agregada que empieza con "++ "', () => {
    const patch = gitDiff('a\nb\n', 'a\n++ counter\nb\n', 'x.txt');
    const [f] = parsePatch(patch);
    expect(f.additions).toBe(1);
    expect(f.lines.find((l) => l.kind === 'add')).toMatchObject({ text: '++ counter', newNo: 2 });
    expect(f.lines.filter((l) => l.kind === 'ctx').map((l) => l.newNo)).toEqual([1, 3]);
  });

  it('un archivo nuevo de solo comentarios SQL se ve entero', () => {
    const patch = gitDiff('', '-- one\n-- two\nselect 1;\n');
    const [f] = parsePatch(patch);
    expect(f.additions).toBe(3);
    expect(f.lines.filter((l) => l.kind === 'add').map((l) => l.text)).toEqual(['-- one', '-- two', 'select 1;']);
  });

  it('las cabeceras de verdad siguen sin contarse, y el siguiente archivo arranca bien', () => {
    const patch =
      'diff --git a/a.sql b/a.sql\n--- a/a.sql\n+++ b/a.sql\n@@ -1,2 +1,1 @@\n--- x\n keep\n' +
      'diff --git a/b.txt b/b.txt\n--- a/b.txt\n+++ b/b.txt\n@@ -1 +1 @@\n-old\n+new\n';
    const [a, b] = parsePatch(patch);
    expect(a.lines.map((l) => [l.kind, l.text])).toEqual([
      ['hunk', '@@ -1,2 +1,1 @@'],
      ['del', '-- x'],
      ['ctx', 'keep'],
    ]);
    expect([b.path, b.additions, b.deletions]).toEqual(['b.txt', 1, 1]);
  });

  it('sin conteos fiables (patch recortado) cae en la regla de siempre', () => {
    const [f] = parsePatch('diff --git a/a b/a\n@@ -1,9 +1,9 @@\n a\n-b\n+c\n');
    expect(f.lines.map((l) => l.kind)).toEqual(['hunk', 'ctx', 'del', 'add']);
  });
});
