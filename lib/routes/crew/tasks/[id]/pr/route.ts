import { NextRequest } from 'next/server';
import { z } from 'zod';
import { cJson, crewLimit, parseBody, withCrew, type Ctx } from '@/lib/crew/http';
import { openTaskPr } from '@/lib/crew/core';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// El título, la descripción y el mensaje del commit que revisó la dueña (los limpia y recorta el servidor).
const prSchema = z
  .object({ draft: z.boolean().optional(), title: z.string().max(1000).optional(), body: z.string().max(20_000).optional(), message: z.string().max(8000).optional() })
  .nullable();

/**
 * POST: abre el pull request con los cambios de la tarea, con tu token de GitHub (solo quien la creó), con el título y la
 * descripción que mandes (o los de siempre). Con el PR abierto, sube los cambios nuevos con el mensaje que mandes.
 */
export async function POST(req: NextRequest, ctx: Ctx) {
  return withCrew(async ({ actor }) => {
    const limited = await crewLimit(`pr:${actor.person}`, 30, 3600);
    if (limited) return limited;
    const { id } = await ctx.params;
    const input = await parseBody(req, prSchema);
    return cJson({ task: await openTaskPr(actor, id, { draft: input?.draft, title: input?.title, body: input?.body, message: input?.message }) });
  });
}
