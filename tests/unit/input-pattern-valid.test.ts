import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * El navegador compila el atributo `pattern` de un <input> con la bandera `v` (^(?:pattern)$, flag v). Con
 * esa bandera un "-" sin escapar dentro de [...] es un error de sintaxis, y el navegador ignora el pattern
 * entero en silencio (solo deja un error en la consola): el campo aceptaba cualquier cosa y el error
 * llegaba recién del servidor. Pasaba en el handle de Hiring y de Shop, la URL del workspace, el código de
 * descuento y el admin del roadmap. Esta prueba compila cada pattern escrito en los componentes.
 */
function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === 'node_modules' ? [] : files(path);
    return path.endsWith('.tsx') ? [path] : [];
  });
}

const PATTERN_RE = /\bpattern="([^"]*)"/g;

describe('los pattern de los inputs compilan como en el navegador', () => {
  const found: Array<{ file: string; pattern: string }> = [];
  for (const file of [...files('components'), ...files('app')]) {
    for (const m of readFileSync(file, 'utf8').matchAll(PATTERN_RE)) found.push({ file, pattern: m[1] });
  }

  it('hay patterns para revisar', () => {
    expect(found.length).toBeGreaterThan(5);
  });

  it.each(found)('$file: $pattern', ({ pattern }) => {
    expect(() => new RegExp(`^(?:${pattern})$`, 'v')).not.toThrow();
  });

  it('el handle sigue aceptando guiones y rechaza uno que empieza con guion', () => {
    const handle = new RegExp('^(?:[a-z0-9][a-z0-9\\-]{1,39})$', 'v');
    expect(handle.test('mi-empresa')).toBe(true);
    expect(handle.test('-empresa')).toBe(false);
    expect(handle.test('Empresa')).toBe(false);
  });
});
