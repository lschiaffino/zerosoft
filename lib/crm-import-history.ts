/**
 * CRM — historial de importaciones CSV (como Contactos › Importar en HubSpot). Server-only.
 *
 * Cada import de lib/crm-import.ts deja una fila en crm_imports (quién, qué
 * objeto, archivo, totales, mensajes y las filas originales con error) y en
 * crm_import_records los registros que creó.
 *
 * Quién ve qué:
 * - El historial lo ve quien puede importar: un admin ve todas las
 *   importaciones del workspace; un miembro, solo las suyas (el archivo de
 *   errores trae filas del CSV de quien importó).
 * - Deshacer borra los registros que la importación creó (no los que
 *   actualizó) y que siguen existiendo. Un admin puede deshacer cualquiera; un
 *   miembro, solo las suyas. En los dos casos solo se borran los registros que
 *   la persona ve (visibilidad de registros, lib/crm-visibility.ts): los demás
 *   quedan y no se cuentan. Los borrados van a la papelera (lib/crm-trash.ts),
 *   recuperables 90 días.
 */
import { getDb, type Db } from './db';
import { activityScopeSql, scopeAnd, type OwnerScope } from './crm-visibility';
import { bulkDeleteCompanies, bulkDeleteContacts, bulkDeleteDeals } from './crm';
import { deleteTicket } from './crm-tickets';
import { trashRecords } from './crm-trash';
import { toCsv } from './crm-report-builder';
import type { ImportErrorRow, ImportRecordEntity } from './crm-import';

export interface ImportHistoryViewer {
  workspaceId: string;
  /** Persona real (no el owner del workspace). */
  personId: string;
  admin: boolean;
  scope: OwnerScope | undefined;
  /** Para la papelera (quién borró). */
  email?: string;
}

export interface ImportHistoryItem {
  id: string;
  entity: string;
  fileName: string;
  mode: string;
  createdAt: string;
  actorName: string;
  total: number;
  created: number;
  updated: number;
  skipped: number;
  /** Mensajes de error y aviso. */
  errors: number;
  /** Filas que no entraron (de las importaciones que lo guardan). */
  failedRows: number;
  undoneAt: string | null;
  undoneCount: number;
  /** Registros que creó, siguen existiendo y quien mira ve. */
  remaining: number;
  canUndo: boolean;
}

interface ImportRow {
  id: string;
  user_id: string;
  entity: string;
  total: number;
  created: number;
  updated: number;
  skipped: number;
  errors: string;
  created_at: string;
  actor_id: string;
  file_name: string;
  mode: string;
  headers: string;
  error_rows: string;
  undone_at: string | null;
  undone_count: number;
}

const TABLE: Record<ImportRecordEntity, 'crm_contacts' | 'crm_companies' | 'crm_deals' | 'crm_tickets' | 'crm_activities'> = {
  contact: 'crm_contacts',
  company: 'crm_companies',
  deal: 'crm_deals',
  ticket: 'crm_tickets',
  activity: 'crm_activities',
};

/**
 * Actividades, tickets y deals primero, después contactos y por último empresas (las asociaciones se van
 * antes que su empresa).
 */
const UNDO_ORDER: ImportRecordEntity[] = ['activity', 'ticket', 'deal', 'contact', 'company'];

function parseList<T>(json: string): T[] {
  try {
    const v = JSON.parse(json) as unknown;
    return Array.isArray(v) ? (v as T[]) : [];
  } catch {
    return [];
  }
}

function canUndoRow(viewer: ImportHistoryViewer, row: Pick<ImportRow, 'actor_id'>): boolean {
  return viewer.admin || (!!row.actor_id && row.actor_id === viewer.personId);
}

/** ' AND ...' que limita las importaciones a las que la persona puede ver. */
function visibleSql(viewer: ImportHistoryViewer): { sql: string; args: string[] } {
  return viewer.admin ? { sql: '', args: [] } : { sql: ' AND i.actor_id = ?', args: [viewer.personId] };
}

function andOf(c: { sql: string; args: string[] }): { sql: string; args: string[] } {
  return c.sql ? { sql: ` AND ${c.sql}`, args: c.args } : { sql: '', args: [] };
}

/** Ids que creó la importación, siguen en el workspace y la persona ve, por entidad. */
async function visibleCreated(
  db: Db,
  viewer: ImportHistoryViewer,
  importIds: string[],
): Promise<Map<string, Record<ImportRecordEntity, string[]>>> {
  const out = new Map<string, Record<ImportRecordEntity, string[]>>();
  if (!importIds.length) return out;
  const ph = importIds.map(() => '?').join(',');
  for (const entity of UNDO_ORDER) {
    const table = TABLE[entity];
    // Una actividad se ve si se ven los registros a los que está asociada (lib/crm-visibility.ts).
    const scope = entity === 'activity' ? andOf(activityScopeSql('r', viewer.scope)) : scopeAnd('r', viewer.scope);
    const rows = (await db
      .prepare(
        `SELECT ir.import_id AS import_id, r.id AS id FROM crm_import_records ir
         JOIN ${table} r ON r.id = ir.record_id AND r.user_id = ?
         WHERE ir.import_id IN (${ph}) AND ir.entity = ?${scope.sql}`,
      )
      .all(viewer.workspaceId, ...importIds, entity, ...scope.args)) as Array<{ import_id: string; id: string }>;
    for (const r of rows) {
      const cur = out.get(r.import_id) ?? { contact: [], company: [], deal: [], ticket: [], activity: [] };
      cur[entity].push(r.id);
      out.set(r.import_id, cur);
    }
  }
  return out;
}

function countOf(rec: Record<ImportRecordEntity, string[]> | undefined): number {
  return rec ? rec.contact.length + rec.company.length + rec.deal.length + rec.ticket.length + rec.activity.length : 0;
}

/** Últimas importaciones CSV que la persona puede ver, de la más nueva a la más vieja. */
export async function listImportHistory(viewer: ImportHistoryViewer, limit = 50, db: Db = getDb()): Promise<ImportHistoryItem[]> {
  const vis = visibleSql(viewer);
  const rows = (await db
    .prepare(
      `SELECT i.*, COALESCE(NULLIF(u.name, ''), u.email, '') AS actor_name FROM crm_imports i
       LEFT JOIN users u ON u.id = i.actor_id
       WHERE i.user_id = ?${vis.sql}
       ORDER BY i.created_at DESC, i.rowid DESC LIMIT ?`,
    )
    .all(viewer.workspaceId, ...vis.args, limit)) as Array<ImportRow & { actor_name: string }>;
  const created = await visibleCreated(db, viewer, rows.map((r) => r.id));
  return rows.map((r) => {
    const remaining = countOf(created.get(r.id));
    const errorRows = parseList<ImportErrorRow>(r.error_rows);
    return {
      id: r.id,
      entity: r.entity,
      fileName: r.file_name,
      mode: r.mode,
      createdAt: r.created_at,
      actorName: r.actor_name,
      total: r.total,
      created: r.created,
      updated: r.updated,
      skipped: r.skipped,
      errors: parseList<string>(r.errors).length,
      failedRows: errorRows.filter((e) => e.row > 0 && !e.imported).length,
      undoneAt: r.undone_at,
      undoneCount: r.undone_count,
      remaining,
      canUndo: remaining > 0 && canUndoRow(viewer, r),
    };
  });
}

async function getVisibleImport(viewer: ImportHistoryViewer, id: string, db: Db): Promise<ImportRow | undefined> {
  const vis = visibleSql(viewer);
  return (await db
    .prepare(`SELECT i.* FROM crm_imports i WHERE i.user_id = ? AND i.id = ?${vis.sql}`)
    .get(viewer.workspaceId, id, ...vis.args)) as ImportRow | undefined;
}

export interface ErrorFileLabels {
  row: string;
  status: string;
  error: string;
  notImported: string;
  importedWithWarnings: string;
}

/**
 * CSV de errores: las columnas del archivo original y, al final, el número de
 * fila, si entró y los motivos. Una importación vieja (sin las filas
 * originales) trae solo fila y motivos. Puro.
 */
export function errorFileCsv(headers: string[], errorRows: ImportErrorRow[], labels: ErrorFileLabels): string {
  const width = Math.max(headers.length, ...errorRows.map((r) => r.cells.length), 0);
  const head = [...Array.from({ length: width }, (_, i) => headers[i] ?? ''), labels.row, labels.status, labels.error];
  const body = errorRows.map((r) => [
    ...Array.from({ length: width }, (_, i) => r.cells[i] ?? ''),
    r.row > 0 ? String(r.row) : '',
    r.imported ? labels.importedWithWarnings : labels.notImported,
    r.messages.join(' | '),
  ]);
  return toCsv(head, body);
}

/** Archivo de errores de una importación que la persona ve; null si no existe o no la ve. */
export async function importErrorFile(
  viewer: ImportHistoryViewer,
  id: string,
  labels: ErrorFileLabels,
  db: Db = getDb(),
): Promise<{ csv: string; fileName: string } | null> {
  const row = await getVisibleImport(viewer, id, db);
  if (!row) return null;
  let errorRows = parseList<ImportErrorRow>(row.error_rows);
  // Importación de antes del historial: solo los mensajes.
  if (!errorRows.length) {
    errorRows = parseList<string>(row.errors).map((m) => {
      const hit = /^Row (\d+): ([\s\S]*)$/.exec(m);
      return { row: hit ? Number(hit[1]) : 0, imported: false, cells: [], messages: [hit ? hit[2] : m] };
    });
  }
  const base = (row.file_name || `${row.entity}-import`).replace(/\.csv$/i, '').replace(/[^\w.-]+/g, '_').slice(0, 80);
  return { csv: errorFileCsv(parseList<string>(row.headers), errorRows, labels), fileName: `${base}-errors.csv` };
}

export type UndoResult = { ok: true; deleted: number } | { ok: false; code: 'not_found' | 'forbidden' };

/**
 * Deshace una importación: manda a la papelera los registros que creó y que
 * la persona ve. Se puede repetir (por ejemplo, después de restaurar alguno).
 */
export async function undoImport(viewer: ImportHistoryViewer, id: string, db: Db = getDb()): Promise<UndoResult> {
  const row = await getVisibleImport(viewer, id, db);
  if (!row) return { ok: false, code: 'not_found' };
  if (!canUndoRow(viewer, row)) return { ok: false, code: 'forbidden' };
  const ids = (await visibleCreated(db, viewer, [id])).get(id);
  let deleted = 0;
  const actor = viewer.email ?? '';
  if (ids) {
    // Las actividades van a la papelera, como al borrarlas del timeline.
    if (ids.activity.length) deleted += await trashRecords(viewer.workspaceId, 'activity', ids.activity, actor, db);
    for (const ticketId of ids.ticket) if (await deleteTicket(viewer.workspaceId, ticketId, actor, db)) deleted++;
    if (ids.deal.length) deleted += await bulkDeleteDeals(viewer.workspaceId, ids.deal, actor);
    if (ids.contact.length) deleted += await bulkDeleteContacts(viewer.workspaceId, ids.contact, actor);
    if (ids.company.length) deleted += await bulkDeleteCompanies(viewer.workspaceId, ids.company, actor);
  }
  await db
    .prepare(
      `UPDATE crm_imports SET undone_at = datetime('now'), undone_by = ?, undone_count = undone_count + ? WHERE id = ? AND user_id = ?`,
    )
    .run(viewer.personId, deleted, id, viewer.workspaceId);
  return { ok: true, deleted };
}
