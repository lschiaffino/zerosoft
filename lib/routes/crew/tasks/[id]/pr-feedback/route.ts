import { NextRequest } from 'next/server';
import { cJson, crewLimit, withCrew, type Ctx } from '@/lib/crew/http';
import { taskPrFeedback } from '@/lib/crew/core';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET: los checks en rojo (con el final del log) y los comentarios del pull request de la tarea, leídos de GitHub con
 * tu token (solo quien la creó). Solo lectura: no escribe en la base ni en GitHub.
 */
export async function GET(_req: NextRequest, ctx: Ctx) {
  return withCrew(async ({ actor }) => {
    const limited = await crewLimit(`pr-feedback:${actor.person}`, 120, 3600);
    if (limited) return limited;
    const { id } = await ctx.params;
    return cJson({ feedback: await taskPrFeedback(actor, id) });
  });
}
