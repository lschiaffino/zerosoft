import { z } from 'zod';
import { iJson, parseBody, withOwnerWs } from '@/lib/inbox/http';
import { copyOwnerOrder, pinSharedForMe, addComment, deleteComment, MAX_COMMENT, MAX_SHARES, setShareReply, shareThread, sharedThreadView, sharedWithMe, threadTeam, threadViewersBeat, unshareThread } from '@/lib/inbox/team';
import { discardTeamDraft, saveTeamDraft, sendTeamDraft, teamReply } from '@/lib/inbox/team-drafts';
import { LIMITS } from '@/lib/inbox/types';
import { limitWrites } from '@/lib/write-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Compartir y comentar hilos de Inbox con el equipo (lib/inbox/team.ts). Ruta fija (sin [id]) para no sumar rutas
 * dinámicas (docs/routes-budget.md).
 *
 * GET                  los hilos que compartieron conmigo.
 * GET ?thread=<id>     dueña, con quién está compartido, comentarios y a quién más se puede compartir.
 * GET ?view=<id>       el hilo compartido para leer (mensajes en texto) más lo del equipo.
 * POST { op: 'share', thread, userIds, canReply? } | { op: 'unshare', thread, userId } | { op: 'comment', thread, body }
 *    | { op: 'setReply', thread, userId, canReply }  la dueña da o saca "puede responder"
 *    | { op: 'reply', thread, body, clientId? }      quien recibió, con permiso, responde desde la cuenta de la dueña
 *    | { op: 'deleteComment', id }
 *    | { op: 'draft', thread, body }            quien recibió guarda su borrador de respuesta ('' lo descarta)
 *    | { op: 'discardDraft', id }               quien lo escribió o la dueña lo descartan
 *    | { op: 'sendDraft', id, body?, clientId? } la dueña lo manda desde su cuenta (con su edición)
 *    | { op: 'viewing', thread, typing }       latido de quien tiene el hilo abierto: devuelve quién más lo mira y si
 *                                              escribe una respuesta ({ others, shared }); sin límite de escrituras
 *    | { op: 'leave', thread }                 cerró el hilo: deja de figurar en el acto
 * Las operaciones de borradores devuelven lo del equipo actualizado (lib/inbox/team-drafts.ts).
 *
 * Siempre la persona real de la sesión; nunca con un token delegado (MCP): withOwnerWs responde 401.
 */
export async function GET(req: Request) {
  return withOwnerWs(async (me, { ws }) => {
    const sp = new URL(req.url).searchParams;
    const view = sp.get('view');
    if (view) {
      const [shared, team] = await Promise.all([sharedThreadView(me, view), threadTeam(me, ws, view)]);
      return iJson({ ...shared, team });
    }
    const thread = sp.get('thread');
    if (thread) return iJson({ team: await threadTeam(me, ws, thread) });
    return iJson({ shared: await sharedWithMe(me) });
  });
}

const id = z.string().min(1).max(200);
const bodySchema = z.discriminatedUnion('op', [
  z.object({ op: z.literal('share'), thread: id, userIds: z.array(id).min(1).max(MAX_SHARES), canReply: z.boolean().optional() }),
  z.object({ op: z.literal('setReply'), thread: id, userId: id, canReply: z.boolean() }),
  z.object({ op: z.literal('reply'), thread: id, body: z.string().min(1).max(LIMITS.message), clientId: z.string().min(1).max(100).optional() }),
  z.object({ op: z.literal('unshare'), thread: id, userId: id }),
  z.object({ op: z.literal('comment'), thread: id, body: z.string().min(1).max(MAX_COMMENT) }),
  z.object({ op: z.literal('deleteComment'), id }),
  z.object({ op: z.literal('draft'), thread: id, body: z.string().max(LIMITS.draft) }),
  z.object({ op: z.literal('discardDraft'), id }),
  z.object({ op: z.literal('sendDraft'), id, body: z.string().min(1).max(LIMITS.message).optional(), clientId: z.string().min(1).max(100).optional() }),
  z.object({ op: z.literal('viewing'), thread: id, typing: z.boolean().optional() }),
  z.object({ op: z.literal('leave'), thread: id }),
  z.object({ op: z.literal('pinMine'), thread: id, pinned: z.boolean() }),
  z.object({ op: z.literal('copyOwnerOrder') }),
]);

export async function POST(req: Request) {
  return withOwnerWs(async (me, { ws }) => {
    const body = await parseBody(req, bodySchema);
    // El latido de "quién más mira" llega cada pocos segundos desde cada hilo abierto: no gasta el límite de escrituras.
    if (body.op === 'viewing') return iJson(await threadViewersBeat(me, body.thread, body.typing === true));
    if (body.op === 'leave') return iJson(await threadViewersBeat(me, body.thread, null));
    const limited = await limitWrites('inbox', me);
    if (limited) return limited;
    switch (body.op) {
      case 'share':
        return iJson({ team: await shareThread(me, ws, body.thread, body.userIds, { canReply: body.canReply }) });
      case 'setReply':
        return iJson({ team: await setShareReply(me, ws, body.thread, body.userId, body.canReply) });
      case 'reply':
        await teamReply(me, body.thread, body.body, body.clientId);
        return iJson({ team: await threadTeam(me, ws, body.thread) });
      case 'unshare':
        await unshareThread(me, body.thread, body.userId);
        return iJson({ ok: true });
      case 'pinMine':
        // El orden propio de Compartidos conmigo: solo la fila de quien pide; nada de la dueña.
        await pinSharedForMe(me, body.thread, body.pinned);
        return iJson({ shared: await sharedWithMe(me) });
      case 'copyOwnerOrder':
        await copyOwnerOrder(me);
        return iJson({ shared: await sharedWithMe(me) });
      case 'comment':
        return iJson({ comment: await addComment(me, body.thread, body.body) }, 201);
      case 'deleteComment':
        await deleteComment(me, body.id);
        return iJson({ ok: true });
      case 'draft':
        await saveTeamDraft(me, body.thread, body.body);
        return iJson({ team: await threadTeam(me, ws, body.thread) });
      case 'discardDraft':
        return iJson({ team: await threadTeam(me, ws, await discardTeamDraft(me, body.id)) });
      case 'sendDraft':
        return iJson({ team: await threadTeam(me, ws, await sendTeamDraft(me, body.id, body.body, body.clientId)) });
    }
  });
}
