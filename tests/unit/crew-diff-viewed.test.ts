import { describe, expect, it } from 'vitest';
import { fileSig, parseViewed, setViewed, viewedKey, viewedState } from '@/lib/crew/diff-viewed';
import { parsePatch } from '@/lib/crew/types';

const patch = (readme: string[], extra = 'x') =>
  [
    'diff --git a/README.md b/README.md',
    'index 1..2 100644',
    '--- a/README.md',
    '+++ b/README.md',
    `@@ -1,1 +1,${1 + readme.length} @@`,
    ' # Acme',
    ...readme.map((l) => `+${l}`),
    'diff --git a/src/a.ts b/src/a.ts',
    'index 1..2 100644',
    '--- a/src/a.ts',
    '+++ b/src/a.ts',
    '@@ -1,1 +1,1 @@',
    '-const a = 1;',
    `+const a = '${extra}';`,
    '',
  ].join('\n');

const sigs = (p: string) => parsePatch(p).map((f) => ({ path: f.path, sig: fileSig(f) }));

describe('Crew: archivos vistos en el diff', () => {
  it('la clave es por tarea o workspace, no por ronda', () => {
    expect(viewedKey('task', 't1')).toBe('crew-viewed:task:t1');
    expect(viewedKey('ws', 'w1')).toBe('crew-viewed:ws:w1');
  });

  it('después de un seguimiento, lo que no cambió sigue visto y lo que cambió avisa', () => {
    const r1 = sigs(patch(['Line one']));
    let map = setViewed({}, r1, 'README.md', r1[0].sig, true);
    map = setViewed(map, r1, 'src/a.ts', r1[1].sig, true);
    expect(viewedState(map, 'README.md', r1[0].sig)).toBe('viewed');

    // El seguimiento suma una línea al README y no toca src/a.ts.
    const r2 = sigs(patch(['Line one', 'Line two']));
    expect(r2[1].sig).toBe(r1[1].sig);
    expect(r2[0].sig).not.toBe(r1[0].sig);
    expect(viewedState(map, 'README.md', r2[0].sig)).toBe('changed');
    expect(viewedState(map, 'src/a.ts', r2[1].sig)).toBe('viewed');
    expect(viewedState(map, 'docs/new.md', 'abc')).toBe('unviewed');
  });

  it('la firma no depende de los números del bloque, sí del contenido y del estado', () => {
    const a = parsePatch(patch(['Same']))[1];
    const moved = parsePatch(patch(['Same']).replace('@@ -1,1 +1,1 @@', '@@ -40,1 +40,1 @@'))[1];
    expect(fileSig(moved)).toBe(fileSig(a));
    expect(fileSig({ ...a, status: 'deleted' })).not.toBe(fileSig(a));
    expect(fileSig(parsePatch(patch(['Same'], 'y'))[1])).not.toBe(fileSig(a));
  });

  it('desmarcar borra la ruta, y las rutas que ya no están en el diff se limpian', () => {
    const r = sigs(patch(['x']));
    const map = setViewed({ 'gone.ts': 'zz', 'README.md': r[0].sig }, r, 'src/a.ts', r[1].sig, true);
    expect(map).toEqual({ 'README.md': r[0].sig, 'src/a.ts': r[1].sig });
    expect(setViewed(map, r, 'README.md', r[0].sig, false)).toEqual({ 'src/a.ts': r[1].sig });
    // Un archivo que cambió y no se volvió a mirar conserva su firma vieja (para seguir avisando).
    expect(setViewed({ 'README.md': 'old' }, r, 'src/a.ts', r[1].sig, true)['README.md']).toBe('old');
  });

  it('lo guardado roto o con tipos raros se ignora', () => {
    expect(parseViewed(null)).toEqual({});
    expect(parseViewed('{nope')).toEqual({});
    expect(parseViewed('[1,2]')).toEqual({});
    expect(parseViewed('"x"')).toEqual({});
    expect(parseViewed(JSON.stringify({ 'a.ts': 'k1', 'b.ts': 3, 'c.ts': 'x'.repeat(40), '': 'k' }))).toEqual({ 'a.ts': 'k1' });
  });
});
