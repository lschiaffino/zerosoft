/**
 * Track — la línea de detalle de cada entrada del audit log (Ajustes › Audit
 * log): la persona afectada en los cambios de acceso, el antes → después de un
 * issue, el rol nuevo, la relación con otro issue, los permisos del team. Sin
 * dependencias de servidor: la usa el componente y la prueban los tests.
 */

/** Acciones que se pueden filtrar (las mismas que escribe el servidor, lib/track-audit). */
export const AUDIT_FILTER_ACTIONS = [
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

/** Claves de `data` que se muestran, con su nombre traducido (track.audit.detail.*). */
export const AUDIT_DETAIL_KEYS = [
  'role',
  'relation',
  'related',
  'withReplies',
  'withSubIssues',
  'visibility',
  'source',
  'excerpt',
  'linked',
  'settings',
  'labels',
  'templates',
  'members',
  'projects',
  'count',
] as const;

/** Valores con traducción (track.audit.values.*): roles, tipos de relación, visibilidad, permisos. */
export const AUDIT_VALUE_KEYS = ['owner', 'member', 'members', 'owners', 'blocks', 'related', 'duplicates', 'private', 'workspace'] as const;

export interface AuditDetailInput {
  action: string;
  data: Record<string, unknown> | null | undefined;
  targetName?: string | null;
}

/** `t` recibe claves relativas a `track` (audit.detail.role, audit.values.owner…). */
export function describeAuditData(entry: AuditDetailInput, t: (key: string) => string): string {
  const value = (v: unknown) => {
    const str = v === null || v === undefined || v === '' ? '∅' : String(v);
    return (AUDIT_VALUE_KEYS as readonly string[]).includes(str) ? t(`audit.values.${str}`) : str;
  };
  const parts: string[] = [];
  if (entry.targetName) parts.push(`${t('audit.detail.member')}: ${entry.targetName}`);
  for (const [k, v] of Object.entries(entry.data ?? {})) {
    if (v && typeof v === 'object' && 'from' in (v as object) && 'to' in (v as object)) {
      const d = v as { from: unknown; to: unknown };
      parts.push(`${k}: ${value(d.from)} → ${value(d.to)}`);
    } else if ((AUDIT_DETAIL_KEYS as readonly string[]).includes(k)) {
      // En un import el origen ya es el nombre de la entrada.
      if (k === 'source' && entry.action === 'import.started') continue;
      parts.push(`${t(`audit.detail.${k}`)}: ${value(v)}`);
    }
  }
  return parts.join(' · ').slice(0, 300);
}
