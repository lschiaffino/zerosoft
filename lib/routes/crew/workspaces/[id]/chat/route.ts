import { NextRequest } from 'next/server';
import { cJson, withCrew, type Ctx } from '@/lib/crew/http';
import { workspaceChat, workspaceChatSessions } from '@/lib/crew/workspaces';
import { isSessionId } from '@/lib/crew/chat';
import { CrewError } from '@/lib/crew/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET: la conversación del agente de un workspace tuyo (tus mensajes, sus respuestas, las herramientas que usó y el
 * diff de cada edición), leída de la sesión que el agente guarda en la VM: la más nueva, o la de `?session=<uuid>`.
 * Con `?sessions=1`, además la lista de sesiones guardadas para elegir una. Solo la dueña, con el workspace listo.
 * Nada se guarda.
 */
export async function GET(req: NextRequest, ctx: Ctx) {
  return withCrew(async ({ actor }) => {
    const { id } = await ctx.params;
    const sp = req.nextUrl.searchParams;
    const session = sp.get('session') ?? '';
    if (session && !isSessionId(session)) throw new CrewError('invalid_input', 400);
    const messages = await workspaceChat(actor, id, session);
    if (sp.get('sessions') !== '1') return cJson({ messages });
    return cJson({ messages, sessions: await workspaceChatSessions(actor, id) });
  });
}
