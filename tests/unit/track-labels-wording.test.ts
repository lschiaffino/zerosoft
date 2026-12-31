import { readFileSync } from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';

/**
 * En español y portugués Track dice "etiqueta(s)", como sus filtros y el costado del issue: antes el alta de
 * issues, ⌘K, los ajustes y los proyectos decían "Labels". Se ignoran los placeholders ({labels}) y los nombres
 * de otros productos (white-label).
 */
function strings(node: unknown, prefix = ''): Array<[string, string]> {
  if (typeof node === 'string') return [[prefix, node]];
  if (!node || typeof node !== 'object') return [];
  return Object.entries(node as Record<string, unknown>).flatMap(([k, v]) => strings(v, prefix ? `${prefix}.${k}` : k));
}

const FILES = ['track', 'trackPlanning'];

describe('Track: etiquetas, no labels, en es y pt', () => {
  for (const locale of ['es', 'pt']) {
    for (const file of FILES) {
      it(`${locale}/${file}.json`, () => {
        const json = JSON.parse(readFileSync(path.join(process.cwd(), 'messages', locale, `${file}.json`), 'utf8'));
        const english = strings(json).filter(([, v]) => /(^|[^-\w])labels?\b/i.test(v.replace(/\{[^}]*\}/g, '')));
        expect(english).toEqual([]);
      });
      // Lo mismo con "ciclo": la lista del workspace decía "Ciclos" y la del team, "Cycles". La medida "cycle time"
      // queda en inglés, como "lead time" al lado.
      it(`${locale}/${file}.json: ciclo, no cycle`, () => {
        const json = JSON.parse(readFileSync(path.join(process.cwd(), 'messages', locale, `${file}.json`), 'utf8'));
        const english = strings(json).filter(([, v]) => /\bcycles?\b(?! time)/i.test(v.replace(/\{[^}]*\}/g, '')));
        expect(english).toEqual([]);
      });
      // Y "equipo": el sidebar dice "Tus equipos" y los filtros, releases y ajustes decían "team". Quedan Microsoft
      // Teams (el producto) y la sintaxis de búsqueda de Shortcut (team:mobile).
      it(`${locale}/${file}.json: equipo, no team`, () => {
        const json = JSON.parse(readFileSync(path.join(process.cwd(), 'messages', locale, `${file}.json`), 'utf8'));
        const english = strings(json).filter(([, v]) => /\bteam(?!:mobile)s?\b|\bsub-teams?\b/i.test(v.replace(/\{[^}]*\}/g, '').replace(/Microsoft Teams|\bTeams\b/g, '')));
        expect(english).toEqual([]);
      });
      // "Proyecto"/"projeto", como el sidebar. Quedan la JQL de Jira (project = ENG) y el evento project.* de webhooks.
      it(`${locale}/${file}.json: proyecto, no project`, () => {
        const json = JSON.parse(readFileSync(path.join(process.cwd(), 'messages', locale, `${file}.json`), 'utf8'));
        const english = strings(json).filter(([, v]) => /\bprojects?\b(?!\s*=|\.\*)/i.test(v.replace(/\{[^}]*\}/g, '')));
        expect(english).toEqual([]);
      });
      if (locale === 'pt') {
        // En portugués algunas pantallas decían "time" (Brasil) y el resto "equipe": queda "equipe". Las medidas
        // "cycle time" y "lead time" son otra cosa.
        it(`pt/${file}.json: equipe, no time`, () => {
          const json = JSON.parse(readFileSync(path.join(process.cwd(), 'messages', locale, `${file}.json`), 'utf8'));
          const mixed = strings(json).filter(([, v]) => /\b(sub-)?times?\b/i.test(v.replace(/\{[^}]*\}/g, '').replace(/\b(cycle|lead) time\b/gi, '')));
          expect(mixed).toEqual([]);
        });
      }
    }
    it(`${locale}/common.json: los grupos de Track en el sidebar`, () => {
      const json = JSON.parse(readFileSync(path.join(process.cwd(), 'messages', locale, 'common.json'), 'utf8'));
      expect(json.sidebar.groupTrackLabels).toBe('Etiquetas');
      expect(json.sidebar.groupTrackCycles).toBe('Ciclos');
    });
  }
});
