import { after, NextRequest } from 'next/server';
import { z } from 'zod';
import { cJson, crewLimit, parseBody, withCrew } from '@/lib/crew/http';
import { createTask, groupPr, listTasks, startTask } from '@/lib/crew/core';
import { CREW_AGENTS, CrewError, LIMITS } from '@/lib/crew/types';
import { crewIssueFor, startIssueForCrew } from '@/lib/crew-track';
import { runnerState } from '@/lib/crew/runner';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
// Arrancar la VM (clon del repo incluido) corre después de responder, dentro de esta función.
export const maxDuration = 300;

/**
 * GET: tus tareas y las compartidas de tu workspace con un repo que también ves (sin tokens ni claves). Con
 * `?issue=<id o identificador de Track>`, solo las que salieron de ese issue, si lo ves en Track (404 si no). Con `?group=<id>`,
 * las partes de un pedido repartido y el PR que las junta, si es tuyo.
 */
export async function GET(req: NextRequest) {
  return withCrew(async ({ actor, user }) => {
    const ref = req.nextUrl.searchParams.get('issue');
    // Con `?group=<id>`: las partes de un pedido repartido por el coordinador que ves, en orden.
    const group = req.nextUrl.searchParams.get('group');
    // Con el grupo va el PR que junta las partes, si quien mira lo abrió (solo lo ve ella).
    if (group !== null) {
      const ok = group && group.length <= 64;
      return cJson({ tasks: ok ? await listTasks(actor, { groupId: group }) : [], groupPr: ok ? await groupPr(actor, group) : null });
    }
    if (ref === null) return cJson({ tasks: await listTasks(actor) });
    const issue = await crewIssueFor(user, ref);
    if (!issue) throw new CrewError('issue_not_found', 404);
    return cJson({ tasks: await listTasks(actor, { trackIssueId: issue.issueId }) });
  });
}

const createSchema = z.object({
  repo: z.string().min(3).max(141),
  baseBranch: z.string().max(LIMITS.branch).optional(),
  /** Sin pedido, con `trackIssueId`: el del issue (identificador, título, descripción y link), como al delegarle el issue. */
  prompt: z.string().min(1).max(LIMITS.prompt).optional(),
  title: z.string().max(LIMITS.title).optional(),
  agent: z.enum(CREW_AGENTS).optional(),
  /** El modelo de Claude Code (opus, sonnet, haiku) o el nivel de razonamiento de Codex (low, medium, high); '' = el del agente. */
  model: z.string().max(20).optional(),
  /** Issue de Track (UUID o identificador) del que sale la tarea. */
  trackIssueId: z.string().min(1).max(64).optional(),
  /** Número de un issue de GitHub del mismo repo. Sin pedido, el pedido es el del issue (número, título, descripción y link). */
  githubIssue: z.number().int().min(1).max(999_999_999).optional(),
});

/**
 * POST: crea una tarea (en cola) y arranca su VM enseguida, en su propia rama. Con `githubIssue`, la tarea sale de ese
 * issue del repo (se comprueba con tu token) y el PR lo cierra al mergear. Desde un issue de Track, el issue queda
 * asignado a quien la crea si no tenía a nadie y pasa a "en curso" si estaba en backlog, por hacer o triage.
 */
export async function POST(req: NextRequest) {
  return withCrew(async ({ actor, user }) => {
    // Con el corredor de prueba (e2e) no hay VMs que cuidar: sin tope por hora (cada tope escribe en la base).
    const limited = runnerState().fake ? null : await crewLimit(`create:${actor.person}`, 60, 3600);
    if (limited) return limited;
    const { trackIssueId, githubIssue, prompt, title, ...input } = await parseBody(req, createSchema);
    // El issue tiene que verse en Track (privados e invitados incluidos); se guarda su UUID.
    const issue = trackIssueId ? await crewIssueFor(user, trackIssueId) : null;
    if (trackIssueId && !issue) throw new CrewError('issue_not_found', 404);
    const ask = prompt ?? issue?.prompt ?? '';
    if (!ask && !githubIssue) throw new CrewError('prompt_required', 400);
    const task = await createTask(actor, { ...input, prompt: ask, title: title ?? (prompt ? undefined : issue?.title), trackIssueId: issue?.issueId, ghIssue: githubIssue });
    if (issue) await startIssueForCrew(issue.issueId, actor.person);
    after(() => startTask(task.id).catch(() => null));
    return cJson({ task }, 201);
  });
}
