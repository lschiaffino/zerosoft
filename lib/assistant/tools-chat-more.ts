/**
 * Más herramientas del asistente sobre los chats de Inbox y Lines: lo que la
 * persona puede ver o hacer en las listas y todavía no tenía.
 *
 * - propose_inbox_bulk / propose_lines_bulk: una acción sobre muchos chats a la
 *   vez, elegidos por estado, carpeta, línea y antigüedad (archivar o
 *   desarchivar, marcar como leídos o no leídos, fijar, posponer, carpeta,
 *   cerrar, reabrir, silenciar). Prepara una tarjeta con cuántos son y algunos
 *   nombres; nada cambia hasta Confirmar, y al confirmar se vuelve a mirar que
 *   cada chat siga siendo de la persona (Inbox) o visible para ella (Lines).
 * - inbox_chat_details / lines_chat_details: el estado de un chat (carpetas,
 *   número o línea, fijado, silenciado, pospuesto, recordatorio, etiquetas,
 *   asignación, miembros), sin el texto de los mensajes.
 * - inbox_activity / lines_activity: mensajes recibidos y enviados por día,
 *   solo cantidades.
 *
 * Acceso: Inbox es de la persona real de la sesión (ctx.personId) y nunca
 * corre con un token delegado. Lines usa groupsViewer, chatAccessSql y
 * canSeeChat (lib/groups-access.ts), como la app. Lo que escriben otros
 * (nombres, descripciones) va marcado como datos (wrapUntrusted).
 */
import { z } from 'zod';
import { createTranslator } from 'next-intl';
import { getDb } from '../db';
import { delegatedIdentity } from '../mcp/identity';
import { wrapUntrusted } from '../mcp/untrusted';
import { applyThreadAction, futureIso, getThreadRow, listFolders as listInboxFolders, listThreadsPage, type ListOptions, type ThreadAction } from '../inbox/core';
import { INBOX_VIEWS, type InboxView } from '../inbox/types';
import { loadInternalSet } from '../internal-contacts';
import { canSeeChat, chatAccessSql, groupsViewer, maskChat, maskChatName } from '../groups-access';
import { getChat, listChats, listPeople, type ChatFilter, type ChatPatch } from '../groups';
import { listFolders as listLineFolders } from '../groups-lines';
import enMessages from '../../messages/en/assistant.json';
import esMessages from '../../messages/es/assistant.json';
import ptMessages from '../../messages/pt/assistant.json';
import { cardTime, readTool, writeTool, type AssistantTool, type ToolCtx } from './registry';

const MESSAGES = { en: enMessages, es: esMessages, pt: ptMessages } as const;

function translator(locale: string) {
  const loc = (locale in MESSAGES ? locale : 'en') as keyof typeof MESSAGES;
  return createTranslator({ locale: loc, messages: MESSAGES[loc] as never, namespace: 'chats.bulk' as never }) as unknown as (key: string, values?: Record<string, string | number>) => string;
}

/** Tope de chats de una acción en tanda (el de applyThreadAction). */
export const BULK_MAX = 500;
/** Nombres de ejemplo en la tarjeta. */
const SAMPLE = 8;
const DAY_MS = 86_400_000;

function olderThan(iso: string | null | undefined, days: number | undefined, now: number): boolean {
  if (!days) return true;
  const t = iso ? Date.parse(iso) : NaN;
  // Un chat sin mensajes cuenta como viejo (no tiene actividad reciente).
  return !Number.isFinite(t) || t <= now - days * DAY_MS;
}

function sample(names: string[]): string {
  const shown = names.slice(0, SAMPLE).join(', ');
  return names.length > SAMPLE ? `${shown}…` : shown;
}

// ---------------------------------------------------------------------------
// Inbox: acciones en tanda
// ---------------------------------------------------------------------------

const INBOX_BULK_VIEWS = ['inbox', 'unread', 'reply', 'waiting', 'snoozed', 'archived', 'nofolder', 'pinned', 'favorites', 'whatsapp', 'email', 'groups', 'newsletters'] as const satisfies readonly InboxView[];
export const INBOX_BULK_ACTIONS = ['archive', 'unarchive', 'read', 'unread', 'pin', 'unpin', 'favorite', 'unfavorite', 'snooze', 'unsnooze', 'addFolder', 'removeFolder'] as const;
type InboxBulkDo = (typeof INBOX_BULK_ACTIONS)[number];

const inboxBulkInput = z.object({
  do: z.enum(INBOX_BULK_ACTIONS).describe('What to do with every chat that matches.'),
  state: z.enum(INBOX_BULK_VIEWS).optional().describe('Which chats: default "inbox" (not archived). Ignored if folder is given.'),
  folder: z.string().trim().min(1).max(120).optional().describe('Only chats in this folder (name or id), in the inbox.'),
  olderThanDays: z.number().int().min(1).max(3650).optional().describe('Only chats whose last message is at least this many days old.'),
  channel: z.enum(['whatsapp', 'gmail']).optional().describe('Only WhatsApp chats or only email threads.'),
  kind: z.enum(['dm', 'group']).optional().describe('Only 1:1 chats or only groups.'),
  until: z.string().max(40).optional().describe('For snooze: ISO date-time in the future.'),
  targetFolder: z.string().trim().min(1).max(120).optional().describe('For addFolder / removeFolder: the folder name.'),
});

interface InboxBulkStored {
  ids: string[];
  do: InboxBulkDo;
  until?: string;
  folderId?: string;
}

function inboxAction(s: InboxBulkStored): ThreadAction {
  switch (s.do) {
    case 'snooze':
      return { action: 'snooze', until: s.until! };
    case 'addFolder':
      return { action: 'addFolder', folderId: s.folderId! };
    case 'removeFolder':
      return { action: 'removeFolder', folderId: s.folderId! };
    default:
      return { action: s.do } as ThreadAction;
  }
}

async function findInboxFolder(owner: string, ref: string) {
  const folders = await listInboxFolders(owner);
  const want = ref.trim().toLowerCase();
  return folders.find((f) => f.id === ref) ?? folders.find((f) => f.name.toLowerCase() === want) ?? null;
}

/** Los chats de la persona que cumplen el filtro, en el orden de la lista (hasta BULK_MAX + 1, para saber si hay más). */
export async function selectInboxChats(ctx: ToolCtx, input: z.infer<typeof inboxBulkInput>): Promise<{ rows: Array<{ id: string; name: string }>; more: boolean } | { error: string }> {
  const owner = ctx.personId;
  const now = new Date();
  const internal = await loadInternalSet(ctx.workspaceId, { inboxOwner: owner });
  let opts: ListOptions = { now, internal, view: input.state ?? 'inbox' };
  if (input.folder) {
    const f = await findInboxFolder(owner, input.folder);
    if (!f) return { error: 'folder_not_found' };
    opts = { now, internal, folderId: f.id };
  }
  const rows: Array<{ id: string; name: string }> = [];
  let cursor: string | null = null;
  // Se recorre la lista real de a páginas: los mismos chats que la persona ve, sin los bloqueados.
  for (let pages = 0; pages < 20; pages++) {
    const page = await listThreadsPage(owner, { ...opts, limit: 1000, cursor });
    for (const t of page.threads) {
      if (input.channel && t.channel !== input.channel) continue;
      if (input.kind && t.kind !== input.kind) continue;
      if (!olderThan(t.lastMessageAt, input.olderThanDays, now.getTime())) continue;
      rows.push({ id: t.id, name: t.title || t.handle });
      if (rows.length > BULK_MAX) return { rows: rows.slice(0, BULK_MAX), more: true };
    }
    cursor = page.next;
    if (!cursor) break;
  }
  return { rows, more: false };
}

// ---------------------------------------------------------------------------
// Lines: acciones en tanda
// ---------------------------------------------------------------------------

const LINES_BULK_STATES = ['open', 'unread', 'unanswered', 'mine', 'unassigned', 'flagged', 'closed', 'archived'] as const;
export const LINES_BULK_ACTIONS = ['archive', 'unarchive', 'read', 'unread', 'close', 'reopen', 'pin', 'unpin', 'mute', 'unmute', 'flag', 'unflag'] as const;
type LinesBulkDo = (typeof LINES_BULK_ACTIONS)[number];

const LINES_PATCH: Record<LinesBulkDo, ChatPatch> = {
  archive: { archived: true },
  unarchive: { archived: false },
  read: { read: true },
  unread: { read: false },
  close: { status: 'closed' },
  reopen: { status: 'open' },
  pin: { pinned: true },
  unpin: { pinned: false },
  mute: { muted: true },
  unmute: { muted: false },
  flag: { flagged: true },
  unflag: { flagged: false },
};

const linesBulkInput = z.object({
  do: z.enum(LINES_BULK_ACTIONS).describe('What to do with every chat that matches.'),
  state: z.enum(LINES_BULK_STATES).optional().describe('Which chats: default "open" (not archived).'),
  folder: z.string().trim().min(1).max(120).optional().describe('Only chats in this Lines folder (name or id), or "none" for chats in no folder.'),
  line: z.string().trim().min(1).max(120).optional().describe('Only chats of this line (number id).'),
  olderThanDays: z.number().int().min(1).max(3650).optional().describe('Only chats whose last message is at least this many days old.'),
  kind: z.enum(['dm', 'group']).optional().describe('Only 1:1 chats or only groups.'),
});

function linesQuery(state: (typeof LINES_BULK_STATES)[number]): { filter: ChatFilter; archived?: boolean } {
  if (state === 'archived') return { filter: 'all', archived: true };
  if (state === 'open') return { filter: 'all' };
  return { filter: state };
}

export async function selectLinesChats(ctx: ToolCtx, input: z.infer<typeof linesBulkInput>): Promise<{ rows: Array<{ id: string; name: string }>; more: boolean } | { error: string }> {
  const viewer = await groupsViewer(ctx.workspaceId, ctx.personId, ctx.user.role);
  let folderId: string | undefined;
  if (input.folder) {
    if (input.folder.toLowerCase() === 'none') folderId = 'none';
    else {
      const res = await listLineFolders(ctx.workspaceId, viewer.me, viewer);
      const want = input.folder.toLowerCase();
      const f = [...res.folders, ...res.team].find((x) => x.id === input.folder || x.name.toLowerCase() === want);
      if (!f) return { error: 'folder_not_found' };
      folderId = f.id;
    }
  }
  const now = Date.now();
  const rows: Array<{ id: string; name: string }> = [];
  for (let offset = 0; offset < 20_000; offset += 500) {
    const page = await listChats(ctx.workspaceId, ctx.personId, {
      ...linesQuery(input.state ?? 'open'),
      viewer,
      ...(folderId ? { folderId } : {}),
      ...(input.line ? { numberId: input.line } : {}),
      ...(input.kind ? { kind: input.kind } : {}),
      limit: 500,
      offset,
      count: false,
    });
    for (const c of page.rows) {
      if (!olderThan(c.lastMessageAt, input.olderThanDays, now)) continue;
      rows.push({ id: c.id, name: maskChat(viewer, c).name });
      if (rows.length > BULK_MAX) return { rows: rows.slice(0, BULK_MAX), more: true };
    }
    if (page.rows.length < 500) break;
  }
  return { rows, more: false };
}

// ---------------------------------------------------------------------------
// Detalle de un chat
// ---------------------------------------------------------------------------

async function inboxChatRef(owner: string, ref: string): Promise<string | null> {
  const db = getDb();
  const byId = (await db.prepare('SELECT id FROM inbox_threads WHERE owner_id = ? AND id = ? AND removed_at IS NULL').get(owner, ref)) as { id: string } | undefined;
  if (byId) return byId.id;
  const like = `%${ref.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
  const byName = (await db
    .prepare("SELECT id FROM inbox_threads WHERE owner_id = ? AND removed_at IS NULL AND (title LIKE ? ESCAPE '\\' OR handle LIKE ? ESCAPE '\\') ORDER BY last_message_at DESC LIMIT 1")
    .get(owner, like, like)) as { id: string } | undefined;
  return byName?.id ?? null;
}

export async function inboxChatDetails(owner: string, ref: string) {
  const id = await inboxChatRef(owner, ref);
  if (!id) return { error: 'chat_not_found' };
  const t = await getThreadRow(owner, id);
  const db = getDb();
  const folders = (await db
    .prepare('SELECT f.name FROM inbox_thread_folders tf JOIN inbox_folders f ON f.id = tf.folder_id WHERE tf.thread_id = ? AND f.owner_id = ? ORDER BY f.position')
    .all(id, owner)) as Array<{ name: string }>;
  const account = (await db.prepare('SELECT label, address, kind FROM inbox_accounts WHERE id = ? AND owner_id = ?').get(t.account_id, owner)) as
    | { label: string; address: string; kind: string }
    | undefined;
  const scheduled = (await db.prepare("SELECT COUNT(*) AS n FROM inbox_scheduled WHERE thread_id = ? AND owner_id = ? AND status IN ('pending','failed','missed')").get(id, owner)) as { n: number } | undefined;
  const nowS = new Date().toISOString();
  const state = t.done_at || t.archived_at ? 'archived' : t.snoozed_until && t.snoozed_until > nowS ? 'snoozed' : 'inbox';
  return {
    chat: wrapUntrusted('inbox.chat', { id: t.id, name: t.title || t.handle }),
    channel: t.channel,
    group: t.kind === 'group',
    state,
    account: account ? account.label || (account.kind === 'whatsapp' ? `…${String(account.address).replace(/\D+/g, '').slice(-4)}` : account.address) : null,
    folders: folders.map((f) => f.name),
    unread: Number(t.unread) || 0,
    lastMessageAt: t.last_message_at,
    lastFromMe: Boolean(t.last_from_me),
    pinned: Boolean(t.pinned_at),
    favorite: Boolean(t.favorite_at),
    ...(t.snoozed_until && t.snoozed_until > nowS ? { snoozedUntil: t.snoozed_until } : {}),
    ...(t.follow_up_at ? { followUpAt: t.follow_up_at } : {}),
    ...(t.muted_until ? { mutedUntil: t.muted_until } : {}),
    keepArchived: Boolean(t.keep_archived),
    hasDraft: Boolean(String(t.draft ?? '').trim()),
    hasNotes: Boolean(String(t.notes ?? '').trim()),
    scheduledMessages: Number(scheduled?.n ?? 0),
    href: `/app/inbox?t=${t.id}`,
    note: 'Chat state only, no message text. To read the messages use inbox_read_chats.',
  };
}

export async function linesChatDetails(ctx: ToolCtx, ref: string) {
  const viewer = await groupsViewer(ctx.workspaceId, ctx.personId, ctx.user.role);
  let id: string | null = null;
  if (await canSeeChat(viewer, ref)) id = ref;
  else {
    const access = chatAccessSql(viewer, 'c');
    const like = `%${ref.toLowerCase().replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
    const row = (await getDb()
      .prepare(
        `SELECT c.id FROM groups_chats c WHERE c.user_id = ? AND c.hidden_at IS NULL${access ? ` AND ${access.sql}` : ''} AND lower(c.name) LIKE ? ESCAPE '\\' ORDER BY c.last_message_at DESC LIMIT 1`,
      )
      .get(ctx.workspaceId, ...(access?.args ?? []), like)) as { id: string } | undefined;
    id = row?.id ?? null;
  }
  if (!id || !(await canSeeChat(viewer, id))) return { error: 'chat_not_found' };
  const c = await getChat(ctx.workspaceId, id);
  if (!c) return { error: 'chat_not_found' };
  const m = maskChat(viewer, c);
  const people = c.assignedTo ? await listPeople(ctx.workspaceId).catch(() => []) : [];
  const assignee = c.assignedTo === ctx.personId ? 'me' : c.assignedTo ? ((people as Array<{ id: string; name?: string | null; email?: string }>).find((p) => p.id === c.assignedTo)?.name ?? 'someone else') : null;
  const line = (await getDb().prepare('SELECT name FROM groups_numbers WHERE id = ? AND user_id = ?').get(c.numberId, ctx.workspaceId)) as { name: string } | undefined;
  return {
    chat: wrapUntrusted('lines.chat', { id: m.id, name: m.name, ...(c.kind === 'group' && c.description ? { description: c.description.slice(0, 300) } : {}) }),
    line: line?.name ? maskChatName(viewer, line.name) : null,
    group: c.kind === 'group',
    ...(c.kind === 'group' ? { members: c.memberCount } : {}),
    status: c.status,
    archived: c.archived,
    assigned: assignee,
    labels: c.labels.map((l) => l.name),
    unread: c.unread,
    lastMessageAt: c.lastMessageAt,
    ...(c.awaitingSince ? { waitingForReplySince: c.awaitingSince } : {}),
    pinned: c.pinned,
    flagged: c.flagged,
    muted: c.muted,
    ...(c.snoozedUntil ? { snoozedUntil: c.snoozedUntil } : {}),
    href: `/app/lines/inbox/${m.id}`,
    note: 'Chat state only, no message text. To read the messages use lines_read_chats.',
  };
}

// ---------------------------------------------------------------------------
// Actividad por día
// ---------------------------------------------------------------------------

function dayRange(days: number, tzOffsetMin: number) {
  const since = new Date(Date.now() - days * DAY_MS);
  return { since: since.toISOString(), shift: `${tzOffsetMin >= 0 ? '+' : ''}${tzOffsetMin} minutes` };
}

function tzOffset(ctx: ToolCtx): number {
  if (!ctx.timeZone) return 0;
  try {
    const now = new Date();
    const local = new Date(now.toLocaleString('en-US', { timeZone: ctx.timeZone }));
    const utc = new Date(now.toLocaleString('en-US', { timeZone: 'UTC' }));
    return Math.round((local.getTime() - utc.getTime()) / 60_000);
  } catch {
    return 0;
  }
}

export async function inboxActivity(ctx: ToolCtx, days: number) {
  const { since, shift } = dayRange(days, tzOffset(ctx));
  const rows = (await getDb()
    .prepare(
      `SELECT date(m.sent_at, ?) AS day, SUM(CASE WHEN m.from_me = 0 THEN 1 ELSE 0 END) AS received, SUM(CASE WHEN m.from_me = 1 THEN 1 ELSE 0 END) AS sent,
              COUNT(DISTINCT m.thread_id) AS chats
       FROM inbox_messages m WHERE m.owner_id = ? AND m.sent_at >= ? AND m.hidden_at IS NULL
       GROUP BY day ORDER BY day`,
    )
    .all(shift, ctx.personId, since)) as Array<{ day: string; received: number; sent: number; chats: number }>;
  return {
    days: rows.map((r) => ({ day: r.day, received: Number(r.received), sent: Number(r.sent), chats: Number(r.chats) })),
    note: `Messages per day in the person's own Inbox (WhatsApp and email), last ${days} days, in their time zone. Counts only.`,
  };
}

export async function linesActivity(ctx: ToolCtx, days: number, line?: string) {
  const viewer = await groupsViewer(ctx.workspaceId, ctx.personId, ctx.user.role);
  const access = chatAccessSql(viewer, 'c');
  const { since, shift } = dayRange(days, tzOffset(ctx));
  const rows = (await getDb()
    .prepare(
      `SELECT date(m.created_at, ?) AS day, SUM(CASE WHEN m.direction = 'in' THEN 1 ELSE 0 END) AS received, SUM(CASE WHEN m.direction = 'out' THEN 1 ELSE 0 END) AS sent,
              COUNT(DISTINCT m.chat_id) AS chats
       FROM groups_messages m JOIN groups_chats c ON c.id = m.chat_id
       WHERE m.user_id = ? AND m.created_at >= ? AND m.direction IN ('in', 'out') AND c.hidden_at IS NULL${access ? ` AND ${access.sql}` : ''}${line ? ' AND c.number_id = ?' : ''}
       GROUP BY day ORDER BY day`,
    )
    .all(shift, ctx.workspaceId, since, ...(access?.args ?? []), ...(line ? [line] : []))) as Array<{ day: string; received: number; sent: number; chats: number }>;
  return {
    days: rows.map((r) => ({ day: r.day, received: Number(r.received), sent: Number(r.sent), chats: Number(r.chats) })),
    note: `Messages per day in the Lines chats the person can see, last ${days} days, in their time zone. Counts only.`,
  };
}

// ---------------------------------------------------------------------------
// Herramientas
// ---------------------------------------------------------------------------

const detailInput = z.object({ chat: z.string().trim().min(1).max(120).describe('Chat id or exact name.') });
const activityInput = z.object({ days: z.number().int().min(1).max(90).optional().describe('How many days back (default 14).') });
const linesActivityInput = activityInput.extend({ line: z.string().trim().min(1).max(120).optional().describe('Only this line (number id).') });

export const chatMoreTools: AssistantTool[] = [
  writeTool({
    name: 'propose_inbox_bulk',
    app: 'inbox',
    description:
      "Prepare ONE action on many chats of the person's own Inbox at once, chosen by state (inbox, unread, waiting for reply, archived, in no folder...), folder, channel, 1:1 or group, and how old the last message is: archive, unarchive, mark read or unread, pin, unpin, favorite, snooze, unsnooze, add to or remove from a folder (up to 500 chats). Use it for 'archive everything older than 30 days', 'mark all as read', 'move all unread groups to X'. A card shows how many chats and some names; nothing changes until the person clicks Confirm.",
    input: inboxBulkInput,
    prepare: async (ctx, input: z.infer<typeof inboxBulkInput>) => {
      if (delegatedIdentity()) return { error: 'not_available_here' };
      const t = translator(ctx.locale);
      const stored: Omit<InboxBulkStored, 'ids'> = { do: input.do };
      if (input.do === 'snooze') {
        try {
          stored.until = futureIso(input.until ?? '', new Date());
        } catch {
          return { error: 'snooze needs a future date-time in until' };
        }
      }
      if (input.do === 'addFolder' || input.do === 'removeFolder') {
        const f = input.targetFolder ? await findInboxFolder(ctx.personId, input.targetFolder) : null;
        if (!f) return { error: 'folder_not_found', hint: 'Use inbox_folders to see the folder names.' };
        stored.folderId = f.id;
      }
      const sel = await selectInboxChats(ctx, input);
      if ('error' in sel) return { error: sel.error, hint: 'Use inbox_folders to see the folder names.' };
      if (!sel.rows.length) return { error: 'no_chats_match' };
      const folderName = stored.folderId ? (await listInboxFolders(ctx.personId)).find((f) => f.id === stored.folderId)?.name ?? '' : '';
      const what = t(`do.${input.do}`, { count: sel.rows.length, folder: folderName, when: stored.until ? cardTime(stored.until, ctx) : '' });
      return {
        summary: t('summaryInbox', { count: sel.rows.length }),
        details: [
          { label: what, after: sample(sel.rows.map((r) => r.name)) },
          ...(sel.more ? [{ label: t('capLabel'), after: t('cap', { max: BULK_MAX }) }] : []),
        ],
        input: { ...stored, ids: sel.rows.map((r) => r.id) } as unknown as Record<string, unknown>,
        working: t('working'),
        forModel: { chats: sel.rows.length, more: sel.more, do: input.do },
      };
    },
    execute: async (ctx, raw) => {
      if (delegatedIdentity()) return { ok: false, error: 'forbidden' };
      const s = raw as unknown as InboxBulkStored;
      if (!INBOX_BULK_ACTIONS.includes(s.do)) return { ok: false, error: 'invalid' };
      const ids = (Array.isArray(s.ids) ? s.ids : []).map(String).slice(0, BULK_MAX);
      if (s.do === 'snooze' && (!s.until || Date.parse(s.until) <= Date.now())) return { ok: false, error: 'time_passed' };
      // applyThreadAction ignora los ids que ya no son de esta persona.
      const done = await applyThreadAction(ctx.personId, ids, inboxAction(s));
      return { ok: done.length > 0, partial: done.length < ids.length, message: translator(ctx.locale)('result', { done: done.length, total: ids.length }), href: '/app/inbox' };
    },
  }),
  writeTool({
    name: 'propose_lines_bulk',
    app: 'groups',
    description:
      'Prepare ONE action on many Lines chats the person can see at once, chosen by state (open, unread, waiting for reply, mine, unassigned, flagged, closed, archived), folder, line, 1:1 or group, and how old the last message is: archive, unarchive, mark read or unread, close, reopen, pin, unpin, mute, unmute, flag, unflag (up to 500 chats). A card shows how many chats and some names; nothing changes until the person clicks Confirm.',
    input: linesBulkInput,
    prepare: async (ctx, input: z.infer<typeof linesBulkInput>) => {
      const t = translator(ctx.locale);
      const sel = await selectLinesChats(ctx, input);
      if ('error' in sel) return { error: sel.error, hint: 'Use lines_folders to see the folder names.' };
      if (!sel.rows.length) return { error: 'no_chats_match' };
      return {
        summary: t('summaryLines', { count: sel.rows.length }),
        details: [
          { label: t(`lines.${input.do}`, { count: sel.rows.length }), after: sample(sel.rows.map((r) => r.name)) },
          ...(sel.more ? [{ label: t('capLabel'), after: t('cap', { max: BULK_MAX }) }] : []),
        ],
        input: { do: input.do, ids: sel.rows.map((r) => r.id) },
        working: t('working'),
        forModel: { chats: sel.rows.length, more: sel.more, do: input.do },
      };
    },
    execute: async (ctx, raw) => {
      const s = raw as { do?: LinesBulkDo; ids?: unknown };
      if (!s.do || !LINES_BULK_ACTIONS.includes(s.do)) return { ok: false, error: 'invalid' };
      const ids = (Array.isArray(s.ids) ? s.ids : []).map(String).slice(0, BULK_MAX);
      const viewer = await groupsViewer(ctx.workspaceId, ctx.personId, ctx.user.role);
      const { patchChatAs } = await import('../groups-chat-ops');
      let done = 0;
      for (const id of ids) {
        // Con la sesión del clic: si ya no ve el chat, no se hace.
        if (!(await canSeeChat(viewer, id))) continue;
        try {
          await patchChatAs(ctx.workspaceId, { id: ctx.personId }, id, LINES_PATCH[s.do]);
          done++;
        } catch {
          /* ese chat no: sigue con los demás */
        }
      }
      return { ok: done > 0, partial: done < ids.length, message: translator(ctx.locale)('result', { done, total: ids.length }), href: '/app/lines/inbox' };
    },
  }),
  readTool({
    name: 'inbox_chat_details',
    app: 'inbox',
    description:
      "The state of one chat in the person's own Inbox: inbox, archived or snoozed, folders, which number or email account, unread, pinned, favorite, muted, reminder, whether it has a draft, notes or scheduled messages. No message text.",
    input: detailInput,
    run: async (ctx, { chat }: z.infer<typeof detailInput>) => {
      if (delegatedIdentity()) return { error: 'not_available_here' };
      return inboxChatDetails(ctx.personId, chat);
    },
  }),
  readTool({
    name: 'lines_chat_details',
    app: 'groups',
    description:
      'The state of one Lines chat the person can see: line, status (open or closed), archived, who it is assigned to, labels, unread, since when it waits for a reply, members of a group, pinned, flagged, muted, snoozed. No message text.',
    input: detailInput,
    run: async (ctx, { chat }: z.infer<typeof detailInput>) => linesChatDetails(ctx, chat),
  }),
  readTool({
    name: 'inbox_activity',
    app: 'inbox',
    description: "Messages received and sent per day in the person's own Inbox (WhatsApp and email), and how many chats had activity each day. Counts only, no text. Use for 'how many messages did I get this week', 'my activity per day'.",
    input: activityInput,
    run: async (ctx, { days }: z.infer<typeof activityInput>) => {
      if (delegatedIdentity()) return { error: 'not_available_here' };
      return inboxActivity(ctx, days ?? 14);
    },
  }),
  readTool({
    name: 'lines_activity',
    app: 'groups',
    description: 'Messages received and sent per day in the Lines chats the person can see (optionally one line), and how many chats had activity each day. Counts only, no text.',
    input: linesActivityInput,
    run: async (ctx, { days, line }: z.infer<typeof linesActivityInput>) => linesActivity(ctx, days ?? 14, line),
  }),
];

// Para los tests: las vistas de Inbox que acepta la tanda existen en la lista.
export const _inboxBulkViewsValid = INBOX_BULK_VIEWS.every((v) => (INBOX_VIEWS as readonly string[]).includes(v));
