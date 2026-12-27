import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { planningContext, readJson } from '@/lib/track-planning-http';
import { canAccessTrackProject, getProject } from '@/lib/track-data';
import { getDeletedIssue, listDeletedIssues, purgeDeletedIssue, restoreDeletedIssue, TRASH_DAYS } from '@/lib/track-trash';
import { recordAudit } from '@/lib/track-audit';
import { isTeamGuest } from '@/lib/track-team-roles';
import { invalidBody, notFound, trackError, unauthorized } from '@/lib/track-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ id: string }> };

const bodySchema = z.object({ issueId: z.string().min(1).max(64) });

/** El team, solo si quien pide lo ve: un team privado no muestra su papelera a quien no es miembro. */
async function load(id: string) {
  const ctx = await planningContext();
  if (!ctx) return { error: unauthorized() } as const;
  const project = await getProject(id);
  if (!project || !(await canAccessTrackProject(project, ctx.scope.teamId, ctx.scope.ownerId))) return { error: notFound() } as const;
  return { ctx, project } as const;
}

/** Issues borrados del team en los últimos 30 días ("Recently deleted"), lo más nuevo primero. */
export async function GET(_req: NextRequest, props: Props) {
  const { id } = await props.params;
  const r = await load(id);
  if ('error' in r) return r.error;
  return NextResponse.json({ ...(await listDeletedIssues(r.project.id)), days: TRASH_DAYS });
}

/** Restaura un issue borrado, con los sub-issues que se borraron con él. Body: { issueId }. */
export async function POST(req: NextRequest, props: Props) {
  const { id } = await props.params;
  const r = await load(id);
  if ('error' in r) return r.error;
  // Un invitado ve el team pero no maneja su papelera.
  if (await isTeamGuest(r.project, r.ctx.actorId)) return trackError(403, 'forbidden');
  const parsed = bodySchema.safeParse(await readJson(req));
  if (!parsed.success) return invalidBody(parsed.error);
  const issue = await getDeletedIssue(r.project.id, parsed.data.issueId);
  if (!issue) return notFound();
  const restored = await restoreDeletedIssue(r.project.id, issue.id);
  if (!restored) return notFound();
  await recordAudit({
    workspaceId: r.project.team_id ?? r.project.owner_id ?? '',
    actorId: r.ctx.actorId,
    action: 'issue.restored',
    entityType: 'issue',
    entityId: issue.id,
    entityLabel: `${issue.identifier} ${issue.title}`,
    projectId: r.project.id,
    data: restored > 1 ? { withSubIssues: restored - 1 } : {},
  });
  return NextResponse.json({ ok: true, restored });
}

/** Borra del todo un issue de la papelera (no se puede deshacer). Solo owner/admin, como borrar. Query: issueId. */
export async function DELETE(req: NextRequest, props: Props) {
  const { id } = await props.params;
  const r = await load(id);
  if ('error' in r) return r.error;
  if (!r.ctx.admin) return trackError(403, 'forbidden');
  const parsed = bodySchema.safeParse({ issueId: new URL(req.url).searchParams.get('issueId') ?? '' });
  if (!parsed.success) return invalidBody(parsed.error);
  // Se lee antes de borrar: después no queda de dónde sacar el identificador para el audit log.
  const issue = await getDeletedIssue(r.project.id, parsed.data.issueId);
  if (!issue) return notFound();
  const purged = await purgeDeletedIssue(r.project.id, issue.id);
  if (!purged) return notFound();
  // Borrar del todo no se deshace: queda quién lo hizo.
  await recordAudit({
    workspaceId: r.project.team_id ?? r.project.owner_id ?? '',
    actorId: r.ctx.actorId,
    action: 'issue.purged',
    entityType: 'issue',
    entityId: issue.id,
    entityLabel: `${issue.identifier} ${issue.title}`,
    projectId: r.project.id,
    data: purged > 1 ? { withSubIssues: purged - 1 } : {},
  });
  return NextResponse.json({ ok: true, purged });
}
