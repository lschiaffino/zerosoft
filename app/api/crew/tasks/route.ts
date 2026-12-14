import { after, NextRequest } from 'next/server';
import { z } from 'zod';
import { cJson, crewLimit, parseBody, withCrew } from '@/lib/crew/http';
import { createTask, listTasks, startTask } from '@/lib/crew/core';
import { CREW_AGENTS, LIMITS } from '@/lib/crew/types';
import { runnerState } from '@/lib/crew/runner';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
// Arrancar la VM (clon del repo incluido) corre después de responder, dentro de esta función.
export const maxDuration = 300;

/** GET: tus tareas y las compartidas de tu workspace con un repo que también ves (sin tokens ni claves). */
export async function GET() {
  return withCrew(async ({ actor }) => cJson({ tasks: await listTasks(actor) }));
}

const createSchema = z.object({
  repo: z.string().min(3).max(141),
  baseBranch: z.string().max(LIMITS.branch).optional(),
  prompt: z.string().min(1).max(LIMITS.prompt),
  title: z.string().max(LIMITS.title).optional(),
  agent: z.enum(CREW_AGENTS).optional(),
});

/** POST: crea una tarea (en cola) y arranca su VM enseguida, en su propia rama. */
export async function POST(req: NextRequest) {
  return withCrew(async ({ actor }) => {
    // Con el corredor de prueba (e2e) no hay VMs que cuidar: sin tope por hora (cada tope escribe en la base).
    const limited = runnerState().fake ? null : await crewLimit(`create:${actor.person}`, 60, 3600);
    if (limited) return limited;
    const input = await parseBody(req, createSchema);
    const task = await createTask(actor, input);
    after(() => startTask(task.id).catch(() => null));
    return cJson({ task }, 201);
  });
}
