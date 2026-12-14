import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser, isWorkspaceAdmin, realUserId } from '@/lib/session';
import { trackWorkspaceId } from '@/lib/track-labels';
import { canAccessTrackProject, getProject } from '@/lib/track-data';
import { deleteIntegration, listIntegrationEvents } from '@/lib/track-integrations';
import {
  addMsteamsChannel,
  deleteMsteamsChannel,
  getMsteamsOutgoing,
  isMsteamsToken,
  listMsteamsChannels,
  MSTEAMS_EVENTS,
  parseMsteamsWebhookUrl,
  saveMsteamsOutgoing,
  testMsteamsChannel,
  updateMsteamsChannelEvents,
} from '@/lib/track-msteams';
import { recordAudit } from '@/lib/track-audit';
import { trackError, unauthorized } from '@/lib/track-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function load() {
  const user = await getCurrentUser();
  if (!user) return { res: unauthorized() } as const;
  const ws = trackWorkspaceId(user.team?.id ?? null, user.id);
  return { user, ws, admin: isWorkspaceAdmin(user) } as const;
}

async function state(ws: string, admin: boolean, origin: string) {
  const outgoing = await getMsteamsOutgoing(ws);
  return {
    isAdmin: admin,
    channels: await listMsteamsChannels(ws, { forViewer: true }),
    outgoing: outgoing
      ? { ...outgoing, callbackUrl: admin ? `${origin}/api/track/msteams/outgoing?i=${outgoing.id}` : null }
      : null,
    log: admin ? await listIntegrationEvents(ws, 'msteams', 10) : [],
  };
}

/** Microsoft Teams: canales con avisos y la entrada desde Teams (sin URLs de webhooks ni tokens). */
export async function GET(req: NextRequest) {
  const ctx = await load();
  if ('res' in ctx) return ctx.res;
  return NextResponse.json(await state(ctx.ws, ctx.admin, req.nextUrl.origin));
}

const events = z.array(z.enum(MSTEAMS_EVENTS)).min(1).max(MSTEAMS_EVENTS.length);
const locale = z.enum(['en', 'es', 'pt']).optional();

const actionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('addChannel'),
    projectId: z.string().trim().min(1).max(64),
    name: z.string().trim().min(1).max(100),
    webhookUrl: z.string().trim().min(10).max(2000),
    events,
    locale,
  }),
  z.object({ action: z.literal('channelEvents'), id: z.string().min(1).max(64), events }),
  z.object({ action: z.literal('removeChannel'), id: z.string().min(1).max(64) }),
  z.object({ action: z.literal('testChannel'), id: z.string().min(1).max(64) }),
  z.object({
    action: z.literal('outgoing'),
    defaultProjectId: z.string().trim().min(1).max(64).nullable().optional(),
    token: z.string().trim().min(1).max(200).nullable().optional(),
    locale,
  }),
  z.object({ action: z.literal('disconnectOutgoing') }),
]);

/** Cambios (solo admins del workspace): canales, prueba de un canal y la entrada desde Teams. */
export async function POST(req: NextRequest) {
  const ctx = await load();
  if ('res' in ctx) return ctx.res;
  const { user, ws, admin } = ctx;
  if (!admin) return trackError(403, 'forbidden');
  const parsed = actionSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return trackError(400, 'invalid_input');
  const a = parsed.data;
  const actor = realUserId(user);
  const audit = (action: 'integration.connected' | 'integration.updated' | 'integration.disconnected', data?: Record<string, unknown>) =>
    recordAudit({ workspaceId: ws, actorId: actor, action, entityType: 'integration', entityLabel: 'Microsoft Teams', data });
  const checkProject = async (id: string) => {
    const project = await getProject(id);
    return Boolean(project && (await canAccessTrackProject(project, user.team?.id ?? null, user.id)) && (project.team_id ?? project.owner_id) === ws);
  };

  if (a.action === 'addChannel') {
    if (!(await checkProject(a.projectId))) return trackError(400, 'invalid_project');
    const url = parseMsteamsWebhookUrl(a.webhookUrl);
    if (!url) return trackError(400, 'invalid_webhook');
    await addMsteamsChannel(ws, { projectId: a.projectId, name: a.name, webhookUrl: url, events: a.events, locale: a.locale ?? 'en', createdBy: actor });
    await audit('integration.updated', { linked: a.name });
  } else if (a.action === 'channelEvents') {
    if (!(await updateMsteamsChannelEvents(ws, a.id, a.events))) return trackError(404, 'not_found');
  } else if (a.action === 'removeChannel') {
    if (!(await deleteMsteamsChannel(ws, a.id))) return trackError(404, 'not_found');
    await audit('integration.updated');
  } else if (a.action === 'testChannel') {
    const res = await testMsteamsChannel(ws, a.id);
    if (!res) return trackError(404, 'not_found');
    if (!res.ok) return NextResponse.json({ ...(await state(ws, admin, req.nextUrl.origin)), test: res }, { status: 502 });
    return NextResponse.json({ ...(await state(ws, admin, req.nextUrl.origin)), test: res });
  } else if (a.action === 'outgoing') {
    if (a.defaultProjectId && !(await checkProject(a.defaultProjectId))) return trackError(400, 'invalid_project');
    if (a.token && !isMsteamsToken(a.token)) return trackError(400, 'invalid_token');
    const { created } = await saveMsteamsOutgoing(ws, { defaultProjectId: a.defaultProjectId, token: a.token, locale: a.locale, createdBy: actor });
    await audit(created ? 'integration.connected' : 'integration.updated');
  } else if (a.action === 'disconnectOutgoing') {
    if (await deleteIntegration(ws, 'msteams')) await audit('integration.disconnected');
  }
  return NextResponse.json(await state(ws, admin, req.nextUrl.origin));
}
