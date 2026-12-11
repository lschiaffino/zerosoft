/**
 * Inbox: borradores del equipo en un hilo compartido, como los borradores compartidos de Front. Server-only.
 *
 * - Quien recibe el hilo (lib/inbox/team.ts) deja un borrador de respuesta: uno pendiente por persona y hilo, que
 *   puede editar o descartar mientras tenga el hilo compartido. No sale nada al cliente.
 * - La dueña ve todos los borradores pendientes de su hilo en la pestaña Equipo, los edita y los manda desde su
 *   cuenta (sendToThread, el mismo camino que su campo de respuesta; su propio borrador queda), o los descarta.
 * - Mandar reclama la fila (compare-and-set 'draft' → 'sending'): dos clics o dos pestañas no lo mandan dos veces.
 *   Si el envío falla vuelve a 'draft'. Lo mandado queda como 'sent' con quién lo escribió y quién lo mandó.
 * - Dejar de compartir corta el acceso de quien lo escribió (ya no lo ve ni lo toca); la dueña lo sigue viendo.
 * - Avisos: a la dueña cuando aparece un borrador nuevo; a quien lo escribió cuando la dueña lo manda.
 * - Con "puede responder" (inbox_thread_shares.can_reply), quien recibe responde ya (teamReply): sale por la cuenta o
 *   la línea de la dueña, solo en ese hilo, y queda como 'sent' escrito y mandado por esa persona. El permiso se mira
 *   en cada envío; a la dueña le llega un aviso.
 */
import { randomUUID } from 'crypto';
import { getDb } from '../db';
import { createNotification } from '../notifications';
import { localized } from '../notification-copy';
import { access, canSeeThread, displayName, threadHref, threadLabel, userPerson } from './team';
import { InboxError, LIMITS } from './types';

/** Un 'sending' más viejo que esto quedó colgado (la instancia se cayó a mitad): se puede volver a mandar. */
const STUCK_MS = 2 * 60_000;

interface DraftRow {
  id: string;
  thread_id: string;
  author_id: string;
  body: string;
  status: 'draft' | 'sending' | 'sent';
  updated_at: string;
}

const nowIso = () => new Date().toISOString();

async function draftRow(id: string): Promise<DraftRow> {
  const r = (await getDb().prepare('SELECT id, thread_id, author_id, body, status, updated_at FROM inbox_thread_drafts WHERE id = ?').get(String(id ?? ''))) as
    | DraftRow
    | undefined;
  if (!r) throw new InboxError('not_found', 404);
  return r;
}

async function dropNotices(draftId: string, threadId: string): Promise<void> {
  await getDb()
    .prepare("DELETE FROM notifications WHERE source_type = 'inbox_thread' AND source_id = ? AND json_extract(meta, '$.draftId') = ?")
    .run(threadId, draftId);
}

/**
 * Quien recibió el hilo guarda su borrador de respuesta (crea o reemplaza el pendiente). Vacío lo descarta. La dueña
 * no usa esto: su borrador es el de su campo de respuesta. Devuelve el id del borrador, o null si quedó descartado.
 */
export async function saveTeamDraft(viewer: string, threadId: string, text: string): Promise<string | null> {
  const { thread, role } = await access(viewer, threadId, new Map());
  if (role !== 'shared') throw new InboxError('forbidden', 403);
  const body = String(text ?? '').replace(/\s+$/, '').slice(0, LIMITS.draft);
  const db = getDb();
  if (!body.trim()) {
    const mine = (await db.prepare("SELECT id FROM inbox_thread_drafts WHERE thread_id = ? AND author_id = ? AND status = 'draft'").get(thread.id, viewer)) as
      | { id: string }
      | undefined;
    if (mine) {
      await db.prepare("DELETE FROM inbox_thread_drafts WHERE id = ? AND status = 'draft'").run(mine.id);
      await dropNotices(mine.id, thread.id);
    }
    return null;
  }
  const id = `itd_${randomUUID()}`;
  const now = nowIso();
  await db
    .prepare(
      `INSERT INTO inbox_thread_drafts (id, thread_id, author_id, body, status, created_at, updated_at) VALUES (?, ?, ?, ?, 'draft', ?, ?)
       ON CONFLICT (thread_id, author_id) WHERE status = 'draft' DO UPDATE SET body = excluded.body, updated_at = excluded.updated_at`,
    )
    .run(id, thread.id, viewer, body, now, now);
  const row = (await db.prepare("SELECT id FROM inbox_thread_drafts WHERE thread_id = ? AND author_id = ? AND status = 'draft'").get(thread.id, viewer)) as
    | { id: string }
    | undefined;
  if (!row) throw new InboxError('busy', 409);
  // Nuevo: la dueña se entera (una vez por borrador; editarlo no vuelve a avisar).
  if (row.id === id) {
    const actor = displayName(await userPerson(viewer));
    await createNotification({
      userId: thread.owner_id,
      type: 'comment',
      title: localized('inboxDraft', { actor, title: threadLabel(thread) }),
      body: body.slice(0, 280),
      href: threadHref(thread.id, true),
      sourceType: 'inbox_thread',
      sourceId: thread.id,
      meta: { actorName: actor, actorId: viewer, draftId: id },
    }).catch(() => null);
  }
  return row.id;
}

/** Descarta un borrador pendiente: quien lo escribió (si todavía tiene el hilo) o la dueña. Devuelve el id del hilo. */
export async function discardTeamDraft(viewer: string, draftId: string): Promise<string> {
  const d = await draftRow(draftId);
  const { thread } = await access(viewer, d.thread_id, new Map());
  if (d.author_id !== viewer && thread.owner_id !== viewer) throw new InboxError('not_found', 404);
  if (d.status === 'sent') throw new InboxError('not_found', 404);
  const res = await getDb().prepare("DELETE FROM inbox_thread_drafts WHERE id = ? AND status = 'draft'").run(d.id);
  if (res.changes === 0) throw new InboxError('busy', 409);
  await dropNotices(d.id, d.thread_id);
  return d.thread_id;
}

/**
 * La dueña manda un borrador del equipo desde su cuenta, tal cual o con su edición (`text`). Un reintento con el mismo
 * clientId no sale dos veces (sendToThread). Devuelve el id del hilo.
 */
export async function sendTeamDraft(owner: string, draftId: string, text?: string, clientId?: string): Promise<string> {
  const d = await draftRow(draftId);
  const { thread, role } = await access(owner, d.thread_id, new Map());
  if (role !== 'owner') throw new InboxError('not_found', 404);
  const body = (text ?? d.body).trim();
  if (!body) throw new InboxError('invalid_input', 400);
  if (body.length > LIMITS.message) throw new InboxError('too_long', 400);
  const db = getDb();
  const now = nowIso();
  const stuck = new Date(Date.now() - STUCK_MS).toISOString();
  const claim = await db
    .prepare("UPDATE inbox_thread_drafts SET status = 'sending', body = ?, updated_at = ? WHERE id = ? AND (status = 'draft' OR (status = 'sending' AND updated_at < ?))")
    .run(body, now, d.id, stuck);
  if (claim.changes === 0) throw new InboxError(d.status === 'sent' ? 'not_found' : 'busy', d.status === 'sent' ? 404 : 409);
  try {
    const { sendToThread } = await import('./send');
    await sendToThread(owner, thread.id, body, clientId, [], {}, { keepDraft: true });
  } catch (err) {
    await db.prepare("UPDATE inbox_thread_drafts SET status = 'draft', updated_at = ? WHERE id = ? AND status = 'sending'").run(nowIso(), d.id);
    throw err;
  }
  const at = nowIso();
  await db.prepare("UPDATE inbox_thread_drafts SET status = 'sent', sent_by = ?, sent_at = ?, updated_at = ? WHERE id = ?").run(owner, at, at, d.id);
  // El aviso "dejó un borrador" ya no hace falta.
  await dropNotices(d.id, thread.id);
  if (d.author_id !== owner && (await canSeeThread(d.author_id, thread.id))) {
    const actor = displayName(await userPerson(owner));
    await createNotification({
      userId: d.author_id,
      type: 'comment',
      title: localized('inboxDraftSent', { actor, title: threadLabel(thread) }),
      body: body.slice(0, 280),
      href: threadHref(thread.id, false),
      sourceType: 'inbox_thread',
      sourceId: thread.id,
      meta: { actorName: actor, actorId: owner, draftSentId: d.id },
    }).catch(() => null);
  }
  return thread.id;
}

/**
 * Quien recibió el hilo con "puede responder" le responde al cliente ya, desde la cuenta o la línea de la dueña y solo
 * en ese hilo. Sin el permiso (o sin el hilo compartido hoy), no sale nada. Su borrador pendiente, si tenía, se va:
 * es lo que acaba de mandar. Un reintento con el mismo clientId no sale dos veces.
 */
export async function teamReply(viewer: string, threadId: string, text: string, clientId?: string): Promise<void> {
  const { thread, role, shares } = await access(viewer, threadId, new Map());
  if (role !== 'shared') throw new InboxError('forbidden', 403);
  if (!shares.some((s) => s.user_id === viewer && Number(s.can_reply) === 1)) throw new InboxError('reply_not_allowed', 403);
  const body = String(text ?? '').trim();
  if (!body) throw new InboxError('invalid_input', 400);
  if (body.length > LIMITS.message) throw new InboxError('too_long', 400);
  const { sendToThread } = await import('./send');
  await sendToThread(thread.owner_id, thread.id, body, clientId, [], {}, { keepDraft: true });
  const db = getDb();
  const at = nowIso();
  const id = `itd_${randomUUID()}`;
  await db
    .prepare("INSERT INTO inbox_thread_drafts (id, thread_id, author_id, body, status, sent_by, sent_at, created_at, updated_at) VALUES (?, ?, ?, ?, 'sent', ?, ?, ?, ?)")
    .run(id, thread.id, viewer, body, viewer, at, at, at);
  const pending = (await db.prepare("SELECT id FROM inbox_thread_drafts WHERE thread_id = ? AND author_id = ? AND status = 'draft'").get(thread.id, viewer)) as
    | { id: string }
    | undefined;
  if (pending) {
    await db.prepare("DELETE FROM inbox_thread_drafts WHERE id = ? AND status = 'draft'").run(pending.id);
    await dropNotices(pending.id, thread.id);
  }
  const actor = displayName(await userPerson(viewer));
  await createNotification({
    userId: thread.owner_id,
    type: 'comment',
    title: localized('inboxTeamReply', { actor, title: threadLabel(thread) }),
    body: body.slice(0, 280),
    href: threadHref(thread.id, true),
    sourceType: 'inbox_thread',
    sourceId: thread.id,
    meta: { actorName: actor, actorId: viewer, teamReplyId: id },
  }).catch(() => null);
}
