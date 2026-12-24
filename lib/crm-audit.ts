/**
 * CRM: registro de auditoría del workspace, como el de HubSpot (Settings ›
 * Audit logs): quién exportó, importó, borró (en masa o de a uno), editó en
 * masa, fusionó, editó un registro suelto o cambió un ajuste o un workflow del
 * CRM y cuándo, desde la app o por la API (`meta.source`), y qué propiedades
 * cambió un workflow (sin persona: el autor es el workflow). Lo ven y exportan los admins en CRM › Audit log. Una fila por
 * evento; escribir nunca frena la acción original. El historial de cada
 * propiedad sigue en la ficha del registro, y la papelera dice quién borró qué.
 */
import { getDb } from './db';
import type { SessionUser } from './session';
import type { ApiKeyAuth } from './api-auth';

export const CRM_AUDIT_CATEGORIES = ['export', 'import', 'records', 'delete', 'settings'] as const;
export type CrmAuditCategory = (typeof CRM_AUDIT_CATEGORIES)[number];

export const CRM_AUDIT_ACTIONS = [
  // Un archivo bajado: el export completo de Ajustes, "Exportar la vista" o la selección.
  'export.file',
  // Una vista grande pedida por mail (lib/crm-export-jobs.ts).
  'export.emailed',
  // Un CSV o Excel importado, un import desde otro CRM arrancado, un import deshecho.
  'import.file',
  'import.api',
  'import.undone',
  // Registros: edición en masa (una propiedad para muchos), fusión de dos, un lote de la API
  // (crear, editar o upsert) y los registros que un workflow inscribió de una vez.
  'records.bulk_edited',
  'records.merged',
  'records.api_batch',
  'records.workflow_enrolled',
  // Una edición de un registro suelto (ficha, vista previa, tabla, tablero o la API) y los
  // cambios de propiedades que hace un workflow (actualizar, copiar, rotar owner).
  'records.edited',
  'records.workflow_edited',
  // Borrado masivo (a la papelera), borrado de un registro y borrado definitivo desde la papelera.
  'delete.bulk',
  'delete.record',
  'delete.purged',
  'settings.general',
  'settings.visibility',
  // Excepción de acceso de una persona (qué ve, edita y borra; lib/crm-member-access.ts).
  'settings.member_access',
  'settings.field_permissions',
  'settings.pipeline_created',
  'settings.pipeline_updated',
  'settings.pipeline_deleted',
  'settings.property_created',
  'settings.property_updated',
  'settings.property_deleted',
  'settings.property_archived',
  'settings.property_restored',
  // Grupos de propiedades: renombrado o movido, y borrado (sus propiedades pasan a otro grupo o a ninguno).
  'settings.property_group_updated',
  'settings.property_group_deleted',
  'settings.team_created',
  'settings.team_updated',
  'settings.team_deleted',
  'settings.workflow_created',
  'settings.workflow_updated',
  'settings.workflow_deleted',
  'settings.workflow_enabled',
  'settings.workflow_disabled',
  'settings.hubspot_connected',
  'settings.hubspot_disconnected',
] as const;
export type CrmAuditAction = (typeof CRM_AUDIT_ACTIONS)[number];

/** Retención: un año. */
export const CRM_AUDIT_RETENTION_DAYS = 365;

export interface CrmAuditEntry {
  id: string;
  workspace_id: string;
  actor_id: string | null;
  actor_label: string;
  action: CrmAuditAction;
  /** Objeto afectado: contacts, companies, deals, activities, leads, tickets, products, quotes, object… */
  entity: string | null;
  /** Cuántos registros (export, import, borrado); null en ajustes. */
  count: number | null;
  /** Nombre de lo que cambió: el pipeline, la propiedad, el equipo, el archivo o el objeto propio. */
  target: string;
  /** Datos chicos para el detalle (formato, tipo de export, creados/actualizados…), en JSON. */
  meta: string;
  ip: string | null;
  created_at: string;
}

export function auditCategory(action: string): CrmAuditCategory | null {
  const c = action.split('.')[0];
  return (CRM_AUDIT_CATEGORIES as readonly string[]).includes(c) ? (c as CrmAuditCategory) : null;
}

/** Objeto para el registro: los objetos propios (`obj:<id>`) van como 'object'. */
export function auditEntity(entity: string | null | undefined): string | null {
  if (!entity) return null;
  return entity.startsWith('obj:') ? 'object' : entity;
}

/** IP de quien hace el request (detrás de Vercel: x-forwarded-for). */
export function auditIp(headers: Headers | null | undefined): string | null {
  if (!headers) return null;
  const fwd = headers.get('x-forwarded-for');
  if (fwd) return fwd.split(',')[0]?.trim() || null;
  return headers.get('x-real-ip');
}

export type AuditMeta = Record<string, string | number | boolean | null | undefined>;

type AuditArgs = { entity?: string | null; count?: number | null; target?: string | null; meta?: AuditMeta; headers?: Headers | null };

async function insertAudit(workspaceId: string, actor: { id: string | null; label: string }, action: CrmAuditAction, args: AuditArgs): Promise<void> {
  try {
    const meta = Object.fromEntries(Object.entries(args.meta ?? {}).filter(([, v]) => v !== undefined && v !== null && v !== ''));
    const ip = auditIp(args.headers);
    await getDb()
      .prepare(
        `INSERT INTO crm_audit (id, workspace_id, actor_id, actor_label, action, entity, count, target, meta, ip, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        crypto.randomUUID(),
        workspaceId,
        actor.id,
        actor.label.slice(0, 200),
        action,
        args.entity ? args.entity.slice(0, 60) : null,
        typeof args.count === 'number' && Number.isFinite(args.count) ? Math.max(0, Math.round(args.count)) : null,
        (args.target ?? '').slice(0, 300),
        JSON.stringify(meta).slice(0, 2000),
        ip ? ip.slice(0, 64) : null,
        new Date().toISOString(),
      );
  } catch {
    /* la auditoría no frena la acción */
  }
}

/**
 * Anota un evento. `user` es la sesión (el workspace es `user.id`, la persona
 * `actingUser` si está en uno ajeno). Nunca tira: la auditoría no frena la acción.
 */
export async function logCrmAudit(user: SessionUser, action: CrmAuditAction, args: AuditArgs = {}): Promise<void> {
  const actor = user.actingUser ?? user;
  await insertAudit(user.id, { id: actor.id, label: actor.name?.trim() || actor.email || '' }, action, args);
}

/**
 * Lo mismo para un cambio hecho con una API key: la persona es quien creó la key
 * (la key actúa como ella) y el evento queda marcado como de la API (`meta.source`).
 */
export async function logCrmAuditApi(auth: ApiKeyAuth, action: CrmAuditAction, args: AuditArgs = {}): Promise<void> {
  let label = '';
  try {
    const row = (await getDb().prepare('SELECT name, email FROM users WHERE id = ?').get(auth.personId)) as { name: string | null; email: string } | undefined;
    label = row?.name?.trim() || row?.email || '';
  } catch {
    /* sin nombre: queda el id */
  }
  await insertAudit(auth.user.id, { id: auth.personId, label }, action, { ...args, meta: { ...args.meta, source: 'api' } });
}

const NAME_SQL: Record<AuditRecordKind, string> = {
  contact: "SELECT COALESCE(NULLIF(TRIM(COALESCE(first_name, '') || ' ' || COALESCE(last_name, '')), ''), email, '') AS name FROM crm_contacts WHERE id = ? AND user_id = ?",
  company: 'SELECT name FROM crm_companies WHERE id = ? AND user_id = ?',
  deal: 'SELECT name FROM crm_deals WHERE id = ? AND user_id = ?',
  lead: 'SELECT name FROM crm_leads WHERE id = ? AND user_id = ?',
  ticket: 'SELECT name FROM crm_tickets WHERE id = ? AND user_id = ?',
  workflow: 'SELECT name FROM crm_workflows WHERE id = ? AND user_id = ?',
};
export type AuditRecordKind = 'contact' | 'company' | 'deal' | 'lead' | 'ticket' | 'workflow';

/** Nombre de un registro del workspace para el evento (se lee antes de borrarlo); '' si no está. */
export async function auditRecordName(workspaceId: string, kind: AuditRecordKind, id: string): Promise<string> {
  try {
    const row = (await getDb().prepare(NAME_SQL[kind]).get(id, workspaceId)) as { name: string | null } | undefined;
    return row?.name ?? '';
  } catch {
    return '';
  }
}

/**
 * Edición en masa de una propiedad: la de fábrica va en `meta.field` (el registro la nombra
 * traducida) y la propia, además, con su nombre de hoy en `target`. Sin registros tocados, nada.
 */
export async function logBulkEdit(
  user: SessionUser,
  entity: 'contacts' | 'companies' | 'deals',
  field: string,
  count: number,
  headers?: Headers | null,
): Promise<void> {
  if (!count) return;
  let target = '';
  if (field.startsWith('custom:')) {
    try {
      const row = (await getDb()
        .prepare('SELECT label, name FROM crm_custom_fields WHERE user_id = ? AND entity = ? AND name = ?')
        .get(user.id, entity, field.slice(7))) as { label: string | null; name: string } | undefined;
      target = row?.label || row?.name || field.slice(7);
    } catch {
      target = field.slice(7);
    }
  }
  await logCrmAudit(user, 'records.bulk_edited', { entity, count, target, meta: { field }, headers });
}

// ---------- Ediciones de un registro y cambios de un workflow ----------

export type EditedKind = 'contact' | 'company' | 'deal' | 'lead' | 'ticket';
type EditedEntity = 'contacts' | 'companies' | 'deals' | 'leads' | 'tickets';
const EDIT_ENTITY: Record<EditedKind, EditedEntity> = { contact: 'contacts', company: 'companies', deal: 'deals', lead: 'leads', ticket: 'tickets' };
/** El orden en el tablero no es una propiedad: moverse de lugar en la columna no se anota. */
const NOT_PROPERTIES = new Set(['position', 'beforeId']);

function auditValue(v: unknown): string {
  if (v === null || v === undefined) return '';
  return typeof v === 'object' ? JSON.stringify(v) : String(v);
}

function customOf(raw: unknown): Record<string, unknown> {
  try {
    const v = typeof raw === 'string' ? (JSON.parse(raw || '{}') as unknown) : raw;
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/**
 * Las propiedades que de verdad cambió una edición: de las claves del pedido (camelCase de la API),
 * las que tienen columna y cambiaron de valor, y de `custom` cada clave propia que cambió
 * (`custom:<nombre>`). Lo que no es una columna (asociaciones, emails extra) no cuenta.
 */
export function editedProperties(before: Record<string, unknown>, after: Record<string, unknown>, keys: Iterable<string>): string[] {
  const out: string[] = [];
  for (const key of new Set(keys)) {
    if (NOT_PROPERTIES.has(key)) continue;
    if (key === 'custom') {
      const a = customOf(before.custom);
      const b = customOf(after.custom);
      for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) if (auditValue(a[k]) !== auditValue(b[k])) out.push(`custom:${k}`);
      continue;
    }
    const col = key.replace(/[A-Z]/g, (m) => `_${m.toLowerCase()}`);
    if (!(col in before) || !(col in after)) continue;
    if (auditValue(before[col]) !== auditValue(after[col])) out.push(key);
  }
  return out;
}

/** Nombre de hoy de las propiedades propias (`custom:<nombre>`), para que el registro las nombre como la ficha. */
async function customLabels(workspaceId: string, entity: EditedEntity, props: string[]): Promise<Record<string, string>> {
  const names = props.filter((p) => p.startsWith('custom:')).map((p) => p.slice(7));
  if (!names.length) return {};
  try {
    const rows = (await getDb()
      .prepare(`SELECT name, label FROM crm_custom_fields WHERE user_id = ? AND entity = ? AND name IN (${names.map(() => '?').join(',')})`)
      .all(workspaceId, entity, ...names)) as Array<{ name: string; label: string | null }>;
    return Object.fromEntries(rows.filter((r) => r.label).map((r) => [r.name, r.label!]));
  } catch {
    return {};
  }
}

const EDIT_TABLE: Record<EditedKind, string> = { contact: 'crm_contacts', company: 'crm_companies', deal: 'crm_deals', lead: 'crm_leads', ticket: 'crm_tickets' };

/** La fila del registro antes de editarlo (para comparar después); null si no está en el workspace. */
export async function recordBeforeEdit(workspaceId: string, kind: EditedKind, id: string): Promise<Record<string, unknown> | null> {
  try {
    return ((await getDb().prepare(`SELECT * FROM ${EDIT_TABLE[kind]} WHERE id = ? AND user_id = ?`).get(id, workspaceId)) as Record<string, unknown> | undefined) ?? null;
  } catch {
    return null;
  }
}

/** Los datos del evento de una edición (o null si nada cambió): las propiedades en `meta.fields`, el nombre del registro en `target`. */
async function recordEditArgs(
  workspaceId: string,
  kind: EditedKind,
  before: object,
  after: object,
  keys: Iterable<string>,
  headers?: Headers | null,
): Promise<AuditArgs | null> {
  const b = before as Record<string, unknown>;
  const props = editedProperties(b, after as Record<string, unknown>, keys);
  if (!props.length) return null;
  const labels = await customLabels(workspaceId, EDIT_ENTITY[kind], props);
  const id = String(b.id ?? '');
  return {
    entity: EDIT_ENTITY[kind],
    count: 1,
    target: id ? await auditRecordName(workspaceId, kind, id) : '',
    meta: { fields: props.join(','), labels: Object.keys(labels).length ? JSON.stringify(labels) : undefined, recordId: id || undefined },
    headers,
  };
}

/**
 * Una edición de un registro suelto desde la app (ficha, vista previa, tabla o tablero): una fila con
 * las propiedades que cambiaron, como HubSpot anota los cambios de un registro. Sin cambios, nada.
 */
export async function logRecordEdit(
  user: SessionUser,
  kind: EditedKind,
  before: object,
  after: object,
  keys: Iterable<string>,
  headers?: Headers | null,
): Promise<void> {
  const args = await recordEditArgs(user.id, kind, before, after, keys, headers);
  if (args) await logCrmAudit(user, 'records.edited', args);
}

/** Lo mismo para una edición por la API: a nombre de quien creó la key, marcada como de la API. */
export async function logRecordEditApi(
  auth: ApiKeyAuth,
  kind: EditedKind,
  before: object,
  after: object,
  keys: Iterable<string>,
  headers?: Headers | null,
): Promise<void> {
  const args = await recordEditArgs(auth.user.id, kind, before, after, keys, headers);
  if (args) await logCrmAuditApi(auth, 'records.edited', args);
}

/**
 * Propiedades que cambió un workflow (actualizar, copiar un valor, rotar el owner): el workflow es
 * quien lo hizo (sin persona) y `target` su nombre. `field` es la clave de la API o `custom:<nombre>`;
 * con un solo registro, su nombre va en el detalle.
 */
export async function logWorkflowEdit(
  workspaceId: string,
  workflowId: string,
  kind: EditedKind,
  field: string,
  recordIds: string[],
): Promise<void> {
  if (!recordIds.length || !field) return;
  const key = field.startsWith('custom.') ? `custom:${field.slice(7)}` : field;
  const labels = await customLabels(workspaceId, EDIT_ENTITY[kind], [key]);
  await insertAudit(workspaceId, { id: null, label: '' }, 'records.workflow_edited', {
    entity: EDIT_ENTITY[kind],
    count: recordIds.length,
    target: await auditRecordName(workspaceId, 'workflow', workflowId),
    meta: {
      fields: key,
      labels: Object.keys(labels).length ? JSON.stringify(labels) : undefined,
      workflowId,
      record: recordIds.length === 1 ? await auditRecordName(workspaceId, kind, recordIds[0]) : undefined,
      recordId: recordIds.length === 1 ? recordIds[0] : undefined,
    },
  });
}

export interface CrmAuditFilters {
  from?: string | null;
  to?: string | null;
  actorId?: string | null;
  /** Una categoría (export, import, delete, settings) o una acción exacta. */
  action?: string | null;
  /** Cursor: `created_at|id` del último de la página anterior. */
  before?: string | null;
  limit?: number;
}

export async function listCrmAudit(workspaceId: string, f: CrmAuditFilters = {}): Promise<CrmAuditEntry[]> {
  const where = ['workspace_id = ?'];
  const args: Array<string | number> = [workspaceId];
  const since = new Date(Date.now() - CRM_AUDIT_RETENTION_DAYS * 86_400_000).toISOString();
  where.push('created_at >= ?');
  args.push(f.from && f.from > since ? f.from : since);
  if (f.to) {
    where.push('created_at <= ?');
    args.push(f.to);
  }
  if (f.actorId) {
    where.push('actor_id = ?');
    args.push(f.actorId);
  }
  if (f.action) {
    if ((CRM_AUDIT_ACTIONS as readonly string[]).includes(f.action)) {
      where.push('action = ?');
      args.push(f.action);
    } else if ((CRM_AUDIT_CATEGORIES as readonly string[]).includes(f.action)) {
      where.push('action LIKE ?');
      args.push(`${f.action}.%`);
    }
  }
  if (f.before) {
    const [at, id] = f.before.split('|');
    if (at && id) {
      where.push('(created_at < ? OR (created_at = ? AND id < ?))');
      args.push(at, at, id);
    } else if (at) {
      where.push('created_at < ?');
      args.push(at);
    }
  }
  const limit = Math.min(Math.max(f.limit ?? 50, 1), 5000);
  return (await getDb()
    .prepare(`SELECT * FROM crm_audit WHERE ${where.join(' AND ')} ORDER BY created_at DESC, id DESC LIMIT ?`)
    .all(...args, limit)) as CrmAuditEntry[];
}

/** Cursor para la página siguiente, o null si no hay más. */
export function nextCursor(rows: CrmAuditEntry[], limit: number): string | null {
  const last = rows[rows.length - 1];
  return rows.length === limit && last ? `${last.created_at}|${last.id}` : null;
}

/** Personas que aparecen en el registro (para el filtro), con su último nombre. */
export async function listCrmAuditActors(workspaceId: string): Promise<Array<{ id: string; label: string }>> {
  const rows = (await getDb()
    .prepare(
      `SELECT actor_id AS id, actor_label AS label, MAX(created_at) AS last FROM crm_audit
       WHERE workspace_id = ? AND actor_id IS NOT NULL GROUP BY actor_id ORDER BY label`,
    )
    .all(workspaceId)) as Array<{ id: string; label: string }>;
  return rows.map((r) => ({ id: r.id, label: r.label || r.id }));
}

/** Borra lo que pasó la retención (lo llama el cron). */
export async function pruneCrmAudit(now = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - CRM_AUDIT_RETENTION_DAYS * 86_400_000).toISOString();
  const res = await getDb().prepare('DELETE FROM crm_audit WHERE created_at < ?').run(cutoff);
  return res.changes;
}

export function parseAuditMeta(meta: string | null | undefined): AuditMeta {
  try {
    const v = JSON.parse(meta || '{}') as unknown;
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as AuditMeta) : {};
  } catch {
    return {};
  }
}

function csvCell(v: string | number | null | undefined): string {
  const s = String(v ?? '');
  // Fórmulas en planillas: un prefijo neutro para =, +, - y @.
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** CSV del registro: una fila por evento, con la descripción ya escrita en el idioma de quien exporta. */
export function crmAuditToCsv(rows: CrmAuditEntry[], describe: (r: CrmAuditEntry) => string, categoryLabel: (r: CrmAuditEntry) => string): string {
  const head = ['created_at', 'actor', 'actor_id', 'category', 'action', 'description', 'object', 'count', 'target', 'ip'];
  const lines = rows.map((r) =>
    [r.created_at, r.actor_label, r.actor_id, categoryLabel(r), r.action, describe(r), r.entity, r.count, r.target, r.ip].map(csvCell).join(','),
  );
  return [head.join(','), ...lines].join('\n') + '\n';
}

/** Fecha del filtro (YYYY-MM-DD o ISO) a ISO; con fecha sola, el día entero. */
export function auditDateParam(v: string | null | undefined, endOfDay = false): string | null {
  if (!v) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return `${v}${endOfDay ? 'T23:59:59.999Z' : 'T00:00:00.000Z'}`;
  const t = Date.parse(v);
  return Number.isNaN(t) ? null : new Date(t).toISOString();
}
