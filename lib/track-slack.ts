/**
 * Track — integración con Slack (como la de Linear):
 *
 * - Instalación por OAuth v2 (bot) por workspace: SLACK_CLIENT_ID,
 *   SLACK_CLIENT_SECRET y SLACK_SIGNING_SECRET. El token del bot se guarda
 *   cifrado y nunca sale del servidor.
 * - Crear issues: slash command `/track <título>` (crea en el proyecto por
 *   defecto y confirma en privado) y el atajo de mensaje "Create Track issue"
 *   (abre un modal con proyecto, título y descripción prellenados; el issue
 *   queda con el hilo sincronizado).
 * - Hilo sincronizado: lo que se responde en el hilo entra como comentario y
 *   los comentarios del issue (y el cierre) se publican en el hilo.
 * - Avisos por canal: cada proyecto elige canales y eventos (creado, cambio
 *   de estado, completado, comentario).
 * - Unfurl de links de issues (nunca de proyectos privados).
 *
 * - DMs personales: cada persona recibe sus avisos de Track por DM del bot de
 *   su workspace (lib/track-slack-dm.ts), después de confirmar desde Track
 *   (con su sesión) la cuenta a la que le llegó el link.
 * - Pedidos (Asks, lib/track-slack-asks.ts): canales que elige el dueño de un
 *   team; el atajo "Send a request" o una reacción crean el pedido en triage
 *   y el hilo se entera de cada cambio de estado.
 *
 * Con SLACK_FAKE=1 nada sale a Slack: las llamadas quedan en el log de la
 * integración y devuelven respuestas de ejemplo (tests y demo local). En el
 * falso, users.lookupByEmail encuentra a cualquiera salvo un email con
 * "noslack" (sin cuenta) o "slackgone" (cuenta desactivada), y un DM a un id
 * que empieza con UGONE falla con channel_not_found. Las últimas llamadas al
 * falso quedan en memoria del proceso (fakeSlackCalls), también las que no van
 * al log: las pruebas leen de ahí, por ejemplo, el botón del DM de confirmación.
 * users.info marca el email como no confirmado si tiene "unverified", y un id
 * que empieza con UEXT es alguien de afuera (sin cuenta en zerosoft). Todos
 * son del Slack conectado (team_id), salvo un id que empieza con `ext:` (de
 * otro Slack), `restricted:`, `ultra:` o `stranger:` (invitados y gente de
 * afuera, con esos flags) o `noconfirm:` (sin is_email_confirmed); después del
 * prefijo va el email.
 * conversations.info dice que el bot no está en un canal privado con "NOBOT"
 * en el id; conversations.history/replies devuelven lo que haya en
 * fakeSlackMessages (`<canal>:<ts>`) o un mensaje de ejemplo de UEXT_AUTHOR.
 * users.conversations devuelve, paginado, los canales de fakeSlackMembers
 * (canal → cuentas) donde está esa cuenta, del tipo pedido (privado: el id
 * tiene PRIV o es C_PRIVATE; los privados con NOBOT no, porque el bot no los
 * ve). Los permisos del token son los de fakeSlackScopes para el workspace
 * (todos los de SLACK_SCOPES si no hay), y fakeSlackFailures hace fallar un
 * método con ese error (por ejemplo, `ratelimited`).
 */
import { createHash, createHmac, timingSafeEqual } from 'crypto';
import { getDb } from './db';
import { open, seal } from './secret-box';
import { currentVisibleSql, runAsTrackViewer, type TrackVia } from './track-access';
import { appBaseUrl, descriptionToText, issueUrl, textToDescription } from './track-api';
import type { TrackIssueWithStatus } from './track-data';
import type { TrackProjectRow } from './db';
import type { TrackEventContext, TrackEventInput } from './track-events';
import {
  enqueueOutbox,
  findExternalRef,
  IntegrationSkip,
  listIssueRefs,
  logIntegrationEvent,
  upsertExternalRef,
  workspaceOwnerId,
  workspacePersonByEmail,
  workspaceTeamId,
} from './track-integrations';

export const SLACK_SCOPES = [
  'commands',
  'chat:write',
  'chat:write.public',
  'links:read',
  'links:write',
  'channels:read',
  'groups:read',
  'channels:history',
  'groups:history',
  'users:read',
  'users:read.email',
  // Pedidos con una reacción (reaction_added).
  'reactions:read',
  // Crear el canal de un project (lib/track-plan-slack.ts).
  'channels:manage',
];

export const SLACK_CHANNEL_EVENTS = ['issue_created', 'status_changed', 'issue_done', 'comment_created'] as const;
export type SlackChannelEvent = (typeof SLACK_CHANNEL_EVENTS)[number];

export function slackFake(): boolean {
  return process.env.SLACK_FAKE === '1';
}

export function slackConfigured(): boolean {
  return slackFake() || Boolean(process.env.SLACK_CLIENT_ID && process.env.SLACK_CLIENT_SECRET && process.env.SLACK_SIGNING_SECRET);
}

function slackApiBase(): string {
  return (process.env.SLACK_API_URL || 'https://slack.com/api').replace(/\/$/, '');
}

export function slackSigningSecret(): string | null {
  return process.env.SLACK_SIGNING_SECRET || (slackFake() ? 'fake-signing-secret' : null);
}

// ---------- Firma de los requests de Slack ----------

/**
 * `X-Slack-Signature: v0=<hex>` con HMAC-SHA256(signing secret,
 * `v0:<timestamp>:<body>`). Rechaza timestamps de más de 5 minutos (replay).
 */
export function verifySlackSignature(
  secret: string | null,
  rawBody: string,
  timestamp: string | null,
  signature: string | null,
  now = Date.now(),
): boolean {
  if (!secret || !timestamp || !signature?.startsWith('v0=')) return false;
  const ts = Number(timestamp);
  if (!Number.isFinite(ts) || Math.abs(now / 1000 - ts) > 300) return false;
  const expected = `v0=${createHmac('sha256', secret).update(`v0:${timestamp}:${rawBody}`).digest('hex')}`;
  if (expected.length !== signature.length) return false;
  return timingSafeEqual(Buffer.from(expected), Buffer.from(signature));
}

export function signSlackBody(secret: string, rawBody: string, timestamp: number): string {
  return `v0=${createHmac('sha256', secret).update(`v0:${timestamp}:${rawBody}`).digest('hex')}`;
}

// ---------- Conexión ----------

interface SlackRow {
  workspace_id: string;
  slack_team_id: string;
  slack_team_name: string;
  bot_token: string;
  bot_user_id: string | null;
  default_project_id: string | null;
  unfurl: number;
  installed_by: string | null;
  created_at: string;
}

export interface SlackConnection {
  teamId: string;
  teamName: string;
  defaultProjectId: string | null;
  unfurl: boolean;
  createdAt: string;
}

async function getRow(workspaceId: string): Promise<SlackRow | undefined> {
  return (await getDb().prepare('SELECT * FROM track_slack WHERE workspace_id = ?').get(workspaceId)) as SlackRow | undefined;
}

export async function getSlackConnection(workspaceId: string): Promise<SlackConnection | null> {
  const r = await getRow(workspaceId);
  return r
    ? { teamId: r.slack_team_id, teamName: r.slack_team_name, defaultProjectId: r.default_project_id, unfurl: r.unfurl === 1, createdAt: r.created_at }
    : null;
}

/** El aviso de "confirmá tu cuenta de Slack" (lib/track-slack-dm.ts): tipo y origen. */
export const SLACK_PAUSE_SOURCE = 'track_slack_dm';

/**
 * Da por leídos los avisos de "confirmá tu cuenta de Slack" de ese workspace: de una persona, de las que tienen un
 * vínculo con otro Slack que `otherThanTeam`, o (sin ninguno de los dos) todos los del workspace. Se llama antes de
 * borrar los vínculos: un aviso de un vínculo que ya no existe no pide nada.
 */
export async function clearSlackPauseNotices(workspaceId: string, opts: { userId?: string; otherThanTeam?: string } = {}): Promise<void> {
  const db = getDb();
  const now = new Date().toISOString();
  if (opts.userId) {
    await db
      .prepare('UPDATE notifications SET read_at = ? WHERE user_id = ? AND source_type = ? AND source_id = ? AND read_at IS NULL')
      .run(now, opts.userId, SLACK_PAUSE_SOURCE, workspaceId);
    return;
  }
  if (!opts.otherThanTeam) {
    // Sin Slack en el workspace: ningún aviso de confirmar de ese workspace pide algo.
    await db.prepare('UPDATE notifications SET read_at = ? WHERE source_type = ? AND source_id = ? AND read_at IS NULL').run(now, SLACK_PAUSE_SOURCE, workspaceId);
    return;
  }
  await db
    .prepare(
      `UPDATE notifications SET read_at = ? WHERE source_type = ? AND source_id = ? AND read_at IS NULL
       AND user_id IN (SELECT user_id FROM track_slack_links WHERE workspace_id = ? AND slack_team_id != ?)`,
    )
    .run(now, SLACK_PAUSE_SOURCE, workspaceId, workspaceId, opts.otherThanTeam);
}

export async function saveSlackConnection(
  workspaceId: string,
  input: { teamId: string; teamName: string; botToken: string; botUserId: string | null; installedBy: string },
): Promise<void> {
  const before = await getRow(workspaceId);
  await getDb()
    .prepare(
      `INSERT INTO track_slack (workspace_id, slack_team_id, slack_team_name, bot_token, bot_user_id, installed_by)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (workspace_id) DO UPDATE SET slack_team_id = excluded.slack_team_id, slack_team_name = excluded.slack_team_name,
         bot_token = excluded.bot_token, bot_user_id = excluded.bot_user_id, installed_by = excluded.installed_by`,
    )
    .run(workspaceId, input.teamId, input.teamName, seal(input.botToken), input.botUserId, input.installedBy);
  // Si ahora es otro Slack, los canales con pedidos (y sus hilos) eran del anterior.
  if (before && before.slack_team_id !== input.teamId) await (await import('./track-slack-asks')).forgetAskChannels(workspaceId, { asks: true });
  // Si ahora es otro Slack, las cuentas de las personas (DMs) del anterior no sirven, ni sus pedidos sin confirmar (ni
  // sus avisos de confirmar).
  await clearSlackPauseNotices(workspaceId, { otherThanTeam: input.teamId }).catch(() => undefined);
  await getDb().prepare('DELETE FROM track_slack_links WHERE workspace_id = ? AND slack_team_id != ?').run(workspaceId, input.teamId);
  await getDb().prepare('DELETE FROM track_slack_link_requests WHERE workspace_id = ? AND slack_team_id != ?').run(workspaceId, input.teamId);
}

export async function updateSlackSettings(workspaceId: string, input: { defaultProjectId?: string | null; unfurl?: boolean }): Promise<void> {
  if (input.defaultProjectId !== undefined) {
    await getDb().prepare('UPDATE track_slack SET default_project_id = ? WHERE workspace_id = ?').run(input.defaultProjectId, workspaceId);
  }
  if (input.unfurl !== undefined) {
    await getDb().prepare('UPDATE track_slack SET unfurl = ? WHERE workspace_id = ?').run(input.unfurl ? 1 : 0, workspaceId);
  }
}

export async function disconnectSlack(workspaceId: string): Promise<boolean> {
  const db = getDb();
  const res = await db.prepare('DELETE FROM track_slack WHERE workspace_id = ?').run(workspaceId);
  await db.prepare('DELETE FROM track_slack_channels WHERE workspace_id = ?').run(workspaceId);
  await db.prepare('DELETE FROM track_view_slack_channels WHERE workspace_id = ?').run(workspaceId);
  // Las cuentas de Slack de las personas (DMs) eran de ese Slack: se van con él (y sus avisos de confirmar).
  await clearSlackPauseNotices(workspaceId).catch(() => undefined);
  await db.prepare('DELETE FROM track_slack_links WHERE workspace_id = ?').run(workspaceId);
  await db.prepare('DELETE FROM track_slack_link_requests WHERE workspace_id = ?').run(workspaceId);
  // Los canales con pedidos también (los pedidos ya creados quedan como issues).
  await (await import('./track-slack-asks')).forgetAskChannels(workspaceId);
  return res.changes > 0;
}

export function slackAuthorizeUrl(state: string, redirectUri: string): string {
  const u = new URL('https://slack.com/oauth/v2/authorize');
  u.searchParams.set('client_id', process.env.SLACK_CLIENT_ID ?? '');
  u.searchParams.set('scope', SLACK_SCOPES.join(','));
  u.searchParams.set('redirect_uri', redirectUri);
  u.searchParams.set('state', state);
  return u.toString();
}

/** Cambia el `code` del OAuth por el token del bot (oauth.v2.access). */
export async function exchangeSlackCode(
  code: string,
  redirectUri: string,
): Promise<{ teamId: string; teamName: string; botToken: string; botUserId: string | null }> {
  if (slackFake()) return { teamId: 'T_FAKE', teamName: 'Fake Slack', botToken: 'xoxb-fake', botUserId: 'U_BOT' };
  const res = await fetch(`${slackApiBase()}/oauth.v2.access`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      redirect_uri: redirectUri,
      client_id: process.env.SLACK_CLIENT_ID ?? '',
      client_secret: process.env.SLACK_CLIENT_SECRET ?? '',
    }),
    signal: AbortSignal.timeout(15_000),
  });
  const body = (await res.json().catch(() => null)) as
    | { ok?: boolean; error?: string; access_token?: string; bot_user_id?: string; team?: { id?: string; name?: string } }
    | null;
  if (!body?.ok || !body.access_token || !body.team?.id) throw new Error(body?.error || 'slack_oauth_failed');
  return { teamId: body.team.id, teamName: body.team.name ?? '', botToken: body.access_token, botUserId: body.bot_user_id ?? null };
}

// ---------- API de Slack ----------

let fakeTs = 0;

/** Con SLACK_FAKE=1: las últimas llamadas al Slack falso, en memoria del proceso (para las pruebas). */
export const fakeSlackCalls: Array<{ workspaceId: string; method: string; body: Record<string, unknown> }> = [];

/** Con SLACK_FAKE=1: mensajes que devuelven conversations.history/replies (`<canal>:<ts>`), para las pruebas. */
export const fakeSlackMessages = new Map<string, { user?: string; text: string; thread_ts?: string; bot_id?: string; subtype?: string }>();

/** Con SLACK_FAKE=1: quiénes están en cada canal (por id de canal), lo que lee users.conversations, para las pruebas. */
export const fakeSlackMembers = new Map<string, string[]>();

/** Con SLACK_FAKE=1: métodos que fallan con ese error (por ejemplo, `ratelimited`), para las pruebas. */
export const fakeSlackFailures = new Map<string, string>();

const fakePrivate = (id: string) => id === 'C_PRIVATE' || id.includes('PRIV');

/** Con SLACK_FAKE=1: los canales creados con conversations.create (`<team>:<nombre>`), para responder name_taken. */
export const fakeSlackCreatedChannels = new Set<string>();

/** Con SLACK_FAKE=1: los permisos del token de un workspace (por id de workspace); sin fila, todos los de SLACK_SCOPES. */
export const fakeSlackScopes = new Map<string, string[]>();

const FAKE_USER_KIND = /^(ext|restricted|ultra|stranger|noconfirm):(.*)$/;

function fakeResponse(method: string, body: Record<string, unknown>, slackTeamId: string): Record<string, unknown> {
  const failure = fakeSlackFailures.get(method);
  if (failure) return { ok: false, error: failure };
  if (method === 'conversations.list') {
    return {
      ok: true,
      channels: [
        { id: 'C_GENERAL', name: 'general', is_private: false },
        { id: 'C_ENG', name: 'eng', is_private: false },
        { id: 'C_PRIVATE', name: 'leadership', is_private: true },
      ],
    };
  }
  if (method === 'users.info') {
    const user = String(body.user ?? '');
    if (user.startsWith('UEXT')) {
      const email = `${user.toLowerCase()}@outside.example`;
      return {
        ok: true,
        user: { id: user, team_id: slackTeamId, real_name: 'Outside Requester', is_email_confirmed: true, profile: { email, real_name: 'Outside Requester' } },
      };
    }
    const kind = FAKE_USER_KIND.exec(user);
    const handle = kind ? kind[2] : user;
    const email = handle.includes('@') ? handle : process.env.SLACK_FAKE_EMAIL || 'demo@zerosoft.ai';
    const flags = kind
      ? { team_id: kind[1] === 'ext' ? 'T_ELSEWHERE' : slackTeamId, is_restricted: kind[1] === 'restricted', is_ultra_restricted: kind[1] === 'ultra', is_stranger: kind[1] === 'stranger' }
      : { team_id: slackTeamId };
    const name = kind ? 'Guest User' : 'Slack User';
    const confirmed = kind?.[1] === 'noconfirm' ? {} : { is_email_confirmed: !email.includes('unverified') };
    return { ok: true, user: { id: user, ...flags, real_name: name, ...confirmed, profile: { email, real_name: name } } };
  }
  if (method === 'users.conversations') {
    const user = String(body.user ?? '');
    const types = String(body.types ?? 'public_channel');
    const all = [...fakeSlackMembers.entries()]
      .filter(([id, members]) => members.includes(user) && (fakePrivate(id) ? types.includes('private_channel') && !id.includes('NOBOT') : types.includes('public_channel')))
      .map(([id]) => ({ id, name: id.toLowerCase(), is_private: fakePrivate(id) }));
    const start = Number(body.cursor || 0) || 0;
    const limit = Math.max(1, Math.min(999, Number(body.limit) || 100));
    const end = start + limit;
    return { ok: true, channels: all.slice(start, end), response_metadata: { next_cursor: end < all.length ? String(end) : '' } };
  }
  if (method === 'conversations.info') {
    const id = String(body.channel ?? '');
    const isPrivate = fakePrivate(id);
    return { ok: true, channel: { id, name: id.toLowerCase(), is_private: isPrivate, is_member: !id.includes('NOBOT'), is_archived: false } };
  }
  if (method === 'conversations.history' || method === 'conversations.replies') {
    const ts = String(body.ts ?? body.latest ?? '');
    const msg = fakeSlackMessages.get(`${body.channel}:${ts}`) ?? { user: 'UEXT_AUTHOR', text: `Fake request ${ts}` };
    // history no ve las respuestas de un hilo; replies sí.
    if (method === 'conversations.history' && msg.thread_ts && msg.thread_ts !== ts) return { ok: true, messages: [] };
    return { ok: true, messages: [{ type: 'message', ts, ...msg }] };
  }
  if (method === 'chat.getPermalink') return { ok: true, permalink: `https://fake.slack.com/archives/${body.channel}/p${String(body.message_ts).replace('.', '')}` };
  if (method === 'users.lookupByEmail') {
    const email = String(body.email ?? '').trim().toLowerCase();
    if (!email || email.includes('noslack')) return { ok: false, error: 'users_not_found' };
    const id = `U${createHash('sha256').update(email).digest('hex').slice(0, 10).toUpperCase()}`;
    const handle = email.split('@')[0].replace(/[^a-z0-9._-]/g, '').slice(0, 21) || 'user';
    return { ok: true, user: { id, name: handle, deleted: email.includes('slackgone'), is_bot: false, profile: { display_name: handle } } };
  }
  if (method === 'conversations.create') {
    // Como Slack: un nombre que ya existe en el workspace responde name_taken.
    const name = String(body.name ?? '');
    const key = `${slackTeamId}:${name}`;
    if (!name || fakeSlackCreatedChannels.has(key) || name === 'general' || name === 'eng') return { ok: false, error: 'name_taken' };
    fakeSlackCreatedChannels.add(key);
    return { ok: true, channel: { id: `C${createHash('sha256').update(key).digest('hex').slice(0, 10).toUpperCase()}`, name, is_private: false } };
  }
  if (method === 'chat.postMessage' && String(body.channel ?? '').startsWith('UGONE')) return { ok: false, error: 'channel_not_found' };
  if (method === 'chat.postMessage') {
    fakeTs += 1;
    return { ok: true, channel: body.channel, ts: `${Math.floor(Date.now() / 1000)}.${String(fakeTs).padStart(6, '0')}` };
  }
  return { ok: true };
}

/**
 * Lo que queda en el log de la integración (se lee en Ajustes): el método y dónde (canal e hilo), nunca el texto del
 * mensaje (lleva títulos de issues, comentarios y lo que escribió quien pidió).
 */
function describeCall(method: string, body: Record<string, unknown>): string {
  const where = body.channel ? ` ${body.channel}${body.thread_ts ? ` (thread ${body.thread_ts})` : ''}` : '';
  if (method === 'chat.unfurl') return `chat.unfurl${where}: ${Object.keys((body.unfurls as object) ?? {}).join(', ')}`;
  if (method === 'views.open') {
    const view = body.view as { callback_id?: string } | undefined;
    return view?.callback_id === 'track_ask_modal' ? 'views.open: request modal' : view?.callback_id ? 'views.open: create issue modal' : 'views.open: notice';
  }
  return `${method}${where}`;
}

/**
 * Llama a un método de la Web API de Slack con el token del bot del workspace.
 * Los métodos de escritura quedan en el log (sin el token); con `log: false`
 * no queda nada, ni el error (los DMs personales: lib/track-slack-dm.ts).
 */
export async function slackCall(
  workspaceId: string,
  method: string,
  body: Record<string, unknown>,
  opts: { log?: boolean } = {},
): Promise<Record<string, unknown>> {
  const row = await getRow(workspaceId);
  if (!row) throw new IntegrationSkip('slack_not_connected');
  const write = /^(chat\.|views\.)/.test(method);
  const logged = write && opts.log !== false;
  const fail = async (error: string): Promise<never> => {
    // Sin canal / sin permisos / desinstalado: reintentar no sirve.
    if (/not_in_channel|channel_not_found|is_archived|invalid_auth|account_inactive|token_revoked|missing_scope/.test(error)) {
      if (logged) await logIntegrationEvent(workspaceId, 'slack', 'out', method, `${describeCall(method, body)} · ${error}`, false);
      throw new IntegrationSkip(error);
    }
    throw new Error(error);
  };
  if (slackFake()) {
    fakeSlackCalls.push({ workspaceId, method, body });
    if (fakeSlackCalls.length > 500) fakeSlackCalls.shift();
    const out = fakeResponse(method, body, row.slack_team_id);
    if (out.ok === false) return fail(String(out.error ?? 'fake_error'));
    if (logged) await logIntegrationEvent(workspaceId, 'slack', 'out', method, describeCall(method, body));
    return out;
  }
  const isRead = /^(users\.(info|conversations)|conversations\.(list|info|history|replies)|chat\.getPermalink)$/.test(method);
  // users.lookupByEmail va como formulario: el email no queda en la URL.
  const isForm = method === 'users.lookupByEmail';
  const url = isRead
    ? `${slackApiBase()}/${method}?${new URLSearchParams(Object.entries(body).map(([k, v]) => [k, String(v)]))}`
    : `${slackApiBase()}/${method}`;
  const res = await fetch(url, {
    method: isRead ? 'GET' : 'POST',
    headers: {
      authorization: `Bearer ${open(row.bot_token)}`,
      ...(isRead ? {} : { 'content-type': isForm ? 'application/x-www-form-urlencoded' : 'application/json; charset=utf-8' }),
    },
    body: isRead ? undefined : isForm ? new URLSearchParams(Object.entries(body).map(([k, v]) => [k, String(v)])) : JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  });
  if (res.status === 429) throw new Error('slack_rate_limited');
  const json = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  if (!json?.ok) return fail(String(json?.error ?? `http_${res.status}`));
  if (logged) await logIntegrationEvent(workspaceId, 'slack', 'out', method, describeCall(method, body));
  return json;
}

/**
 * Los permisos que tiene hoy el token del bot (Slack los manda en el header `x-oauth-scopes` de cada respuesta). null si
 * no se pudo saber. Sirve para avisar que falta uno (`reactions:read`, que piden los pedidos con emoji) y reconectar.
 */
export async function slackTokenScopes(workspaceId: string): Promise<string[] | null> {
  const row = await getRow(workspaceId);
  if (!row) return null;
  if (slackFake()) return fakeSlackScopes.get(workspaceId) ?? [...SLACK_SCOPES];
  try {
    const res = await fetch(`${slackApiBase()}/auth.test`, {
      method: 'POST',
      headers: { authorization: `Bearer ${open(row.bot_token)}` },
      signal: AbortSignal.timeout(10_000),
    });
    const header = res.headers.get('x-oauth-scopes');
    const json = (await res.json().catch(() => null)) as { ok?: boolean } | null;
    if (!json?.ok || header == null) return null;
    return header
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  } catch {
    return null;
  }
}

/** Canales donde está el bot: los públicos y los privados (`private`, que solo ven los admins del workspace). */
export async function listSlackChannels(workspaceId: string): Promise<Array<{ id: string; name: string; private: boolean }>> {
  const out = await slackCall(workspaceId, 'conversations.list', { types: 'public_channel,private_channel', exclude_archived: true, limit: 200 });
  const channels = (out.channels as Array<{ id: string; name: string; is_private?: boolean }> | undefined) ?? [];
  return channels.map((c) => ({ id: c.id, name: c.name, private: c.is_private !== false })).sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Los canales que se le ofrecen a quien configura un team: a los admins, los públicos y los privados donde está el bot
 * y también su cuenta de Slack confirmada (los nombres de los demás privados no son suyos); al dueño de un team, solo
 * los públicos.
 */
export async function slackChannelsFor(workspaceId: string, admin: boolean, viewerId: string | null): Promise<Array<{ id: string; name: string }>> {
  const all = await listSlackChannels(workspaceId);
  let mine = new Set<string>();
  if (admin && viewerId && all.some((c) => c.private)) {
    const account = await confirmedSlackAccount(workspaceId, viewerId);
    const res = account ? await slackMemberChannels(workspaceId, account, 'private') : null;
    if (res?.ok) mine = res.channels;
  }
  return all.filter((c) => !c.private || mine.has(c.id)).map(({ id, name }) => ({ id, name }));
}

// ---------- En qué canales está una persona ----------

/** La cuenta de Slack que la persona vinculó y confirmó desde Track en el workspace, del Slack conectado hoy. */
export async function confirmedSlackAccount(workspaceId: string, personId: string): Promise<string | null> {
  const row = (await getDb()
    .prepare(
      `SELECT l.slack_user_id FROM track_slack_links l JOIN track_slack s ON s.workspace_id = l.workspace_id AND s.slack_team_id = l.slack_team_id
       WHERE l.user_id = ? AND l.workspace_id = ? AND l.confirmed_at IS NOT NULL`,
    )
    .get(personId, workspaceId)) as { slack_user_id: string } | undefined;
  return row?.slack_user_id || null;
}

export type SlackMemberCheckFailure = 'slack_rate_limited' | 'membership_check_failed' | 'membership_check_timeout';
export type SlackMemberChannels = { ok: true; channels: Set<string> } | { ok: false; reason: SlackMemberCheckFailure };

/** Cuánto vale lo que se supo de en qué canales está una cuenta (una tanda de avisos o pedidos no repite las llamadas). */
const MEMBER_CACHE_MS = 30_000;
/** Páginas de users.conversations (de a 999) que se miran: pasado eso, no se sabe. */
const MEMBER_PAGES = 20;
const memberCache = new Map<string, { at: number; channels: Set<string> }>();

/** Olvida lo que se sabe de canales y de en cuáles está cada cuenta (las pruebas, al cambiar algo del Slack falso). */
export function forgetSlackCaches(): void {
  memberCache.clear();
  channelCache.clear();
}

class MemberCheckTimeout extends Error {}

/**
 * Corre la llamada si queda tiempo. Sin tiempo, ni la empieza; si se pasa mientras corre, se la deja de esperar (su
 * resultado o su error se descartan: siempre tiene quien los reciba).
 */
function beforeDeadline<T>(start: () => Promise<T>, deadline: number | undefined): Promise<T> {
  if (!deadline) return start();
  const left = deadline - Date.now();
  if (left <= 0) return Promise.reject(new MemberCheckTimeout());
  const p = start();
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new MemberCheckTimeout()), left);
    p.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e: unknown) => {
        clearTimeout(timer);
        reject(e);
      },
    );
  });
}

/**
 * Los canales (públicos o privados) donde está una cuenta de Slack, como los ve el bot del workspace:
 * users.conversations de esa cuenta, paginado (en los privados, solo los que comparte con el bot). Una sola lista por
 * cuenta en vez de recorrer los miembros de canales grandes. Se guarda 30 s. Con `deadline` (el atajo y el modal
 * tienen 3 s para responderle a Slack), si no termina a tiempo no se sabe. Sin saber (límite de Slack, error, tiempo),
 * el que llama falla cerrado con ese motivo.
 */
export async function slackMemberChannels(
  workspaceId: string,
  slackUserId: string,
  kind: 'public' | 'private',
  opts: { deadline?: number } = {},
): Promise<SlackMemberChannels> {
  const key = `${workspaceId}|${slackUserId}|${kind}`;
  const hit = memberCache.get(key);
  if (hit && Date.now() - hit.at < MEMBER_CACHE_MS) return { ok: true, channels: hit.channels };
  const channels = new Set<string>();
  let cursor = '';
  for (let page = 0; page < MEMBER_PAGES; page++) {
    let out: Record<string, unknown>;
    try {
      const pageCursor = cursor;
      out = await beforeDeadline(
        () =>
          slackCall(workspaceId, 'users.conversations', {
            user: slackUserId,
            types: kind === 'private' ? 'private_channel' : 'public_channel',
            exclude_archived: true,
            limit: 999,
            ...(pageCursor ? { cursor: pageCursor } : {}),
          }),
        opts.deadline,
      );
    } catch (err) {
      if (err instanceof MemberCheckTimeout) return { ok: false, reason: 'membership_check_timeout' };
      return { ok: false, reason: /rate_?limited/i.test(err instanceof Error ? err.message : String(err)) ? 'slack_rate_limited' : 'membership_check_failed' };
    }
    for (const c of (out.channels as Array<{ id?: string }> | undefined) ?? []) if (c.id) channels.add(c.id);
    cursor = String((out.response_metadata as { next_cursor?: string } | undefined)?.next_cursor ?? '');
    if (!cursor) {
      memberCache.set(key, { at: Date.now(), channels });
      return { ok: true, channels };
    }
  }
  return { ok: false, reason: 'membership_check_failed' };
}

/** Lo que dice conversations.info de un canal. */
export interface SlackChannelInfo {
  is_private?: boolean;
  is_member?: boolean;
  is_archived?: boolean;
  is_im?: boolean;
  is_mpim?: boolean;
}

/**
 * Un canal según Slack: `found`, `gone` (Slack dice que no existe o que no se puede: no se encontró, archivado, sin
 * permisos, desconectado) o `unknown` (un error que puede pasar: límite, red, error interno, tiempo).
 */
export type SlackChannelLookup = { state: 'found'; channel: SlackChannelInfo } | { state: 'gone' } | { state: 'unknown' };

/** Cuánto vale lo que Slack dijo de un canal (una tanda de avisos no pregunta por cada uno). */
const CHANNEL_CACHE_MS = 30_000;
const channelCache = new Map<string, { at: number; lookup: SlackChannelLookup }>();

/**
 * Un canal (conversations.info). Lo que Slack dijo seguro (`found`, `gone`) se guarda 30 s; con `fresh`, se pregunta
 * de nuevo (al guardar un canal). Un error que puede pasar no se guarda y da `unknown`.
 */
export async function slackChannelInfo(workspaceId: string, channelId: string, opts: { fresh?: boolean; deadline?: number } = {}): Promise<SlackChannelLookup> {
  const key = `${workspaceId}|${channelId}`;
  const hit = channelCache.get(key);
  if (!opts.fresh && hit && Date.now() - hit.at < CHANNEL_CACHE_MS) return hit.lookup;
  let lookup: SlackChannelLookup;
  try {
    const out = await beforeDeadline(() => slackCall(workspaceId, 'conversations.info', { channel: channelId }), opts.deadline);
    const channel = out.channel as SlackChannelInfo | undefined;
    lookup = channel ? { state: 'found', channel } : { state: 'gone' };
  } catch (err) {
    // IntegrationSkip: Slack contestó que no (canal, permisos, conexión). Lo demás puede pasar.
    if (!(err instanceof IntegrationSkip)) return { state: 'unknown' };
    lookup = { state: 'gone' };
  }
  channelCache.set(key, { at: Date.now(), lookup });
  return lookup;
}

/** Lo que dice users.info de una cuenta, para saber si es de confianza. */
export interface SlackUserFlags {
  team_id?: string;
  deleted?: boolean;
  is_bot?: boolean;
  is_restricted?: boolean;
  is_ultra_restricted?: boolean;
  is_stranger?: boolean;
}

/**
 * ¿Es alguien del Slack conectado (su team_id), sin ser invitado (restricted o ultra restricted) ni de afuera
 * (stranger, o de otro Slack en un canal compartido)? Solo así su email puede llevar a una persona de zerosoft.
 */
export function slackUserTrusted(u: SlackUserFlags, connectedTeamId: string | null | undefined): boolean {
  return Boolean(connectedTeamId) && u.team_id === connectedTeamId && !u.is_restricted && !u.is_ultra_restricted && !u.is_stranger;
}

// ---------- Canales por proyecto ----------

export interface SlackChannelSub {
  id: string;
  projectId: string;
  projectName: string;
  channelId: string;
  channelName: string;
  events: SlackChannelEvent[];
}

function parseEvents(raw: string): SlackChannelEvent[] {
  try {
    const v = JSON.parse(raw) as unknown;
    return Array.isArray(v) ? (v.filter((e) => (SLACK_CHANNEL_EVENTS as readonly string[]).includes(e)) as SlackChannelEvent[]) : [];
  } catch {
    return [];
  }
}

/**
 * Avisos a canales del workspace. Con `forViewer` (los ajustes), solo los de
 * los proyectos que ve quien mira; el envío de avisos los usa todos.
 */
export async function listChannelSubs(workspaceId: string, opts: { forViewer?: boolean } = {}): Promise<SlackChannelSub[]> {
  const vis = opts.forViewer ? await currentVisibleSql('p') : { sql: '1 = 1', args: [] };
  const rows = (await getDb()
    .prepare(
      `SELECT c.*, p.name AS project_name FROM track_slack_channels c JOIN track_projects p ON p.id = c.project_id
       WHERE c.workspace_id = ? AND ${vis.sql} ORDER BY p.name, c.channel_name`,
    )
    .all(workspaceId, ...vis.args)) as Array<{ id: string; project_id: string; project_name: string; channel_id: string; channel_name: string; events: string }>;
  return rows.map((r) => ({
    id: r.id,
    projectId: r.project_id,
    projectName: r.project_name,
    channelId: r.channel_id,
    channelName: r.channel_name,
    events: parseEvents(r.events),
  }));
}

export async function saveChannelSub(
  workspaceId: string,
  input: { projectId: string; channelId: string; channelName: string; events: SlackChannelEvent[] },
): Promise<void> {
  await getDb()
    .prepare(
      `INSERT INTO track_slack_channels (id, workspace_id, project_id, channel_id, channel_name, events) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (project_id, channel_id) DO UPDATE SET events = excluded.events, channel_name = excluded.channel_name`,
    )
    .run(crypto.randomUUID(), workspaceId, input.projectId, input.channelId, input.channelName, JSON.stringify(input.events));
}

export async function deleteChannelSub(workspaceId: string, id: string): Promise<boolean> {
  const res = await getDb().prepare('DELETE FROM track_slack_channels WHERE id = ? AND workspace_id = ?').run(id, workspaceId);
  return res.changes > 0;
}

// ---------- Mensajes ----------

type Lang = 'en' | 'es' | 'pt';

const COPY: Record<Lang, Record<string, string>> = {
  en: {
    created: 'New issue {id}: {title}',
    status: '{id} moved to {status}',
    done: '{id} was completed',
    comment: '{name} commented on {id}: {body}',
    createdReply: 'Created {id}: {title}',
    noProject: 'Pick a default team in Track settings, Integrations, Slack.',
    noUser: 'Your Slack email is not a member of this zerosoft workspace.',
    empty: 'Write the issue title after /track, for example: /track Login fails on Safari',
    modalTitle: 'Create Track issue',
    project: 'Team',
    titleLabel: 'Title',
    description: 'Description',
    submit: 'Create',
    fromSlack: 'From Slack',
    viewEntered: 'New in the view {view}: {id} {title}',
    planLinked: 'This channel is linked to the Track project {plan}. Its updates are posted here.',
    planUpdate: '{name} posted an update on {plan}: {health}',
    health_on_track: 'On track',
    health_at_risk: 'At risk',
    health_off_track: 'Off track',
  },
  es: {
    created: 'Nuevo issue {id}: {title}',
    status: '{id} pasó a {status}',
    done: '{id} quedó completado',
    comment: '{name} comentó en {id}: {body}',
    createdReply: 'Se creó {id}: {title}',
    noProject: 'Elegí un equipo por defecto en Track, Ajustes, Integraciones, Slack.',
    noUser: 'Tu email de Slack no es miembro de este workspace de zerosoft.',
    empty: 'Escribí el título después de /track, por ejemplo: /track Falla el login en Safari',
    modalTitle: 'Crear issue en Track',
    project: 'Equipo',
    titleLabel: 'Título',
    description: 'Descripción',
    submit: 'Crear',
    fromSlack: 'Desde Slack',
    viewEntered: 'Entró a la vista {view}: {id} {title}',
    planLinked: 'Este canal está vinculado al project de Track {plan}. Sus updates se publican acá.',
    planUpdate: '{name} publicó un update en {plan}: {health}',
    health_on_track: 'En camino',
    health_at_risk: 'En riesgo',
    health_off_track: 'Desviado',
  },
  pt: {
    created: 'Novo issue {id}: {title}',
    status: '{id} foi para {status}',
    done: '{id} foi concluído',
    comment: '{name} comentou em {id}: {body}',
    createdReply: 'Criado {id}: {title}',
    noProject: 'Escolha uma equipe padrão no Track, Configurações, Integrações, Slack.',
    noUser: 'Seu email do Slack não é membro deste workspace do zerosoft.',
    empty: 'Escreva o título depois de /track, por exemplo: /track Login falha no Safari',
    modalTitle: 'Criar issue no Track',
    project: 'Equipe',
    titleLabel: 'Título',
    description: 'Descrição',
    submit: 'Criar',
    fromSlack: 'Do Slack',
    viewEntered: 'Entrou na visualização {view}: {id} {title}',
    planLinked: 'Este canal está vinculado ao project do Track {plan}. Os updates dele são publicados aqui.',
    planUpdate: '{name} publicou um update em {plan}: {health}',
    health_on_track: 'No caminho',
    health_at_risk: 'Em risco',
    health_off_track: 'Fora do caminho',
  },
};

function copy(key: string, vars: Record<string, string> = {}, lang: Lang = 'en'): string {
  return (COPY[lang][key] ?? COPY.en[key] ?? key).replace(/\{(\w+)\}/g, (_, k: string) => vars[k] ?? '');
}

/** Texto de un mensaje de Slack en ese idioma (en si no es es ni pt). Los valores ya van escapados. */
export function slackCopy(key: string, vars: Record<string, string>, lang: string | null | undefined): string {
  return copy(key, vars, lang === 'es' || lang === 'pt' ? lang : 'en');
}

/** Escapa &, < y > como pide el mrkdwn de Slack. */
export function slackEscape(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function issueLink(issue: Pick<TrackIssueWithStatus, 'id' | 'identifier'>): string {
  return `<${issueUrl(issue.id)}|${issue.identifier}>`;
}

/** Bloques del unfurl de un issue: título, estado, prioridad y asignado. */
export function issueUnfurlBlocks(issue: TrackIssueWithStatus, projectName: string): Array<Record<string, unknown>> {
  const desc = descriptionToText(issue.description).trim();
  return [
    {
      type: 'section',
      text: {
        type: 'mrkdwn',
        text: `*<${issueUrl(issue.id)}|${slackEscape(`${issue.identifier} ${issue.title}`)}>*${desc ? `\n${slackEscape(desc.slice(0, 280))}` : ''}`,
      },
    },
    {
      type: 'context',
      elements: [
        {
          type: 'mrkdwn',
          text: [projectName, issue.status_name, issue.priority, issue.assignee_name ?? issue.assignee_email]
            .filter(Boolean)
            .map((s) => slackEscape(String(s)))
            .join(' · '),
        },
      ],
    },
  ];
}

// ---------- Salida: eventos de Track → Slack ----------

/**
 * Encola los mensajes de un evento de Track: avisos a los canales del
 * proyecto y, si el issue tiene hilo sincronizado, la respuesta en el hilo.
 * Devuelve cuántos encoló.
 */
export async function slackOnTrackEvent(
  workspaceId: string,
  event: TrackEventInput,
  ctx: TrackEventContext,
  issue: TrackIssueWithStatus,
  project: TrackProjectRow,
): Promise<number> {
  const conn = await getRow(workspaceId);
  if (!conn) return 0;
  const subs = (await listChannelSubs(workspaceId)).filter((s) => s.projectId === project.id);
  // Hilos de pedidos (Asks): se enteran de cada cambio de estado, y nada sale a uno cuyo issue pasó a un team privado.
  const asks = await (await import('./track-slack-asks')).askThreadsFor(workspaceId, issue, project);
  // Solo los hilos de este workspace (su bot); un hilo de pedido bloqueado tampoco recibe comentarios.
  const threads = (await listIssueRefs(issue.id, 'slack_thread'))
    .filter((r) => r.workspace_id === workspaceId && !asks.blocked.has(r.external_id))
    .map((r) => r.external_id);
  if (subs.length === 0 && threads.length === 0 && asks.allowed.length === 0) return 0;

  const id = issueLink(issue);
  const title = slackEscape(issue.title);
  const posts: Array<{ channel: string; text: string; thread_ts?: string; ask?: boolean }> = [];
  const toChannels = (ev: SlackChannelEvent, text: string) => {
    for (const s of subs) if (s.events.includes(ev)) posts.push({ channel: s.channelId, text });
  };
  // Los hilos de pedidos: lo que sale a ellos se vuelve a mirar al mandarlo (runSlackOutbox).
  const askKeys = new Set(asks.allowed.map((t) => `${t.channel}:${t.ts}`));
  const toThreads = (text: string) => {
    for (const ref of threads) {
      const [channel, ts] = ref.split(':');
      if (channel && ts) posts.push({ channel, text, thread_ts: ts, ...(askKeys.has(ref) ? { ask: true } : {}) });
    }
  };

  if (event.type === 'issue.created') {
    // El que nace de un mensaje de Slack ya respondió en su hilo.
    toChannels('issue_created', copy('created', { id, title }));
  } else if (event.type === 'issue.updated') {
    if (event.before.status_id !== event.after.status_id) {
      const doneNow = event.after.status_category === 'done' || event.after.status_category === 'cancelled';
      const statusText = copy('status', { id, status: slackEscape(event.after.status_name ?? '') });
      toChannels('status_changed', statusText);
      if (event.after.status_category === 'done') toChannels('issue_done', copy('done', { id }));
      // Como en Linear: el hilo se entera cuando el issue se completa o se cancela; el de un pedido, de cada cambio.
      if (asks.allowed.length) {
        const askText = await (await import('./track-slack-asks')).askStatusText(workspaceId, issue, event.after.status_name ?? '');
        for (const t of asks.allowed) posts.push({ channel: t.channel, text: askText, thread_ts: t.ts, ask: true });
      }
      if (doneNow) {
        for (const ref of threads) {
          const [channel, ts] = ref.split(':');
          if (channel && ts && !askKeys.has(ref)) posts.push({ channel, text: statusText, thread_ts: ts });
        }
      }
    }
  } else if (event.type === 'comment.created') {
    const { getUserById } = await import('./db');
    const author = await getUserById(event.actorId);
    const name = slackEscape(author?.name || author?.email || 'Someone');
    const body = slackEscape(event.body.slice(0, 1500));
    toChannels('comment_created', copy('comment', { name, id, body }));
    // Lo que vino del hilo no vuelve al hilo (eco).
    if (ctx.via !== 'slack') toThreads(`*${name}*: ${body}`);
  }

  for (const p of posts) await enqueueOutbox(workspaceId, 'slack', 'post', p);
  return posts.length;
}

/** Ejecuta una fila de la cola de Slack (lo llama lib/track-integrations). */
export async function runSlackOutbox(workspaceId: string, kind: string, payload: Record<string, unknown>): Promise<void> {
  if (kind === 'post') {
    // Lo que va al hilo de un pedido se vuelve a mirar al mandarlo (también en cada reintento): el canal puede haber
    // dejado de poder tomar pedidos desde que se encoló. Si no se pudo saber, se reintenta.
    if (payload.ask) {
      const check = await (await import('./track-slack-asks')).askSendCheck(workspaceId, String(payload.channel ?? ''));
      if (check === 'retry') throw new Error('ask_check_unavailable');
      if (check) throw new IntegrationSkip(check);
    }
    await slackCall(workspaceId, 'chat.postMessage', {
      channel: payload.channel,
      text: payload.text,
      ...(payload.thread_ts ? { thread_ts: payload.thread_ts } : {}),
      unfurl_links: false,
    });
    return;
  }
  if (kind === 'unfurl') {
    await slackCall(workspaceId, 'chat.unfurl', payload);
    return;
  }
  if (kind === 'view_post') {
    // Una vista que publica en un canal: se arma y se vuelve a chequear al mandarlo (canal, vista, team abierto).
    await (await import('./track-view-slack-channels')).runViewChannelPost(workspaceId, payload);
    return;
  }
  if (kind === 'plan_update') {
    // El update de un project a su canal: se arma y se vuelve a chequear al mandarlo (canal vinculado, update).
    await (await import('./track-plan-slack')).runPlanUpdatePost(workspaceId, payload);
    return;
  }
  if (kind === 'dm') {
    // El DM se arma y se vuelve a chequear al mandarlo (también en cada reintento).
    await (await import('./track-slack-dm')).runSlackDm(workspaceId, payload);
    return;
  }
  throw new IntegrationSkip('unknown_kind');
}

// ---------- Entrada: comandos, atajos y eventos de Slack ----------

/** Workspaces de zerosoft conectados a ese team de Slack. */
export async function workspacesForTeam(slackTeamId: string): Promise<string[]> {
  const rows = (await getDb().prepare('SELECT workspace_id FROM track_slack WHERE slack_team_id = ?').all(slackTeamId)) as Array<{ workspace_id: string }>;
  return rows.map((r) => r.workspace_id);
}

/**
 * Persona de zerosoft detrás de un usuario de Slack (por email, con
 * users:read.email) en alguno de los workspaces conectados a ese team. Solo
 * para alguien de ese Slack que no es invitado ni de afuera, y con el email
 * confirmado (si Slack no lo dice, no cuenta).
 */
async function resolveSlackUser(
  slackTeamId: string,
  slackUserId: string,
): Promise<{ workspaceId: string; person: { id: string; name: string | null; email: string } } | null> {
  for (const ws of await workspacesForTeam(slackTeamId)) {
    const info = await slackCall(ws, 'users.info', { user: slackUserId }).catch(() => null);
    const u = info?.user as (SlackUserFlags & { is_email_confirmed?: boolean; profile?: { email?: string } }) | undefined;
    // Solo alguien de este Slack, que no es invitado ni de afuera, con el email confirmado.
    if (!u || u.deleted || u.is_bot || u.is_email_confirmed !== true || !slackUserTrusted(u, (await getRow(ws))?.slack_team_id)) continue;
    const email = u.profile?.email;
    const person = await workspacePersonByEmail(ws, email);
    if (person) return { workspaceId: ws, person };
  }
  return null;
}

async function visibleProjects(workspaceId: string, personId: string, via: TrackVia = 'slack') {
  const { listProjectMetas } = await import('./track-data');
  const teamId = await workspaceTeamId(workspaceId);
  const owner = await workspaceOwnerId(workspaceId);
  return runAsTrackViewer(personId, () => listProjectMetas(teamId, owner), via);
}

async function createIssueFromSlack(input: {
  workspaceId: string;
  personId: string;
  projectId: string;
  title: string;
  description: string;
}): Promise<TrackIssueWithStatus | null> {
  const { createIssue } = await import('./track-data');
  const projects = await visibleProjects(input.workspaceId, input.personId);
  if (!projects.some((p) => p.id === input.projectId)) return null;
  return runAsTrackViewer(
    input.personId,
    () =>
      createIssue(
        input.projectId,
        input.personId,
        { title: input.title.slice(0, 200), description: textToDescription(input.description) },
        { source: 'slack' },
      ),
    'slack',
  );
}

export interface SlackCommandResult {
  response_type: 'ephemeral' | 'in_channel';
  text: string;
}

/** `/track <título>`: crea el issue en el proyecto por defecto y confirma en privado. */
export async function handleSlackCommand(form: URLSearchParams): Promise<SlackCommandResult> {
  const teamId = form.get('team_id') ?? '';
  const userId = form.get('user_id') ?? '';
  const text = (form.get('text') ?? '').trim();
  const who = await resolveSlackUser(teamId, userId);
  if (!who) return { response_type: 'ephemeral', text: copy('noUser') };
  const row = await getRow(who.workspaceId);
  if (!text) return { response_type: 'ephemeral', text: copy('empty') };
  // En el log, el comando sin lo que se escribió.
  await logIntegrationEvent(who.workspaceId, 'slack', 'in', 'command', '/track');
  const projects = await visibleProjects(who.workspaceId, who.person.id);
  const projectId = row?.default_project_id && projects.some((p) => p.id === row.default_project_id) ? row.default_project_id : projects[0]?.id;
  if (!projectId) return { response_type: 'ephemeral', text: copy('noProject') };
  const issue = await createIssueFromSlack({ workspaceId: who.workspaceId, personId: who.person.id, projectId, title: text, description: '' });
  if (!issue) return { response_type: 'ephemeral', text: copy('noProject') };
  return { response_type: 'ephemeral', text: copy('createdReply', { id: issueLink(issue), title: slackEscape(issue.title) }) };
}

const MODAL_CALLBACK = 'track_create_issue_modal';

function modalView(
  projects: Array<{ id: string; name: string }>,
  defaults: { projectId?: string | null; title: string; description: string },
  meta: Record<string, string>,
): Record<string, unknown> {
  const options = projects.slice(0, 100).map((p) => ({ text: { type: 'plain_text', text: p.name.slice(0, 75) }, value: p.id }));
  const initial = options.find((o) => o.value === defaults.projectId) ?? options[0];
  return {
    type: 'modal',
    callback_id: MODAL_CALLBACK,
    private_metadata: JSON.stringify(meta),
    title: { type: 'plain_text', text: copy('modalTitle') },
    submit: { type: 'plain_text', text: copy('submit') },
    blocks: [
      {
        type: 'input',
        block_id: 'project',
        label: { type: 'plain_text', text: copy('project') },
        element: { type: 'static_select', action_id: 'value', options, ...(initial ? { initial_option: initial } : {}) },
      },
      {
        type: 'input',
        block_id: 'title',
        label: { type: 'plain_text', text: copy('titleLabel') },
        element: { type: 'plain_text_input', action_id: 'value', initial_value: defaults.title.slice(0, 150) },
      },
      {
        type: 'input',
        block_id: 'description',
        optional: true,
        label: { type: 'plain_text', text: copy('description') },
        element: { type: 'plain_text_input', action_id: 'value', multiline: true, initial_value: defaults.description.slice(0, 2900) },
      },
    ],
  };
}

interface SlackInteraction {
  type: string;
  callback_id?: string;
  trigger_id?: string;
  team?: { id: string };
  user?: { id: string };
  channel?: { id: string };
  message?: { ts: string; thread_ts?: string; text?: string; user?: string };
  view?: {
    callback_id?: string;
    private_metadata?: string;
    state?: {
      values?: Record<string, Record<string, { value?: string | null; selected_option?: { value: string } | null; selected_options?: Array<{ value: string }> }>>;
    };
  };
}

/**
 * Atajo de mensaje ("Create Track issue") → modal; envío del modal → issue
 * con el hilo sincronizado y respuesta en el hilo. Devuelve el cuerpo de la
 * respuesta HTTP para Slack (o null = 200 vacío).
 */
export async function handleSlackInteraction(payload: SlackInteraction): Promise<Record<string, unknown> | null> {
  // Botones con link (el "Open in Track" de los DMs y el de confirmar la cuenta, que se confirma en Track con la sesión
  // de la persona): Slack abre el link y solo espera el 200. Un clic acá nunca vincula nada.
  if (payload.type === 'block_actions') return null;
  // Pedidos (Asks): su atajo y su modal, para cualquiera del canal, tenga o no cuenta en zerosoft.
  const asks = await import('./track-slack-asks');
  if (payload.type === 'message_action' && payload.callback_id === asks.ASK_SHORTCUT) {
    await asks.openAskModal(payload);
    return null;
  }
  if (payload.type === 'view_submission' && payload.view?.callback_id === asks.ASK_MODAL) return asks.handleAskSubmission(payload);
  const teamId = payload.team?.id ?? '';
  const userId = payload.user?.id ?? '';
  const who = await resolveSlackUser(teamId, userId);

  if (payload.type === 'message_action' || payload.type === 'shortcut') {
    // Alguien sin cuenta que usa "Create Track issue" en un canal con pedidos: el modal del pedido.
    if (!who && payload.type === 'message_action') {
      await asks.openAskModal(payload, { onlyAskChannels: true });
      return null;
    }
    if (!who || !payload.trigger_id) return null;
    const row = await getRow(who.workspaceId);
    const projects = await visibleProjects(who.workspaceId, who.person.id);
    const text = payload.message?.text ?? '';
    let permalink = '';
    if (payload.channel?.id && payload.message?.ts) {
      const link = await slackCall(who.workspaceId, 'chat.getPermalink', { channel: payload.channel.id, message_ts: payload.message.ts }).catch(() => null);
      permalink = String(link?.permalink ?? '');
    }
    const firstLine = text.split('\n').find((l) => l.trim()) ?? '';
    const meta: Record<string, string> = payload.channel?.id && payload.message?.ts
      ? { channel: payload.channel.id, ts: payload.message.thread_ts ?? payload.message.ts, permalink }
      : {};
    // En el log, dónde y no el texto del mensaje.
    await logIntegrationEvent(who.workspaceId, 'slack', 'in', payload.type, payload.channel?.id || 'shortcut');
    await slackCall(who.workspaceId, 'views.open', {
      trigger_id: payload.trigger_id,
      view: modalView(projects, { projectId: row?.default_project_id, title: firstLine, description: permalink ? `${text}\n\n${copy('fromSlack')}: ${permalink}` : text }, meta),
    });
    return null;
  }

  if (payload.type === 'view_submission' && payload.view?.callback_id === MODAL_CALLBACK) {
    if (!who) return { response_action: 'errors', errors: { title: copy('noUser') } };
    const values = payload.view.state?.values ?? {};
    const projectId = values.project?.value?.selected_option?.value ?? '';
    const title = (values.title?.value?.value ?? '').trim();
    const description = values.description?.value?.value ?? '';
    if (!title) return { response_action: 'errors', errors: { title: copy('empty') } };
    const issue = await createIssueFromSlack({ workspaceId: who.workspaceId, personId: who.person.id, projectId, title, description });
    if (!issue) return { response_action: 'errors', errors: { project: copy('noProject') } };
    let meta: { channel?: string; ts?: string; permalink?: string } = {};
    try {
      meta = JSON.parse(payload.view.private_metadata || '{}') as typeof meta;
    } catch {
      meta = {};
    }
    if (meta.channel && meta.ts) {
      await upsertExternalRef({
        issueId: issue.id,
        workspaceId: who.workspaceId,
        provider: 'slack_thread',
        externalId: `${meta.channel}:${meta.ts}`,
        url: meta.permalink || null,
        title: 'Slack thread',
      });
      await enqueueOutbox(who.workspaceId, 'slack', 'post', {
        channel: meta.channel,
        thread_ts: meta.ts,
        text: copy('createdReply', { id: issueLink(issue), title: slackEscape(issue.title) }),
      });
    }
    return { response_action: 'clear' };
  }
  return null;
}

interface SlackEventEnvelope {
  type: string;
  challenge?: string;
  team_id?: string;
  event?: {
    type: string;
    channel?: string;
    user?: string;
    text?: string;
    ts?: string;
    thread_ts?: string;
    bot_id?: string;
    subtype?: string;
    message_ts?: string;
    links?: Array<{ url: string; domain?: string }>;
    reaction?: string;
    item_user?: string;
    item?: { type?: string; channel?: string; ts?: string };
  };
}

const ISSUE_URL_RE = /\/app\/track\/issues\/([A-Za-z0-9-]{8,64})/;

/**
 * Events API: verificación de URL, unfurl de links de issues y respuestas en
 * hilos sincronizados (entran como comentario). Devuelve el cuerpo de la
 * respuesta (el challenge) o null.
 */
export async function handleSlackEvent(env: SlackEventEnvelope): Promise<Record<string, unknown> | null> {
  if (env.type === 'url_verification') return { challenge: env.challenge ?? '' };
  if (env.type !== 'event_callback' || !env.event || !env.team_id) return null;
  const ev = env.event;
  const { getIssue, getProject, createIssueComment } = await import('./track-data');

  // Reacción con el emoji de un canal con pedidos (lib/track-slack-asks.ts).
  if (ev.type === 'reaction_added') {
    await (await import('./track-slack-asks')).handleAskReaction(env.team_id, ev);
    return null;
  }

  if (ev.type === 'link_shared' && ev.channel && ev.message_ts && ev.links?.length) {
    const host = new URL(appBaseUrl()).host;
    for (const ws of await workspacesForTeam(env.team_id)) {
      const row = await getRow(ws);
      if (!row?.unfurl) continue;
      const unfurls: Record<string, unknown> = {};
      for (const link of ev.links.slice(0, 5)) {
        let parsed: URL;
        try {
          parsed = new URL(link.url);
        } catch {
          continue;
        }
        if (parsed.host !== host) continue;
        const issueId = ISSUE_URL_RE.exec(parsed.pathname)?.[1];
        const issue = issueId ? await getIssue(issueId) : undefined;
        const project = issue ? await getProject(issue.project_id) : undefined;
        // Solo del workspace conectado y nunca de proyectos privados (como Linear).
        if (!issue || !project || (project.team_id ?? project.owner_id) !== ws || project.visibility === 'private') continue;
        unfurls[link.url] = { blocks: issueUnfurlBlocks(issue, project.name) };
      }
      if (Object.keys(unfurls).length > 0) {
        await logIntegrationEvent(ws, 'slack', 'in', 'link_shared', Object.keys(unfurls).join(', '));
        await enqueueOutbox(ws, 'slack', 'unfurl', { channel: ev.channel, ts: ev.message_ts, unfurls });
        const { runOutboxItem } = await import('./track-integrations');
        const pending = (await getDb()
          .prepare("SELECT id FROM track_integration_outbox WHERE workspace_id = ? AND kind = 'unfurl' AND status = 'pending' AND attempts = 0")
          .all(ws)) as Array<{ id: string }>;
        for (const p of pending) await runOutboxItem(p.id);
      }
    }
    return null;
  }

  // Respuesta en un hilo sincronizado → comentario (sin bots ni ediciones).
  if (ev.type === 'message' && ev.channel && ev.thread_ts && ev.ts !== ev.thread_ts && !ev.bot_id && !ev.subtype && ev.text?.trim()) {
    const asks = await import('./track-slack-asks');
    for (const ws of await workspacesForTeam(env.team_id)) {
      const ref = await findExternalRef(ws, 'slack_thread', `${ev.channel}:${ev.thread_ts}`);
      if (!ref) continue;
      // El hilo de un pedido que se marcó como duplicado (o cuyo vínculo quedó en otro issue) ya no sincroniza.
      if (!(await asks.askThreadLive(ws, ref))) continue;
      const profile = ev.user ? await asks.slackProfile(ws, ev.user) : null;
      // La persona de zerosoft solo con su cuenta verificada (vinculada desde Track, o un email confirmado de alguien de
      // este Slack que no es invitado ni de afuera) y si ve el team.
      const issueRow = await getIssue(ref.issue_id);
      const personId = issueRow && ev.user ? await asks.verifiedSlackMember(ws, env.team_id, ev.user, { id: issueRow.project_id }, profile) : null;
      const person = personId ? { id: personId } : null;
      // Sin cuenta en zerosoft, firma quien instaló Slack y se aclara el nombre.
      const authorId = person?.id ?? (await getRow(ws))?.installed_by ?? (await workspaceOwnerId(ws));
      const name = profile?.name || 'Slack';
      const body = person ? ev.text.trim() : `${name} (Slack): ${ev.text.trim()}`;
      // En el log, dónde y no el texto ni quién.
      await logIntegrationEvent(ws, 'slack', 'in', 'thread_reply', `${ev.channel} (thread ${ev.thread_ts})`);
      await runAsTrackViewer(authorId, () => createIssueComment(ref.issue_id, authorId, { body: body.slice(0, 5000) }), 'slack');
      break;
    }
  }
  return null;
}
