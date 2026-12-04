/**
 * Track — pedidos desde Slack (como Linear Asks).
 *
 * El dueño de un team (o un admin del workspace) elige canales del Slack que
 * conectó el workspace (lib/track-slack.ts) para recibir pedidos en ese team:
 * los dueños, solo canales públicos; los admins, también privados donde está
 * el bot. Cada canal puede tener una reacción (emoji) y una plantilla del team.
 *
 * - Atajo de mensaje "Send a request" (callback `track_ask`): abre un modal
 *   con el título, los campos de la plantilla (si tiene) y los detalles
 *   (prellenados con el mensaje). Al enviarlo se crea el pedido. Una persona
 *   sin cuenta en zerosoft que usa "Create Track issue" en un canal de pedidos
 *   cae acá también.
 * - Reacción con el emoji del canal: crea el pedido con el mensaje (el título
 *   es la primera línea), a nombre de quien escribió el mensaje.
 * - El pedido es un issue del team con origen Slack: entra a triage si el team
 *   lo tiene prendido (y corren sus reglas). Se reclama por mensaje
 *   (track_slack_asks, índice único): dos reacciones crean un solo issue. El
 *   hilo del mensaje queda sincronizado (comentarios en las dos direcciones,
 *   como "Create Track issue") si no lo estaba ya con otro issue, y en el hilo
 *   se avisa el pedido recibido, cada cambio de estado y la aceptación en
 *   triage.
 *
 * Quién lo pidió: la persona de zerosoft solo si se la verifica (su cuenta de
 * Slack vinculada y confirmada desde Track, o un email que Slack marca como
 * confirmado) y además es del workspace (no invitada), ve el team y tiene
 * Track. Si no, el issue lo crea la integración (quien prendió los pedidos en
 * ese canal, o el dueño del workspace, siempre alguien que ve el team) y el
 * pedido muestra a la persona de Slack como referencia externa: una línea en
 * la descripción y el vínculo al hilo.
 *
 * Privacidad:
 * - Solo canales configurados; nada de un canal privado donde no está el bot
 *   (se mira con conversations.info antes de leer o crear), ni de DMs.
 * - Lo del issue solo vuelve al hilo de donde vino, y mientras el issue siga
 *   en ese workspace y en ese team o en uno que no sea privado (un issue que
 *   pasa a un team privado deja de avisar en Slack).
 * - Lo que entra queda en el log de la integración con el identificador y el
 *   canal, sin el texto del mensaje ni el nombre de quien pidió (lo que sale,
 *   como el resto de la integración, con su texto).
 */
import { after } from 'next/server';
import { getDb } from './db';
import type { TrackIssueTemplateRow, TrackProjectRow } from './db';
import en from '@/messages/en/track.json';
import es from '@/messages/es/track.json';
import pt from '@/messages/pt/track.json';
import { isGuest, projectVisibleTo, runAsTrackViewer } from './track-access';
import { issueUrl } from './track-api';
import { composeFormDescription, MAX_ANSWER_LENGTH, parseFormFields, validateFormAnswers, type FormAnswerError, type TrackFormAnswers, type TrackFormField } from './track-forms';
import { enqueueOutbox, findExternalRef, logIntegrationEvent, runOutboxItem, upsertExternalRef, workspaceOwnerId, workspacePersonByEmail } from './track-integrations';
import { projectWorkspaceId } from './track-labels';
import { slackCall, slackEscape, workspacesForTeam } from './track-slack';
import { slackShownText } from './track-slack-dm';
import { TRACK_MARKDOWN_MAX } from './track-markdown';

/** callback_id del atajo de mensaje "Send a request" (se registra en la app de Slack). */
export const ASK_SHORTCUT = 'track_ask';
/** callback_id del modal del pedido. */
export const ASK_MODAL = 'track_ask_modal';
/** Canales con pedidos por team. */
export const MAX_ASK_CHANNELS = 20;
const TITLE_MAX = 200;

/**
 * Manda ya lo encolado, sin hacer esperar la respuesta a Slack (que corta a los 3 s): después de responder si hay
 * request; si no (cron, pruebas), en el momento. Si falla, lo retoma el cron.
 */
async function sendSoon(outboxId: string): Promise<void> {
  try {
    after(() => runOutboxItem(outboxId));
  } catch {
    await runOutboxItem(outboxId);
  }
}

// ---------- Canales con pedidos ----------

interface AskChannelRow {
  id: string;
  workspace_id: string;
  project_id: string;
  channel_id: string;
  channel_name: string;
  emoji: string | null;
  template_id: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface AskChannel {
  id: string;
  projectId: string;
  channelId: string;
  channelName: string;
  emoji: string | null;
  templateId: string | null;
  templateName: string | null;
  createdAt: string;
}

/**
 * Nombre de un emoji de Slack como llega en reaction_added (sin los dos
 * puntos ni el tono de piel). null si no es un nombre válido.
 */
export function normalizeEmoji(raw: string | null | undefined): string | null {
  const v = (raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/::skin-tone-\d$/, '')
    .replace(/^:+|:+$/g, '');
  return /^[a-z0-9_+'-]{1,60}$/.test(v) ? v : null;
}

function toChannel(r: AskChannelRow & { template_name?: string | null }): AskChannel {
  return {
    id: r.id,
    projectId: r.project_id,
    channelId: r.channel_id,
    channelName: r.channel_name,
    emoji: r.emoji,
    // Una plantilla borrada (o de otro team) no cuenta.
    templateId: r.template_name != null ? r.template_id : null,
    templateName: r.template_name ?? null,
    createdAt: r.created_at,
  };
}

const SELECT_CHANNELS = `SELECT a.*, t.name AS template_name FROM track_slack_ask_channels a
  LEFT JOIN track_issue_templates t ON t.id = a.template_id AND t.project_id = a.project_id`;

/** Canales con pedidos de un team (el llamador ya miró que la persona lo maneja). */
export async function listAskChannels(workspaceId: string, projectId: string): Promise<AskChannel[]> {
  const rows = (await getDb()
    .prepare(`${SELECT_CHANNELS} WHERE a.workspace_id = ? AND a.project_id = ? ORDER BY a.channel_name, a.created_at`)
    .all(workspaceId, projectId)) as Array<AskChannelRow & { template_name: string | null }>;
  return rows.map(toChannel);
}

/** Un canal con pedidos por id, dentro del workspace (de otro workspace: undefined). */
export async function getAskChannel(workspaceId: string, id: string): Promise<AskChannel | undefined> {
  const row = (await getDb().prepare(`${SELECT_CHANNELS} WHERE a.workspace_id = ? AND a.id = ?`).get(workspaceId, id)) as
    | (AskChannelRow & { template_name: string | null })
    | undefined;
  return row ? toChannel(row) : undefined;
}

async function channelRow(workspaceId: string, channelId: string): Promise<AskChannelRow | undefined> {
  return (await getDb().prepare('SELECT * FROM track_slack_ask_channels WHERE workspace_id = ? AND channel_id = ?').get(workspaceId, channelId)) as
    | AskChannelRow
    | undefined;
}

export type SaveAskChannelResult = { ok: true; channel: AskChannel } | { ok: false; error: 'channel_taken' | 'limit_reached' | 'invalid_template' };

/**
 * Prende los pedidos de un canal para el team, o cambia su emoji y su
 * plantilla. Un canal que ya manda pedidos a otro team no se pisa.
 */
export async function saveAskChannel(
  workspaceId: string,
  project: TrackProjectRow,
  input: { channelId: string; channelName: string; emoji: string | null; templateId: string | null; actorId: string },
): Promise<SaveAskChannelResult> {
  const db = getDb();
  if (input.templateId) {
    const { getTemplate } = await import('./track-templates');
    const tpl = await getTemplate(input.templateId);
    if (!tpl || tpl.project_id !== project.id) return { ok: false, error: 'invalid_template' };
  }
  const now = new Date().toISOString();
  const existing = await channelRow(workspaceId, input.channelId);
  if (existing && existing.project_id !== project.id) return { ok: false, error: 'channel_taken' };
  if (existing) {
    await db
      .prepare('UPDATE track_slack_ask_channels SET channel_name = ?, emoji = ?, template_id = ?, updated_at = ? WHERE id = ? AND project_id = ?')
      .run(input.channelName, input.emoji, input.templateId, now, existing.id, project.id);
    return { ok: true, channel: (await getAskChannel(workspaceId, existing.id))! };
  }
  const count = (await db.prepare('SELECT COUNT(*) AS n FROM track_slack_ask_channels WHERE workspace_id = ? AND project_id = ?').get(workspaceId, project.id)) as {
    n: number;
  };
  if (Number(count.n) >= MAX_ASK_CHANNELS) return { ok: false, error: 'limit_reached' };
  const id = crypto.randomUUID();
  try {
    await db
      .prepare(
        `INSERT INTO track_slack_ask_channels (id, workspace_id, project_id, channel_id, channel_name, emoji, template_id, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(id, workspaceId, project.id, input.channelId, input.channelName, input.emoji, input.templateId, input.actorId, now, now);
  } catch (err) {
    // Otro pedido prendió el mismo canal a la vez (índice único).
    if (/UNIQUE/i.test(String(err))) return { ok: false, error: 'channel_taken' };
    throw err;
  }
  return { ok: true, channel: (await getAskChannel(workspaceId, id))! };
}

export async function deleteAskChannel(workspaceId: string, id: string): Promise<boolean> {
  const res = await getDb().prepare('DELETE FROM track_slack_ask_channels WHERE id = ? AND workspace_id = ?').run(id, workspaceId);
  return res.changes > 0;
}

/** Al desconectar Slack (o conectar otro): los canales eran de ese Slack. */
export async function forgetAskChannels(workspaceId: string, opts: { asks?: boolean } = {}): Promise<void> {
  await getDb().prepare('DELETE FROM track_slack_ask_channels WHERE workspace_id = ?').run(workspaceId);
  if (opts.asks) await getDb().prepare('DELETE FROM track_slack_asks WHERE workspace_id = ?').run(workspaceId);
}

// ---------- Textos ----------

type AskStrings = typeof en.slackAsks.slack;
type AskIssueStrings = typeof en.slackAsks.issue;

async function ownerLocale(workspaceId: string): Promise<'en' | 'es' | 'pt'> {
  const owner = await workspaceOwnerId(workspaceId);
  const row = (await getDb().prepare('SELECT locale FROM users WHERE id = ?').get(owner)) as { locale?: string | null } | undefined;
  return row?.locale === 'es' ? 'es' : row?.locale === 'pt' ? 'pt' : 'en';
}

/** Lo que se escribe en Slack y en el issue sale en el idioma del dueño del workspace (como la entrada por email). */
async function stringsFor(workspaceId: string): Promise<{ slack: AskStrings; issue: AskIssueStrings }> {
  const lang = await ownerLocale(workspaceId);
  const pick = lang === 'es' ? es.slackAsks : lang === 'pt' ? pt.slackAsks : en.slackAsks;
  return { slack: { ...en.slackAsks.slack, ...pick.slack }, issue: { ...en.slackAsks.issue, ...pick.issue } };
}

function fill(template: string, vars: Record<string, string>): string {
  // Con función de reemplazo: un "$&" en un nombre no cambia el texto.
  return template.replace(/\{(\w+)\}/g, (_, k: string) => vars[k] ?? '');
}

const plain = (text: string) => ({ type: 'plain_text', text, emoji: true });

/** Texto de Slack (mrkdwn) a texto para el issue: links, menciones y canales legibles. */
export function slackTextToPlain(text: string): string {
  return text
    .replace(/<(https?:\/\/[^|>\s]+)\|([^>]+)>/g, '$2 ($1)')
    .replace(/<(https?:\/\/[^|>\s]+)>/g, '$1')
    .replace(/<mailto:[^|>]+\|([^>]+)>/g, '$1')
    .replace(/<@([A-Z0-9]+)(\|[^>]+)?>/g, '@$1')
    .replace(/<#[A-Z0-9]+\|([^>]*)>/g, '#$1')
    .replace(/<!(here|channel|everyone)(\|[^>]*)?>/g, '@$1')
    .replace(/<!subteam\^[A-Z0-9]+(\|([^>]*))?>/g, '$2')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/\r\n?/g, '\n')
    .trim();
}

/** Un nombre o un link como texto del issue: sin formato de Markdown. */
function mdPlain(text: string): string {
  return text.replace(/[\\`*_[\]()<>~|#!]/g, (c) => `\\${c}`);
}

/** Título: la primera línea con texto. */
export function askTitle(text: string): string {
  return (text.split('\n').map((l) => l.trim()).find(Boolean) ?? '').replace(/\s+/g, ' ').slice(0, TITLE_MAX);
}

/**
 * Descripción del pedido: quién lo pidió (si no tiene cuenta verificada), las
 * respuestas de la plantilla, los detalles y el link al mensaje.
 */
export function composeAskDescription(args: {
  requester: string | null;
  fields: TrackFormField[];
  values: Record<string, string | boolean>;
  details: string;
  permalink: string | null;
  strings: AskIssueStrings;
}): string {
  const parts: string[] = [];
  if (args.requester) parts.push(fill(args.strings.requestedBy, { name: mdPlain(args.requester) }));
  const body = composeFormDescription(args.fields, args.values, { details: args.details });
  if (body) parts.push(body);
  if (args.permalink) parts.push(fill(args.strings.fromSlack, { link: args.permalink }));
  return parts.join('\n\n').slice(0, TRACK_MARKDOWN_MAX);
}

// ---------- Quién pide ----------

export interface SlackProfile {
  name: string;
  email: string | null;
  emailConfirmed: boolean;
  active: boolean;
}

async function slackProfile(workspaceId: string, slackUserId: string): Promise<SlackProfile | null> {
  const info = await slackCall(workspaceId, 'users.info', { user: slackUserId }).catch(() => null);
  const u = info?.user as
    | { real_name?: string; name?: string; deleted?: boolean; is_bot?: boolean; is_email_confirmed?: boolean; profile?: { email?: string; real_name?: string; display_name?: string } }
    | undefined;
  if (!u) return null;
  const name = slackShownText(u.profile?.display_name || u.real_name || u.profile?.real_name || u.name || '') || 'Slack';
  return { name, email: u.profile?.email ?? null, emailConfirmed: u.is_email_confirmed === true, active: !u.deleted && !u.is_bot };
}

/** ¿Sigue siendo del workspace (dueño o miembro que no es invitado)? */
async function stillMember(workspaceId: string, personId: string): Promise<boolean> {
  const row = (await getDb().prepare('SELECT email FROM users WHERE id = ?').get(personId)) as { email?: string } | undefined;
  const person = await workspacePersonByEmail(workspaceId, row?.email);
  return person?.id === personId;
}

/** ¿Puede ser autor en ese team? Del workspace, no invitado de Track, ve el team y tiene Track. */
async function canActIn(workspaceId: string, project: Pick<TrackProjectRow, 'id'>, personId: string): Promise<boolean> {
  if (!(await stillMember(workspaceId, personId))) return false;
  if (await isGuest(workspaceId, personId)) return false;
  if (!(await projectVisibleTo(project.id, personId))) return false;
  const owner = await workspaceOwnerId(workspaceId);
  if (personId !== owner) {
    const { personCanUseApp } = await import('./workspace-apps');
    if (!(await personCanUseApp(owner, personId, 'track'))) return false;
  }
  return true;
}

/**
 * La persona de zerosoft detrás de una cuenta de Slack, solo si se la puede
 * verificar: la cuenta vinculada y confirmada desde Track (avisos por DM) o un
 * email que Slack marca como confirmado. Además tiene que poder actuar en el
 * team. Si no, null.
 */
export async function verifiedSlackMember(
  workspaceId: string,
  slackTeamId: string,
  slackUserId: string,
  project: Pick<TrackProjectRow, 'id'>,
  profile?: SlackProfile | null,
): Promise<string | null> {
  if (!slackUserId) return null;
  const linked = (await getDb()
    .prepare('SELECT user_id FROM track_slack_links WHERE workspace_id = ? AND slack_team_id = ? AND slack_user_id = ? AND confirmed_at IS NOT NULL')
    .get(workspaceId, slackTeamId, slackUserId)) as { user_id: string } | undefined;
  let personId = linked?.user_id ?? null;
  if (!personId) {
    const p = profile === undefined ? await slackProfile(workspaceId, slackUserId) : profile;
    if (!p || !p.active || !p.emailConfirmed || !p.email) return null;
    personId = (await workspacePersonByEmail(workspaceId, p.email))?.id ?? null;
  }
  if (!personId) return null;
  return (await canActIn(workspaceId, project, personId)) ? personId : null;
}

/** Sin persona verificada, crea el issue la integración: quien prendió el canal, o el dueño del workspace. */
async function integrationActor(workspaceId: string, project: TrackProjectRow, cfg: AskChannelRow): Promise<string | null> {
  const owner = await workspaceOwnerId(workspaceId);
  for (const candidate of [cfg.created_by, owner]) {
    if (candidate && (await canActIn(workspaceId, project, candidate))) return candidate;
  }
  return null;
}

// ---------- Canal y mensaje ----------

/**
 * ¿Se puede tomar un pedido de este canal? Tiene que existir, no estar
 * archivado, no ser un DM y, si es privado, tener al bot adentro.
 */
async function channelAllowed(workspaceId: string, channelId: string): Promise<boolean> {
  const info = await slackCall(workspaceId, 'conversations.info', { channel: channelId }).catch(() => null);
  const c = info?.channel as { is_private?: boolean; is_member?: boolean; is_archived?: boolean; is_im?: boolean; is_mpim?: boolean } | undefined;
  if (!c || c.is_archived || c.is_im || c.is_mpim) return false;
  return !c.is_private || c.is_member === true;
}

interface SlackMessage {
  ts: string;
  user?: string;
  text?: string;
  thread_ts?: string;
  bot_id?: string;
  subtype?: string;
}

/** Un mensaje del canal por su ts (de primer nivel o dentro de un hilo). */
async function fetchMessage(workspaceId: string, channelId: string, ts: string): Promise<SlackMessage | null> {
  const pickTs = (out: Record<string, unknown> | null) => ((out?.messages as SlackMessage[] | undefined) ?? []).find((m) => m.ts === ts) ?? null;
  const top = await slackCall(workspaceId, 'conversations.history', { channel: channelId, latest: ts, oldest: ts, inclusive: true, limit: 1 }).catch(() => null);
  const found = pickTs(top);
  if (found) return found;
  return pickTs(await slackCall(workspaceId, 'conversations.replies', { channel: channelId, ts, inclusive: true, limit: 1 }).catch(() => null));
}

async function permalinkOf(workspaceId: string, channelId: string, ts: string): Promise<string | null> {
  const out = await slackCall(workspaceId, 'chat.getPermalink', { channel: channelId, message_ts: ts }).catch(() => null);
  const link = String(out?.permalink ?? '');
  return /^https:\/\/[^\s<>()]+$/.test(link) ? link : null;
}

/** El team del canal: que exista, esté activo y siga en el workspace. */
async function askProject(workspaceId: string, cfg: AskChannelRow): Promise<TrackProjectRow | null> {
  const { getProject } = await import('./track-data');
  const project = await getProject(cfg.project_id);
  if (!project || project.status === 'archived' || projectWorkspaceId(project) !== workspaceId) return null;
  return project;
}

/**
 * El workspace de zerosoft conectado a ese Slack, si es el único. Por ahora los pedidos solo andan así: con más de un
 * workspace conectado al mismo Slack no se sabe a cuál va un canal.
 */
async function soleWorkspace(slackTeamId: string): Promise<string | null> {
  const workspaces = await workspacesForTeam(slackTeamId);
  return workspaces.length === 1 ? workspaces[0] : null;
}

/** El canal con pedidos del workspace conectado a ese Slack (si es el único). */
async function findAskChannel(slackTeamId: string, channelId: string): Promise<{ ws: string; cfg: AskChannelRow } | { ws: string; cfg: null } | null> {
  const ws = await soleWorkspace(slackTeamId);
  if (!ws) return null;
  return { ws, cfg: (await channelRow(ws, channelId)) ?? null };
}

// ---------- Crear el pedido ----------

interface CreateAskInput {
  ws: string;
  slackTeamId: string;
  cfg: AskChannelRow;
  project: TrackProjectRow;
  channel: string;
  messageTs: string;
  threadTs: string;
  requesterSlackId: string;
  via: 'shortcut' | 'emoji';
  title: string;
  details: string;
  fields: TrackFormField[];
  values: Record<string, string | boolean>;
}

export type AskResult = { status: 'created'; issueId: string; identifier: string } | { status: 'skipped'; reason: 'duplicate' | 'no_creator' };

async function createAsk(input: CreateAskInput): Promise<AskResult> {
  const db = getDb();
  const claimId = crypto.randomUUID();
  const claim = await db
    .prepare(
      `INSERT OR IGNORE INTO track_slack_asks (id, workspace_id, channel_id, message_ts, thread_ts, project_id, requester_slack_id, via, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'processing')`,
    )
    .run(claimId, input.ws, input.channel, input.messageTs, input.threadTs, input.project.id, input.requesterSlackId, input.via);
  if (claim.changes === 0) return { status: 'skipped', reason: 'duplicate' };

  let issue: { id: string; identifier: string; title: string };
  let requester: SlackProfile | null;
  let creator: string;
  let memberId: string | null;
  let strings: Awaited<ReturnType<typeof stringsFor>>;
  try {
    strings = await stringsFor(input.ws);
    requester = await slackProfile(input.ws, input.requesterSlackId);
    memberId = await verifiedSlackMember(input.ws, input.slackTeamId, input.requesterSlackId, input.project, requester);
    const actor = memberId ?? (await integrationActor(input.ws, input.project, input.cfg));
    if (!actor) {
      await db.prepare('DELETE FROM track_slack_asks WHERE id = ?').run(claimId);
      return { status: 'skipped', reason: 'no_creator' };
    }
    creator = actor;
    const { createIssue } = await import('./track-data');
    let props = {};
    if (input.cfg.template_id) {
      const { getTemplate } = await import('./track-templates');
      const tpl = (await getTemplate(input.cfg.template_id)) as TrackIssueTemplateRow | undefined;
      if (tpl && tpl.project_id === input.project.id) {
        const { templateIssueProps } = await import('./track-template-apply');
        props = await templateIssueProps(tpl, input.project, await workspaceOwnerId(input.ws));
      }
    }
    const permalink = await permalinkOf(input.ws, input.channel, input.messageTs);
    const description = composeAskDescription({
      requester: memberId ? null : (requester?.name ?? 'Slack'),
      fields: input.fields,
      values: input.values,
      details: input.details,
      permalink,
      strings: strings.issue,
    });
    const title = input.title.trim().slice(0, TITLE_MAX) || strings.issue.untitled;
    issue = await runAsTrackViewer(creator, () => createIssue(input.project.id, creator, { title, description, ...props }, { source: 'slack' }), 'slack');
    await db
      .prepare("UPDATE track_slack_asks SET issue_id = ?, status = 'created', requester_name = ?, requester_user_id = ? WHERE id = ?")
      .run(issue.id, requester?.name ?? '', memberId, claimId);
    // El hilo queda sincronizado, salvo que ya lo esté con otro issue (no se le saca).
    const threadKey = `${input.channel}:${input.threadTs}`;
    const current = await findExternalRef(input.ws, 'slack_thread', threadKey);
    if (!current) {
      await upsertExternalRef({
        issueId: issue.id,
        workspaceId: input.ws,
        provider: 'slack_thread',
        externalId: threadKey,
        url: permalink,
        title: fill(strings.issue.refTitle, { name: requester?.name ?? 'Slack' }),
        meta: { ask: true },
      });
    }
  } catch (err) {
    // Sin issue no queda el reclamo: se puede volver a pedir.
    await db.prepare("DELETE FROM track_slack_asks WHERE id = ? AND status = 'processing'").run(claimId);
    throw err;
  }

  await logIntegrationEvent(input.ws, 'slack', 'in', `ask_${input.via}`, `${issue.identifier} · #${input.cfg.channel_name || input.channel}`);
  // Una regla de triage pudo moverlo a un team privado: el hilo recibe el acuse sin el issue (ni su identificador).
  const { getIssue, getProject } = await import('./track-data');
  const now = await getIssue(issue.id);
  const nowProject = now ? await getProject(now.project_id) : undefined;
  const hidden = !now || !nowProject || (now.project_id !== input.project.id && nowProject.visibility === 'private');
  const user = `<@${input.requesterSlackId}>`;
  const text = hidden
    ? fill(strings.slack.receivedPlain, { user })
    : fill(strings.slack.received, { user, id: `<${issueUrl(issue.id)}|${now.identifier}>`, title: slackEscape(now.title) });
  const outId = await enqueueOutbox(input.ws, 'slack', 'post', { channel: input.channel, thread_ts: input.threadTs, text });
  await sendSoon(outId);
  return { status: 'created', issueId: issue.id, identifier: issue.identifier };
}

// ---------- Atajo y modal ----------

interface AskInteraction {
  type: string;
  callback_id?: string;
  trigger_id?: string;
  team?: { id: string };
  user?: { id: string };
  channel?: { id: string };
  message?: { ts: string; thread_ts?: string; text?: string; user?: string; bot_id?: string };
  view?: {
    callback_id?: string;
    private_metadata?: string;
    state?: {
      values?: Record<string, Record<string, { value?: string | null; selected_option?: { value: string } | null; selected_options?: Array<{ value: string }> }>>;
    };
  };
}

function infoModal(strings: AskStrings, text: string): Record<string, unknown> {
  return {
    type: 'modal',
    title: plain(strings.modalTitle.slice(0, 24)),
    close: plain(strings.close.slice(0, 24)),
    blocks: [{ type: 'section', text: { type: 'mrkdwn', text: slackEscape(text) } }],
  };
}

function fieldBlock(field: TrackFormField): Record<string, unknown> {
  const base = {
    type: 'input',
    block_id: `f_${field.id}`,
    optional: !field.required,
    label: plain(field.label.slice(0, 2000)),
    ...(field.help ? { hint: plain(field.help.slice(0, 2000)) } : {}),
  };
  if (field.type === 'select') {
    return {
      ...base,
      element: {
        type: 'static_select',
        action_id: 'value',
        // El valor es la posición: una opción larga no pasa el tope de Slack (150).
        options: (field.options ?? []).slice(0, 100).map((o, i) => ({ text: plain(o.slice(0, 75)), value: String(i) })),
      },
    };
  }
  if (field.type === 'checkbox') {
    return { ...base, element: { type: 'checkboxes', action_id: 'value', options: [{ text: plain(field.label.slice(0, 75)), value: 'yes' }] } };
  }
  return {
    ...base,
    element: { type: 'plain_text_input', action_id: 'value', multiline: field.type === 'textarea', max_length: Math.min(3000, MAX_ANSWER_LENGTH) },
  };
}

function askModalView(strings: AskStrings, fields: TrackFormField[], defaults: { title: string; details: string }, meta: Record<string, string>): Record<string, unknown> {
  return {
    type: 'modal',
    callback_id: ASK_MODAL,
    private_metadata: JSON.stringify(meta),
    title: plain(strings.modalTitle.slice(0, 24)),
    submit: plain(strings.submit.slice(0, 24)),
    close: plain(strings.close.slice(0, 24)),
    blocks: [
      { type: 'context', elements: [{ type: 'mrkdwn', text: slackEscape(strings.help) }] },
      {
        type: 'input',
        block_id: 'title',
        label: plain(strings.titleLabel),
        element: { type: 'plain_text_input', action_id: 'value', initial_value: defaults.title.slice(0, 150), max_length: TITLE_MAX },
      },
      ...fields.map(fieldBlock),
      {
        type: 'input',
        block_id: 'details',
        optional: true,
        label: plain(strings.detailsLabel),
        element: { type: 'plain_text_input', action_id: 'value', multiline: true, initial_value: defaults.details.slice(0, 2900), max_length: 3000 },
      },
    ],
  };
}

async function templateFields(cfg: AskChannelRow, project: TrackProjectRow): Promise<TrackFormField[]> {
  if (!cfg.template_id) return [];
  const { getTemplate } = await import('./track-templates');
  const tpl = await getTemplate(cfg.template_id);
  return tpl && tpl.project_id === project.id ? parseFormFields(tpl.fields) : [];
}

/**
 * Atajo de mensaje "Send a request" (o "Create Track issue" de alguien sin
 * cuenta, con `onlyAskChannels`): abre el modal del pedido si el canal recibe
 * pedidos. Devuelve si lo manejó.
 */
export async function openAskModal(payload: AskInteraction, opts: { onlyAskChannels?: boolean } = {}): Promise<boolean> {
  const teamId = payload.team?.id ?? '';
  const channel = payload.channel?.id ?? '';
  const message = payload.message;
  if (!teamId || !payload.trigger_id) return false;
  const found = channel ? await findAskChannel(teamId, channel) : null;
  if (!found) return false;
  const strings = (await stringsFor(found.ws)).slack;
  const open = async (view: Record<string, unknown>) => {
    await slackCall(found.ws, 'views.open', { trigger_id: payload.trigger_id, view }).catch(() => null);
  };
  if (!found.cfg || !message?.ts) {
    if (opts.onlyAskChannels) return false;
    await open(infoModal(strings, strings.notSetUp));
    return true;
  }
  const project = await askProject(found.ws, found.cfg);
  if (!project) {
    await open(infoModal(strings, strings.notSetUp));
    return true;
  }
  if (!(await channelAllowed(found.ws, channel))) {
    await open(infoModal(strings, strings.botMissing));
    return true;
  }
  const text = slackTextToPlain(message.text ?? '');
  const meta = { w: found.ws, c: found.cfg.id, ch: channel, m: message.ts, th: message.thread_ts ?? message.ts };
  await open(askModalView(strings, await templateFields(found.cfg, project), { title: askTitle(text), details: text }, meta));
  return true;
}

/** Respuestas del modal: texto, opción (por posición) o casilla. */
function answersFrom(fields: TrackFormField[], values: NonNullable<NonNullable<AskInteraction['view']>['state']>['values']): TrackFormAnswers {
  const out: TrackFormAnswers = {};
  for (const f of fields) {
    const v = values?.[`f_${f.id}`]?.value;
    if (!v) continue;
    if (f.type === 'checkbox') out[f.id] = (v.selected_options ?? []).some((o) => o.value === 'yes');
    else if (f.type === 'select') {
      const i = Number(v.selected_option?.value);
      out[f.id] = Number.isInteger(i) ? (f.options ?? [])[i] : undefined;
    } else out[f.id] = v.value ?? undefined;
  }
  return out;
}

function fieldError(strings: AskStrings, code: FormAnswerError['code']): string {
  return code === 'required' ? strings.required : code === 'invalid_option' ? strings.invalidOption : strings.tooLong;
}

/** Envío del modal: valida contra la configuración actual del canal y crea el pedido. */
export async function handleAskSubmission(payload: AskInteraction): Promise<Record<string, unknown>> {
  const teamId = payload.team?.id ?? '';
  const userId = payload.user?.id ?? '';
  let meta: { w?: string; c?: string; ch?: string; m?: string; th?: string } = {};
  try {
    meta = JSON.parse(payload.view?.private_metadata || '{}') as typeof meta;
  } catch {
    meta = {};
  }
  const fallback = en.slackAsks.slack;
  const unavailable = (strings: AskStrings = fallback) => ({ response_action: 'errors', errors: { title: strings.notAvailable } });
  // El workspace tiene que seguir conectado a ese Slack, y el canal seguir con pedidos para un team activo.
  if (!teamId || !userId || !meta.w || !meta.c || !meta.ch || !meta.m) return unavailable();
  if ((await soleWorkspace(teamId)) !== meta.w) return unavailable();
  const ws = meta.w;
  const strings = (await stringsFor(ws)).slack;
  const cfg = await channelRow(ws, meta.ch);
  if (!cfg || cfg.id !== meta.c) return unavailable(strings);
  const project = await askProject(ws, cfg);
  if (!project || !(await channelAllowed(ws, meta.ch))) return unavailable(strings);

  const values = payload.view?.state?.values ?? {};
  const title = (values.title?.value?.value ?? '').replace(/\s+/g, ' ').trim();
  if (!title) return { response_action: 'errors', errors: { title: strings.required } };
  const fields = await templateFields(cfg, project);
  const checked = validateFormAnswers(fields, answersFrom(fields, values));
  if (!checked.ok) {
    return { response_action: 'errors', errors: Object.fromEntries(checked.errors.map((e) => [`f_${e.fieldId}`, fieldError(strings, e.code)])) };
  }
  const details = (values.details?.value?.value ?? '').replace(/\s+$/, '').slice(0, MAX_ANSWER_LENGTH);
  const res = await createAsk({
    ws,
    slackTeamId: teamId,
    cfg,
    project,
    channel: meta.ch,
    messageTs: meta.m,
    threadTs: meta.th || meta.m,
    requesterSlackId: userId,
    via: 'shortcut',
    title,
    details,
    fields,
    values: checked.values,
  });
  if (res.status === 'created') return { response_action: 'clear' };
  return { response_action: 'errors', errors: { title: res.reason === 'duplicate' ? strings.alreadySent : strings.notAvailable } };
}

// ---------- Reacción ----------

export interface SlackReactionEvent {
  type: string;
  user?: string;
  reaction?: string;
  item_user?: string;
  item?: { type?: string; channel?: string; ts?: string };
}

/**
 * Reacción con el emoji de un canal con pedidos: el mensaje se vuelve un
 * pedido de quien lo escribió. Devuelve el resultado (null = no aplica).
 */
export async function handleAskReaction(slackTeamId: string, ev: SlackReactionEvent): Promise<AskResult | null> {
  const emoji = normalizeEmoji(ev.reaction);
  const channel = ev.item?.channel ?? '';
  const ts = ev.item?.ts ?? '';
  if (ev.item?.type !== 'message' || !emoji || !channel || !ts) return null;
  const sole = await soleWorkspace(slackTeamId);
  for (const ws of sole ? [sole] : []) {
    const cfg = await channelRow(ws, channel);
    if (!cfg || cfg.emoji !== emoji) continue;
    const project = await askProject(ws, cfg);
    if (!project || !(await channelAllowed(ws, channel))) return null;
    const message = await fetchMessage(ws, channel, ts);
    // Los mensajes de bots (también los nuestros) y los de sistema no son pedidos.
    if (!message || message.bot_id || (message.subtype && message.subtype !== 'thread_broadcast')) return null;
    const requester = message.user ?? ev.item_user ?? '';
    if (!requester) return null;
    const text = slackTextToPlain(message.text ?? '');
    return createAsk({
      ws,
      slackTeamId,
      cfg,
      project,
      channel,
      messageTs: ts,
      threadTs: message.thread_ts ?? ts,
      requesterSlackId: requester,
      via: 'emoji',
      title: askTitle(text),
      details: text.slice(0, MAX_ANSWER_LENGTH),
      fields: [],
      values: {},
    });
  }
  return null;
}

// ---------- Avisos en el hilo ----------

interface AskRow {
  channel_id: string;
  thread_ts: string;
  project_id: string;
}

/**
 * Hilos de pedidos del issue en este workspace. `allowed`: donde se puede
 * avisar (el issue sigue en el team del pedido o en uno que no es privado);
 * `blocked`: hilos (`canal:ts`) donde ya no sale nada del issue.
 */
export async function askThreadsFor(
  workspaceId: string,
  issue: { id: string; project_id: string },
  project: Pick<TrackProjectRow, 'id' | 'visibility'>,
): Promise<{ allowed: Array<{ channel: string; ts: string }>; blocked: Set<string> }> {
  const rows = (await getDb()
    .prepare("SELECT channel_id, thread_ts, project_id FROM track_slack_asks WHERE workspace_id = ? AND issue_id = ? AND status = 'created'")
    .all(workspaceId, issue.id)) as AskRow[];
  const allowed: Array<{ channel: string; ts: string }> = [];
  const blocked = new Set<string>();
  const seen = new Set<string>();
  for (const r of rows) {
    const key = `${r.channel_id}:${r.thread_ts}`;
    const ok = issue.project_id === project.id && (r.project_id === project.id || project.visibility !== 'private');
    if (!ok) blocked.add(key);
    else if (!seen.has(key)) {
      seen.add(key);
      allowed.push({ channel: r.channel_id, ts: r.thread_ts });
    }
  }
  return { allowed, blocked };
}

/** Texto del cambio de estado para el hilo del pedido. */
export async function askStatusText(workspaceId: string, issue: { id: string; identifier: string }, statusName: string): Promise<string> {
  const strings = (await stringsFor(workspaceId)).slack;
  return fill(strings.statusUpdate, { id: `<${issueUrl(issue.id)}|${issue.identifier}>`, status: slackEscape(statusName) });
}

/**
 * Triage aceptó el issue sin cambiarle el estado: el hilo del pedido se
 * entera igual (si cambió de estado, ya lo avisa el cambio). Nunca lanza.
 */
export async function askAccepted(issueId: string): Promise<void> {
  try {
    const any = await getDb().prepare("SELECT 1 AS ok FROM track_slack_asks WHERE issue_id = ? AND status = 'created' LIMIT 1").get(issueId);
    if (!any) return;
    const { getIssue, getProject } = await import('./track-data');
    const issue = await getIssue(issueId);
    const project = issue ? await getProject(issue.project_id) : undefined;
    const ws = project ? projectWorkspaceId(project) : null;
    if (!issue || !project || !ws) return;
    const { allowed } = await askThreadsFor(ws, issue, project);
    if (!allowed.length) return;
    const strings = (await stringsFor(ws)).slack;
    const text = fill(strings.accepted, { id: `<${issueUrl(issue.id)}|${issue.identifier}>`, status: slackEscape(issue.status_name ?? '') });
    for (const t of allowed) await sendSoon(await enqueueOutbox(ws, 'slack', 'post', { channel: t.channel, thread_ts: t.ts, text }));
  } catch (err) {
    console.error('[track-slack-asks] accepted', err instanceof Error ? err.name : 'error');
  }
}
