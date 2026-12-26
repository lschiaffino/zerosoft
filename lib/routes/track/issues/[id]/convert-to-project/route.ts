import { NextResponse } from 'next/server';
import { getCurrentUser, realUserId } from '@/lib/session';
import { canAccessTrackProject, getIssue, getProject } from '@/lib/track-data';
import { notFound, trackError, unauthorized } from '@/lib/track-http';
import { convertIssueToProject } from '@/lib/track-issue-to-project';
import { planningClosed } from '@/lib/track-plans';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * "Convert to project", como en Linear: crea un project con el título, la
 * descripción, el responsable, la prioridad, las fechas y el team del issue, y
 * pasa el issue y sus sub-issues a ese project como issues sueltos.
 */
export async function POST(_req: Request, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const scope = { teamId: user.team?.id ?? null, ownerId: user.id };
  const issue = await getIssue(id);
  const team = issue ? await getProject(issue.project_id) : undefined;
  if (!issue || !team || !(await canAccessTrackProject(team, scope.teamId, scope.ownerId))) return notFound();
  // Un invitado de Track no ve ni crea projects.
  if (await planningClosed(scope)) return trackError(403, 'forbidden');
  if (issue.archived_at) return trackError(400, 'archived');
  const res = await convertIssueToProject(issue, scope, realUserId(user));
  if (!res.ok) return trackError(400, res.error);
  return NextResponse.json({ plan: { id: res.plan.id, name: res.plan.name }, moved: res.moved }, { status: 201 });
}
