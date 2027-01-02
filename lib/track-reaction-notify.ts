/**
 * Track — aviso a quien creó un issue cuando reaccionan con un emoji al issue (debajo de la descripción), como en
 * Linear:
 *  - nunca por una reacción propia;
 *  - solo si el creador todavía recibe los avisos del issue (no se desuscribió y sigue viendo el team:
 *    listIssueSubscriberIds);
 *  - un solo aviso sin leer por issue que junta a todos los que reaccionaron mientras no lo leyó ("Ana y 2 más
 *    reaccionaron 👍 🎉"); sacar la reacción antes de que lo vea la saca del aviso (y sin ninguna, el aviso se va);
 *  - la misma persona con el mismo emoji se avisa una vez (track_issue_reaction_notices): sacarlo y ponerlo de nuevo
 *    después de que el creador lo vio no genera otro aviso.
 *
 * El aviso es de la bandeja (type 'reaction', source 'track_issue'); por email sale según el modo que eligió la
 * persona (lib/track-notify.ts, como todos los de Track) y no va por Slack ni push (no es una de sus casillas).
 * Nunca lanza: una reacción se guarda aunque el aviso falle.
 */
import { getDb } from './db';
import { createNotificationUnlessUnread } from './notifications';
import { listIssueSubscriberIds } from './track-subscriptions';

export const REACTION_NOTIFICATION_TYPE = 'reaction';
/** Cuántas personas guarda el aviso (el resto solo suma al número). */
const MAX_ENTRIES = 50;
/** Reintentos del compare-and-set sobre el aviso sin leer (dos reacciones a la vez). */
const CAS_TRIES = 4;

export interface ReactionEntry {
  actorId: string;
  actorName: string;
  emoji: string;
}

interface PendingRow {
  id: string;
  meta: string;
}

function entriesOf(meta: string): ReactionEntry[] {
  try {
    const m = JSON.parse(meta) as { reactions?: unknown };
    if (!Array.isArray(m.reactions)) return [];
    return (m.reactions as Array<Partial<ReactionEntry> | null>).filter(
      (r): r is ReactionEntry => Boolean(r) && typeof r?.actorId === 'string' && typeof r?.emoji === 'string' && typeof r?.actorName === 'string',
    );
  } catch {
    return [];
  }
}

/** Lo que muestra el aviso: la última persona, cuántas más, y los emojis distintos (en el orden en que llegaron). */
export function reactionSummary(entries: ReactionEntry[]): { actorId: string; actorName: string; others: number; emojis: string } {
  const last = entries[entries.length - 1];
  const actors = new Set(entries.map((e) => e.actorId));
  const emojis = [...new Set(entries.map((e) => e.emoji))].slice(0, 4).join(' ');
  return { actorId: last?.actorId ?? '', actorName: last?.actorName ?? '', others: Math.max(actors.size - 1, 0), emojis };
}

function metaFor(base: { issueIdentifier: string; projectName: string }, entries: ReactionEntry[]): string {
  const s = reactionSummary(entries);
  return JSON.stringify({
    ...base,
    actorId: s.actorId,
    actorName: s.actorName,
    emoji: s.emojis,
    others: String(s.others),
    reactions: entries.slice(-MAX_ENTRIES),
  });
}

/** Título de respaldo (en inglés): la bandeja y el email lo arman en el idioma de cada uno con meta. */
function titleFor(identifier: string, entries: ReactionEntry[]): string {
  const s = reactionSummary(entries);
  return s.others > 0
    ? `${s.actorName} and ${s.others} more reacted ${s.emojis} to ${identifier}`
    : `${s.actorName} reacted ${s.emojis} to ${identifier}`;
}

async function pendingFor(userId: string, issueId: string): Promise<PendingRow | undefined> {
  return (await getDb()
    .prepare(
      `SELECT id, meta FROM notifications
       WHERE user_id = ? AND type = ? AND source_type = 'track_issue' AND source_id = ? AND read_at IS NULL
       ORDER BY created_at DESC LIMIT 1`,
    )
    .get(userId, REACTION_NOTIFICATION_TYPE, issueId)) as PendingRow | undefined;
}

/**
 * Después de poner o sacar una reacción en el issue. `active` es cómo quedó (lo que devuelve toggleIssueReaction).
 * Devuelve qué pasó con el aviso, para los tests.
 */
export async function notifyIssueReaction(input: {
  issueId: string;
  actorId: string;
  emoji: string;
  active: boolean;
  now?: Date;
}): Promise<'created' | 'merged' | 'removed' | 'skipped'> {
  try {
    return await run(input);
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('[track-reaction-notify]', err instanceof Error ? err.name : 'error');
    return 'skipped';
  }
}

async function run({ issueId, actorId, emoji, active, now = new Date() }: Parameters<typeof notifyIssueReaction>[0]) {
  const db = getDb();
  const issue = (await db
    .prepare(
      `SELECT i.id, i.identifier, i.title, i.creator_id, p.name AS project_name
       FROM track_issues_live i JOIN track_projects p ON p.id = i.project_id WHERE i.id = ?`,
    )
    .get(issueId)) as { id: string; identifier: string; title: string; creator_id: string | null; project_name: string } | undefined;
  const creator = issue?.creator_id;
  if (!issue || !creator || creator === actorId) return 'skipped';
  const base = { issueIdentifier: issue.identifier, projectName: issue.project_name };

  if (!active) {
    for (let i = 0; i < CAS_TRIES; i++) {
      const pending = await pendingFor(creator, issueId);
      if (!pending) return 'skipped';
      const entries = entriesOf(pending.meta);
      const rest = entries.filter((e) => !(e.actorId === actorId && e.emoji === emoji));
      // Ya lo había visto (no está en el aviso sin leer): queda como avisado.
      if (rest.length === entries.length) return 'skipped';
      const res = rest.length
        ? await db
            .prepare('UPDATE notifications SET meta = ?, title = ? WHERE id = ? AND meta = ? AND read_at IS NULL')
            .run(metaFor(base, rest), titleFor(issue.identifier, rest), pending.id, pending.meta)
        : await db.prepare('DELETE FROM notifications WHERE id = ? AND meta = ? AND read_at IS NULL').run(pending.id, pending.meta);
      if (!res.changes) continue;
      // No llegó a verlo: si lo vuelve a poner, vuelve al aviso.
      await db.prepare('DELETE FROM track_issue_reaction_notices WHERE issue_id = ? AND user_id = ? AND emoji = ?').run(issueId, actorId, emoji);
      return 'removed';
    }
    return 'skipped';
  }

  if (!(await listIssueSubscriberIds(issueId)).includes(creator)) return 'skipped';
  const claimed = await db
    .prepare('INSERT OR IGNORE INTO track_issue_reaction_notices (issue_id, user_id, emoji, notified_at) VALUES (?, ?, ?, ?)')
    .run(issueId, actorId, emoji, now.toISOString());
  if (!claimed.changes) return 'skipped';

  const actor = (await db.prepare('SELECT name, email FROM users WHERE id = ?').get(actorId)) as { name: string | null; email: string } | undefined;
  const entry: ReactionEntry = { actorId, actorName: actor?.name || actor?.email || '', emoji };
  for (let i = 0; i < CAS_TRIES; i++) {
    const pending = await pendingFor(creator, issueId);
    if (!pending) {
      const created = await createNotificationUnlessUnread({
        userId: creator,
        type: REACTION_NOTIFICATION_TYPE,
        title: titleFor(issue.identifier, [entry]),
        body: issue.title,
        href: `/app/track/issues/${issueId}`,
        sourceType: 'track_issue',
        sourceId: issueId,
        meta: JSON.parse(metaFor(base, [entry])) as Record<string, unknown>,
      });
      if (created) return 'created';
      continue;
    }
    const entries = entriesOf(pending.meta).filter((e) => !(e.actorId === actorId && e.emoji === emoji));
    entries.push(entry);
    const res = await db
      .prepare('UPDATE notifications SET meta = ?, title = ? WHERE id = ? AND meta = ? AND read_at IS NULL')
      .run(metaFor(base, entries), titleFor(issue.identifier, entries), pending.id, pending.meta);
    if (res.changes) return 'merged';
  }
  // No se pudo guardar: que un próximo intento lo avise.
  await db.prepare('DELETE FROM track_issue_reaction_notices WHERE issue_id = ? AND user_id = ? AND emoji = ?').run(issueId, actorId, emoji);
  return 'skipped';
}
