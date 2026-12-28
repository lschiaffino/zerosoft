import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser, realUserId } from '@/lib/session';
import { canAccessTrackProject, getProject } from '@/lib/track-data';
import { canSeeView, getSavedView } from '@/lib/track-ux';
import { getVisibleListView } from '@/lib/track-list-views';
import { listViewSubscriptions, subscribeToView, unsubscribeFromView } from '@/lib/track-view-subscriptions';
import { invalidBody, notFound, unauthorized } from '@/lib/track-http';
import { trackWorkspaceId } from '@/lib/track-labels';
import { slackDmState } from '@/lib/track-slack-dm';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Suscripciones a vistas guardadas de Track (como Linear): GET las mías, POST
 * suscribirse o dejar de seguir una vista que la persona ve. Una sola ruta
 * estática: el id va en el cuerpo. Los avisos los crea lib/track-events.
 * `slack` prende o apaga el aviso de esa vista también por DM de Slack (sin
 * `slack`, queda como estaba). GET dice además si la persona tiene los DMs de
 * Slack listos en este workspace (`slackReady`): si no, el menú lleva a Ajustes.
 */
const schema = z.object({
  kind: z.enum(['team', 'list']),
  viewId: z.string().min(1).max(64),
  subscribed: z.boolean(),
  slack: z.boolean().optional(),
});

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const me = realUserId(user);
  const slack = await slackDmState(trackWorkspaceId(user.team?.id ?? null, user.id), me).catch(() => null);
  return NextResponse.json({ rows: await listViewSubscriptions(me), slackReady: Boolean(slack?.enabled) });
}

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return invalidBody(parsed.error);
  const me = realUserId(user);
  const { kind, viewId, subscribed, slack } = parsed.data;
  if (!subscribed) {
    await unsubscribeFromView(kind, viewId, me);
    return NextResponse.json({ kind, viewId, subscribed: false });
  }
  // El workspace como lo usa la lista de Track: clave del equipo (null en los nuevos), owner y ficha.
  const scope = { teamId: user.team?.id ?? null, ownerId: user.id, workspaceId: user.workspace?.id ?? user.team?.id ?? null };
  if (kind === 'team') {
    const view = await getSavedView(viewId, me);
    if (!view || !canSeeView(view, me)) return notFound();
    const project = await getProject(view.project_id);
    if (!project || !(await canAccessTrackProject(project, scope.teamId, user.id))) return notFound();
  } else {
    const view = await getVisibleListView(viewId, me, user.team?.id ?? '', scope.workspaceId ?? '');
    if (!view) return notFound();
  }
  await subscribeToView(kind, viewId, me, scope, { slack });
  const row = (await listViewSubscriptions(me)).find((r) => r.kind === kind && r.viewId === viewId);
  return NextResponse.json({ kind, viewId, subscribed: true, slack: Boolean(row?.slack) });
}
