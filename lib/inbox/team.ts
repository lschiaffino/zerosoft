/**
 * Inbox: compartir un hilo (correo o chat de WhatsApp) con compañeros del workspace y comentarlo, como Missive o
 * Front. Server-only.
 *
 * Privacidad:
 * - Un hilo es de su dueña (inbox_threads.owner_id). Solo ella lo comparte, persona por persona, y solo con gente
 *   del workspace activo (lib/groups listPeople: dueña y miembros, sin invitados). Dejar de compartir borra la fila
 *   y los avisos que esa persona tenía del hilo.
 * - Quien recibe ve el hilo y sus comentarios mientras las dos sigan en ese workspace. Ve los mensajes (sin las notas
 *   propias de la dueña, borradores ni programados) con sus fotos, videos, audios, documentos, el correo con formato
 *   y sus adjuntos (mediaOwnerFor: el permiso se mira en cada pedido del archivo). Sin permiso no le manda nada al cliente: deja un
 *   borrador de respuesta (lib/inbox/team-drafts.ts) que la dueña ve, edita y manda desde su cuenta, como los
 *   borradores compartidos de Front. Quien recibe ve solo su propio borrador.
 * - "Puede responder" (inbox_thread_shares.can_reply): la dueña lo da por persona, al compartir o después. Con él,
 *   quien recibe le responde al cliente en ese hilo (solo ese) desde la cuenta o la línea de la dueña
 *   (teamReply en lib/inbox/team-drafts.ts). Se mira en cada envío: apagarlo o dejar de compartir lo corta ya.
 * - Los comentarios viven en inbox_thread_comments, aparte de inbox_messages: nunca se mandan, no entran en la IA
 *   ni en las respuestas al cliente. Los ven la dueña y quienes tienen el hilo compartido hoy.
 * - @menciones (lib/crm-mentions): solo a quien ya tiene acceso; avisan con un aviso del workspace.
 */
import { randomUUID } from 'crypto';
import { getDb } from '../db';
import { listPeople, type GroupsPerson } from '../groups';
import { findMentions, type Mentionable } from '../crm-mentions';
import { createNotification } from '../notifications';
import { localized } from '../notification-copy';
import { InboxError, type WaMessageMeta } from './types';
import { inboxViewerScope, leaveViewer, listViewers, touchViewer, type ChatViewer } from '../chat-viewers';

export const MAX_COMMENT = 4000;
export const MAX_SHARES = 50;
/** Mensajes que muestra un hilo compartido (los últimos). */
export const SHARED_MESSAGES = 100;

export interface TeamPerson {
  id: string;
  name: string;
  email: string;
  image: string | null;
}

export interface TeamComment {
  id: string;
  authorId: string;
  authorName: string;
  body: string;
  mentions: string[];
  createdAt: string;
  /** Lo puede borrar quien mira: es suyo, o es la dueña del hilo. */
  canDelete: boolean;
}

export interface ThreadTeam {
  /** Quien mira. */
  me: string;
  role: 'owner' | 'shared';
  /** Quien mira puede responderle al cliente: la dueña siempre; quien recibe, si la dueña le dio permiso. */
  canReply: boolean;
  owner: TeamPerson;
  shares: Array<TeamPerson & { sharedAt: string; canReply: boolean }>;
  /** Para compartir (solo la dueña): las personas del workspace activo que todavía no lo tienen. */
  candidates: TeamPerson[];
  /** A quién se puede mencionar: quienes tienen acceso, menos quien mira. */
  mentionable: TeamPerson[];
  comments: TeamComment[];
  /** Borradores pendientes del equipo: la dueña ve todos; quien recibe, solo el suyo. */
  drafts: TeamDraft[];
  /** Lo que salió desde un borrador del equipo (los últimos), con quién lo escribió y quién lo mandó. */
  sent: TeamSent[];
}

export interface TeamDraft {
  id: string;
  authorId: string;
  authorName: string;
  body: string;
  updatedAt: string;
  /** Lo escribió quien mira. */
  mine: boolean;
}

export interface TeamSent {
  id: string;
  authorId: string;
  authorName: string;
  sentById: string;
  sentByName: string;
  body: string;
  sentAt: string;
}

/** Cuántos envíos del equipo muestra la pestaña Equipo (los últimos). */
export const TEAM_SENT_SHOWN = 20;

export interface SharedItem {
  threadId: string;
  title: string;
  channel: string;
  kind: string;
  handle: string;
  preview: string;
  lastMessageAt: string | null;
  owner: TeamPerson;
  sharedAt: string;
  comments: number;
  lastCommentAt: string | null;
  /**
   * Cómo lo tiene organizado la dueña, solo de este hilo: si lo tiene fijado y en qué carpetas suyas lo puso a mano.
   * De sus otras carpetas, de sus otros hilos y de sus notas no sale nada.
   */
  ownerPinned: boolean;
  ownerFolders: string[];
  /** El orden propio de quien mira: si se la fijó para sí (inbox_thread_shares.pinned_at). No toca nada de la dueña. */
  myPinned: boolean;
}

export interface SharedMessage {
  id: string;
  fromMe: boolean;
  senderName: string;
  subject: string;
  body: string;
  mediaType: string;
  mediaName: string;
  /** Hay archivo para ver (foto, video, audio, documento): /api/inbox/media/<id>, con el permiso del hilo compartido. */
  hasMedia: boolean;
  /** Correo con HTML: se ve con su formato en un marco aislado (/api/inbox/media/<id>?html=1). */
  hasHtml: boolean;
  /** Lo que la pantalla necesita para dibujar el archivo (medidas, duración, miniatura, tipo). */
  media: SharedMedia | null;
  /** Correo: los adjuntos (/api/inbox/media/<id>?att=<índice>). */
  attachments: Array<{ name: string; type: string; size: number }>;
  revoked: boolean;
  sentAt: string;
}

export interface SharedMedia {
  mime?: string;
  size?: number;
  pages?: number;
  width?: number;
  height?: number;
  duration?: number;
  ptt?: boolean;
  animated?: boolean;
  /** Miniatura chica (data URL) que mandó WhatsApp o la primera página guardada de un PDF. */
  thumb?: string;
}

interface ThreadBasics {
  id: string;
  owner_id: string;
  channel: string;
  kind: string;
  title: string;
  handle: string;
  preview: string;
  last_message_at: string | null;
}

interface ShareRow {
  thread_id: string;
  user_id: string;
  owner_id: string;
  workspace_id: string;
  shared_by: string;
  created_at: string;
  /** 1: puede responderle al cliente desde la cuenta de la dueña. */
  can_reply: number;
}

const nowIso = () => new Date().toISOString();

function person(p: GroupsPerson): TeamPerson {
  return { id: p.id, name: p.name || '', email: p.email, image: p.image ?? null };
}

export async function userPerson(id: string): Promise<TeamPerson> {
  const r = (await getDb().prepare('SELECT id, name, email, image FROM users WHERE id = ?').get(id)) as GroupsPerson | undefined;
  return r ? person(r) : { id, name: '', email: '', image: null };
}

/** El nombre a mostrar de una persona (nombre o email). */
export function displayName(p: Pick<TeamPerson, 'name' | 'email'>): string {
  return p.name || p.email;
}

/** El hilo de Inbox (sin importar de quién es). 404 si no existe. */
async function threadBasics(threadId: string): Promise<ThreadBasics> {
  const t = (await getDb()
    .prepare('SELECT id, owner_id, channel, kind, title, handle, preview, last_message_at FROM inbox_threads WHERE id = ?')
    .get(String(threadId ?? ''))) as ThreadBasics | undefined;
  if (!t) throw new InboxError('not_found', 404);
  return t;
}

/** Las personas de cada workspace, una lectura por workspace en cada pedido. */
type PeopleCache = Map<string, Promise<GroupsPerson[]>>;
function peopleOf(cache: PeopleCache, ws: string): Promise<GroupsPerson[]> {
  let p = cache.get(ws);
  if (!p) {
    p = listPeople(ws);
    cache.set(ws, p);
  }
  return p;
}

/** Una fila sigue valiendo si la dueña y quien la recibe siguen en el workspace en que se compartió. */
async function shareLive(cache: PeopleCache, s: Pick<ShareRow, 'workspace_id' | 'owner_id' | 'user_id'>): Promise<boolean> {
  const people = await peopleOf(cache, s.workspace_id);
  return people.some((p) => p.id === s.owner_id) && people.some((p) => p.id === s.user_id);
}

async function shareRows(threadId: string): Promise<ShareRow[]> {
  return (await getDb().prepare('SELECT * FROM inbox_thread_shares WHERE thread_id = ? ORDER BY created_at, user_id').all(threadId)) as unknown as ShareRow[];
}

/** Quienes tienen el hilo compartido hoy (filas vigentes). */
async function liveShares(threadId: string, ownerId: string, cache: PeopleCache): Promise<ShareRow[]> {
  const out: ShareRow[] = [];
  for (const s of await shareRows(threadId)) if (s.owner_id === ownerId && (await shareLive(cache, s))) out.push(s);
  return out;
}

/**
 * Quién mira y con qué papel: la dueña o alguien con el hilo compartido hoy. Para cualquier otra persona, 404 (no
 * se dice si el hilo existe).
 */
export async function access(viewer: string, threadId: string, cache: PeopleCache): Promise<{ thread: ThreadBasics; role: 'owner' | 'shared'; shares: ShareRow[] }> {
  const thread = await threadBasics(threadId).catch(() => null);
  if (!thread) throw new InboxError('not_found', 404);
  const shares = await liveShares(thread.id, thread.owner_id, cache);
  if (thread.owner_id === viewer) return { thread, role: 'owner', shares };
  if (shares.some((s) => s.user_id === viewer)) return { thread, role: 'shared', shares };
  throw new InboxError('not_found', 404);
}

/** ¿Puede `viewer` ver el hilo hoy (dueña o compartido)? */
export async function canSeeThread(viewer: string, threadId: string): Promise<boolean> {
  try {
    await access(viewer, threadId, new Map());
    return true;
  } catch {
    return false;
  }
}

async function nameOf(id: string, names: Map<string, TeamPerson>): Promise<TeamPerson> {
  let who = names.get(id);
  if (!who) {
    who = await userPerson(id);
    names.set(id, who);
  }
  return who;
}

/** Los borradores del equipo (pendientes; quien recibe solo ve el suyo) y lo que ya salió desde uno. */
async function draftsOf(threadId: string, viewer: string, role: 'owner' | 'shared', names: Map<string, TeamPerson>): Promise<{ drafts: TeamDraft[]; sent: TeamSent[] }> {
  const db = getDb();
  const pending = (await db
    .prepare(
      `SELECT id, author_id, body, updated_at FROM inbox_thread_drafts WHERE thread_id = ? AND status IN ('draft', 'sending')${role === 'owner' ? '' : ' AND author_id = ?'}
        ORDER BY updated_at, id`,
    )
    .all(...(role === 'owner' ? [threadId] : [threadId, viewer]))) as Array<{ id: string; author_id: string; body: string; updated_at: string }>;
  const done = (await db
    .prepare(`SELECT id, author_id, body, sent_by, sent_at FROM inbox_thread_drafts WHERE thread_id = ? AND status = 'sent' ORDER BY sent_at DESC, id LIMIT ?`)
    .all(threadId, TEAM_SENT_SHOWN)) as Array<{ id: string; author_id: string; body: string; sent_by: string | null; sent_at: string | null }>;
  const drafts: TeamDraft[] = [];
  for (const r of pending) {
    drafts.push({ id: r.id, authorId: r.author_id, authorName: displayName(await nameOf(r.author_id, names)), body: r.body, updatedAt: r.updated_at, mine: r.author_id === viewer });
  }
  const sent: TeamSent[] = [];
  for (const r of done.reverse()) {
    const by = r.sent_by || r.author_id;
    sent.push({
      id: r.id,
      authorId: r.author_id,
      authorName: displayName(await nameOf(r.author_id, names)),
      sentById: by,
      sentByName: displayName(await nameOf(by, names)),
      body: r.body,
      sentAt: r.sent_at ?? '',
    });
  }
  return { drafts, sent };
}

async function commentsOf(threadId: string, viewer: string, ownerId: string, names: Map<string, TeamPerson>): Promise<TeamComment[]> {
  const rows = (await getDb()
    .prepare('SELECT id, author_id, body, mentions, created_at FROM inbox_thread_comments WHERE thread_id = ? ORDER BY created_at, id')
    .all(threadId)) as Array<{ id: string; author_id: string; body: string; mentions: string; created_at: string }>;
  const out: TeamComment[] = [];
  for (const r of rows) {
    let who = names.get(r.author_id);
    if (!who) {
      who = await userPerson(r.author_id);
      names.set(r.author_id, who);
    }
    let mentions: string[] = [];
    try {
      const parsed = JSON.parse(r.mentions || '[]');
      if (Array.isArray(parsed)) mentions = parsed.filter((x): x is string => typeof x === 'string');
    } catch {
      /* sin menciones guardadas */
    }
    out.push({
      id: r.id,
      authorId: r.author_id,
      authorName: displayName(who),
      body: r.body,
      mentions,
      createdAt: r.created_at,
      canDelete: r.author_id === viewer || ownerId === viewer,
    });
  }
  return out;
}

/**
 * Lo del equipo en un hilo: dueña, con quién está compartido, los comentarios y, para la dueña, a quién más se
 * puede compartir (personas del workspace activo `ws`).
 */
export async function threadTeam(viewer: string, ws: string, threadId: string): Promise<ThreadTeam> {
  const cache: PeopleCache = new Map();
  const { thread, role, shares } = await access(viewer, threadId, cache);
  const owner = await userPerson(thread.owner_id);
  const names = new Map<string, TeamPerson>([[owner.id, owner]]);
  const sharedPeople: Array<TeamPerson & { sharedAt: string; canReply: boolean }> = [];
  for (const s of shares) {
    const p = await userPerson(s.user_id);
    names.set(p.id, p);
    sharedPeople.push({ ...p, sharedAt: s.created_at, canReply: Number(s.can_reply) === 1 });
  }
  const canReply = role === 'owner' || shares.some((s) => s.user_id === viewer && Number(s.can_reply) === 1);
  let candidates: TeamPerson[] = [];
  if (role === 'owner') {
    const has = new Set([thread.owner_id, ...shares.map((s) => s.user_id)]);
    candidates = (await peopleOf(cache, ws)).filter((p) => !has.has(p.id)).map(person);
  }
  const mentionable = [owner, ...sharedPeople.map((p) => ({ id: p.id, name: p.name, email: p.email, image: p.image }))].filter((p) => p.id !== viewer);
  const comments = await commentsOf(thread.id, viewer, thread.owner_id, names);
  return { me: viewer, role, canReply, owner, shares: sharedPeople, candidates, mentionable, comments, ...(await draftsOf(thread.id, viewer, role, names)) };
}

export function threadHref(threadId: string, forOwner: boolean): string {
  return forOwner ? `/app/inbox?t=${encodeURIComponent(threadId)}` : `/app/inbox/shared/${encodeURIComponent(threadId)}`;
}

export function threadLabel(t: ThreadBasics): string {
  return (t.title || t.handle || '').slice(0, 120);
}

/**
 * La dueña comparte el hilo con personas de su workspace activo. Las que ya lo tenían quedan igual; cualquier otra
 * (de otro workspace, invitada, inexistente) → 400. Avisa a cada persona nueva. `canReply`: las personas nuevas
 * pueden responderle al cliente desde la cuenta de la dueña (a las que ya lo tenían no las cambia: setShareReply).
 */
export async function shareThread(owner: string, ws: string, threadId: string, userIds: string[], opts: { canReply?: boolean } = {}): Promise<ThreadTeam> {
  const cache: PeopleCache = new Map();
  const thread = await threadBasics(threadId);
  if (thread.owner_id !== owner) throw new InboxError('not_found', 404);
  const ids = [...new Set((userIds ?? []).map(String))].filter((id) => id && id !== owner);
  if (!ids.length) throw new InboxError('invalid_input', 400);
  const people = await peopleOf(cache, ws);
  if (!people.some((p) => p.id === owner)) throw new InboxError('forbidden', 403);
  for (const id of ids) if (!people.some((p) => p.id === id)) throw new InboxError('not_in_workspace', 400);
  const current = await shareRows(thread.id);
  if (new Set([...current.map((s) => s.user_id), ...ids]).size > MAX_SHARES) throw new InboxError('too_many', 400);
  const db = getDb();
  const now = nowIso();
  const fresh: string[] = [];
  for (const id of ids) {
    const before = current.find((s) => s.user_id === id);
    // Ya estaba compartido en este workspace: nada que hacer. En otro (que ya no vale), pasa a este.
    if (before && before.workspace_id === ws) continue;
    await db
      .prepare(
        `INSERT INTO inbox_thread_shares (thread_id, user_id, owner_id, workspace_id, shared_by, created_at, can_reply) VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (thread_id, user_id) DO UPDATE SET workspace_id = excluded.workspace_id, shared_by = excluded.shared_by, created_at = excluded.created_at,
           can_reply = excluded.can_reply`,
      )
      .run(thread.id, id, owner, ws, owner, now, opts.canReply ? 1 : 0);
    if (!before) fresh.push(id);
  }
  if (fresh.length) {
    const actor = displayName(await userPerson(owner));
    const title = threadLabel(thread);
    for (const id of fresh) {
      await createNotification({
        userId: id,
        type: 'comment',
        title: localized('inboxShared', { actor, title }),
        href: threadHref(thread.id, false),
        sourceType: 'inbox_thread',
        sourceId: thread.id,
        meta: { actorName: actor, actorId: owner, shared: true },
      }).catch(() => null);
    }
  }
  return threadTeam(owner, ws, thread.id);
}

/** La dueña da o saca "puede responder" a alguien que ya tiene el hilo compartido. Para cualquier otra persona, 404. */
export async function setShareReply(owner: string, ws: string, threadId: string, userId: string, canReply: boolean): Promise<ThreadTeam> {
  const thread = await threadBasics(threadId);
  if (thread.owner_id !== owner) throw new InboxError('not_found', 404);
  const live = await liveShares(thread.id, owner, new Map());
  if (!live.some((s) => s.user_id === String(userId ?? ''))) throw new InboxError('not_found', 404);
  await getDb().prepare('UPDATE inbox_thread_shares SET can_reply = ? WHERE thread_id = ? AND user_id = ?').run(canReply ? 1 : 0, thread.id, String(userId));
  return threadTeam(owner, ws, thread.id);
}

/**
 * Deja de compartir: la dueña saca a una persona, o la persona se saca a sí misma. Borra también sus avisos del
 * hilo (llevan el texto de los comentarios).
 */
export async function unshareThread(viewer: string, threadId: string, userId: string): Promise<void> {
  const thread = await threadBasics(threadId);
  const target = String(userId ?? '');
  if (thread.owner_id !== viewer && target !== viewer) throw new InboxError('not_found', 404);
  if (thread.owner_id === viewer || (await shareRows(thread.id)).some((s) => s.user_id === viewer)) {
    const db = getDb();
    await db.prepare('DELETE FROM inbox_thread_shares WHERE thread_id = ? AND user_id = ?').run(thread.id, target);
    await db.prepare("DELETE FROM notifications WHERE user_id = ? AND source_type = 'inbox_thread' AND source_id = ?").run(target, thread.id);
    return;
  }
  throw new InboxError('not_found', 404);
}

/** Comentario nuevo de la dueña o de alguien con el hilo compartido. Avisa a los mencionados y a la dueña. */
export async function addComment(viewer: string, threadId: string, text: string): Promise<TeamComment> {
  const cache: PeopleCache = new Map();
  const { thread, shares } = await access(viewer, threadId, cache);
  const body = String(text ?? '').trim().slice(0, MAX_COMMENT);
  if (!body) throw new InboxError('empty_comment', 400);
  const people: Mentionable[] = [];
  for (const id of [thread.owner_id, ...shares.map((s) => s.user_id)]) {
    const p = await userPerson(id);
    people.push({ id: p.id, name: p.name || null, email: p.email });
  }
  const mentions = findMentions(body, people).filter((id) => id !== viewer);
  const id = `itc_${randomUUID()}`;
  const now = nowIso();
  await getDb()
    .prepare('INSERT INTO inbox_thread_comments (id, thread_id, author_id, body, mentions, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(id, thread.id, viewer, body, JSON.stringify(mentions), now);
  const me = await userPerson(viewer);
  const actor = displayName(me);
  const title = threadLabel(thread);
  const notified = new Set<string>();
  for (const to of mentions) {
    notified.add(to);
    await createNotification({
      userId: to,
      type: 'mention',
      title: localized('inboxMention', { actor, title }),
      body: body.slice(0, 280),
      href: threadHref(thread.id, to === thread.owner_id),
      sourceType: 'inbox_thread',
      sourceId: thread.id,
      meta: { actorName: actor, actorId: viewer, commentId: id },
    }).catch(() => null);
  }
  // La dueña se entera de lo que comentan en su hilo aunque no la mencionen.
  if (viewer !== thread.owner_id && !notified.has(thread.owner_id)) {
    await createNotification({
      userId: thread.owner_id,
      type: 'comment',
      title: localized('inboxComment', { actor, title }),
      body: body.slice(0, 280),
      href: threadHref(thread.id, true),
      sourceType: 'inbox_thread',
      sourceId: thread.id,
      meta: { actorName: actor, actorId: viewer, commentId: id },
    }).catch(() => null);
  }
  return { id, authorId: viewer, authorName: actor, body, mentions, createdAt: now, canDelete: true };
}

/** Borra un comentario (quien lo escribió o la dueña del hilo) y los avisos que dio. */
export async function deleteComment(viewer: string, commentId: string): Promise<void> {
  const db = getDb();
  const c = (await db.prepare('SELECT id, thread_id, author_id FROM inbox_thread_comments WHERE id = ?').get(String(commentId ?? ''))) as
    | { id: string; thread_id: string; author_id: string }
    | undefined;
  if (!c) throw new InboxError('not_found', 404);
  const { thread } = await access(viewer, c.thread_id, new Map());
  if (c.author_id !== viewer && thread.owner_id !== viewer) throw new InboxError('forbidden', 403);
  await db.prepare('DELETE FROM inbox_thread_comments WHERE id = ?').run(c.id);
  await db
    .prepare("DELETE FROM notifications WHERE source_type = 'inbox_thread' AND source_id = ? AND json_extract(meta, '$.commentId') = ?")
    .run(c.thread_id, c.id);
}

function folderNames(raw: string | null): string[] {
  try {
    const v = JSON.parse(raw ?? '[]') as unknown;
    return Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === 'string' && x !== ''))].sort((a, b) => a.localeCompare(b)).slice(0, 5) : [];
  } catch {
    return [];
  }
}

/** Los hilos que compartieron con `viewer` y siguen valiendo, el de actividad más nueva primero. */
export async function sharedWithMe(viewer: string): Promise<SharedItem[]> {
  const cache: PeopleCache = new Map();
  const rows = (await getDb()
    .prepare(
      `SELECT s.thread_id, s.user_id, s.owner_id, s.workspace_id, s.created_at, t.title, t.channel, t.kind, t.handle, t.preview, t.last_message_at,
              t.pinned_at, s.pinned_at AS my_pinned_at,
              (SELECT json_group_array(f.name) FROM inbox_thread_folders tf JOIN inbox_folders f ON f.id = tf.folder_id AND f.owner_id = s.owner_id
                WHERE tf.thread_id = s.thread_id) AS owner_folders,
              (SELECT COUNT(*) FROM inbox_thread_comments c WHERE c.thread_id = s.thread_id) AS n_comments,
              (SELECT MAX(created_at) FROM inbox_thread_comments c WHERE c.thread_id = s.thread_id) AS last_comment_at
         FROM inbox_thread_shares s JOIN inbox_threads t ON t.id = s.thread_id AND t.owner_id = s.owner_id
        WHERE s.user_id = ?
        ORDER BY s.created_at DESC LIMIT 500`,
    )
    .all(viewer)) as Array<ShareRow & { title: string; channel: string; kind: string; handle: string; preview: string; last_message_at: string | null; n_comments: number; last_comment_at: string | null; pinned_at: string | null; my_pinned_at: string | null; owner_folders: string | null }>;
  const owners = new Map<string, TeamPerson>();
  const out: SharedItem[] = [];
  for (const r of rows) {
    if (!(await shareLive(cache, r))) continue;
    let owner = owners.get(r.owner_id);
    if (!owner) {
      owner = await userPerson(r.owner_id);
      owners.set(r.owner_id, owner);
    }
    out.push({
      threadId: r.thread_id,
      title: r.title,
      channel: r.channel,
      kind: r.kind,
      handle: r.handle,
      preview: r.preview,
      lastMessageAt: r.last_message_at,
      owner,
      sharedAt: r.created_at,
      comments: Number(r.n_comments) || 0,
      lastCommentAt: r.last_comment_at,
      ownerPinned: Boolean(r.pinned_at),
      ownerFolders: folderNames(r.owner_folders),
      myPinned: Boolean(r.my_pinned_at),
    });
  }
  const at = (x: SharedItem) => [x.lastCommentAt ?? '', x.lastMessageAt ?? '', x.sharedAt].sort().pop() ?? '';
  return out.sort((a, b) => at(b).localeCompare(at(a)) || a.threadId.localeCompare(b.threadId));
}

/**
 * El orden propio: `viewer` fija o suelta para sí una conversación que le compartieron. Escribe solo su fila de
 * inbox_thread_shares; el fijado de la dueña (inbox_threads.pinned_at) no se toca. 404 si no la tiene compartida hoy.
 */
export async function pinSharedForMe(viewer: string, threadId: string, pinned: boolean): Promise<void> {
  const a = await access(viewer, threadId, new Map());
  if (a.role !== 'shared') throw new InboxError('not_found', 404);
  await getDb()
    .prepare('UPDATE inbox_thread_shares SET pinned_at = ? WHERE thread_id = ? AND user_id = ?')
    .run(pinned ? new Date().toISOString() : null, threadId, viewer);
}

/**
 * "Mi copia": deja el orden propio de `viewer` igual a como lo tiene hoy cada dueña (lo que ella tiene fijado queda
 * fijado para `viewer`, lo demás suelto). Solo las conversaciones que le comparten hoy y solo sus filas de
 * inbox_thread_shares. Devuelve cuántas quedaron fijadas. Después cambia lo que quiera con pinSharedForMe.
 */
export async function copyOwnerOrder(viewer: string): Promise<number> {
  const items = await sharedWithMe(viewer);
  const db = getDb();
  const now = new Date().toISOString();
  let pinned = 0;
  for (const x of items) {
    if (x.ownerPinned === x.myPinned) {
      if (x.myPinned) pinned += 1;
      continue;
    }
    await db.prepare('UPDATE inbox_thread_shares SET pinned_at = ? WHERE thread_id = ? AND user_id = ?').run(x.ownerPinned ? now : null, x.threadId, viewer);
    if (x.ownerPinned) pinned += 1;
  }
  return pinned;
}

/** Solo los campos de presentación del archivo (nada de referencias internas del mensaje). */
function sharedMedia(meta: WaMessageMeta | null): SharedMedia {
  if (!meta) return {};
  const out: SharedMedia = {};
  if (typeof meta.mime === 'string') out.mime = meta.mime;
  for (const k of ['size', 'pages', 'width', 'height', 'duration'] as const) if (typeof meta[k] === 'number') out[k] = meta[k];
  if (meta.ptt) out.ptt = true;
  if (meta.animated) out.animated = true;
  if (typeof meta.thumb === 'string' && meta.thumb.startsWith('data:image/')) out.thumb = meta.thumb;
  return out;
}

/**
 * De quién es el archivo de un mensaje para `viewer` (/api/inbox/media/<id>): suyo, o de la dueña del hilo si
 * `viewer` lo tiene compartido hoy (dueña y persona en el workspace en que se compartió) y el mensaje se ve en ese
 * hilo (no oculto, de ese mismo hilo, no "ver una vez"). Para cualquier otra persona, 404: no se dice si existe.
 * Dejar de compartir (o salir del workspace) corta el acceso en el próximo pedido: no hay enlaces firmados ni copias.
 */
export async function mediaOwnerFor(viewer: string, messageId: string): Promise<{ owner: string; shared: boolean }> {
  const m = (await getDb()
    .prepare('SELECT owner_id, thread_id, hidden_at, meta FROM inbox_messages WHERE id = ?')
    .get(String(messageId ?? ''))) as { owner_id: string; thread_id: string; hidden_at: string | null; meta: string | null } | undefined;
  if (!m) throw new InboxError('not_found', 404);
  if (m.owner_id === viewer) return { owner: viewer, shared: false };
  if (m.hidden_at) throw new InboxError('not_found', 404);
  let viewOnce = false;
  try {
    viewOnce = !!(m.meta && (JSON.parse(m.meta) as WaMessageMeta).viewOnce);
  } catch {
    viewOnce = false;
  }
  if (viewOnce) throw new InboxError('not_found', 404);
  const { thread } = await access(viewer, m.thread_id, new Map());
  if (thread.owner_id !== m.owner_id) throw new InboxError('not_found', 404);
  return { owner: m.owner_id, shared: true };
}

/** Un hilo compartido tal como lo ve quien lo recibió (o la dueña): datos básicos y los últimos mensajes en texto. */
export async function sharedThreadView(
  viewer: string,
  threadId: string,
): Promise<{ thread: { id: string; title: string; channel: string; kind: string; handle: string; owner: TeamPerson }; messages: SharedMessage[] }> {
  const { thread } = await access(viewer, threadId, new Map());
  const { listMessages } = await import('./core');
  // Con el id de la dueña: el hilo y sus mensajes son de ella (core filtra por owner_id).
  const page = await listMessages(thread.owner_id, thread.id, { merge: false, limit: SHARED_MESSAGES });
  const messages: SharedMessage[] = page.messages.map((m) => {
    const meta = m.meta ?? null;
    // Una foto o video "ver una vez" no se muestra (tampoco a la dueña): queda solo el nombre.
    const hasMedia = !m.revoked && m.hasMedia && !meta?.viewOnce;
    return {
      id: m.id,
      fromMe: m.fromMe,
      senderName: m.senderName,
      subject: m.subject,
      body: m.revoked ? '' : m.body,
      mediaType: m.mediaType,
      mediaName: m.mediaName,
      hasMedia,
      hasHtml: !m.revoked && !!m.hasHtml,
      media: hasMedia ? sharedMedia(meta) : null,
      attachments: m.revoked ? [] : (meta?.attachments ?? []),
      revoked: m.revoked,
      sentAt: m.sentAt,
    };
  });
  return {
    thread: { id: thread.id, title: thread.title, channel: thread.channel, kind: thread.kind, handle: thread.handle, owner: await userPerson(thread.owner_id) },
    messages,
  };
}

/**
 * Detección de colisiones de un hilo compartido (lib/chat-viewers.ts): el latido de quien lo tiene abierto, la dueña
 * o alguien con quien está compartido hoy. `typing: null` es salir (cerró el hilo). Un hilo sin compartir no deja
 * marca (no hay a quién avisarle) y responde `shared: false`, así la pantalla late menos seguido. Solo vuelven
 * quienes tienen acceso hoy: dejar de compartir saca a esa persona de la lista en el acto.
 */
export async function threadViewersBeat(viewer: string, threadId: string, typing: boolean | null): Promise<{ others: ChatViewer[]; shared: boolean }> {
  const { thread, shares } = await access(viewer, threadId, new Map());
  const scope = inboxViewerScope(thread.id);
  if (typing === null) {
    await leaveViewer(scope, viewer);
    return { others: [], shared: shares.length > 0 };
  }
  if (!shares.length) return { others: [], shared: false };
  await touchViewer(scope, viewer, typing);
  const allowed = new Set([thread.owner_id, ...shares.map((s) => s.user_id)]);
  return { others: await listViewers(scope, viewer, (id) => allowed.has(id)), shared: true };
}
