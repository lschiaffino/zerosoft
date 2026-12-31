import { NextRequest } from 'next/server';
import { z } from 'zod';
import { cJson, crewLimit, parseBody, withCrew, type Ctx } from '@/lib/crew/http';
import { openWorkspacePr } from '@/lib/crew/workspaces';
import { LIMITS } from '@/lib/crew/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const schema = z.object({ title: z.string().max(LIMITS.title).optional(), draft: z.boolean().optional() }).nullable();

/**
 * POST: abre el pull request con lo que hay en el workspace (commit, rama y PR con tu cuenta de GitHub, desde el
 * servidor). Con el PR abierto, sube los cambios nuevos como otro commit en la misma rama.
 */
export async function POST(req: NextRequest, ctx: Ctx) {
  return withCrew(async ({ actor }) => {
    const limited = await crewLimit(`ws-pr:${actor.person}`, 30, 3600);
    if (limited) return limited;
    const { id } = await ctx.params;
    const body = (await parseBody(req, schema)) ?? {};
    return cJson({ workspace: await openWorkspacePr(actor, id, body) });
  });
}
