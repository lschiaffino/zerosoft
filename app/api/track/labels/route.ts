import { NextRequest, NextResponse } from 'next/server';
import { getCurrentUser, realUserId } from '@/lib/session';
import { canCreateWorkspaceLabels, createLabel, listLabels, projectWorkspaceId, trackWorkspaceId } from '@/lib/track-labels';
import { canAccessTrackProject, getProject } from '@/lib/track-data';
import { labelCreateSchema } from '@/lib/track-schema';
import { invalidBody, trackError, unauthorized } from '@/lib/track-http';
import { teamCan, teamLabelParentOk } from '@/lib/track-team-guard';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Labels del workspace activo (con ?counts=1, cuántos issues usan cada uno).
 * Cada uno trae parent_id (grupo) y project_id (team). Con ?projectId=<team>
 * (o ?teamId=), solo los que valen para ese team: los generales y los suyos
 * (como el menú L de Linear).
 */
export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const ws = trackWorkspaceId(user.team?.id ?? null, user.id);
  const sp = req.nextUrl.searchParams;
  const rows = await listLabels(ws, sp.get('counts') === '1');
  const team = sp.get('projectId') ?? sp.get('teamId');
  // `canCreate`: si puede crear labels generales (un invitado de Track no): el selector no le ofrece "Crear".
  return NextResponse.json({
    rows: team ? rows.filter((l) => !l.project_id || l.project_id === team) : rows,
    canCreate: await canCreateWorkspaceLabels(ws, realUserId(user)),
  });
}

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const parsed = labelCreateSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return invalidBody(parsed.error);
  const ws = trackWorkspaceId(user.team?.id ?? null, user.id);
  // Label de un team: el team tiene que ser de este workspace.
  if (parsed.data.projectId) {
    const project = await getProject(parsed.data.projectId);
    // Un team de este workspace que la persona ve (un privado ajeno cuenta como inexistente).
    if (!project || projectWorkspaceId(project) !== ws || !(await canAccessTrackProject(project, user.team?.id ?? null, user.id))) {
      return trackError(400, 'invalid_project');
    }
    // Labels del team: según el permiso del team (lib/track-team-roles).
    if (!(await teamCan(user, project, 'labels'))) return trackError(403, 'forbidden');
    if (parsed.data.parentId && !(await teamLabelParentOk(ws, parsed.data.parentId, project.id))) return trackError(400, 'invalid_parent');
  } else if (!(await canCreateWorkspaceLabels(ws, realUserId(user)))) {
    // Un label general vale para todo el workspace: un invitado de Track no lo crea.
    return trackError(403, 'forbidden');
  }
  const res = await createLabel(ws, parsed.data);
  if (!res.ok) return res.reason === 'not_found' ? trackError(400, 'invalid_parent') : trackError(409, 'duplicate_label');
  return NextResponse.json(res.label, { status: 201 });
}
