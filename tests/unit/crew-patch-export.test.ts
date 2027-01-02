import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { applyCommand, checkoutCommand, patchExportInfo, patchFileName, shellArg } from '@/lib/crew/patch-export';

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function repo(): string {
  const d = mkdtempSync(join(tmpdir(), 'crew-patch-'));
  dirs.push(d);
  const git = (...a: string[]) => execFileSync('git', a, { cwd: d, encoding: 'utf8' });
  git('init', '-q');
  git('config', 'user.email', 't@example.com');
  git('config', 'user.name', 't');
  return d;
}

describe('patchExportInfo', () => {
  it('lists binary files, spots redactions and refuses a truncated or empty diff', () => {
    const patch = [
      'diff --git a/logo.png b/logo.png',
      'index 1..2 100644',
      'Binary files a/logo.png and b/logo.png differ',
      'diff --git a/a.ts b/a.ts',
      '--- a/a.ts',
      '+++ b/a.ts',
      '@@ -1 +1 @@',
      '-const k = 1;',
      '+const k = "[redacted]";',
      '',
    ].join('\n');
    expect(patchExportInfo(patch, false)).toEqual({ ok: true, binary: ['logo.png'], redacted: true });
    expect(patchExportInfo(patch, true).ok).toBe(false);
    expect(patchExportInfo('  \n', false).ok).toBe(false);
  });
});

describe('patchFileName', () => {
  it('turns the branch into a safe file name', () => {
    expect(patchFileName('crew/fix-login')).toBe('crew-fix-login.patch');
    expect(patchFileName('crew/arreglá el menú')).toBe('crew-arregla-el-menu.patch');
    expect(patchFileName('../../etc')).toBe('etc.patch');
    expect(patchFileName('')).toBe('crew-changes.patch');
    expect(patchFileName(`crew/${'a'.repeat(200)}`).length).toBeLessThanOrEqual(86);
  });
});

describe('commands', () => {
  it('quotes only what the shell would read differently', () => {
    expect(shellArg('crew/fix-1')).toBe('crew/fix-1');
    expect(shellArg("it's;rm")).toBe(`'it'\\''s;rm'`);
    expect(shellArg('a$(x)')).toBe(`'a$(x)'`);
    expect(applyCommand('crew-fix.patch')).toBe('git apply crew-fix.patch');
    expect(checkoutCommand('crew/fix-1')).toBe('git fetch origin crew/fix-1 && git switch crew/fix-1');
    expect(checkoutCommand('-f')).toBeNull();
    expect(checkoutCommand('  ')).toBeNull();
  });

  it('a quoted branch name reaches git intact', () => {
    const cmd = checkoutCommand('crew/a$b')!;
    expect(cmd).toBe(`git fetch origin 'crew/a$b' && git switch 'crew/a$b'`);
    // Lo que el shell le pasa a git es el nombre literal, sin expandir $b.
    expect(execFileSync('sh', ['-c', `printf %s ${shellArg('crew/a$b')}`], { encoding: 'utf8' })).toBe('crew/a$b');
  });
});

describe('round trip', () => {
  it('the diff Crew stores (git diff --cached against the base) applies with the command shown', () => {
    const src = repo();
    const git = (...a: string[]) => execFileSync('git', a, { cwd: src, encoding: 'utf8' });
    writeFileSync(join(src, 'README.md'), 'hola\nmundo\n');
    writeFileSync(join(src, 'gone.txt'), 'x\n');
    git('add', '.');
    git('commit', '-qm', 'base');
    const base = git('rev-parse', 'HEAD').trim();
    // El mismo clon sirve de "tu máquina": se guarda cómo quedó y se vuelve a la base.
    writeFileSync(join(src, 'README.md'), 'hola\nmundo\nde Crew\n');
    writeFileSync(join(src, 'nuevo ñ.ts'), 'export const a = 1;\n');
    rmSync(join(src, 'gone.txt'));
    git('add', '-A');
    const patch = git('-c', 'core.quotePath=false', 'diff', '--cached', '--no-color', '--no-ext-diff', base);
    expect(patchExportInfo(patch, false)).toEqual({ ok: true, binary: [], redacted: false });

    git('reset', '-q', '--hard', base);
    const file = patchFileName('crew/de crew');
    writeFileSync(join(src, '..', `${file}`), patch);
    const outside = join(src, '..', file);
    dirs.push(outside);
    execFileSync('sh', ['-c', `${applyCommand(file)}`.replace(shellArg(file), shellArg(outside))], { cwd: src });
    expect(readFileSync(join(src, 'README.md'), 'utf8')).toBe('hola\nmundo\nde Crew\n');
    expect(readFileSync(join(src, 'nuevo ñ.ts'), 'utf8')).toBe('export const a = 1;\n');
    expect(() => readFileSync(join(src, 'gone.txt'))).toThrow();
  });
});
