/**
 * Cohortes dentro de cohortes: carga las definiciones que una cohorte usa
 * adentro (y las que usan esas, hasta COHORT_NESTING_MAX_DEPTH niveles) para
 * que cohortSql arme una sola subconsulta.
 */
import { getDb } from '../db';
import { cohortDefinitionSchema, type CohortDefinition } from './types';
import { COHORT_NESTING_MAX_DEPTH, cohortNestingError, cohortRefIds, cohortSql, type Frag } from './sql-build';

/** Tope de cohortes leídas por consulta. */
const MAX_LOADED = 50;

function parseDefinition(raw: string): CohortDefinition | null {
  try {
    const d = cohortDefinitionSchema.safeParse(JSON.parse(raw));
    return d.success ? d.data : null;
  } catch {
    return null;
  }
}

/**
 * Definiciones de las cohortes que `def` usa, del mismo proyecto. Las que no
 * existen (o son de otro proyecto) no aparecen en el mapa.
 */
export async function loadCohortRefs(projectId: string, def: CohortDefinition, known?: ReadonlyMap<string, CohortDefinition>): Promise<Map<string, CohortDefinition>> {
  const out = new Map<string, CohortDefinition>();
  let pending = cohortRefIds(def);
  for (let depth = 0; depth < COHORT_NESTING_MAX_DEPTH && pending.length && out.size < MAX_LOADED; depth++) {
    const ask = pending.filter((id) => !out.has(id)).slice(0, MAX_LOADED - out.size);
    const missing = ask.filter((id) => !known?.has(id));
    for (const id of ask) {
      const d = known?.get(id);
      if (d) out.set(id, d);
    }
    if (missing.length) {
      const rows = (await getDb()
        .prepare(`SELECT id, definition FROM analytics_cohorts WHERE project_id = ? AND id IN (${missing.map(() => '?').join(',')})`)
        .all(projectId, ...missing)) as Array<{ id: string; definition: string }>;
      for (const r of rows) {
        const d = parseDefinition(String(r.definition ?? '{}'));
        if (d) out.set(String(r.id), d);
      }
    }
    pending = ask.flatMap((id) => (out.has(id) ? cohortRefIds(out.get(id)!) : [])).filter((id) => !out.has(id));
  }
  return out;
}

/** Subconsulta de personas de una cohorte, con sus cohortes de adentro resueltas. */
export async function cohortSqlFor(projectId: string, def: CohortDefinition, now: number, cohortId?: string, known?: ReadonlyMap<string, CohortDefinition>): Promise<Frag> {
  const refs = cohortRefIds(def).length ? await loadCohortRefs(projectId, def, known) : new Map<string, CohortDefinition>();
  return cohortSql(projectId, def, now, cohortId, refs);
}

/** Antes de guardar: que las cohortes de adentro existan y no formen un ciclo. */
export async function checkCohortNesting(projectId: string, selfId: string | null, def: CohortDefinition): Promise<'cohort_not_found' | 'cohort_cycle' | 'cohort_too_deep' | null> {
  if (!cohortRefIds(def).length) return null;
  return cohortNestingError(selfId, def, await loadCohortRefs(projectId, def));
}
