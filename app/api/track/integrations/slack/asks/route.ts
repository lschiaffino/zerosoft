import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getCurrentUser, isWorkspaceAdmin, realUserId, type SessionUser } from '@/lib/session';
import { delegatedIdentity } from '@/lib/mcp/identity';
import { limitWrites } from '@/lib/write-limit';
import { trackWorkspaceId } from '@/lib/track-labels';
import { canAccessTrackProject, getProject } from '@/lib/track-data';
import { getSlackConnection, listSlackChannels, slackChannelsFor, slackTokenScopes } from '@/lib/track-slack';
import { askChannelPauses, deleteAskChannel, getAskChannel, listAskChannels, MAX_ASK_CHANNELS, normalizeEmoji, saveAskChannel } from '@/lib/track-slack-asks';
import { listTemplates } from '@/lib/track-templates';
import { parseFormFields } from '@/lib/track-forms';
import { recordAudit } from '@/lib/track-audit';
import { teamCan } from '@/lib/track-team-guard';
import { trackError, unauthorized } from '@/lib/track-http';
import type { TrackProjectRow } from '@/lib/db';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'cache-control': 'private, no-store' };

/**
 * Pedidos desde Slack (Asks) de un team: qué canales reciben pedidos, con qué
 * emoji y qué plantilla (lib/track-slack-asks.ts). Los manejan los dueños del
 * team y los admins del workspace; un team que la persona no ve responde como
 * si no existiera. Cambiarlos es solo desde la web: un token delegado (MCP)
 * puede leer, no cambiar adónde van los pedidos.
 */
async function ctx() {
  const user = await getCurrentUser();
  if (!user) return { res: unauthorized() } as const;
  const ws = trackWorkspaceId(user.team?.id ?? null, user.id);
  return { user, ws, admin: isWorkspaceAdmin(user) } as const;
}

/** El team, si existe y se ve desde el workspace activo; y si la persona lo maneja. */
async function teamFor(user: SessionUser, projectId: string | null | undefined): Promise<{ project: TrackProjectRow | null; manage: boolean }> {
  if (!projectId) return { project: null, manage: false };
  const project = await getProject(projectId);
  if (!project || !(await canAccessTrackProject(project, user.team?.id ?? null, user.id))) return { project: null, manage: false };
  return { project, manage: await teamCan(user, project, 'owner') };
}

/** Los canales del team, cada uno con su pausa si hoy no toma pedidos (`paused`: conflict, configurer o channel). */
async function listFor(ws: string, projectId: string) {
  const asks = await listAskChannels(ws, projectId);
  let known = new Map<string, { private: boolean }>();
  if (asks.length) {
    try {
      known = new Map((await listSlackChannels(ws)).map((c) => [c.id, { private: c.private }]));
    } catch {
      // Sin la lista, cada canal se mira en Slack.
    }
  }
  const pauses = asks.length ? await askChannelPauses(ws, asks, known) : new Map();
  return { asks: asks.map((a) => ({ ...a, paused: pauses.get(a.id) ?? null })), max: MAX_ASK_CHANNELS };
}

/** Canales que reciben pedidos para el team, los que se pueden elegir y las plantillas del team. */
export async function GET(req: NextRequest) {
  const a = await ctx();
  if ('res' in a) return a.res;
  const { project, manage } = await teamFor(a.user, req.nextUrl.searchParams.get('projectId'));
  if (!project) return trackError(404, 'not_found');
  if (!manage) return trackError(403, 'forbidden');
  if (!(await getSlackConnection(a.ws))) return NextResponse.json({ connected: false, channels: [], asks: [], templates: [], max: MAX_ASK_CHANNELS }, { headers: NO_STORE });
  let channels: Array<{ id: string; name: string }>;
  try {
    channels = await slackChannelsFor(a.ws, a.admin, realUserId(a.user));
  } catch {
    return trackError(502, 'slack_error');
  }
  const templates = (await listTemplates(project.id)).map((t) => ({ id: t.id, name: t.name, fields: parseFormFields(t.fields).length }));
  // Sin reactions:read (una conexión de antes de los pedidos), el emoji no crea nada hasta reconectar. null: no se sabe.
  const scopes = await slackTokenScopes(a.ws);
  const reactions = scopes ? scopes.includes('reactions:read') : null;
  return NextResponse.json({ connected: true, channels, templates, reactions, ...(await listFor(a.ws, project.id)) }, { headers: NO_STORE });
}

const schema = z.object({
  projectId: z.string().trim().min(1).max(64),
  channelId: z.string().trim().min(1).max(40).regex(/^[A-Z0-9_]+$/i),
  emoji: z.string().trim().max(64).nullish(),
  templateId: z.string().trim().max(64).nullish(),
});

/** Prende los pedidos de un canal para el team (o cambia su emoji y su plantilla). */
export async function POST(req: NextRequest) {
  if (delegatedIdentity()) return trackError(403, 'web_only');
  const a = await ctx();
  if ('res' in a) return a.res;
  const limited = await limitWrites('track-slack-asks', realUserId(a.user), 30, 60);
  if (limited) return limited;
  const parsed = schema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return trackError(400, 'invalid_input');
  const { project, manage } = await teamFor(a.user, parsed.data.projectId);
  if (!project) return trackError(404, 'not_found');
  if (!manage) return trackError(403, 'forbidden');
  if (!(await getSlackConnection(a.ws))) return trackError(409, 'slack_not_connected');
  const emojiRaw = parsed.data.emoji?.trim() ?? '';
  const emoji = emojiRaw ? normalizeEmoji(emojiRaw) : null;
  if (emojiRaw && !emoji) return trackError(400, 'invalid_emoji');
  // El canal tiene que ser uno de los que esta persona puede elegir (o el que el team ya tenía); el nombre sale de
  // Slack, no del pedido.
  const current = (await listAskChannels(a.ws, project.id)).find((c) => c.channelId === parsed.data.channelId);
  let channel: { id: string; name: string } | null = current ? { id: current.channelId, name: current.channelName } : null;
  if (!channel) {
    try {
      channel = (await slackChannelsFor(a.ws, a.admin, realUserId(a.user))).find((c) => c.id === parsed.data.channelId) ?? null;
    } catch {
      return trackError(502, 'slack_error');
    }
  }
  if (!channel) return trackError(400, 'invalid_channel');
  const res = await saveAskChannel(a.ws, project, {
    channelId: channel.id,
    channelName: channel.name,
    emoji,
    templateId: parsed.data.templateId || null,
    actorId: realUserId(a.user),
  });
  if (!res.ok) {
    const status = res.error === 'invalid_template' || res.error === 'invalid_channel' ? 400 : res.error === 'slack_error' ? 502 : 409;
    return trackError(status, res.error);
  }
  await recordAudit({
    workspaceId: a.ws,
    actorId: realUserId(a.user),
    action: 'integration.updated',
    entityType: 'integration',
    entityLabel: `Slack requests #${channel.name || channel.id} · ${project.name}`,
    projectId: project.id,
    data: { asks: { channel: channel.id, emoji, template: res.channel.templateId } },
  });
  return NextResponse.json(await listFor(a.ws, project.id), { headers: NO_STORE });
}

/** Deja de recibir pedidos de un canal. */
export async function DELETE(req: NextRequest) {
  if (delegatedIdentity()) return trackError(403, 'web_only');
  const a = await ctx();
  if ('res' in a) return a.res;
  const id = req.nextUrl.searchParams.get('id') ?? '';
  const row = id ? await getAskChannel(a.ws, id) : undefined;
  // De otro workspace, o de un team que no ve: como si no existiera.
  const { project, manage } = row ? await teamFor(a.user, row.projectId) : { project: null, manage: false };
  if (!row || !project) return trackError(404, 'not_found');
  if (!manage) return trackError(403, 'forbidden');
  if (!(await deleteAskChannel(a.ws, row.id))) return trackError(404, 'not_found');
  await recordAudit({
    workspaceId: a.ws,
    actorId: realUserId(a.user),
    action: 'integration.updated',
    entityType: 'integration',
    entityLabel: `Slack requests #${row.channelName || row.channelId} · ${project.name}`,
    projectId: project.id,
    data: { asks: { channel: row.channelId, removed: true } },
  });
  return NextResponse.json(await listFor(a.ws, project.id), { headers: NO_STORE });
}
