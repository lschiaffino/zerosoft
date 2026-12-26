import { NextRequest } from 'next/server';
import { cJson, withCrew, type Ctx } from '@/lib/crew/http';
import { workspaceChat } from '@/lib/crew/workspaces';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET: la conversación del agente de un workspace tuyo (tus mensajes, sus respuestas y las herramientas que usó), leída
 * de la sesión que el agente guarda en la VM. Solo la dueña, con el workspace listo. Nada se guarda.
 */
export async function GET(_req: NextRequest, ctx: Ctx) {
  return withCrew(async ({ actor }) => {
    const { id } = await ctx.params;
    return cJson({ messages: await workspaceChat(actor, id) });
  });
}
