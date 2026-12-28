import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { planningContext, readJson } from '@/lib/track-planning-http';
import { getAccessiblePlan } from '@/lib/track-plans';
import { createPlanChannel, getPlanChannel, linkPlanChannel, planWorkspace, slackChannelSlug, unlinkPlanChannel } from '@/lib/track-plan-slack';
import { getSlackConnection, slackChannelsFor } from '@/lib/track-slack';
import { recordAudit } from '@/lib/track-audit';
import { invalidBody, notFound, trackError, unauthorized } from '@/lib/track-http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ id: string }> };

/**
 * El canal de Slack de un project (lib/track-plan-slack): verlo, crearlo con
 * el nombre del project, vincular uno existente o desvincularlo. Lo hace quien
 * puede editar el project; los canales que se ofrecen son los de siempre
 * (slackChannelsFor: públicos, y a un admin también los privados donde están
 * el bot y su cuenta de Slack).
 */
async function load(props: Props) {
  const { id } = await props.params;
  const ctx = await planningContext();
  if (!ctx) return { res: unauthorized() } as const;
  const plan = await getAccessiblePlan(id, ctx.scope);
  if (!plan) return { res: notFound() } as const;
  return { ctx, plan, ws: planWorkspace(plan) } as const;
}

export async function GET(_req: NextRequest, props: Props) {
  const a = await load(props);
  if ('res' in a) return a.res;
  if (!(await getSlackConnection(a.ws))) return NextResponse.json({ connected: false, channel: null, channels: [], suggested: slackChannelSlug(a.plan.name) });
  const channel = await getPlanChannel(a.plan.id, a.ws);
  let channels: Array<{ id: string; name: string }> = [];
  if (!channel) {
    try {
      channels = await slackChannelsFor(a.ws, a.ctx.admin, a.ctx.actorId);
    } catch {
      channels = [];
    }
  }
  return NextResponse.json({ connected: true, channel, channels, suggested: slackChannelSlug(a.plan.name) });
}

const schema = z.union([
  z.object({ create: z.literal(true), locale: z.enum(['en', 'es', 'pt']).optional() }),
  z.object({ channelId: z.string().trim().min(1).max(40).regex(/^[A-Z0-9_]+$/i), locale: z.enum(['en', 'es', 'pt']).optional() }),
]);

/** Crea el canal ({ create: true }) o vincula uno existente ({ channelId }). */
export async function POST(req: NextRequest, props: Props) {
  const a = await load(props);
  if ('res' in a) return a.res;
  const parsed = schema.safeParse(await readJson(req));
  if (!parsed.success) return invalidBody(parsed.error);
  if (!(await getSlackConnection(a.ws))) return trackError(409, 'slack_not_connected');
  const locale = parsed.data.locale ?? null;
  let channel;
  if ('create' in parsed.data) {
    const res = await createPlanChannel(a.plan, a.ctx.actorId, locale);
    if (!res.ok) return trackError(res.error === 'slack_error' ? 502 : 409, res.error);
    channel = res.channel;
  } else {
    const wanted = parsed.data.channelId;
    let options: Array<{ id: string; name: string }>;
    try {
      options = await slackChannelsFor(a.ws, a.ctx.admin, a.ctx.actorId);
    } catch {
      return trackError(502, 'slack_error');
    }
    // El nombre sale de Slack, no del pedido; un canal que la persona no puede elegir no se vincula.
    const found = options.find((c) => c.id === wanted);
    if (!found) return trackError(400, 'invalid_channel');
    channel = await linkPlanChannel(a.plan, found, a.ctx.actorId, locale);
  }
  await recordAudit({
    workspaceId: a.ws,
    actorId: a.ctx.actorId,
    action: 'integration.updated',
    entityType: 'integration',
    entityLabel: `Slack #${channel.channelName || channel.channelId} · ${a.plan.name}`,
    data: { planId: a.plan.id, created: channel.createdHere },
  });
  return NextResponse.json({ connected: true, channel, channels: [], suggested: slackChannelSlug(a.plan.name) }, { status: 201 });
}

export async function DELETE(_req: NextRequest, props: Props) {
  const a = await load(props);
  if ('res' in a) return a.res;
  const current = await getPlanChannel(a.plan.id, a.ws);
  if (!current || !(await unlinkPlanChannel(a.plan.id))) return notFound();
  await recordAudit({
    workspaceId: a.ws,
    actorId: a.ctx.actorId,
    action: 'integration.updated',
    entityType: 'integration',
    entityLabel: `Slack #${current.channelName || current.channelId} · ${a.plan.name}`,
    data: { planId: a.plan.id, unlinked: true },
  });
  return NextResponse.json({ ok: true });
}
