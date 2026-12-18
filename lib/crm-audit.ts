/**
 * CRM: registro de auditoría del workspace, como el de HubSpot (Settings ›
 * Audit logs): quién exportó, importó, borró en masa o cambió un ajuste del CRM
 * y cuándo. Lo ven y exportan los admins en CRM › Audit log. Una fila por
 * evento; escribir nunca frena la acción original. El historial de cada
 * propiedad sigue en la ficha del registro, y la papelera dice quién borró qué.
 */
import { getDb } from './db';
import type { SessionUser } from './session';

export const CRM_AUDIT_CATEGORIES = ['export', 'import', 'delete', 'settings'] as const;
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
  // Borrado masivo (a la papelera) y borrado definitivo desde la papelera.
  'delete.bulk',
  'delete.purged',
  'settings.general',
  'settings.visibility',
  'settings.field_permissions',
  'settings.pipeline_created',
  'settings.pipeline_updated',
  'settings.pipeline_deleted',
  'settings.property_created',
  'settings.property_updated',
  'settings.property_deleted',
  'settings.property_archived',
  'settings.property_restored',
  'settings.team_created',
  'settings.team_updated',
  'settings.team_deleted',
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

/**
 * Anota un evento. `user` es la sesión (el workspace es `user.id`, la persona
 * `actingUser` si está en uno ajeno). Nunca tira: la auditoría no frena la acción.
 */
export async function logCrmAudit(
  user: SessionUser,
  action: CrmAuditAction,
  args: { entity?: string | null; count?: number | null; target?: string | null; meta?: AuditMeta; headers?: Headers | null } = {},
): Promise<void> {
  try {
    const actor = user.actingUser ?? user;
    const meta = Object.fromEntries(Object.entries(args.meta ?? {}).filter(([, v]) => v !== undefined && v !== null && v !== ''));
    const ip = auditIp(args.headers);
    await getDb()
      .prepare(
        `INSERT INTO crm_audit (id, workspace_id, actor_id, actor_label, action, entity, count, target, meta, ip, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        crypto.randomUUID(),
        user.id,
        actor.id,
        (actor.name?.trim() || actor.email || '').slice(0, 200),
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
