/**
 * Track — audit log: quién cambió qué, cuándo y por dónde (app, API, MCP,
 * GitHub, Slack, Sentry). Lo escriben lib/track-events (issues, comentarios,
 * proyectos) y las rutas de acceso e integraciones. Lo ven los admins en
 * Track › Ajustes › Audit log, con filtro y export a CSV.
 */
import { getDb } from './db';
import { currentTrackVia, trackVisibleSql, type TrackVia } from './track-access';

export interface AuditInput {
  workspaceId: string;
  actorId: string | null;
  action: string;
  entityType: 'issue' | 'comment' | 'project' | 'access' | 'integration' | 'import' | 'webhook';
  entityId?: string | null;
  entityLabel?: string | null;
  projectId?: string | null;
  data?: Record<string, unknown>;
  via?: TrackVia;
  ip?: string | null;
}

export interface AuditEntry {
  id: string;
  actorId: string | null;
  actorName: string | null;
  actorEmail: string | null;
  actorLabel: string | null;
  via: TrackVia;
  action: string;
  entityType: string;
  entityId: string | null;
  entityLabel: string | null;
  projectId: string | null;
  projectName: string | null;
  /** La persona afectada en los cambios de acceso (sumada, sacada, con otro rol). */
  targetName: string | null;
  data: Record<string, unknown>;
  ip: string | null;
  createdAt: string;
}

async function requestIp(): Promise<string | null> {
  try {
    const { headers } = await import('next/headers');
    const h = await headers();
    return (h.get('x-forwarded-for') ?? '').split(',')[0].trim() || h.get('x-real-ip') || null;
  } catch {
    return null;
  }
}

/** Nunca lanza: el audit no puede romper la operación que registra. */
export async function recordAudit(input: AuditInput): Promise<void> {
  try {
    const ip = input.ip !== undefined ? input.ip : await requestIp();
    await getDb()
      .prepare(
        `INSERT INTO track_audit_log (id, workspace_id, actor_id, via, action, entity_type, entity_id, entity_label, project_id, data, ip)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        crypto.randomUUID(),
        input.workspaceId,
        input.actorId,
        input.via ?? currentTrackVia(),
        input.action,
        input.entityType,
        input.entityId ?? null,
        (input.entityLabel ?? '').slice(0, 300) || null,
        input.projectId ?? null,
        JSON.stringify(input.data ?? {}).slice(0, 8000),
        ip,
      );
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('[track-audit] write failed', err);
  }
}

export interface AuditQuery {
  action?: string | null;
  actorId?: string | null;
  entityType?: string | null;
  q?: string | null;
  /** Días (AAAA-MM-DD, UTC) inclusive. */
  from?: string | null;
  to?: string | null;
  limit?: number;
  offset?: number;
  /** Quién mira: nada de un team privado al que no entra aparece (issues, comentarios ni lo del team mismo). */
  viewerId?: string;
}

export const AUDIT_ACTIONS = [
  'issue.created',
  'issue.updated',
  'issue.deleted',
  'issue.restored',
  'issue.purged',
  'issue.auto_purged',
  'comment.created',
  'comment.updated',
  'comment.deleted',
  'relation.created',
  'relation.deleted',
  'project.created',
  'project.updated',
  'project.deleted',
  'project.visibility',
  'access.member_added',
  'access.member_removed',
  'access.role_changed',
  'project.permissions',
  'access.guest_set',
  'access.guest_removed',
  'integration.connected',
  'integration.updated',
  'integration.disconnected',
  'import.started',
] as const;

export async function listAudit(workspaceId: string, query: AuditQuery = {}): Promise<{ rows: AuditEntry[]; total: number }> {
  const where = ['a.workspace_id = ?'];
  const args: Array<string | number> = [workspaceId];
  if (query.action) {
    where.push('a.action = ?');
    args.push(query.action);
  }
  if (query.entityType) {
    where.push('a.entity_type = ?');
    args.push(query.entityType);
  }
  if (query.actorId) {
    where.push('a.actor_id = ?');
    args.push(query.actorId);
  }
  const day = /^\d{4}-\d{2}-\d{2}$/;
  if (query.from && day.test(query.from)) {
    where.push('a.created_at >= ?');
    args.push(`${query.from} 00:00:00`);
  }
  if (query.to && day.test(query.to)) {
    where.push("a.created_at < datetime(?, '+1 day')");
    args.push(`${query.to} 00:00:00`);
  }
  if (query.q?.trim()) {
    const like = `%${query.q.trim().replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
    where.push("(a.entity_label LIKE ? ESCAPE '\\' OR a.data LIKE ? ESCAPE '\\')");
    args.push(like, like);
  }
  if (query.viewerId) {
    // Nada de un team privado se le muestra a quien no entra, admin o no: ni sus issues y comentarios, ni lo
    // del team mismo (creado, renombrado, quién entró o salió, su visibilidad).
    const v = trackVisibleSql('vp', query.viewerId);
    // El team de la fila: project_id, o el propio team en las filas de tipo "project" (el borrado no lleva project_id).
    const team = "COALESCE(a.project_id, CASE WHEN a.entity_type = 'project' THEN a.entity_id END)";
    // Teams ya borrados que eran privados al borrarse (lo anota lib/track-events): sus filas quedan solo para quien las hizo.
    const gonePrivate = (
      (await getDb()
        .prepare(
          `SELECT DISTINCT entity_id AS id FROM track_audit_log
           WHERE workspace_id = ? AND action = 'project.deleted' AND entity_id IS NOT NULL AND json_extract(data, '$.private') = 1
           LIMIT 500`,
        )
        .all(workspaceId)) as Array<{ id: string }>
    ).map((r) => r.id);
    const goneSql = gonePrivate.length ? `AND (a.actor_id = ? OR ${team} NOT IN (${gonePrivate.map(() => '?').join(', ')}))` : '';
    where.push(`(${team} IS NULL
      OR EXISTS (SELECT 1 FROM track_projects vp WHERE vp.id = ${team} AND ${v.sql})
      OR (a.entity_type NOT IN ('issue', 'comment')
        AND NOT EXISTS (SELECT 1 FROM track_projects gone WHERE gone.id = ${team})
        ${goneSql}))`);
    args.push(...v.args);
    if (gonePrivate.length) args.push(query.viewerId, ...gonePrivate);
  }
  const whereSql = where.join(' AND ');
  const limit = Math.min(Math.max(query.limit ?? 50, 1), 5000);
  const offset = Math.max(query.offset ?? 0, 0);
  const db = getDb();
  const total = ((await db.prepare(`SELECT COUNT(*) AS c FROM track_audit_log a WHERE ${whereSql}`).get(...args)) as { c: number }).c;
  const rows = (await db
    .prepare(
      `SELECT a.*, u.name AS actor_name, u.email AS actor_email, p.name AS project_name,
              COALESCE(NULLIF(tu.name, ''), tu.email) AS target_name
       FROM track_audit_log a
       LEFT JOIN users u ON u.id = a.actor_id
       LEFT JOIN track_projects p ON p.id = a.project_id
       LEFT JOIN users tu ON a.entity_type = 'access' AND tu.id = a.entity_id
       WHERE ${whereSql}
       ORDER BY a.created_at DESC, a.id DESC
       LIMIT ? OFFSET ?`,
    )
    .all(...args, limit, offset)) as Array<{
    id: string;
    actor_id: string | null;
    actor_name: string | null;
    actor_email: string | null;
    actor_label: string | null;
    via: TrackVia;
    action: string;
    entity_type: string;
    entity_id: string | null;
    entity_label: string | null;
    project_id: string | null;
    project_name: string | null;
    target_name: string | null;
    data: string;
    ip: string | null;
    created_at: string;
  }>;
  return {
    total,
    rows: rows.map((r) => {
      let data: Record<string, unknown> = {};
      try {
        data = JSON.parse(r.data) as Record<string, unknown>;
      } catch {
        data = {};
      }
      return {
        id: r.id,
        actorId: r.actor_id,
        actorName: r.actor_name,
        actorEmail: r.actor_email,
        actorLabel: r.actor_label,
        via: r.via,
        action: r.action,
        entityType: r.entity_type,
        entityId: r.entity_id,
        entityLabel: r.entity_label,
        projectId: r.project_id,
        projectName: r.project_name,
        targetName: r.target_name,
        data,
        ip: r.ip,
        createdAt: r.created_at,
      };
    }),
  };
}

/** Quiénes aparecen en el audit log del workspace (para el filtro por persona). */
export async function listAuditActors(workspaceId: string): Promise<Array<{ id: string; name: string }>> {
  const rows = (await getDb()
    .prepare(
      `SELECT DISTINCT a.actor_id AS id, COALESCE(NULLIF(u.name, ''), u.email, a.actor_id) AS name
       FROM track_audit_log a LEFT JOIN users u ON u.id = a.actor_id
       WHERE a.workspace_id = ? AND a.actor_id IS NOT NULL
       ORDER BY name COLLATE NOCASE LIMIT 200`,
    )
    .all(workspaceId)) as Array<{ id: string; name: string }>;
  return rows;
}

/** Celda CSV: neutraliza fórmulas (= + - @) y escapa comillas, comas y saltos. */
export function auditCsvCell(value: string): string {
  const safe = (/^[=+\-@\t\r]/.test(value) ? `'${value}` : value).replace(/"/g, '""');
  return /[",\n\r]/.test(safe) ? `"${safe}"` : safe;
}

export function auditToCsv(rows: AuditEntry[]): string {
  const cols = ['created_at', 'actor', 'via', 'action', 'entity_type', 'entity', 'project', 'member', 'details', 'ip'];
  const lines = [cols.join(',')];
  for (const r of rows) {
    lines.push(
      [
        r.createdAt,
        r.actorEmail ?? r.actorLabel ?? '',
        r.via,
        r.action,
        r.entityType,
        r.entityLabel ?? r.entityId ?? '',
        r.projectName ?? '',
        r.targetName ?? '',
        JSON.stringify(r.data),
        r.ip ?? '',
      ]
        .map((v) => auditCsvCell(String(v)))
        .join(','),
    );
  }
  return `${lines.join('\n')}\n`;
}
