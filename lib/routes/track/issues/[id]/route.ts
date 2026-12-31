import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser, isWorkspaceAdmin, realUserId } from '@/lib/session';
import { claimTriage, validateIssueRefs } from '@/lib/track-bulk';
import { deleteIssue, getIssue, getProject, updateIssue, canAccessTrackProject } from '@/lib/track-data';
import { issueUpdateSchema } from '@/lib/track-schema';
import { invalidBody, notFound, trackError, unauthorized } from '@/lib/track-http';
import { CONFLICT_HEADER, editedElsewhere } from '@/lib/offline-idempotency';
import { startAssigneeFor } from '@/lib/track-user-prefs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function accessibleIssue(id: string, teamId: string | null, ownerId: string) {
  const issue = await getIssue(id);
  if (!issue) return null;
  const project = await getProject(issue.project_id);
  if (!project) return null;
  if (!(await canAccessTrackProject(project, teamId, ownerId))) return null;
  return { issue, project };
}

export async function GET(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await getCurrentUser();
  if (!user) return unauthorized();

  const found = await accessibleIssue(params.id, user.team?.id ?? null, user.id);
  if (!found) return notFound();

  return NextResponse.json(found.issue);
}

export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await getCurrentUser();
  if (!user) return unauthorized();

  const found = await accessibleIssue(params.id, user.team?.id ?? null, user.id);
  if (!found) return notFound();
  const { issue, project } = found;

  const body: unknown = await req.json().catch(() => null);
  const parsed = issueUpdateSchema.safeParse(body);
  if (!parsed.success) return invalidBody(parsed.error);

  const invalid = await validateIssueRefs(project, parsed.data, { ownerId: user.id, issueId: issue.id });
  if (invalid) return trackError(400, invalid);

  // Preferencia de la persona (como Linear): pasar a en curso un issue sin nadie se lo asigna.
  const me = await startAssigneeFor(issue, parsed.data, realUserId(user), user.id);
  const payload = me ? { ...parsed.data, assigneeId: me } : parsed.data;

  // Asignar o mover un issue en triage lo acepta: si no, quedaría oculto de las
  // listas y de My tasks aunque alguien ya esté trabajando en él.
  if (issue.triage && (parsed.data.statusId !== undefined || parsed.data.assigneeId !== undefined)) {
    await claimTriage(issue.id);
  }

  // Gana lo último que llega; si alguien guardó otra versión después de la que
  // la persona editó (sin conexión), la respuesta lo dice y la página avisa.
  const conflict = editedElsewhere(req, issue.updated_at);
  // updateIssue emite issue.updated / issue.status_changed (after).
  const updated = await updateIssue(params.id, payload, realUserId(user));
  return NextResponse.json(updated, conflict ? { headers: { [CONFLICT_HEADER]: '1' } } : undefined);
}

export async function DELETE(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await getCurrentUser();
  if (!user) return unauthorized();

  const found = await accessibleIssue(params.id, user.team?.id ?? null, user.id);
  if (!found) return notFound();
  // Igual que el borrado masivo: borrar (con sus subtasks) es solo para owner/admin.
  if (!isWorkspaceAdmin(user)) return trackError(403, 'forbidden');

  await deleteIssue(params.id);
  return NextResponse.json({ ok: true });
}
