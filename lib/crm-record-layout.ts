/**
 * CRM — ficha de registro configurable (vista por defecto y vistas por
 * equipo). Server-only. Lo puro está en lib/crm-record-layout-shared.ts.
 *
 * Se guarda en crm_record_layouts (kind `record`, una fila por objeto) como
 * `{ default, views }`. La cambian owner y admins (la ruta lo exige). Lo que
 * recibe cada persona pasa por sus permisos por campo: una propiedad
 * personalizada que tiene oculta no aparece en su "Acerca de" aunque la vista
 * la liste.
 */
import { getDb, type Db } from './db';
import { hiddenFieldsFor, type FieldViewer } from './crm-field-perms';
import {
  defaultRecordConfig,
  pickRecordView,
  recordConfigWithoutHidden,
  recordLayoutWithoutHidden,
  sanitizeRecordConfig,
  type RecordLayout,
  type RecordLayoutConfig,
  type RecordLayoutEntity,
} from './crm-record-layout-shared';

const KIND = 'record';

async function customNames(workspaceId: string, entity: RecordLayoutEntity, db: Db): Promise<Set<string>> {
  const rows = (await db
    .prepare('SELECT name FROM crm_custom_fields WHERE user_id = ? AND entity = ?')
    .all(workspaceId, entity)) as Array<{ name: string }>;
  return new Set(rows.map((r) => r.name));
}

async function workspaceTeams(workspaceId: string, db: Db): Promise<Set<string>> {
  const rows = (await db.prepare('SELECT id FROM crm_sales_teams WHERE user_id = ?').all(workspaceId)) as Array<{ id: string }>;
  return new Set(rows.map((r) => r.id));
}

async function workspaceReports(workspaceId: string, db: Db): Promise<Set<string>> {
  const rows = (await db.prepare('SELECT id FROM crm_custom_reports WHERE user_id = ?').all(workspaceId)) as Array<{ id: string }>;
  return new Set(rows.map((r) => r.id));
}

function parse(json: string | null | undefined): unknown {
  try {
    return JSON.parse(json || '{}');
  } catch {
    return {};
  }
}

/** Configuración guardada (o la de por defecto), limpia. Sin filtrar por persona. */
export async function getRecordLayoutConfig(workspaceId: string, entity: RecordLayoutEntity, db: Db = getDb()): Promise<RecordLayoutConfig> {
  const row = (await db
    .prepare("SELECT config FROM crm_record_layouts WHERE user_id = ? AND kind = ? AND entity = ? AND scope = ''")
    .get(workspaceId, KIND, entity)) as { config: string } | undefined;
  if (!row) return defaultRecordConfig(entity);
  const [names, teams] = await Promise.all([customNames(workspaceId, entity, db), workspaceTeams(workspaceId, db)]);
  return sanitizeRecordConfig(entity, parse(row.config), names, teams);
}

/** Guarda la configuración de un objeto (owner/admin: lo controla la ruta). Devuelve lo guardado. */
export async function setRecordLayoutConfig(
  workspaceId: string,
  entity: RecordLayoutEntity,
  input: unknown,
  db: Db = getDb(),
): Promise<RecordLayoutConfig> {
  const [names, teams, reports] = await Promise.all([
    customNames(workspaceId, entity, db),
    workspaceTeams(workspaceId, db),
    workspaceReports(workspaceId, db),
  ]);
  // Una tarjeta de reporte con un reporte que no es de este workspace queda sin reporte.
  const clean = sanitizeRecordConfig(entity, input, names, teams, { reportIds: reports });
  await db
    .prepare(
      `INSERT INTO crm_record_layouts (user_id, kind, entity, scope, config, updated_at) VALUES (?, ?, ?, '', ?, datetime('now'))
       ON CONFLICT(user_id, kind, entity, scope) DO UPDATE SET config = excluded.config, updated_at = excluded.updated_at`,
    )
    .run(workspaceId, KIND, entity, JSON.stringify(clean));
  // Vistas previas de equipo (lib/crm-layouts.ts, scope = id de la vista) de vistas que ya no existen: fuera.
  const ids = clean.views.map((v) => v.id);
  await db
    .prepare(
      `DELETE FROM crm_record_layouts WHERE user_id = ? AND kind = 'preview' AND entity = ? AND scope != ''${ids.length ? ` AND scope NOT IN (${ids.map(() => '?').join(', ')})` : ''}`,
    )
    .run(workspaceId, entity, ...ids);
  return clean;
}

/** Equipos de ventas de la persona. */
async function personTeams(viewer: FieldViewer, db: Db): Promise<Set<string>> {
  const rows = (await db
    .prepare('SELECT team_id FROM crm_sales_team_members WHERE user_id = ? AND person_id = ?')
    .all(viewer.workspaceId, viewer.personId)) as Array<{ team_id: string }>;
  return new Set(rows.map((r) => r.team_id));
}

/** Id de la vista de equipo que le toca a esta persona (null: la de por defecto). Lo usa también la vista previa. */
export async function recordViewIdFor(viewer: FieldViewer, entity: RecordLayoutEntity, db: Db = getDb()): Promise<string | null> {
  const [config, teams] = await Promise.all([getRecordLayoutConfig(viewer.workspaceId, entity, db), personTeams(viewer, db)]);
  return pickRecordView(config, teams).viewId;
}

/** La ficha para esta persona: la vista de su equipo (o la de por defecto), sin sus propiedades ocultas. */
export async function resolveRecordLayout(
  viewer: FieldViewer,
  entity: RecordLayoutEntity,
  db: Db = getDb(),
): Promise<RecordLayout & { viewId: string | null }> {
  const [config, teams, hidden] = await Promise.all([
    getRecordLayoutConfig(viewer.workspaceId, entity, db),
    personTeams(viewer, db),
    hiddenFieldsFor(viewer, entity, db),
  ]);
  const { layout, viewId } = pickRecordView(config, teams);
  return { ...recordLayoutWithoutHidden(layout, hidden), viewId };
}

/** La configuración como la puede ver esta persona en Ajustes: sin sus propiedades ocultas. */
export async function recordLayoutConfigFor(viewer: FieldViewer, entity: RecordLayoutEntity, db: Db = getDb()): Promise<RecordLayoutConfig> {
  const [config, hidden] = await Promise.all([getRecordLayoutConfig(viewer.workspaceId, entity, db), hiddenFieldsFor(viewer, entity, db)]);
  return recordConfigWithoutHidden(config, hidden);
}
