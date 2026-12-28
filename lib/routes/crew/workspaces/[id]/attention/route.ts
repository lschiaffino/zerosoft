import { NextRequest } from 'next/server';
import { z } from 'zod';
import { cJson, crewLimit, parseBody, withCrew, type Ctx } from '@/lib/crew/http';
import { notifyWorkspaceAttention } from '@/lib/crew/notify';
import { crewFake } from '@/lib/crew/runner';
import { ownWorkspace } from '@/lib/crew/workspaces';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const schema = z.object({ state: z.enum(['waiting', 'done']) });

/**
 * POST: el agente de un workspace tuyo pasó de trabajar a esperarte (o salió) mientras no lo mirabas. Lo dice el
 * navegador, que es el que ve la terminal; sale un aviso a la bandeja de la suite y, si los prendiste, como push. Uno
 * por workspace por minuto como mucho, y solo con la preferencia de avisos de Crew en "lista o falló".
 */
export async function POST(req: NextRequest, ctx: Ctx) {
  return withCrew(async ({ actor }) => {
    const { id } = await ctx.params;
    const { state } = await parseBody(req, schema);
    const row = await ownWorkspace(actor, id);
    if (row.status !== 'ready') return cJson({ sent: false });
    const limited = crewFake() ? null : await crewLimit(`ws-attention:${id}`, 1, 60);
    if (limited) return cJson({ sent: false });
    const sent = await notifyWorkspaceAttention({ id: row.id, workspace_id: actor.ws, person_id: actor.person, name: row.name, repo: row.repo }, state);
    return cJson({ sent });
  });
}
