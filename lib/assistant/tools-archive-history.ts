/**
 * El asistente mira el historial de archivado (lib/archive-events.ts) de Inbox y de Lines: qué chats se archivaron o
 * desarchivaron, cuándo, desde dónde y si llegó a WhatsApp. Solo lectura.
 *
 * Inbox es personal: solo los chats de quien pregunta. Lines: solo los chats que la persona puede ver, con los
 * mismos permisos que la lista (chatAccessSql) y los nombres enmascarados si su rol lo pide. Sin texto de mensajes.
 */
import { z } from 'zod';
import { ARCHIVE_SOURCES, listArchiveHistory } from '../archive-events';
import { chatAccessSql, groupsViewer, maskChatName } from '../groups-access';
import { delegatedIdentity } from '../mcp/identity';
import { readTool, type AssistantTool } from './registry';

const input = z.object({
  source: z.enum(ARCHIVE_SOURCES).optional().describe('Only changes made from here: app (a click or E), bulk, assistant, snooze, phone (done on WhatsApp), auto, api or mcp.'),
  limit: z.number().int().min(1).max(100).optional().describe('How many, newest first (default 20).'),
  cursor: z.string().max(200).optional().describe('The `next` value from a previous call, to see older ones.'),
});

const NOTE =
  'History starts when this feature shipped: older archive changes are not recorded. `delivery` (sent, pending, failed, skipped) is only on the newest change of each chat made from zerosoft; changes made on the phone have no delivery.';

export const archiveHistoryTools: AssistantTool[] = [
  readTool({
    name: 'inbox_archive_history',
    app: 'inbox',
    description:
      "The person's own Inbox archive history, newest first: which chats were archived or unarchived, when, from where (here, several at once, the assistant, snooze, the phone, automatic, API, MCP) and whether it reached WhatsApp. Use it for 'what did I archive last', 'what got archived from my phone', 'did my archive reach WhatsApp'. Chat names only, never message text.",
    input,
    run: async (ctx, i) => {
      if (delegatedIdentity()) return { error: 'not_available_here' };
      const page = await listArchiveHistory('inbox', ctx.personId, { source: i.source ?? null, limit: i.limit ?? 20, cursor: i.cursor ?? null });
      return { ...page, note: NOTE, where: '/app/inbox › Archived › Archive history' };
    },
  }),
  readTool({
    name: 'lines_archive_history',
    app: 'groups',
    description:
      'The Lines archive history for the chats this person can see, newest first: archived or unarchived, when, from where, who did it (person id) and whether it reached WhatsApp. Chat names only, never message text.',
    input,
    run: async (ctx, i) => {
      const viewer = await groupsViewer(ctx.workspaceId, ctx.personId, ctx.user.role);
      const page = await listArchiveHistory('lines', viewer.ws, { source: i.source ?? null, limit: i.limit ?? 20, cursor: i.cursor ?? null, access: chatAccessSql(viewer) });
      return { ...page, items: page.items.map((x) => ({ ...x, chatName: maskChatName(viewer, x.chatName) })), note: NOTE, where: '/app/groups › Archived › Archive history' };
    },
  }),
];
