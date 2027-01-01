/**
 * El asistente cuenta y lista los chats de Inbox y de Lines por estado, con las
 * mismas consultas que las listas de la app (así los números son los que la
 * persona ve en pantalla):
 *
 * - inbox_chats: cuántos hay en la bandeja (sin archivar), sin leer, por
 *   responder, esperando, pospuestos, archivados, sin carpeta o en una carpeta,
 *   y la lista de un estado de a páginas (nombre, última actividad; nunca el
 *   texto de un mensaje). Usa listThreadsPage (lib/inbox/core.ts): la misma
 *   bandeja, con los chats repetidos en varios números juntados en una fila y
 *   sin los bloqueados.
 * - lines_chats: lo mismo en Lines con listChats (lib/groups.ts) y el acceso
 *   de quien mira (groupsViewer, chatAccessSql): solo los chats que esa persona
 *   puede ver, con los teléfonos ocultos como en la app (maskChat).
 *
 * Acceso: Inbox es siempre de la persona real de la sesión (ctx.personId) y
 * nunca corre con un token delegado. Solo lectura de datos de la lista: no
 * piden permiso para leer chats.
 */
import { z } from 'zod';
import { delegatedIdentity } from '../mcp/identity';
import { wrapUntrusted } from '../mcp/untrusted';
import { inboxCounts, listFolders as listInboxFolders, listThreadsPage, type ListOptions } from '../inbox/core';
import { loadInternalSet } from '../internal-contacts';
import { groupsViewer, maskChat } from '../groups-access';
import { listChats, type ChatFilter } from '../groups';
import { listFolders as listLineFolders } from '../groups-lines';
import { readTool, type AssistantTool, type ToolCtx } from './registry';

/** Filas por página al contar (el tope de listThreadsPage). */
const COUNT_PAGE = 1000;
/** Hasta cuántos chats se cuentan uno por uno; más que eso se informa como "más de". */
const COUNT_CAP = 5000;
const DEFAULT_LIMIT = 25;
const MAX_LIMIT = 100;

// ---------------------------------------------------------------------------
// Inbox
// ---------------------------------------------------------------------------

export const INBOX_STATES = ['inbox', 'unread', 'reply', 'waiting', 'snoozed', 'archived', 'nofolder', 'pinned', 'favorites', 'drafts', 'scheduled', 'sent', 'whatsapp', 'email', 'groups', 'newsletters'] as const;
export type InboxState = (typeof INBOX_STATES)[number];

/** Qué es cada estado, para que el modelo no confunda uno con otro. */
const INBOX_STATE_MEANING: Record<InboxState, string> = {
  inbox: 'in the inbox: not archived, not done, not snoozed (what the main list shows)',
  unread: 'in the inbox and unread',
  reply: 'in the inbox, the last message is theirs and waits for the person to reply (no groups, no newsletters, no internal people)',
  waiting: 'in the inbox, the person wrote last and is waiting for an answer',
  snoozed: 'snoozed until later',
  archived: 'archived or done (the Archived list)',
  nofolder: 'in the inbox and in no folder',
  pinned: 'pinned',
  favorites: 'in the inbox and marked as favorite',
  sent: 'where the person wrote (any state)',
  whatsapp: 'WhatsApp chats in the inbox',
  email: 'email threads in the inbox',
  groups: 'WhatsApp groups in the inbox',
  newsletters: 'newsletters in the inbox',
  drafts: 'with an unsent draft',
  scheduled: 'with a scheduled message',
};

interface Counted {
  count: number;
  /** true si hay más de COUNT_CAP (count es el tope). */
  more?: true;
}

/** Cuenta los chats de una vista o carpeta recorriendo la lista real, de a páginas. */
async function countInbox(owner: string, opts: ListOptions): Promise<Counted> {
  let cursor: string | null = null;
  let n = 0;
  do {
    const page = await listThreadsPage(owner, { ...opts, limit: COUNT_PAGE, cursor });
    n += page.threads.length;
    cursor = page.next;
    if (n >= COUNT_CAP && cursor) return { count: n, more: true };
  } while (cursor);
  return { count: n };
}

const shown = (c: Counted) => (c.more ? `${c.count}+` : c.count);

/** Una carpeta de Inbox por id o por nombre (de la persona). */
async function inboxFolderId(owner: string, ref: string): Promise<{ id: string; name: string } | null> {
  const folders = await listInboxFolders(owner);
  const want = ref.trim().toLowerCase();
  const f = folders.find((x) => x.id === ref) ?? folders.find((x) => x.name.toLowerCase() === want) ?? folders.find((x) => x.name.toLowerCase().includes(want));
  return f ? { id: f.id, name: f.name } : null;
}

const inboxInput = z.object({
  state: z.enum(INBOX_STATES).optional().describe('Which chats to count and list. Default "inbox" (not archived).'),
  folder: z.string().trim().min(1).max(120).optional().describe('A folder name or id: only the chats in it (and its subfolders) that are in the inbox.'),
  limit: z.number().int().min(0).max(MAX_LIMIT).optional().describe(`Chats to list (default ${DEFAULT_LIMIT}; 0 = only the counts).`),
  cursor: z.string().max(400).optional().describe('The `next` of the previous call, for the next page.'),
});

export async function inboxChats(ctx: ToolCtx, input: z.infer<typeof inboxInput>) {
  const owner = ctx.personId;
  const now = new Date();
  const internal = await loadInternalSet(ctx.workspaceId, { inboxOwner: owner });
  const base: ListOptions = { now, internal };
  const state = input.state ?? 'inbox';
  let folder: { id: string; name: string } | null = null;
  if (input.folder) {
    folder = await inboxFolderId(owner, input.folder);
    if (!folder) return { error: 'folder_not_found', folder: input.folder, hint: 'Use inbox_folders to see the folder names.' };
  }
  const opts: ListOptions = folder ? { ...base, folderId: folder.id } : { ...base, view: state };
  // Los números de la barra de Inbox, contados como la lista (sin repetir el mismo chat en dos números).
  const sql = await inboxCounts(owner, now, internal);
  const [inbox, unread, reply] = await Promise.all([countInbox(owner, { ...base, view: 'inbox' }), countInbox(owner, { ...base, view: 'unread' }), countInbox(owner, { ...base, view: 'reply' })]);
  const counts: Record<string, number | string> = {
    inbox: shown(inbox),
    unread: shown(unread),
    reply: shown(reply),
    snoozed: sql.snoozed,
    archived: sql.archived,
    scheduled: sql.scheduled,
  };
  const selected = folder ? await countInbox(owner, opts) : state in counts ? null : await countInbox(owner, opts);
  if (selected) counts[folder ? 'folder' : state] = shown(selected);
  const limit = input.limit ?? DEFAULT_LIMIT;
  const page = limit > 0 ? await listThreadsPage(owner, { ...opts, limit, cursor: input.cursor ?? null }) : null;
  return {
    state: folder ? `folder "${folder.name}" (in the inbox)` : state,
    meaning: folder ? 'chats of this folder and its subfolders that are in the inbox' : INBOX_STATE_MEANING[state],
    counts,
    countsMeaning: Object.fromEntries(INBOX_STATES.filter((s) => s in counts).map((s) => [s, INBOX_STATE_MEANING[s]])),
    ...(page
      ? {
          chats: page.threads.map((t) => ({
            id: t.id,
            name: t.title || t.handle,
            channel: t.channel,
            group: t.kind === 'group',
            unread: t.unread,
            lastMessageAt: t.lastMessageAt,
            ...(t.pinned ? { pinned: true } : {}),
            href: `/app/inbox?t=${t.id}`,
          })),
          next: page.next,
        }
      : {}),
    note: 'Exact numbers from the same lists the person sees. List data only, no message text.',
    href: folder ? `/app/inbox/f/${folder.id}` : '/app/inbox',
  };
}

// ---------------------------------------------------------------------------
// Lines
// ---------------------------------------------------------------------------

export const LINES_STATES = ['open', 'unread', 'unanswered', 'mine', 'unassigned', 'flagged', 'closed', 'archived'] as const;
export type LinesState = (typeof LINES_STATES)[number];

const LINES_STATE_MEANING: Record<LinesState, string> = {
  open: 'open and not archived (what the main list shows)',
  unread: 'open, not archived, unread',
  unanswered: 'open, not archived, waiting for the team to reply',
  mine: 'open, not archived, assigned to the person',
  unassigned: 'open, not archived, assigned to nobody',
  flagged: 'open, not archived, flagged',
  closed: 'closed',
  archived: 'archived',
};

function linesQuery(state: LinesState): { filter: ChatFilter; archived?: boolean } {
  if (state === 'archived') return { filter: 'all', archived: true };
  if (state === 'open') return { filter: 'all' };
  return { filter: state };
}

const linesInput = z.object({
  state: z.enum(LINES_STATES).optional().describe('Which chats to count and list. Default "open" (not archived).'),
  folder: z.string().trim().min(1).max(120).optional().describe('A Lines folder name or id (the person\'s own or a team folder), or "none" for chats in no folder.'),
  line: z.string().trim().min(1).max(120).optional().describe('Only the chats of this line (number id).'),
  limit: z.number().int().min(0).max(MAX_LIMIT).optional().describe(`Chats to list (default ${DEFAULT_LIMIT}; 0 = only the counts).`),
  cursor: z.string().max(40).optional().describe('The `next` of the previous call, for the next page.'),
});

export async function linesChats(ctx: ToolCtx, input: z.infer<typeof linesInput>) {
  const viewer = await groupsViewer(ctx.workspaceId, ctx.personId, ctx.user.role);
  const state = input.state ?? 'open';
  let folderId: string | undefined;
  let folderName: string | undefined;
  if (input.folder) {
    if (input.folder.toLowerCase() === 'none') folderId = 'none';
    else {
      const res = await listLineFolders(ctx.workspaceId, viewer.me, viewer);
      const all = [...res.folders, ...res.team];
      const want = input.folder.toLowerCase();
      const f = all.find((x) => x.id === input.folder) ?? all.find((x) => x.name.toLowerCase() === want) ?? all.find((x) => x.name.toLowerCase().includes(want));
      if (!f) return { error: 'folder_not_found', folder: input.folder, hint: 'Use lines_folders to see the folder names.' };
      folderId = f.id;
      folderName = f.name;
    }
  }
  const scope = { viewer, ...(folderId ? { folderId } : {}), ...(input.line ? { numberId: input.line } : {}) };
  const total = async (s: LinesState) => (await listChats(ctx.workspaceId, ctx.personId, { ...linesQuery(s), ...scope, limit: 1, count: true })).total;
  const counts: Record<string, number> = {};
  for (const s of ['open', 'unread', 'unanswered', 'mine', 'unassigned', 'archived'] as const) counts[s] = await total(s);
  if (!(state in counts)) counts[state] = await total(state);
  const limit = input.limit ?? DEFAULT_LIMIT;
  const offset = Math.max(0, Number.parseInt(input.cursor ?? '0', 10) || 0);
  const page = limit > 0 ? await listChats(ctx.workspaceId, ctx.personId, { ...linesQuery(state), ...scope, limit, offset, count: false }) : null;
  return {
    state,
    meaning: LINES_STATE_MEANING[state],
    ...(folderName ? { folder: folderName } : folderId === 'none' ? { folder: 'no folder' } : {}),
    counts,
    countsMeaning: Object.fromEntries(Object.keys(counts).map((s) => [s, LINES_STATE_MEANING[s as LinesState]])),
    ...(page
      ? {
          chats: page.rows.map((c) => {
            const m = maskChat(viewer, c);
            return {
              id: m.id,
              name: m.name,
              group: m.kind === 'group',
              unread: m.unread,
              lastMessageAt: m.lastMessageAt,
              ...(m.assignedTo ? { assigned: m.assignedTo === ctx.personId ? 'me' : 'someone else' } : {}),
              href: `/app/lines/inbox/${m.id}`,
            };
          }),
          next: page.rows.length === limit && offset + limit < (counts[state] ?? Infinity) ? String(offset + limit) : null,
        }
      : {}),
    note: 'Exact numbers from the same lists the person sees (only the chats they can access). List data only, no message text.',
    href: '/app/lines/inbox',
  };
}

/** Los nombres de los chats los escriben otros (nombre de WhatsApp, asunto del grupo): van marcados como datos. */
function untrustedNames<T extends object>(op: string, r: T): T {
  const chats = (r as { chats?: unknown }).chats;
  return Array.isArray(chats) ? ({ ...r, chats: wrapUntrusted(op, chats) } as T) : r;
}

// ---------------------------------------------------------------------------
// Herramientas
// ---------------------------------------------------------------------------

export const chatListTools: AssistantTool[] = [
  readTool({
    name: 'inbox_chats',
    // Inbox es personal: no depende de las apps del workspace.
    app: 'inbox',
    description:
      "Count and list the person's own Inbox chats (WhatsApp and email) by state, with the same lists the app shows: in the inbox (not archived), unread, waiting for their reply, waiting for an answer, snoozed, archived, in no folder, pinned, with drafts, with scheduled messages, or in a folder. ALWAYS use this for 'how many chats', 'how many unarchived', 'list my unread chats', 'which chats are in X'. Returns exact counts plus a page of chats (name, last activity; no message text); pass `next` as cursor for more.",
    input: inboxInput,
    run: async (ctx, input: z.infer<typeof inboxInput>) => {
      if (delegatedIdentity()) return { error: 'not_available_here' };
      return untrustedNames('inbox.chats', await inboxChats(ctx, input));
    },
  }),
  readTool({
    name: 'lines_chats',
    app: 'groups',
    description:
      "Count and list the Lines chats the person can see, by state, with the same lists the app shows: open (not archived), unread, waiting for a reply, mine, unassigned, flagged, closed, archived; optionally in a folder ('none' = no folder) or a line. ALWAYS use this for 'how many chats in Lines', 'how many archived', 'list the unassigned chats'. Returns exact counts plus a page of chats (name, last activity; no message text); pass `next` as cursor for more.",
    input: linesInput,
    run: async (ctx, input: z.infer<typeof linesInput>) => untrustedNames('lines.chats', await linesChats(ctx, input)),
  }),
];
