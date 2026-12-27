import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser, isWorkspaceAdmin, realUserId } from '@/lib/session';
import { trackWorkspaceId } from '@/lib/track-labels';
import { deleteGithubRules, githubSyncRepoOf, listGithubRules, MAX_BRANCH_RULES, saveGithubRules } from '@/lib/track-github';
import { canAccessTrackProject, getProject } from '@/lib/track-data';
import { recordAudit } from '@/lib/track-audit';
import { githubAppConfigured } from '@/lib/track-github-app';
import { trackError, unauthorized } from '@/lib/track-http';
import { teamCan } from '@/lib/track-team-guard';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Reglas por proyecto (status por momento del PR y repo de GitHub Issues). */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  return NextResponse.json({
    rows: await listGithubRules(trackWorkspaceId(user.team?.id ?? null, user.id)),
    appAvailable: githubAppConfigured(),
  });
}

const statusRef = z.string().trim().min(1).max(64).nullable();
const schema = z.object({
  projectId: z.string().trim().min(1).max(64),
  /** null en todas y sin repo = volver a las reglas del workspace. */
  reset: z.boolean().optional(),
  onDraft: statusRef.default(null),
  onOpen: statusRef.default(null),
  onReview: statusRef.default(null),
  onApproved: statusRef.default(null),
  onMerge: statusRef.default(null),
  /** Reglas por rama destino (staging, release/*): reemplazan a las del team para esos PRs. */
  branchRules: z
    .array(
      z.object({
        pattern: z.string().trim().min(1).max(120),
        onDraft: statusRef.default(null),
        onOpen: statusRef.default(null),
        onReview: statusRef.default(null),
        onApproved: statusRef.default(null),
        onMerge: statusRef.default(null),
      }),
    )
    .max(MAX_BRANCH_RULES)
    .default([]),
  syncRepo: z
    .string()
    .trim()
    .max(200)
    .regex(/^$|^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/, 'invalid_repo')
    .nullable()
    .default(null),
});

export async function PUT(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return trackError(400, parsed.error.issues.some((i) => i.message === 'invalid_repo') ? 'invalid_repo' : 'invalid_input');
  const project = await getProject(parsed.data.projectId);
  if (!project || !(await canAccessTrackProject(project, user.team?.id ?? null, user.id))) return trackError(404, 'not_found');
  // Las reglas de GitHub de un team: sus dueños o los admins (lib/track-team-roles).
  const admin = isWorkspaceAdmin(user);
  if (!admin && !(await teamCan(user, project, 'owner'))) return trackError(403, 'forbidden');
  // El repo de GitHub Issues que entra al team es del workspace (la instalación ve todos sus repos): solo lo
  // eligen, cambian o sacan los admins. Un dueño cambia las reglas de status y deja el repo como está.
  const currentRepo = await githubSyncRepoOf(project.id);
  const askedRepo = parsed.data.syncRepo?.trim().toLowerCase() || null;
  if (!admin && !parsed.data.reset && askedRepo && askedRepo !== currentRepo) return trackError(403, 'forbidden');
  if (parsed.data.reset && (admin || !currentRepo)) {
    await deleteGithubRules(project.id);
  } else if (parsed.data.reset) {
    // Un dueño vuelve a las reglas de status del workspace; el repo que eligió un admin queda.
    const res = await saveGithubRules(project.id, { onDraft: null, onOpen: null, onReview: null, onMerge: null, syncRepo: null }, { keepRepo: true });
    if (res !== 'ok') return trackError(400, res);
  } else {
    const res = await saveGithubRules(project.id, { ...parsed.data, syncRepo: admin ? parsed.data.syncRepo || null : null }, { keepRepo: !admin });
    if (res !== 'ok') return trackError(400, res);
  }
  const ws = trackWorkspaceId(user.team?.id ?? null, user.id);
  await recordAudit({
    workspaceId: ws,
    actorId: realUserId(user),
    action: 'integration.updated',
    entityType: 'integration',
    entityLabel: `GitHub · ${project.name}`,
    projectId: project.id,
    data: parsed.data.reset ? { reset: true } : { syncRepo: admin ? parsed.data.syncRepo || null : currentRepo },
  });
  return NextResponse.json({ rows: await listGithubRules(ws) });
}
