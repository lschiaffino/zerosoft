import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Cada grupo de resultados de ⌘K (AppSearchItem.group en lib/app-search.ts) tiene su título en
 * common.sidebar (components/app/CommandSearch.tsx arma la clave `group<Grupo>`), en los tres idiomas.
 * Sin la clave, next-intl loguea MISSING_MESSAGE y la paleta muestra la clave en crudo.
 */
const root = process.cwd();
const source = readFileSync(join(root, 'lib/app-search.ts'), 'utf8');
const union = source.slice(source.indexOf('export interface AppSearchItem'), source.indexOf('label: string;', source.indexOf('export interface AppSearchItem')));
const groups = [...union.matchAll(/\|\s*'([a-zA-Z]+)'/g)].map((m) => m[1]);

describe('⌘K group labels', () => {
  it('reads the groups from lib/app-search.ts', () => {
    expect(groups.length).toBeGreaterThan(20);
    expect(groups).toContain('analyticsExperiments');
  });

  for (const locale of ['en', 'es', 'pt']) {
    it(`every search group has a label in ${locale}`, () => {
      const sidebar = (JSON.parse(readFileSync(join(root, `messages/${locale}/common.json`), 'utf8')) as { sidebar: Record<string, string> }).sidebar;
      const missing = groups.map((g) => `group${g.charAt(0).toUpperCase()}${g.slice(1)}`).filter((k) => typeof sidebar[k] !== 'string' || !sidebar[k]);
      expect(missing).toEqual([]);
    });
  }
});
