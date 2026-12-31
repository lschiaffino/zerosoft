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
 * - También al tocar la relación a mano (app, API, MCP; lib/routes/track/issues/[id]/relations): marcar que un
 *   issue abierto bloquea a otro avisa "quedó bloqueado", y quitar ese bloqueo avisa "ya no está bloqueado" si
 *   no queda otro abierto. La sincronización con Linear escribe relaciones sin pasar por acá: un import no
 *   manda avisos.
 * - Son avisos de tipo status_change con meta.kind = 'unblocked' o 'blocked': siguen la casilla "cambios de
 *   estado" del email, el push y Slack, y la bandeja los muestra con su propio texto.
 */
import { getDb } from './db';
import { createNotification } from './notifications';
import { localized } from './notification-copy';
import { projectVisibleTo } from './track-access';
import { listIssueSubscriberIds } from './track-subscriptions';

export const UNBLOCKED_KIND = 'unblocked';
export const BLOCKED_KIND = 'blocked';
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

interface IssueRef {
  id: string;
  identifier: string;
  title: string;
  project_id: string;
}

/** Quién hizo el cambio (para el avatar del aviso); null si fue automático. */
export interface BlockActor {
  id: string;
  name: string;
}

type Copy = 'unblockedBody' | 'unblockedRemovedBody' | 'blockedBody';
const HIDDEN: Record<Copy, 'unblockedBodyHidden' | 'unblockedRemovedBodyHidden' | 'blockedBodyHidden'> = {
  unblockedBody: 'unblockedBodyHidden',
  unblockedRemovedBody: 'unblockedRemovedBodyHidden',
  blockedBody: 'blockedBodyHidden',
};

/** Un aviso por suscripto de `issue` (menos `actor`), con el bloqueante nombrado solo a quien ve su team. */
async function send(
  issue: UnblockedIssue,
  blocker: IssueRef,
  kind: typeof UNBLOCKED_KIND | typeof BLOCKED_KIND,
  copy: Copy,
  actor: BlockActor | null,
  seesBlocker: Map<string, boolean>,
): Promise<number> {
  let sent = 0;
  for (const userId of await listIssueSubscriberIds(issue.id)) {
    if (userId === actor?.id) continue;
    let named = issue.project_id === blocker.project_id;
    if (!named) {
      // ¿Esta persona ve el team del bloqueante? Una consulta por persona, no por aviso.
      if (!seesBlocker.has(userId)) seesBlocker.set(userId, await projectVisibleTo(blocker.project_id, userId).catch(() => false));
      named = seesBlocker.get(userId) === true;
    }
    const created = await createNotification({
      userId,
      type: 'status_change',
      title: kind === BLOCKED_KIND ? `${issue.identifier} is now blocked` : `${issue.identifier} is no longer blocked`,
      body: named ? localized(copy, { identifier: blocker.identifier, title: blocker.title }) : localized(HIDDEN[copy]),
      href: `/app/track/issues/${issue.id}`,
      sourceType: 'track_issue',
      sourceId: issue.id,
      meta: {
        issueIdentifier: issue.identifier,
        projectName: issue.project_name,
        kind,
        ...(actor?.name ? { actorId: actor.id, actorName: actor.name } : {}),
        ...(named ? { blockerIdentifier: blocker.identifier } : {}),
      },
    }).catch(() => null);
    if (created) sent++;
  }
  return sent;
}

/**
 * Avisa a los suscriptos de lo que `blocker` dejó de bloquear. `actorId` es quien lo cerró (no se avisa a sí
 * mismo); null si fue automático. Devuelve cuántos avisos creó.
 */
export async function notifyUnblocked(blocker: IssueRef, actorId: string | null): Promise<number> {
  const unblocked = await listUnblockedBy(blocker.id);
  if (!unblocked.length) return 0;
  const seesBlocker = new Map<string, boolean>();
  let sent = 0;
  for (const issue of unblocked) sent += await send(issue, blocker, UNBLOCKED_KIND, 'unblockedBody', actorId ? { id: actorId, name: '' } : null, seesBlocker);
  return sent;
}

type Loaded = UnblockedIssue & { open: number };

async function loadIssue(id: string): Promise<Loaded | undefined> {
  return (await getDb()
    .prepare(
      `SELECT i.id, i.identifier, i.title, i.project_id, p.name AS project_name,
              CASE WHEN i.archived_at IS NULL AND ${OPEN('s')} THEN 1 ELSE 0 END AS open
       FROM track_issues_live i JOIN track_projects p ON p.id = i.project_id
       LEFT JOIN track_statuses s ON s.id = i.status_id WHERE i.id = ?`,
    )
    .get(id)) as Loaded | undefined;
}

/** ¿`blockedId` tiene algún bloqueo abierto (sin contar el de `exceptBlockerId`)? */
async function hasOpenBlocker(blockedId: string, exceptBlockerId: string): Promise<boolean> {
  const row = await getDb()
    .prepare(
      `SELECT 1 AS x FROM track_issue_relations o
       JOIN track_issues_live ob ON ob.id = o.issue_id
       LEFT JOIN track_statuses os ON os.id = ob.status_id
       WHERE o.related_issue_id = ? AND o.type = 'blocks' AND o.issue_id <> ? AND ob.archived_at IS NULL AND ${OPEN('os')} LIMIT 1`,
    )
    .get(blockedId, exceptBlockerId);
  return Boolean(row);
}

/** La relación, si es un bloqueo: quién bloquea a quién. Se lee antes de borrarla. */
export async function getBlockRelation(relationId: string): Promise<{ blockerId: string; blockedId: string } | null> {
  const row = (await getDb().prepare("SELECT issue_id, related_issue_id FROM track_issue_relations WHERE id = ? AND type = 'blocks'").get(relationId)) as
    | { issue_id: string; related_issue_id: string }
    | undefined;
  return row ? { blockerId: row.issue_id, blockedId: row.related_issue_id } : null;
}

/** Alguien marcó que `blockerId` bloquea a `blockedId`: aviso "quedó bloqueado" si los dos están abiertos. */
export async function notifyBlocked(blockerId: string, blockedId: string, actor: BlockActor | null): Promise<number> {
  const [blocker, blocked] = await Promise.all([loadIssue(blockerId), loadIssue(blockedId)]);
  if (!blocker?.open || !blocked?.open) return 0;
  return send(blocked, blocker, BLOCKED_KIND, 'blockedBody', actor, new Map());
}

/**
 * Alguien quitó el bloqueo de `blockerId` sobre `blockedId` (ya borrado): aviso "ya no está bloqueado" si el
 * bloqueante seguía abierto (cerrado ya había avisado) y no queda otro bloqueo abierto.
 */
export async function notifyBlockRemoved(blockerId: string, blockedId: string, actor: BlockActor | null): Promise<number> {
  const [blocker, blocked] = await Promise.all([loadIssue(blockerId), loadIssue(blockedId)]);
  if (!blocker?.open || !blocked?.open) return 0;
  if (await hasOpenBlocker(blockedId, blockerId)) return 0;
  return send(blocked, blocker, UNBLOCKED_KIND, 'unblockedRemovedBody', actor, new Map());
}
