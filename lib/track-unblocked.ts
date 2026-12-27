/**
 * Track — aviso "ya no está bloqueado" (como Linear): cuando un issue que bloqueaba a otros se termina o se
 * cancela, los suscriptos de cada issue que quedó sin ningún bloqueo abierto reciben un aviso.
 *
 * - Sale una vez, al pasar el bloqueante de abierto a terminado o cancelado (lib/track-data.ts, updateIssue):
 *   a mano, por API, por GitHub o por el auto-cierre. Si el issue tenía otro bloqueo abierto, no avisa todavía.
 * - Quién lo recibe: los suscriptos del issue desbloqueado (ya filtrados por quién ve su team), menos quien
 *   cerró el bloqueante.
 * - Team privado: el aviso nombra al bloqueante solo a quien ve el team del bloqueante. Al resto le dice que
 *   se cerró lo que lo bloqueaba, sin identificador ni título.
 * - Es un aviso de tipo status_change con meta.kind = 'unblocked': sigue la casilla "cambios de estado" del
 *   email, el push y Slack, y la bandeja lo muestra con su propio texto.
 */
import { getDb } from './db';
import { createNotification } from './notifications';
import { localized } from './notification-copy';
import { projectVisibleTo } from './track-access';
import { listIssueSubscriberIds } from './track-subscriptions';

export const UNBLOCKED_KIND = 'unblocked';
/** Tope de issues avisados por un mismo cierre. */
const MAX_UNBLOCKED = 50;

export interface UnblockedIssue {
  id: string;
  identifier: string;
  title: string;
  project_id: string;
  project_name: string;
}

const OPEN = (alias: string) => `(${alias}.category IS NULL OR ${alias}.category NOT IN ('done', 'cancelled'))`;

/** Issues abiertos que `blockerId` bloqueaba y que no tienen ningún otro bloqueo abierto. */
export async function listUnblockedBy(blockerId: string): Promise<UnblockedIssue[]> {
  return (await getDb()
    .prepare(
      `SELECT b.id, b.identifier, b.title, b.project_id, p.name AS project_name
       FROM track_issue_relations r
       JOIN track_issues_live b ON b.id = r.related_issue_id
       JOIN track_projects p ON p.id = b.project_id
       LEFT JOIN track_statuses bs ON bs.id = b.status_id
       WHERE r.issue_id = ? AND r.type = 'blocks' AND b.archived_at IS NULL AND ${OPEN('bs')}
         AND NOT EXISTS (
           SELECT 1 FROM track_issue_relations o
           JOIN track_issues_live ob ON ob.id = o.issue_id
           LEFT JOIN track_statuses os ON os.id = ob.status_id
           WHERE o.related_issue_id = b.id AND o.type = 'blocks' AND o.issue_id <> r.issue_id
             AND ob.archived_at IS NULL AND ${OPEN('os')}
         )
       ORDER BY b.identifier LIMIT ?`,
    )
    .all(blockerId, MAX_UNBLOCKED)) as UnblockedIssue[];
}

/**
 * Avisa a los suscriptos de lo que `blocker` dejó de bloquear. `actorId` es quien lo cerró (no se avisa a sí
 * mismo); null si fue automático. Devuelve cuántos avisos creó.
 */
export async function notifyUnblocked(
  blocker: { id: string; identifier: string; title: string; project_id: string },
  actorId: string | null,
): Promise<number> {
  const unblocked = await listUnblockedBy(blocker.id);
  if (!unblocked.length) return 0;
  // ¿Esta persona ve el team del bloqueante? Una consulta por persona, no por aviso.
  const seesBlocker = new Map<string, boolean>();
  let sent = 0;
  for (const issue of unblocked) {
    for (const userId of await listIssueSubscriberIds(issue.id)) {
      if (userId === actorId) continue;
      let named = issue.project_id === blocker.project_id;
      if (!named) {
        if (!seesBlocker.has(userId)) seesBlocker.set(userId, await projectVisibleTo(blocker.project_id, userId).catch(() => false));
        named = seesBlocker.get(userId) === true;
      }
      const created = await createNotification({
        userId,
        type: 'status_change',
        title: `${issue.identifier} is no longer blocked`,
        body: named ? localized('unblockedBody', { identifier: blocker.identifier, title: blocker.title }) : localized('unblockedBodyHidden'),
        href: `/app/track/issues/${issue.id}`,
        sourceType: 'track_issue',
        sourceId: issue.id,
        meta: {
          issueIdentifier: issue.identifier,
          projectName: issue.project_name,
          kind: UNBLOCKED_KIND,
          ...(named ? { blockerIdentifier: blocker.identifier } : {}),
        },
      }).catch(() => null);
      if (created) sent++;
    }
  }
  return sent;
}
