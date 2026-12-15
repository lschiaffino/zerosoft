import { after, NextRequest } from 'next/server';
import { z } from 'zod';
import { cJson, crewLimit, parseBody, withCrew, type Ctx } from '@/lib/crew/http';
import { followUpTask, startTask } from '@/lib/crew/core';
import { runnerState } from '@/lib/crew/runner';
import { LIMITS } from '@/lib/crew/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const followUpSchema = z.object({ prompt: z.string().min(1).max(LIMITS.prompt) });

/**
 * POST: un pedido de seguimiento sobre una tarea terminada (solo quien la creó). Retoma en la misma rama con los
 * cambios que ya hizo el agente: la tarea vuelve a la cola y su VM nueva arranca después de responder (si no
 * llega, la arranca el cron).
 */
export async function POST(req: NextRequest, ctx: Ctx) {
  return withCrew(async ({ actor }) => {
    const limited = runnerState().fake ? null : await crewLimit(`create:${actor.person}`, 60, 3600);
    if (limited) return limited;
    const { id } = await ctx.params;
    const input = await parseBody(req, followUpSchema);
    const task = await followUpTask(actor, id, input);
    after(() => startTask(task.id).catch(() => null));
    return cJson({ task });
  });
}
