import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser, realUserId, type SessionUser } from '@/lib/session';
import { canEditFlows } from '@/lib/flow-http';
import { roleAtLeast } from '@/lib/roles';
import { isGuest } from '@/lib/track-access';
import { trackWorkspaceId } from '@/lib/track-labels';
import { listRunnableFlows, MAX_FLOW_ISSUES, runFlowOnIssues } from '@/lib/track-flows';
import { invalidBody, notFound, trackError, unauthorized } from '@/lib/track-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Flows que se corren sobre issues elegidos (lib/track-flows), como los Loops
 * de Linear: GET la lista (canRun false para quien no puede correr flows), POST
 * { flowId, issueIds } encola una corrida por issue. Admins y owners corren
 * todos; los demás miembros, solo los que un admin marcó para miembros; los
 * invitados de Track, ninguno.
 */
const schema = z.object({
  flowId: z.string().min(1).max(64),
  issueIds: z.array(z.string().min(1).max(64)).min(1).max(MAX_FLOW_ISSUES),
});

/** 'all' (admins), 'members' (solo los flows marcados para miembros) o null. */
async function runScope(user: SessionUser): Promise<'all' | 'members' | null> {
  if (canEditFlows(user)) return 'all';
  if (!roleAtLeast(user.role, 'member')) return null;
  if (await isGuest(trackWorkspaceId(user.team?.id ?? null, user.id), realUserId(user))) return null;
  return 'members';
}

/** Flows que se pueden correr sobre issues elegidos (manual o de issue creado/cambiado, habilitados). */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const scope = await runScope(user);
  if (!scope) return NextResponse.json({ canRun: false, flows: [] });
  const flows = await listRunnableFlows(user.id, { membersOnly: scope === 'members' });
  // Un miembro sin flows habilitados para él no ve la acción.
  return NextResponse.json({ canRun: scope === 'all' || flows.length > 0, flows });
}

/** Corre un flow sobre issues elegidos: una corrida por issue (hasta 50); admins, o miembros con un flow marcado para ellos. */
export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const scope = await runScope(user);
  if (!scope) return trackError(403, 'forbidden');
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return invalidBody(parsed.error);
  const person = user.actingUser ?? user;
  const res = await runFlowOnIssues({
    workspaceId: user.id,
    teamId: user.team?.id ?? null,
    person: { id: realUserId(user), name: person.name || person.email || null },
    flowId: parsed.data.flowId,
    issueIds: parsed.data.issueIds,
    membersOnly: scope === 'members',
  });
  if (!res.ok) return res.error === 'not_found' ? notFound() : trackError(429, 'rate_limited');
  return NextResponse.json({ started: res.started, skipped: res.skipped, rateLimited: res.rateLimited, runIds: res.runIds });
}
