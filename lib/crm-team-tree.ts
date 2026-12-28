/**
 * Equipos anidados (equipo padre / subequipos), como HubSpot: "los equipos
 * padre ven todo lo que es de los equipos de abajo; un subequipo no ve lo del
 * padre". La jerarquía vive en workspace_groups.parent_id (Ajustes › Equipos)
 * y el CRM la lee sobre sus equipos de venta (crm_sales_teams, mismo id).
 *
 * Reglas (las prueban tests/unit/crm-team-hierarchy.test.ts):
 * - Visibilidad "del equipo": quien está en un equipo ve los registros de los
 *   miembros de ese equipo y de todos sus subequipos, a cualquier profundidad.
 *   Nunca los del padre ni los de equipos hermanos.
 * - Permisos por campo: una restricción para un equipo alcanza también a los
 *   miembros de sus subequipos (gana la más estricta). La de un subequipo no
 *   sube al padre.
 * - Solo cuentan los eslabones que son equipos de venta del CRM: un equipo
 *   del directorio que no se usa en el CRM corta la cadena (nunca abre
 *   visibilidad que el admin no eligió para el CRM).
 *
 * Las funciones puras están en lib/crm-team-tree-shared.ts (también las usa la UI).
 */
import { getDb, type Db } from './db';
import { withAncestors, withDescendants } from './crm-team-tree-shared';

export { depthOf, treeOrder, withAncestors, withDescendants, wouldCycle, type TeamParents } from './crm-team-tree-shared';

// ---------- Server ----------

/**
 * Padres de los equipos de venta del CRM del workspace. Un padre que no es
 * equipo de venta del mismo workspace cuenta como sin padre.
 */
export async function salesTeamParents(workspaceId: string, db: Db = getDb()): Promise<Map<string, string | null>> {
  let rows: Array<{ id: string; parent_id: string | null }>;
  try {
    rows = (await db
      .prepare(
        `SELECT t.id, g.parent_id FROM crm_sales_teams t
         LEFT JOIN workspace_groups g ON g.id = t.id AND g.workspace_id = t.user_id
         WHERE t.user_id = ?`,
      )
      .all(workspaceId)) as Array<{ id: string; parent_id: string | null }>;
  } catch (err) {
    // Base sin la columna todavía: sin jerarquía.
    if (!/no such column|no such table/i.test(String(err))) throw err;
    rows = (await db.prepare('SELECT id, NULL AS parent_id FROM crm_sales_teams WHERE user_id = ?').all(workspaceId)) as typeof rows;
  }
  const ids = new Set(rows.map((r) => r.id));
  return new Map(rows.map((r) => [r.id, r.parent_id && ids.has(r.parent_id) && r.parent_id !== r.id ? r.parent_id : null]));
}

/** Equipos de venta de los que la persona es miembro directo. */
export async function ownSalesTeamIds(workspaceId: string, personId: string, db: Db = getDb()): Promise<string[]> {
  const rows = (await db
    .prepare('SELECT team_id FROM crm_sales_team_members WHERE user_id = ? AND person_id = ?')
    .all(workspaceId, personId)) as Array<{ team_id: string }>;
  return rows.map((r) => r.team_id);
}

/** Equipos cuyos registros ve la persona con visibilidad "del equipo": los suyos y sus subequipos. */
export async function visibleSalesTeamIds(workspaceId: string, personId: string, db: Db = getDb()): Promise<string[]> {
  const own = await ownSalesTeamIds(workspaceId, personId, db);
  if (!own.length) return [];
  return [...withDescendants(own, await salesTeamParents(workspaceId, db))];
}

/** Equipos cuyas restricciones (permisos por campo) alcanzan a la persona: los suyos y sus ancestros. */
export async function governingSalesTeamIds(workspaceId: string, personId: string, db: Db = getDb()): Promise<string[]> {
  const own = await ownSalesTeamIds(workspaceId, personId, db);
  if (!own.length) return [];
  return [...withAncestors(own, await salesTeamParents(workspaceId, db))];
}
