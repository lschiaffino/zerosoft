import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { parsePatch } from '@/lib/crew/types';
import { COLLECT_SCRIPT } from '@/lib/crew/runner-scripts';

/**
 * El diff que se mira y el que llevan las notas sale de collect.cjs. Git escapa por defecto las rutas con letras
 * fuera de ASCII ("a/docs/a\303\261o.md"), y el diff mostraba ese texto en vez del nombre del archivo.
 */
describe('Crew: collect.cjs con nombres de archivo con acentos', () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });

  function collect(edit: (dir: string) => void, before?: (dir: string) => void) {
    const dir = mkdtempSync(join(tmpdir(), 'crew-paths-'));
    const scripts = mkdtempSync(join(tmpdir(), 'crew-paths-s-'));
    dirs.push(dir, scripts);
    const git = (...args: string[]) => execFileSync('git', args, { cwd: dir, encoding: 'utf8' });
    git('init', '-q');
    git('config', 'user.email', 't@t');
    git('config', 'user.name', 't');
    writeFileSync(join(dir, 'keep.txt'), 'base\n');
    before?.(dir);
    git('add', '-A');
    git('commit', '-qm', 'base');
    const base = git('rev-parse', 'HEAD').trim();
    edit(dir);
    const script = join(scripts, 'collect.cjs');
    writeFileSync(script, COLLECT_SCRIPT);
    const out = join(scripts, 'result.json');
    execFileSync(process.execPath, [script, base, out], { cwd: dir });
    return JSON.parse(readFileSync(out, 'utf8')) as { files: Array<{ path: string; status: string }>; patch: string };
  }

  it('el diff nombra cada archivo igual que la lista de cambios', () => {
    const r = collect(
      (dir) => {
        mkdirSync(join(dir, 'docs'), { recursive: true });
        writeFileSync(join(dir, 'docs', 'año.md'), 'hola\n');
        writeFileSync(join(dir, 'notas de reunião.md'), 'oi\n');
        writeFileSync(join(dir, 'configuración.ts'), 'export const b = 2;\n');
      },
      (dir) => writeFileSync(join(dir, 'configuración.ts'), 'export const a = 1;\n'),
    );
    const listed = r.files.map((f) => f.path).sort();
    expect(listed).toEqual(['configuración.ts', 'docs/año.md', 'notas de reunião.md']);
    const parsed = parsePatch(r.patch);
    expect(parsed.map((f) => f.path).sort()).toEqual(listed);
    expect(parsed.find((f) => f.path === 'configuración.ts')).toMatchObject({ status: 'modified', additions: 1, deletions: 1 });
    expect(parsed.find((f) => f.path === 'docs/año.md')).toMatchObject({ status: 'added', additions: 1 });
    expect(r.patch).not.toMatch(/\\[0-9]{3}/);
  });

  it('un repo que pide escapar las rutas en su config tampoco las escapa', () => {
    const r = collect(
      (dir) => writeFileSync(join(dir, 'ñandú.md'), 'x\n'),
      (dir) => execFileSync('git', ['config', 'core.quotePath', 'true'], { cwd: dir }),
    );
    expect(parsePatch(r.patch).map((f) => f.path)).toEqual(['ñandú.md']);
  });
});
