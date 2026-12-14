/**
 * Track — el canal de Slack de un project (track_plans), como en Linear: desde
 * la columna derecha del project se crea un canal con el nombre del project o
 * se elige uno que ya existe, y cada update del project se publica ahí.
 *
 * Un canal por project, en la instalación de Slack del workspace de Track del
 * project (team_id ?? owner_id, la clave de track_slack). Crear el canal pide
 * el permiso `channels:manage`; las instalaciones de antes tienen que
 * reconectar Slack una vez (vincular uno existente anda sin él).
 *
 * Qué se publica: el update (quién, salud y texto) con el link al project. La
 * cola guarda solo ids: el mensaje se arma al mandarlo, y antes se vuelve a
 * mirar que el canal siga vinculado y el update exista.
 */
import { getDb } from './db';
import { enqueueOutbox, IntegrationSkip, runOutboxItem } from './track-integrations';
import type { TrackPlanRow } from './track-plans';

export interface PlanChannel {
  channelId: string;
  channelName: string;
  createdHere: boolean;
}

interface ChannelRow {
  plan_id: string;
  workspace_id: string;
  channel_id: string;
  channel_name: string;
  created_here: number;
  locale: string | null;
}

/** Workspace de Track del project (la clave de track_slack). */
export function planWorkspace(plan: Pick<TrackPlanRow, 'team_id' | 'owner_id'>): string {
  return (plan.team_id ?? plan.owner_id) as string;
}

/**
 * Nombre de canal de Slack para un project: minúsculas, sin tildes, letras,
 * números, guiones y guiones bajos, hasta 80 caracteres (las reglas de Slack).
 */
export function slackChannelSlug(name: string): string {
  const slug = name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^[-_]+|[-_]+$/g, '')
    .slice(0, 80)
    .replace(/[-_]+$/g, '');
  return slug || 'project';
}

/** El canal de un project en ese workspace (o null). */
export async function getPlanChannel(planId: string, workspaceId: string): Promise<PlanChannel | null> {
  const row = (await getDb()
    .prepare('SELECT * FROM track_plan_slack_channels WHERE plan_id = ? AND workspace_id = ?')
    .get(planId, workspaceId)) as ChannelRow | undefined;
  return row ? { channelId: row.channel_id, channelName: row.channel_name, createdHere: row.created_here === 1 } : null;
}

async function savePlanChannel(
  plan: Pick<TrackPlanRow, 'id' | 'team_id' | 'owner_id'>,
  channel: { id: string; name: string },
  createdHere: boolean,
  setBy: string,
  locale: string | null,
): Promise<void> {
  await getDb()
    .prepare(
      `INSERT INTO track_plan_slack_channels (plan_id, workspace_id, channel_id, channel_name, created_here, set_by, locale, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (plan_id) DO UPDATE SET workspace_id = excluded.workspace_id, channel_id = excluded.channel_id,
         channel_name = excluded.channel_name, created_here = excluded.created_here, set_by = excluded.set_by, locale = excluded.locale`,
    )
    .run(plan.id, planWorkspace(plan), channel.id, channel.name, createdHere ? 1 : 0, setBy, locale, new Date().toISOString());
}

/** Mensaje de bienvenida al canal recién vinculado. Si no sale (el bot no está en un canal privado), el vínculo queda igual. */
async function postLinked(workspaceId: string, channelId: string, plan: Pick<TrackPlanRow, 'id' | 'name'>, locale: string | null): Promise<void> {
  const { slackCall, slackCopy, slackEscape } = await import('./track-slack');
  const { appBaseUrl } = await import('./track-api');
  const text = slackCopy('planLinked', { plan: `<${appBaseUrl()}/app/track/projects/${plan.id}|${slackEscape(plan.name)}>` }, locale);
  await slackCall(workspaceId, 'chat.postMessage', { channel: channelId, text, unfurl_links: false }).catch(() => undefined);
}

export type CreateChannelResult = { ok: true; channel: PlanChannel } | { ok: false; error: 'slack_missing_scope' | 'slack_name_taken' | 'slack_error' };

/**
 * Crea un canal público con el nombre del project y lo vincula. Si el nombre ya
 * existe en Slack prueba con -2, -3… (hasta -5).
 */
export async function createPlanChannel(plan: TrackPlanRow, setBy: string, locale: string | null): Promise<CreateChannelResult> {
  const ws = planWorkspace(plan);
  const { slackCall } = await import('./track-slack');
  const base = slackChannelSlug(plan.name);
  for (let n = 1; n <= 5; n++) {
    const suffix = n === 1 ? '' : `-${n}`;
    const name = `${base.slice(0, 80 - suffix.length)}${suffix}`;
    let out: Record<string, unknown>;
    try {
      out = await slackCall(ws, 'conversations.create', { name, is_private: false });
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg === 'name_taken') continue;
      if (msg === 'missing_scope') return { ok: false, error: 'slack_missing_scope' };
      return { ok: false, error: 'slack_error' };
    }
    const ch = out.channel as { id?: string; name?: string } | undefined;
    if (!ch?.id) return { ok: false, error: 'slack_error' };
    const channel = { id: ch.id, name: ch.name || name };
    await savePlanChannel(plan, channel, true, setBy, locale);
    await postLinked(ws, channel.id, plan, locale);
    return { ok: true, channel: { channelId: channel.id, channelName: channel.name, createdHere: true } };
  }
  return { ok: false, error: 'slack_name_taken' };
}

/** Vincula un canal que ya existe (uno de los que la persona puede elegir: lo comprueba la ruta). */
export async function linkPlanChannel(plan: TrackPlanRow, channel: { id: string; name: string }, setBy: string, locale: string | null): Promise<PlanChannel> {
  await savePlanChannel(plan, channel, false, setBy, locale);
  await postLinked(planWorkspace(plan), channel.id, plan, locale);
  return { channelId: channel.id, channelName: channel.name, createdHere: false };
}

/** Desvincula el canal (el canal sigue en Slack). */
export async function unlinkPlanChannel(planId: string): Promise<boolean> {
  const res = await getDb().prepare('DELETE FROM track_plan_slack_channels WHERE plan_id = ?').run(planId);
  return res.changes > 0;
}

/**
 * Encola el update recién publicado para el canal del project y lo intenta en
 * el momento. Nunca lanza: el update ya quedó guardado.
 */
export async function postPlanUpdateToSlack(plan: Pick<TrackPlanRow, 'id' | 'team_id' | 'owner_id'>, updateId: string): Promise<void> {
  try {
    const ws = planWorkspace(plan);
    const channel = await getPlanChannel(plan.id, ws);
    if (!channel) return;
    const { getSlackConnection } = await import('./track-slack');
    if (!(await getSlackConnection(ws))) return;
    const id = await enqueueOutbox(ws, 'slack', 'plan_update', { planId: plan.id, updateId, channel: channel.channelId });
    await runOutboxItem(id);
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('[track-plan-slack] enqueue', err instanceof Error ? err.name : 'error');
  }
}

const BODY_MAX = 2500;

/**
 * Manda un update encolado por postPlanUpdateToSlack (lo llama la cola de
 * Slack, también en cada reintento): el canal tiene que seguir vinculado a ese
 * project en este workspace y el update existir.
 */
export async function runPlanUpdatePost(workspaceId: string, payload: Record<string, unknown>): Promise<void> {
  const planId = String(payload.planId ?? '');
  const updateId = String(payload.updateId ?? '');
  const channel = String(payload.channel ?? '');
  if (!planId || !updateId || !channel) throw new IntegrationSkip('invalid_payload');
  const db = getDb();
  const link = (await db.prepare('SELECT * FROM track_plan_slack_channels WHERE plan_id = ?').get(planId)) as ChannelRow | undefined;
  if (!link || link.workspace_id !== workspaceId || link.channel_id !== channel) throw new IntegrationSkip('plan_channel_off');
  const row = (await db
    .prepare(
      `SELECT u.health, u.body, p.name AS plan_name, p.team_id, p.owner_id, COALESCE(NULLIF(us.name, ''), us.email) AS author
       FROM track_plan_updates u JOIN track_plans p ON p.id = u.plan_id LEFT JOIN users us ON us.id = u.user_id
       WHERE u.id = ? AND u.plan_id = ?`,
    )
    .get(updateId, planId)) as { health: string; body: string; plan_name: string; team_id: string | null; owner_id: string | null; author: string | null } | undefined;
  if (!row || planWorkspace(row) !== workspaceId) throw new IntegrationSkip('gone');
  const { slackCall, slackCopy, slackEscape } = await import('./track-slack');
  const { appBaseUrl } = await import('./track-api');
  const head = slackCopy(
    'planUpdate',
    {
      name: slackEscape(row.author || 'Someone'),
      plan: `<${appBaseUrl()}/app/track/projects/${planId}?tab=updates|${slackEscape(row.plan_name)}>`,
      health: `*${slackCopy(`health_${row.health}`, {}, link.locale)}*`,
    },
    link.locale,
  );
  const body = row.body.trim();
  const text = body ? `${head}\n${slackEscape(body.length > BODY_MAX ? `${body.slice(0, BODY_MAX)}…` : body)}` : head;
  await slackCall(workspaceId, 'chat.postMessage', { channel, text, unfurl_links: false });
}
