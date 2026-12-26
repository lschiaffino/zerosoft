/**
 * Orden de foco de My issues › Assigned, como Linear: lo urgente, lo que
 * tiene un SLA corriendo, lo que frena a otros, lo del cycle en curso, el
 * resto de lo activo, el backlog y lo terminado. Cada issue cae en el primer
 * grupo que le corresponde. `focusKey` (para agrupar lo cargado) y
 * `focusSql` (para ordenar y contar en la base) dicen lo mismo.
 */

export const FOCUS_KEYS = ['urgent', 'sla', 'blocking', 'cycle', 'active', 'backlog', 'done'] as const;
export type FocusKey = (typeof FOCUS_KEYS)[number];

export interface FocusIssue {
  priority: string;
  status_category?: string | null;
  /** SLA abierto del issue. */
  sla_due_at?: string | null;
  /** 1 si bloquea a un issue abierto. */
  blocking?: number | boolean | null;
  cycle_id?: string | null;
  cycle_start_at?: string | null;
  cycle_end_at?: string | null;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Grupo de foco de un issue; `today` es el día local de quien mira (YYYY-MM-DD). */
export function focusKey(issue: FocusIssue, today: string): FocusKey {
  const category = issue.status_category ?? '';
  if (category === 'done' || category === 'cancelled') return 'done';
  if (issue.priority === 'urgent') return 'urgent';
  if (issue.sla_due_at) return 'sla';
  if (issue.blocking) return 'blocking';
  if (
    issue.cycle_id &&
    issue.cycle_start_at &&
    issue.cycle_end_at &&
    issue.cycle_start_at.slice(0, 10) <= today &&
    issue.cycle_end_at.slice(0, 10) >= today
  ) {
    return 'cycle';
  }
  if (category === 'backlog') return 'backlog';
  return 'active';
}

/** ¿El issue `i` bloquea a uno abierto que se puede nombrar (de su team o de uno que no es privado)? */
export const BLOCKING_SQL = `EXISTS (
  SELECT 1 FROM track_issue_relations fr
  JOIN track_issues_live fb ON fb.id = fr.related_issue_id
  JOIN track_projects fp ON fp.id = fb.project_id
  LEFT JOIN track_statuses fbs ON fbs.id = fb.status_id
  WHERE fr.issue_id = i.id AND fr.type = 'blocks' AND fb.archived_at IS NULL
    AND (fbs.category IS NULL OR fbs.category NOT IN ('done', 'cancelled'))
    AND (fb.project_id = i.project_id OR COALESCE(fp.visibility, 'workspace') <> 'private'))`;

/**
 * Expresión SQL con el grupo de foco de `i` (solo columnas de track_issues y
 * subconsultas, así sirve en cualquier query). `today` se valida antes de
 * entrar al texto; sin un día válido se usa el de la base.
 */
export function focusSql(today?: string): string {
  const day = today && DAY.test(today) ? `'${today}'` : "date('now')";
  return `CASE
    WHEN (SELECT fs.category FROM track_statuses fs WHERE fs.id = i.status_id) IN ('done', 'cancelled') THEN 'done'
    WHEN i.priority = 'urgent' THEN 'urgent'
    WHEN EXISTS (SELECT 1 FROM track_issue_slas fsl WHERE fsl.issue_id = i.id AND fsl.completed_at IS NULL) THEN 'sla'
    WHEN ${BLOCKING_SQL} THEN 'blocking'
    WHEN EXISTS (SELECT 1 FROM track_cycles fc WHERE fc.id = i.cycle_id AND substr(fc.start_at, 1, 10) <= ${day} AND substr(fc.end_at, 1, 10) >= ${day}) THEN 'cycle'
    WHEN (SELECT fs.category FROM track_statuses fs WHERE fs.id = i.status_id) = 'backlog' THEN 'backlog'
    ELSE 'active' END`;
}

/** ORDER BY del foco: los grupos en su orden y, adentro, lo empezado primero y después por prioridad. */
export function focusOrderSql(today?: string): string {
  const rank = FOCUS_KEYS.map((k, n) => `WHEN '${k}' THEN ${n}`).join(' ');
  return `CASE ${focusSql(today)} ${rank} ELSE ${FOCUS_KEYS.length} END,
    CASE WHEN (SELECT fs.category FROM track_statuses fs WHERE fs.id = i.status_id) = 'in_progress' THEN 0 ELSE 1 END,
    CASE i.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 WHEN 'low' THEN 3 ELSE 4 END`;
}
