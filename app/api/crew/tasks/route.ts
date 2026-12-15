import { after, NextRequest } from 'next/server';
import { z } from 'zod';
import { cJson, crewLimit, parseBody, withCrew } from '@/lib/crew/http';
import { createTask, listTasks, startTask } from '@/lib/crew/core';
import { CREW_AGENTS, CrewError, LIMITS } from '@/lib/crew/types';
import { crewIssueFor } from '@/lib/crew-track';
import { runnerState } from '@/lib/crew/runner';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
// Arrancar la VM (clon del repo incluido) corre después de responder, dentro de esta función.
export const maxDuration = 300;

/**
 * GET: tus tareas y las compartidas de tu workspace con un repo que también ves (sin tokens ni claves). Con
 * `?issue=<id o identificador de Track>`, solo las que salieron de ese issue, si lo ves en Track (404 si no).
 */
export async function GET(req: NextRequest) {
  return withCrew(async ({ actor, user }) => {
    const ref = req.nextUrl.searchParams.get('issue');
    if (ref === null) return cJson({ tasks: await listTasks(actor) });
    const issue = await crewIssueFor(user, ref);
    if (!issue) throw new CrewError('issue_not_found', 404);
    return cJson({ tasks: await listTasks(actor, { trackIssueId: issue.issueId }) });
  });
}

const createSchema = z.object({
  repo: z.string().min(3).max(141),
  baseBranch: z.string().max(LIMITS.branch).optional(),
  prompt: z.string().min(1).max(LIMITS.prompt),
  title: z.string().max(LIMITS.title).optional(),
  agent: z.enum(CREW_AGENTS).optional(),
  /** Issue de Track (UUID o identificador) del que sale la tarea. */
  trackIssueId: z.string().min(1).max(64).optional(),
});

/** POST: crea una tarea (en cola) y arranca su VM enseguida, en su propia rama. */
export async function POST(req: NextRequest) {
  return withCrew(async ({ actor, user }) => {
    // Con el corredor de prueba (e2e) no hay VMs que cuidar: sin tope por hora (cada tope escribe en la base).
    const limited = runnerState().fake ? null : await crewLimit(`create:${actor.person}`, 60, 3600);
    if (limited) return limited;
    const { trackIssueId, ...input } = await parseBody(req, createSchema);
    // El issue tiene que verse en Track (privados e invitados incluidos); se guarda su UUID.
    const issue = trackIssueId ? await crewIssueFor(user, trackIssueId) : null;
    if (trackIssueId && !issue) throw new CrewError('issue_not_found', 404);
    const task = await createTask(actor, { ...input, trackIssueId: issue?.issueId });
    after(() => startTask(task.id).catch(() => null));
    return cJson({ task }, 201);
  });
}
