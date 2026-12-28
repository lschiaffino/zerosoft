/**
 * CRM — recálculo de las propiedades de cálculo y de rollup. Server-only.
 * Las fórmulas y su SQL viven en lib/crm-calc-shared.ts.
 *
 * Los valores se guardan en el `custom` de cada registro. Los triggers de la
 * migración 20261211_1441_crm_calculated_properties suben la versión del
 * workspace (crm_calc_state.version) ante cualquier cambio de registros,
 * asociaciones, etapas ganadas/perdidas o tipos de cambio, venga de donde
 * venga. Antes de leer (listados, fichas, export) ensureCalcFresh recalcula si
 * la versión no es la última recalculada (`done`), y el cron de cada minuto
 * pasa por los workspaces atrasados que nadie miró.
 *
 * El recálculo es un UPDATE por propiedad que solo escribe las filas cuyo
 * valor cambió (primero los cálculos, después los rollups, que pueden leer un
 * cálculo). `done` se mueve recién al terminar, a la versión que se leyó
 * antes de empezar: quien lee mientras otro recalcula (otra instancia) no ve
 * "al día" antes de tiempo, recalcula él también (es idempotente). Lo que
 * escribe el recálculo sube la versión: se repite hasta que una vuelta queda
 * al día (como mucho 3).
 */
import { getDb, type CrmCustomFieldRow, type Db } from './db';
import { CrmRefError } from './crm-refs';
import {
  calcTable,
  calcValueSql,
  isCalcEntity,
  isComputedField,
  jsonPath,
  parseCalcSpec,
  ROLLUP_TARGETS,
  validateCalcSpec,
  type CalcEntity,
  type CalcSpec,
  type ValueKind,
} from './crm-calc-shared';

const NAME_RE = /^[A-Za-z0-9_-]{1,100}$/;
const MAX_PASSES = 3;

async function listDefs(ws: string, db: Db): Promise<CrmCustomFieldRow[]> {
  return (await db
    .prepare("SELECT * FROM crm_custom_fields WHERE user_id = ? AND entity IN ('contacts', 'companies', 'deals') ORDER BY position ASC, rowid ASC")
    .all(ws)) as CrmCustomFieldRow[];
}

/** Workspace con propiedades calculadas: tiene fila en crm_calc_state (con la versión subida). Sin ninguna, la fila se va. */
export async function syncCalcState(ws: string, db: Db = getDb()): Promise<void> {
  const any = await db.prepare("SELECT 1 FROM crm_custom_fields WHERE user_id = ? AND calc != '' LIMIT 1").get(ws);
  if (any) {
    await db
      .prepare('INSERT INTO crm_calc_state (user_id, version, done) VALUES (?, 1, 0) ON CONFLICT(user_id) DO UPDATE SET version = version + 1')
      .run(ws);
  } else {
    await db.prepare('DELETE FROM crm_calc_state WHERE user_id = ?').run(ws);
  }
}

/**
 * Valida una fórmula nueva o cambiada y devuelve qué guardar: el JSON, el
 * tipo del campo (número, moneda o fecha según lo que da) y sus opciones.
 * `format`: 'currency' con `currency` para mostrar un número como moneda.
 * Lanza CrmRefError con el código del problema.
 */
export async function prepareCalcField(
  ws: string,
  input: { entity: string; name: string; spec: unknown; format?: string; currency?: string },
  db: Db = getDb(),
): Promise<{ calc: string; type: 'number' | 'currency' | 'date'; options: string[] }> {
  if (!isCalcEntity(input.entity)) throw new CrmRefError('calc_entity');
  const spec = parseCalcSpec(input.spec);
  if (!spec) throw new CrmRefError('calc_invalid');
  const defs = (await listDefs(ws, db)).filter((d) => d.name !== input.name || d.entity !== input.entity);
  const res = validateCalcSpec(
    input.entity,
    spec,
    defs.filter((d) => d.entity === input.entity),
    spec.kind === 'rollup' ? defs.filter((d) => d.entity === spec.target) : [],
  );
  if (!res.ok) throw new CrmRefError(res.error);
  if (res.kind === 'date') return { calc: JSON.stringify(spec), type: 'date', options: [] };
  if (input.format === 'currency') {
    const cur = (input.currency ?? '').trim().toUpperCase();
    return { calc: JSON.stringify(spec), type: 'currency', options: [/^[A-Z]{3}$/.test(cur) ? cur : 'USD'] };
  }
  return { calc: JSON.stringify(spec), type: 'number', options: [] };
}

/**
 * Propiedades calculadas válidas del workspace, en el orden del recálculo
 * (cálculos primero). Una que dejó de ser válida (borraron su fuente o le
 * cambiaron el tipo) queda con `sql` null: su valor se borra.
 */
function plan(defs: CrmCustomFieldRow[]): Array<{ entity: CalcEntity; name: string; spec: CalcSpec | null; sql: string | null }> {
  const out: Array<{ entity: CalcEntity; name: string; spec: CalcSpec | null; sql: string | null; order: number }> = [];
  for (const d of defs) {
    if (!isComputedField(d) || !isCalcEntity(d.entity) || !NAME_RE.test(d.name)) continue;
    const entity = d.entity;
    const spec = parseCalcSpec(d.calc);
    let sql: string | null = null;
    if (spec) {
      const others = defs.filter((x) => x.id !== d.id);
      const res = validateCalcSpec(
        entity,
        spec,
        others.filter((x) => x.entity === entity),
        spec.kind === 'rollup' && ROLLUP_TARGETS[entity].includes(spec.target) ? others.filter((x) => x.entity === spec.target) : [],
      );
      if (res.ok) {
        const kind: ValueKind = d.type === 'date' ? 'date' : 'number';
        if (kind === res.kind) sql = calcValueSql(entity, spec, calcTable(entity), kind);
      }
    }
    out.push({ entity, name: d.name, spec, sql, order: spec?.kind === 'rollup' ? 1 : 0 });
  }
  return out.sort((a, b) => a.order - b.order).map(({ order: _o, ...p }) => p);
}

/** Una vuelta de recálculo de todo el workspace. Devuelve cuántas filas cambiaron. */
export async function refreshCalculated(ws: string, db: Db = getDb()): Promise<number> {
  let changed = 0;
  for (const p of plan(await listDefs(ws, db))) {
    const table = calcTable(p.entity);
    const path = jsonPath(p.name);
    const v = p.sql ?? 'NULL';
    const res = await db
      .prepare(
        `UPDATE ${table} SET custom = CASE WHEN (${v}) IS NULL THEN json_remove(custom, ${path}) ELSE json_set(custom, ${path}, (${v})) END
         WHERE user_id = ? AND json_valid(custom) AND (${v}) IS NOT json_extract(custom, ${path})`,
      )
      .run(ws);
    changed += res.changes;
  }
  return changed;
}

const running = new Map<string, Promise<void>>();

/**
 * Si el workspace quedó marcado, recalcula antes de leer. Barato cuando no:
 * una lectura por clave primaria. Nunca lanza (un error deja la marca para
 * la próxima lectura o el cron).
 */
export function ensureCalcFresh(ws: string, db: Db = getDb()): Promise<void> {
  const current = running.get(ws);
  if (current) return current;
  const job = (async () => {
    try {
      for (let pass = 0; pass < MAX_PASSES; pass++) {
        const row = (await db.prepare('SELECT version, done FROM crm_calc_state WHERE user_id = ?').get(ws)) as
          | { version: number; done: number }
          | undefined;
        if (!row || Number(row.done) >= Number(row.version)) return;
        // Si escribe algo, sus propios cambios suben la versión y la próxima vuelta confirma que no cambia más.
        await refreshCalculated(ws, db);
        await db
          .prepare("UPDATE crm_calc_state SET done = max(done, ?), refreshed_at = datetime('now') WHERE user_id = ?")
          .run(Number(row.version), ws);
      }
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error('[crm-calc] refresh failed', err);
    } finally {
      running.delete(ws);
    }
  })();
  running.set(ws, job);
  return job;
}

/** Cron: recalcula los workspaces atrasados que nadie abrió. */
export async function refreshDirtyWorkspaces(opts: { limit?: number; budgetMs?: number } = {}): Promise<number> {
  const db = getDb();
  const start = Date.now();
  const rows = (await db.prepare('SELECT user_id FROM crm_calc_state WHERE done < version LIMIT ?').all(opts.limit ?? 50)) as Array<{ user_id: string }>;
  let n = 0;
  for (const r of rows) {
    if (opts.budgetMs && Date.now() - start > opts.budgetMs) break;
    await ensureCalcFresh(r.user_id, db);
    n++;
  }
  return n;
}

/** Nombres de las propiedades calculadas de un objeto (para que nadie las escriba a mano). */
export async function computedFieldNames(ws: string, entity: string, db: Db = getDb()): Promise<Set<string>> {
  if (!isCalcEntity(entity)) return new Set();
  const rows = (await db
    .prepare("SELECT name FROM crm_custom_fields WHERE user_id = ? AND entity = ? AND calc != ''")
    .all(ws, entity)) as Array<{ name: string }>;
  return new Set(rows.map((r) => r.name));
}
