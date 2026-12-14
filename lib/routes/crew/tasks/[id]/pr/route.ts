import { NextRequest } from 'next/server';
import { z } from 'zod';
import { cJson, crewLimit, parseBody, withCrew, type Ctx } from '@/lib/crew/http';
import { openTaskPr } from '@/lib/crew/core';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const prSchema = z.object({ draft: z.boolean().optional() }).nullable();

/** POST: abre el pull request con los cambios de la tarea, con tu token de GitHub (solo quien la creó). */
export async function POST(req: NextRequest, ctx: Ctx) {
  return withCrew(async ({ actor }) => {
    const limited = await crewLimit(`pr:${actor.person}`, 30, 3600);
    if (limited) return limited;
    const { id } = await ctx.params;
    const input = await parseBody(req, prSchema);
    return cJson({ task: await openTaskPr(actor, id, { draft: input?.draft }) });
  });
}
