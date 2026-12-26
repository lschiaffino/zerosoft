import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';

/**
 * Un issue borrado (lib/track-trash.ts) sigue en la tabla 30 días. Para que no aparezca en ninguna lista, tablero,
 * búsqueda, conteo, API ni aviso, todas las consultas leen la vista `track_issues_live` (los vivos) y no la tabla.
 *
 * Esta prueba cuenta las lecturas de la tabla `track_issues` en el código: solo pueden estar donde hace falta
 * contar también los borrados. Si falla con una consulta nueva: leé de `track_issues_live`. Solo si de verdad
 * tiene que ver los borrados, sumala acá con el motivo.
 */
const ALLOWED: Record<string, { reads: number; why: string }> = {
  'lib/track-trash.ts': { reads: 5, why: 'la papelera: listar, restaurar, borrar del todo y purgar lo borrado' },
  'lib/track-trash-lookup.ts': { reads: 1, why: 'la página de un issue borrado: lo busca en la papelera para decir que se puede restaurar' },
  'lib/track-data.ts': {
    reads: 9,
    why: 'identificadores en uso (el próximo número, renombrar la clave del team, mover de team), borrar un team con sus archivos, y el árbol que se borra',
  },
  'lib/track-import.ts': { reads: 3, why: 'identificadores y status en uso, también por issues borrados' },
  'lib/track-auto-cycles.ts': { reads: 2, why: 'un cycle con issues borrados no se elimina: al restaurarlos vuelven a su cycle' },
  'lib/track-duplicates.ts': { reads: 1, why: 'un status con issues borrados no se elimina' },
  'lib/track-access.ts': { reads: 1, why: 'al hacer privado un team se sacan las suscripciones de todos sus issues, también los borrados' },
};

const READ = /(?<!DELETE )\b(?:FROM|JOIN)\s+track_issues\b(?!_)/g;
const ROOTS = ['lib', 'app', 'components', 'ee'];

function walk(dir: string, out: string[] = []): string[] {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      // Las migraciones crean la tabla, la vista y sus índices.
      if (full === path.join('lib', 'schema')) continue;
      walk(full, out);
    } else if (/\.(ts|tsx|mjs)$/.test(entry.name)) out.push(full);
  }
  return out;
}

describe('Track: los issues borrados no salen en ninguna consulta', () => {
  it('solo los archivos de la lista leen la tabla track_issues; el resto lee track_issues_live', () => {
    const found: Record<string, number> = {};
    for (const root of ROOTS) {
      for (const file of walk(root)) {
        const n = (fs.readFileSync(file, 'utf8').match(READ) ?? []).length;
        if (n) found[file.split(path.sep).join('/')] = n;
      }
    }
    const expected = Object.fromEntries(Object.entries(ALLOWED).map(([file, v]) => [file, v.reads]));
    expect(found).toEqual(expected);
  });

  it('la vista existe en la migración y solo deja pasar los vivos', () => {
    const sql = fs.readFileSync('lib/schema/migration-files/20261226_0715_track_issue_soft_delete.ts', 'utf8');
    expect(sql).toContain('CREATE VIEW IF NOT EXISTS track_issues_live AS SELECT * FROM track_issues WHERE deleted_at IS NULL');
    // El índice es parcial: crear la columna y el índice no escribe sobre los issues que ya existen.
    expect(sql).toMatch(/CREATE INDEX IF NOT EXISTS idx_track_issues_deleted ON track_issues\(project_id, deleted_at\) WHERE deleted_at IS NOT NULL/);
    expect(sql).not.toMatch(/\bUPDATE\b/);
  });
});
