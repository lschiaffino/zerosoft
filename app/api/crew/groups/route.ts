import { after, NextRequest } from 'next/server';
import { z } from 'zod';
import { cJson, crewLimit, parseBody, withCrew } from '@/lib/crew/http';
import { createTaskGroup, startTask } from '@/lib/crew/core';
import { CREW_AGENTS, LIMITS, PLAN } from '@/lib/crew/types';
import { runnerState } from '@/lib/crew/runner';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
// Arrancar las VMs (un clon por parte) corre después de responder, dentro de esta función.
export const maxDuration = 300;

const schema = z.object({
  repo: z.string().min(3).max(141),
  baseBranch: z.string().max(LIMITS.branch).optional(),
  agent: z.enum(CREW_AGENTS).optional(),
  model: z.string().max(20).optional(),
  request: z.string().min(1).max(LIMITS.prompt),
  parts: z
    .array(z.object({ title: z.string().max(LIMITS.title), prompt: z.string().min(1).max(PLAN.part) }))
    .min(PLAN.minParts)
    .max(PLAN.maxParts),
});

/**
 * POST: crea una tarea por parte de un pedido repartido (de 2 a 6), unidas en un grupo, y arranca sus VMs en paralelo.
 * Todas privadas de quien las crea, con el mismo repo, rama base, agente y modelo.
 */
export async function POST(req: NextRequest) {
  return withCrew(async ({ actor }) => {
    const limited = runnerState().fake ? null : await crewLimit(`create:${actor.person}`, 60, 3600);
    if (limited) return limited;
    const input = await parseBody(req, schema, 96 * 1024);
    const tasks = await createTaskGroup(actor, input);
    after(() => Promise.all(tasks.map((t) => startTask(t.id).catch(() => null))));
    return cJson({ tasks }, 201);
  });
}
