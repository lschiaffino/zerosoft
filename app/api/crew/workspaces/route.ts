import { after, NextRequest } from 'next/server';
import { z } from 'zod';
import { cJson, crewLimit, parseBody, withCrew } from '@/lib/crew/http';
import { createWorkspace, listWorkspaces, startWorkspace } from '@/lib/crew/workspaces';
import { crewFake } from '@/lib/crew/runner';
import { CrewError, LIMITS, WS_AGENTS, WS_LIMITS } from '@/lib/crew/types';
import { crewIssueFor, startIssueForCrew } from '@/lib/crew-track';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
// Armar la VM (clon, rama, agente instalado) corre después de responder, dentro de esta función.
export const maxDuration = 300;

/** GET: tus workspaces (solo los tuyos: tienen tu terminal adentro). */
export async function GET() {
  return withCrew(async ({ actor }) => cJson({ workspaces: await listWorkspaces(actor) }));
}

const createSchema = z.object({
  repo: z.string().min(3).max(141),
  baseBranch: z.string().max(LIMITS.branch).optional(),
  name: z.string().max(WS_LIMITS.name).optional(),
  agent: z.enum(WS_AGENTS).optional(),
  /** Issue de Track (UUID o identificador) al que queda vinculado: el PR lo cierra al mergear. */
  trackIssueId: z.string().min(1).max(64).optional(),
  /** Número de un issue de GitHub del repo: da el nombre y el pedido para el agente, y el PR lo cierra. */
  githubIssue: z.number().int().min(1).max(10_000_000).optional(),
});

/** POST: crea un workspace (repo, rama propia desde `baseBranch`, agente de la primera pestaña) y arma su VM enseguida. */
export async function POST(req: NextRequest) {
  return withCrew(async ({ actor, user }) => {
    const limited = crewFake() ? null : await crewLimit(`workspace:${actor.person}`, 30, 3600);
    if (limited) return limited;
    const { trackIssueId, githubIssue, ...input } = await parseBody(req, createSchema);
    if (trackIssueId && githubIssue) throw new CrewError('invalid_input', 400);
    const issue = trackIssueId ? await crewIssueFor(user, trackIssueId) : null;
    if (trackIssueId && !issue) throw new CrewError('issue_not_found', 404);
    const workspace = await createWorkspace(actor, { ...input, trackIssueId: issue?.issueId, trackTitle: issue?.title, trackPrompt: issue?.prompt, ghIssue: githubIssue });
    if (issue) await startIssueForCrew(issue.issueId, actor.person);
    after(() => startWorkspace(workspace.id).catch(() => null));
    return cJson({ workspace }, 201);
  });
}
