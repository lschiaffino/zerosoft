import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser, isWorkspaceAdmin, realUserId, type SessionUser } from '@/lib/session';
import { canAccessTrackProject, getProject } from '@/lib/track-data';
import { canSeeView, getSavedView, type TrackSavedView } from '@/lib/track-ux';
import { getVisibleListView } from '@/lib/track-list-views';
import { trackWorkspaceId } from '@/lib/track-labels';
import { getSlackConnection, slackChannelsFor, slackConfigured } from '@/lib/track-slack';
import { getViewChannel, listViewChannels, openToWorkspace, removeViewChannel, setViewChannel } from '@/lib/track-view-slack-channels';
import type { ViewKind } from '@/lib/track-view-subscriptions';
import { recordAudit } from '@/lib/track-audit';
import { invalidBody, notFound, trackError, unauthorized } from '@/lib/track-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Canal de Slack de una vista guardada de Track (como Linear): cuando entra un
 * issue nuevo a la vista, se publica en ese canal (lib/track-view-slack-channels).
 * Lo elige el dueño de la vista o un admin del workspace, entre los canales de
 * la instalación de Slack del workspace. GET dice si Slack está conectado, si
 * quien mira es admin y los canales de las vistas que ve; con ?options=1, los
 * canales que puede elegir. POST elige el canal, DELETE (?kind&viewId) lo quita.
 * Solo se publican issues de teams abiertos a todo el workspace: una vista de
 * un team privado no puede tener canal (400 private_team).
 */
const kindSchema = z.enum(['team', 'list']);
const schema = z.object({
  kind: kindSchema,
  viewId: z.string().min(1).max(64),
  channelId: z.string().trim().min(1).max(40).regex(/^[A-Z0-9_]+$/i),
  locale: z.enum(['en', 'es', 'pt']).optional(),
});

function ctx(user: SessionUser) {
  return {
    me: realUserId(user),
    ws: trackWorkspaceId(user.team?.id ?? null, user.id),
    admin: isWorkspaceAdmin(user),
    scope: { teamId: user.team?.id ?? null, ownerId: user.id, workspaceId: user.workspace?.id ?? user.team?.id ?? null },
  };
}

/**
 * La vista, si la persona la ve y puede elegir su canal (su dueño o un admin).
 * null = no existe o no la ve (404); 'forbidden' = la ve pero no es suya (403).
 */
async function manageableView(user: SessionUser, kind: ViewKind, viewId: string): Promise<{ view: TrackSavedView; open: boolean } | null | 'forbidden'> {
  const c = ctx(user);
  let view: TrackSavedView | undefined;
  let open = true;
  if (kind === 'team') {
    view = await getSavedView(viewId, c.me);
    if (!view || !canSeeView(view, c.me)) return null;
    const project = await getProject(view.project_id);
    if (!project || !(await canAccessTrackProject(project, c.scope.teamId, user.id))) return null;
    open = openToWorkspace(project);
  } else {
    view = await getVisibleListView(viewId, c.me, user.team?.id ?? '', c.scope.workspaceId ?? '');
    if (!view) return null;
  }
  if (view.user_id !== c.me && !c.admin) return 'forbidden';
  return { view, open };
}

export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const c = ctx(user);
  const connected = Boolean(await getSlackConnection(c.ws));
  if (req.nextUrl.searchParams.get('options') === '1') {
    if (!connected) return trackError(409, 'slack_not_connected');
    try {
      return NextResponse.json({ channels: await slackChannelsFor(c.ws, c.admin, c.me) });
    } catch {
      return trackError(502, 'slack_error');
    }
  }
  return NextResponse.json({
    configured: slackConfigured(),
    connected,
    admin: c.admin,
    rows: connected ? await listViewChannels(c.ws, c.me) : [],
  });
}

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return invalidBody(parsed.error);
  const { kind, viewId, channelId, locale } = parsed.data;
  const c = ctx(user);
  const found = await manageableView(user, kind, viewId);
  if (!found) return notFound();
  if (found === 'forbidden') return trackError(403, 'forbidden');
  if (!found.open) return trackError(400, 'private_team');
  if (!(await getSlackConnection(c.ws))) return trackError(409, 'slack_not_connected');
  // El canal tiene que ser uno de los que esta persona puede elegir (o el que la vista ya tenía); el nombre sale de Slack.
  const existing = await getViewChannel(kind, viewId);
  let channel: { id: string; name: string } | null =
    existing && existing.workspaceId === c.ws && existing.channelId === channelId ? { id: existing.channelId, name: existing.channelName } : null;
  if (!channel) {
    try {
      channel = (await slackChannelsFor(c.ws, c.admin, c.me)).find((ch) => ch.id === channelId) ?? null;
    } catch {
      return trackError(502, 'slack_error');
    }
  }
  if (!channel) return trackError(400, 'invalid_channel');
  await setViewChannel({ kind, viewId, workspaceId: c.ws, scope: c.scope, channelId: channel.id, channelName: channel.name, setBy: c.me, locale });
  await recordAudit({
    workspaceId: c.ws,
    actorId: c.me,
    action: 'integration.updated',
    entityType: 'integration',
    entityLabel: `Slack #${channel.name || channel.id} · ${found.view.name}`,
    projectId: kind === 'team' ? found.view.project_id : null,
    data: { view: viewId },
  });
  return NextResponse.json({ kind, viewId, channelId: channel.id, channelName: channel.name });
}

export async function DELETE(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const kind = kindSchema.safeParse(req.nextUrl.searchParams.get('kind'));
  const viewId = req.nextUrl.searchParams.get('viewId') ?? '';
  if (!kind.success || !viewId || viewId.length > 64) return trackError(400, 'invalid_input');
  const found = await manageableView(user, kind.data, viewId);
  if (!found) return notFound();
  if (found === 'forbidden') return trackError(403, 'forbidden');
  const c = ctx(user);
  const existing = await getViewChannel(kind.data, viewId);
  if (!existing || existing.workspaceId !== c.ws) return notFound();
  await removeViewChannel(kind.data, viewId);
  await recordAudit({
    workspaceId: c.ws,
    actorId: c.me,
    action: 'integration.updated',
    entityType: 'integration',
    entityLabel: `Slack #${existing.channelName || existing.channelId} · ${found.view.name}`,
    projectId: kind.data === 'team' ? found.view.project_id : null,
    data: { view: viewId, removed: true },
  });
  return NextResponse.json({ kind: kind.data, viewId, channelId: null });
}
