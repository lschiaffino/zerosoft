import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser, isWorkspaceAdmin, realUserId } from '@/lib/session';
import { teamCapabilities } from '@/lib/track-team-roles';
import { deleteProject, getProject, updateProject, canAccessTrackProject } from '@/lib/track-data';
import { projectUpdateSchema } from '@/lib/track-schema';
import { rescheduleAutoCycles, syncAutoCycles } from '@/lib/track-auto-cycles';
import { invalidBody, notFound, trackError, unauthorized } from '@/lib/track-http';
import { getDb } from '@/lib/db';
import { setTeamParent } from '@/lib/track-plan-statuses';
import { pruneWorkspacePlanLabels } from '@/lib/track-plans';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function accessibleProject(id: string, teamId: string | null, ownerId: string) {
  const project = await getProject(id);
  if (!project) return null;
  if (!(await canAccessTrackProject(project, teamId, ownerId))) return null;
  return project;
}

export async function GET(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await getCurrentUser();
  if (!user) return unauthorized();

  const project = await accessibleProject(params.id, user.team?.id ?? null, user.id);
  if (!project) return notFound();

  return NextResponse.json(project);
}

export async function PATCH(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await getCurrentUser();
  if (!user) return unauthorized();

  const project = await accessibleProject(params.id, user.team?.id ?? null, user.id);
  if (!project) return notFound();

  const body: unknown = await req.json().catch(() => null);
  const parsed = projectUpdateSchema.safeParse(body);
  if (!parsed.success) return invalidBody(parsed.error);
  // Slug (cambia los identificadores y rompe GitHub), archivar, triage y
  // cycles automáticos son configuración delicada: solo dueños del team o
  // admins. Nombre, ícono y lo demás, según el permiso de ajustes del team.
  const { slug, status, triageEnabled, cycleAuto, cycleWeeks, cycleName, cycleCooldown, cycleUpcoming, cycleStartDay, cycleAddStarted, cycleAddCompleted, autoCloseParent, autoCloseChildren, estimateScale, parentId, ...rest } = parsed.data;
  const adminOnly =
    (slug !== undefined && slug !== project.slug) ||
    (status !== undefined && status !== project.status) ||
    (triageEnabled !== undefined && triageEnabled !== Boolean(project.triage_enabled)) ||
    (cycleAuto !== undefined && cycleAuto !== Boolean(project.cycle_auto)) ||
    (cycleWeeks !== undefined && cycleWeeks !== project.cycle_weeks) ||
    (cycleName !== undefined && cycleName !== project.cycle_name) ||
    (cycleCooldown !== undefined && cycleCooldown !== (project.cycle_cooldown ?? 0)) ||
    (cycleUpcoming !== undefined && cycleUpcoming !== (project.cycle_upcoming ?? 1)) ||
    (cycleStartDay !== undefined && cycleStartDay !== (project.cycle_start_day ?? null)) ||
    (cycleAddStarted !== undefined && cycleAddStarted !== Boolean(project.cycle_add_started)) ||
    (cycleAddCompleted !== undefined && cycleAddCompleted !== Boolean(project.cycle_add_completed)) ||
    (autoCloseParent !== undefined && autoCloseParent !== Boolean(project.auto_close_parent)) ||
    (autoCloseChildren !== undefined && autoCloseChildren !== Boolean(project.auto_close_children)) ||
    (estimateScale !== undefined && estimateScale !== (project.estimate_scale ?? 'fibonacci')) ||
    // Team padre (sub-teams): cambia de dónde salen los estados de project heredados.
    (parentId !== undefined && (parentId ?? null) !== (project.parent_id ?? null));
  const caps = await teamCapabilities(project, realUserId(user), isWorkspaceAdmin(user));
  if (adminOnly ? !caps.owner : !caps.settings) return trackError(403, 'forbidden');
  // Identificador ocupado por otro team: se avisa en vez de inventar otro.
  if (slug !== undefined && slug !== project.slug) {
    const taken = (await getDb()
      .prepare('SELECT id FROM track_projects WHERE slug = ? AND id != ? AND COALESCE(team_id, owner_id) IS ?')
      .get(slug, project.id, project.team_id ?? project.owner_id ?? null)) as { id: string } | undefined;
    if (taken) return trackError(409, 'slug_taken');
  }

  if (parentId !== undefined && (parentId ?? null) !== (project.parent_id ?? null)) {
    // El padre: un team del mismo workspace que ve quien edita, sin armar un ciclo.
    const parent = parentId ? await getProject(parentId) : null;
    if (parentId && (!parent || !(await canAccessTrackProject(parent, user.team?.id ?? null, user.id)))) return trackError(400, 'invalid_parent');
    const scope = { teamId: project.team_id ?? null, ownerId: project.owner_id ?? user.id };
    const res = await setTeamParent(scope, project.id, parentId ?? null);
    if (!res.ok) return trackError(400, 'invalid_parent');
    // Los labels heredados del padre anterior dejan de valer en los projects de este team y sus sub-teams.
    await pruneWorkspacePlanLabels(scope.teamId ?? scope.ownerId);
  }

  let updated = await updateProject(params.id, {
    slug,
    status,
    triageEnabled,
    cycleAuto,
    cycleWeeks,
    cycleName,
    cycleCooldown,
    cycleUpcoming,
    cycleStartDay,
    cycleAddStarted,
    cycleAddCompleted,
    autoCloseParent,
    autoCloseChildren,
    estimateScale,
    ...rest,
  });
  // Al cambiar la duración, el enfriamiento, cuántos próximos o el día de inicio, los próximos
  // vacíos se reprograman (como en Linear); al activarlos se crean ya los que
  // faltan.
  const today = new Date().toISOString().slice(0, 10);
  const replan =
    Boolean(project.cycle_auto) &&
    ((cycleWeeks !== undefined && cycleWeeks !== (project.cycle_weeks ?? 2)) ||
      (cycleCooldown !== undefined && cycleCooldown !== (project.cycle_cooldown ?? 0)) ||
      (cycleUpcoming !== undefined && cycleUpcoming !== (project.cycle_upcoming ?? 1)) ||
      (cycleStartDay !== undefined && cycleStartDay !== (project.cycle_start_day ?? null)));
  if (updated?.cycle_auto && replan) {
    await rescheduleAutoCycles(updated, today);
    updated = await getProject(params.id);
  } else if (updated?.cycle_auto && (cycleAuto || cycleUpcoming !== undefined || cycleCooldown !== undefined)) {
    await syncAutoCycles(updated, today);
    updated = await getProject(params.id);
  }
  return NextResponse.json(updated);
}

export async function DELETE(_req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const project = await accessibleProject(params.id, user.team?.id ?? null, user.id);
  if (!project) return notFound();
  // Borrar el team: solo sus dueños o los admins del workspace.
  if (!(await teamCapabilities(project, realUserId(user), isWorkspaceAdmin(user))).owner) return NextResponse.json({ error: 'forbidden' }, { status: 403 });

  await deleteProject(params.id);
  return NextResponse.json({ ok: true });
}
