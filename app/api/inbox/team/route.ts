import { z } from 'zod';
import { iJson, parseBody, withOwnerWs } from '@/lib/inbox/http';
import { addComment, deleteComment, MAX_COMMENT, MAX_SHARES, shareThread, sharedThreadView, sharedWithMe, threadTeam, unshareThread } from '@/lib/inbox/team';
import { discardTeamDraft, saveTeamDraft, sendTeamDraft } from '@/lib/inbox/team-drafts';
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
 * POST { op: 'share', thread, userIds } | { op: 'unshare', thread, userId } | { op: 'comment', thread, body }
 *    | { op: 'deleteComment', id }
 *    | { op: 'draft', thread, body }            quien recibió guarda su borrador de respuesta ('' lo descarta)
 *    | { op: 'discardDraft', id }               quien lo escribió o la dueña lo descartan
 *    | { op: 'sendDraft', id, body?, clientId? } la dueña lo manda desde su cuenta (con su edición)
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
  z.object({ op: z.literal('share'), thread: id, userIds: z.array(id).min(1).max(MAX_SHARES) }),
  z.object({ op: z.literal('unshare'), thread: id, userId: id }),
  z.object({ op: z.literal('comment'), thread: id, body: z.string().min(1).max(MAX_COMMENT) }),
  z.object({ op: z.literal('deleteComment'), id }),
  z.object({ op: z.literal('draft'), thread: id, body: z.string().max(LIMITS.draft) }),
  z.object({ op: z.literal('discardDraft'), id }),
  z.object({ op: z.literal('sendDraft'), id, body: z.string().min(1).max(LIMITS.message).optional(), clientId: z.string().min(1).max(100).optional() }),
]);

export async function POST(req: Request) {
  return withOwnerWs(async (me, { ws }) => {
    const limited = await limitWrites('inbox', me);
    if (limited) return limited;
    const body = await parseBody(req, bodySchema);
    switch (body.op) {
      case 'share':
        return iJson({ team: await shareThread(me, ws, body.thread, body.userIds) });
      case 'unshare':
        await unshareThread(me, body.thread, body.userId);
        return iJson({ ok: true });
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
