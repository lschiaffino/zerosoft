/**
 * Track — avisos personales por DM de Slack (como las notificaciones de Slack
 * de Linear: en los ajustes de avisos de cada persona, Slack con un tipo de
 * aviso por casilla).
 *
 * Vínculo: sin OAuth propio. Al prenderlo, el bot del workspace (el que conectó
 * un admin, lib/track-slack.ts) busca a la persona en su Slack con
 * users.lookupByEmail y su email de zerosoft (el del login). Si la encuentra,
 * guarda un pedido en track_slack_link_requests (persona + workspace, con el
 * hash de un token de un solo uso que vence en 24 h) y le manda a esa cuenta
 * un solo DM con un link a Ajustes de Track, con el token en el fragmento (#).
 * El vínculo (track_slack_links) se crea recién cuando la persona, con su
 * sesión y en ese workspace, abre el link y confirma (confirmSlackDmLink): el
 * clic en Slack solo no vincula nada. Mientras tanto, un vínculo que ya
 * existía sigue andando. Volver a pedirlo reemplaza el pedido. Si no la
 * encuentra, no se prende. Los invitados (del workspace o de Track) no se
 * vinculan.
 *
 * Vínculos de antes de la confirmación (track_slack_links.confirmed_at NULL,
 * hechos solo por email): no sirven para mandar. No sale ningún DM a esa
 * cuenta (ni lo que ya estaba en la cola) hasta que la persona lo confirma una
 * vez: sus Ajustes muestran "Confirmá tu cuenta de Slack" con un botón que
 * arranca el pedido de siempre (DM con el link, confirmar en Track). La fila
 * queda para eso. El cron le deja un aviso en Track, uno por vínculo
 * (reconfirm_notice_at, compare-and-set), solo a esa persona y si todavía
 * tiene Track en ese workspace.
 *
 * Lo que se muestra de Slack (el nombre del Slack, los handles) sale de Slack
 * (el nombre lo dio oauth.v2.access al conectar), nunca del nombre del
 * workspace de zerosoft, y sin caracteres de control ni de dirección.
 *
 * Envío: el cron de cada minuto (sendSlackNotifications) reclama la ventana de
 * cada persona moviendo track_notify_prefs.slack_cursor_at con compare-and-set,
 * igual que el email inmediato. Cada aviso sale solo por el bot del workspace
 * dueño de lo que nombra (el team del issue, project o iniciativa) y solo si la
 * persona tiene su cuenta vinculada en ese workspace: lo de un workspace nunca
 * sale por el Slack de otro. Va por la cola de integraciones (reintentos) y al
 * mandarse se vuelve a mirar todo: vínculo, preferencias, tipo, workspace y si
 * la persona todavía ve lo que nombra (lib/notification-access).
 *
 * Vistas suscriptas (lib/track-view-subscriptions): su aviso no es una casilla
 * de los ajustes; sale por DM si esa suscripción pide Slack ("También en
 * Slack" en el menú de vistas). Se mira al encolar y otra vez al mandar (la
 * suscripción pudo apagarse o borrarse), con los mismos chequeos de vínculo,
 * workspace y acceso al issue que el resto.
 *
 * Si Slack rechaza la cuenta guardada (no existe o está desactivada), se busca
 * de nuevo por email: si ese email ahora es de otra cuenta o ya no está, se
 * borra el vínculo (y se apaga si no le queda otro activo); nunca se vincula
 * otra cuenta sin que confirme. El log de la integración (que ven los admins)
 * solo guarda el nombre del error.
 */
import { createHash, randomBytes, timingSafeEqual } from 'crypto';
import { getDb } from './db';
import { DEFAULT_EMAIL_MODE, describeItem, itemUrl, mailLocale, type TrackMailItem, type TrackMailLocale } from './track-notify';
import { chunks, initiativeIdOf, issueIdOf, notificationAccess, planIdOf, type LinesAccessCache } from './notification-access';
import { enqueueOutbox, IntegrationSkip, logIntegrationEvent, runOutboxItem, workspaceOwnerId } from './track-integrations';
import { SLACK_PAUSE_SOURCE, clearSlackPauseNotices, getSlackConnection, slackCall, slackConfigured, slackEscape } from './track-slack';
import { siteUrl } from './board-urls';
import { slackViewSubscriptions, VIEW_NOTIFICATION_TYPE, viewSubscriptionKey } from './track-view-subscriptions';
import en from '@/messages/en/track.json';
import es from '@/messages/es/track.json';
import pt from '@/messages/pt/track.json';

export const SLACK_DM_TYPES = ['assigned', 'mentions', 'comments', 'status', 'reminders'] as const;
export type SlackDmType = (typeof SLACK_DM_TYPES)[number];

/** Margen antes de mandar un aviso: el que se está guardando justo ahora entra en la próxima vuelta. */
export const SLACK_DM_DELAY_MS = 5_000;
/** Tope de DMs por persona y vuelta del cron (el resto queda en la bandeja). */
const SLACK_DM_MAX_PER_RUN = 30;
/** Cuántos avisos de un minuto se miran por persona (de ahí salen los SLACK_DM_MAX_PER_RUN más importantes). */
const SLACK_DM_SCAN = 500;
/** Cuánto vale el link del DM de confirmación. */
export const SLACK_DM_CONFIRM_TTL_MS = 24 * 60 * 60_000;
/** action_id del botón del DM de confirmación: es un link, Interactivity solo contesta el 200. */
export const SLACK_DM_CONFIRM_ACTION = 'track_dm_confirm';
/** El token va en el fragmento (#) del link: el navegador no lo manda a ningún servidor. */
export const SLACK_DM_CONFIRM_FRAGMENT = 'slack-confirm';
/**
 * Lo que puede salir por DM: las casillas de los ajustes y 'views' (un issue entró a una vista suscripta), que no es
 * una casilla: lo decide cada suscripción.
 */
export type DmCategory = SlackDmType | 'views';
/** Qué va primero cuando hay más que el tope. */
const DM_PRIORITY: Record<DmCategory, number> = { assigned: 0, mentions: 1, reminders: 2, comments: 3, status: 4, views: 5 };

/** Avisos de Track que pueden ir por Slack (issues, comentarios, SLA, projects e iniciativas). */
const DM_SOURCES = ['track_issue', 'track_comment', 'track_sla', 'track_plan', 'track_initiative'];
const DM_ROWS = `n.source_type IN (${DM_SOURCES.map((s) => `'${s}'`).join(', ')}) AND n.read_at IS NULL AND (n.snoozed_until IS NULL OR n.snoozed_until <= ?)`;

type DmStrings = typeof en.slackDm.message;
const DM: Record<TrackMailLocale, DmStrings> = {
  en: en.slackDm.message,
  es: { ...en.slackDm.message, ...es.slackDm.message },
  pt: { ...en.slackDm.message, ...pt.slackDm.message },
};

// ---------- Tipos de aviso ----------

/** Casilla de un aviso (null = ese aviso no va por Slack). */
export function dmCategory(n: { type: string; source_type?: string | null }): DmCategory | null {
  if (!n.source_type || !DM_SOURCES.includes(n.source_type)) return null;
  if (n.source_type === 'track_sla') return 'reminders';
  switch (n.type) {
    case 'assigned':
      return 'assigned';
    case 'mention':
      return 'mentions';
    case 'comment':
      return 'comments';
    case 'status_change':
      return 'status';
    case 'track_reminder':
      return 'reminders';
    case VIEW_NOTIFICATION_TYPE:
      return n.source_type === 'track_issue' ? 'views' : null;
    default:
      return null;
  }
}

export function parseDmTypes(raw: string | null | undefined): SlackDmType[] {
  if (raw == null) return [...SLACK_DM_TYPES];
  try {
    const v = JSON.parse(raw) as unknown;
    return Array.isArray(v) ? SLACK_DM_TYPES.filter((t) => v.includes(t)) : [...SLACK_DM_TYPES];
  } catch {
    return [...SLACK_DM_TYPES];
  }
}

/** La suscripción de la que salió el aviso de una vista (meta viewKind/viewId), como viewSubscriptionKey. */
function viewKeyOf(meta: string | null | undefined): string | null {
  try {
    const m = JSON.parse(meta || '{}') as Record<string, unknown>;
    return typeof m.viewKind === 'string' && typeof m.viewId === 'string' && m.viewId ? viewSubscriptionKey(m.viewKind, m.viewId) : null;
  } catch {
    return null;
  }
}

/** ¿Este aviso va por Slack según lo que eligió la persona? Las casillas, o la suscripción de la vista. */
function dmWanted(item: { type: string; source_type?: string | null; meta?: string | null }, types: readonly SlackDmType[], slackViews: ReadonlySet<string>): DmCategory | null {
  const c = dmCategory(item);
  if (!c) return null;
  if (c === 'views') {
    const key = viewKeyOf(item.meta);
    return key && slackViews.has(key) ? c : null;
  }
  return types.includes(c) ? c : null;
}

// ---------- Preferencias y vínculos ----------

export interface SlackDmPrefs {
  enabled: boolean;
  types: SlackDmType[];
  locale: TrackMailLocale | null;
}

export async function getSlackDmPrefs(userId: string): Promise<SlackDmPrefs> {
  const row = (await getDb()
    .prepare('SELECT slack_enabled, slack_types, locale FROM track_notify_prefs WHERE user_id = ?')
    .get(userId)) as { slack_enabled: number | null; slack_types: string | null; locale: string | null } | undefined;
  return { enabled: row?.slack_enabled === 1, types: parseDmTypes(row?.slack_types), locale: row?.locale ? mailLocale(row.locale) : null };
}

export interface SlackLink {
  user_id: string;
  workspace_id: string;
  slack_team_id: string;
  slack_user_id: string;
  slack_handle: string;
  /** Cuándo se confirmó esa cuenta: lo encolado antes (otra cuenta, o antes de confirmar) no sale. */
  linked_at: string;
}

const LINK_COLS = 'user_id, workspace_id, slack_team_id, slack_user_id, slack_handle, confirmed_at AS linked_at';

/**
 * El vínculo confirmado de la persona en ese workspace. Uno de antes de la
 * confirmación (confirmed_at NULL) no cuenta: hay que confirmarlo una vez.
 */
export async function getSlackLink(userId: string, workspaceId: string): Promise<SlackLink | undefined> {
  return (await getDb()
    .prepare(`SELECT ${LINK_COLS} FROM track_slack_links WHERE user_id = ? AND workspace_id = ? AND confirmed_at IS NOT NULL`)
    .get(userId, workspaceId)) as SlackLink | undefined;
}

/** La fila del vínculo tal cual, confirmado o no (los Ajustes muestran uno sin confirmar para confirmarlo). */
async function getSlackLinkRow(
  userId: string,
  workspaceId: string,
): Promise<{ slack_team_id: string; slack_handle: string; confirmed_at: string | null } | undefined> {
  return (await getDb()
    .prepare('SELECT slack_team_id, slack_handle, confirmed_at FROM track_slack_links WHERE user_id = ? AND workspace_id = ?')
    .get(userId, workspaceId)) as { slack_team_id: string; slack_handle: string; confirmed_at: string | null } | undefined;
}

/**
 * Texto que viene de Slack para mostrarlo (el nombre del Slack, un handle):
 * sin caracteres de control ni de formato (los de dirección pueden dar vuelta
 * cómo se lee), espacios juntos y con tope. React y next-intl lo escapan.
 */
export function slackShownText(text: string | null | undefined, max = 80): string {
  const clean = (text ?? '')
    .replace(/\s+/g, ' ')
    .replace(/[\p{Cc}\p{Cf}]/gu, '')
    .replace(/ {2,}/g, ' ')
    .trim();
  // El tope por caracteres (no por unidades UTF-16): un emoji en el borde no queda partido.
  return Array.from(clean).slice(0, max).join('');
}

/** El nombre del Slack conectado tal como lo dio Slack (o su id si vino vacío). */
function slackTeamLabel(conn: { teamId: string; teamName: string }): string {
  return slackShownText(conn.teamName) || slackShownText(conn.teamId) || 'Slack';
}

/** El aviso en Track de que los mensajes de Slack están en pausa: origen y tipo (uno por persona y workspace). */
const PAUSE_SOURCE = SLACK_PAUSE_SOURCE;

/** Marca leído el aviso de pausa de la persona en ese workspace (ya confirmó o desvinculó). */
async function clearPauseNotice(userId: string, workspaceId: string): Promise<void> {
  await clearSlackPauseNotices(workspaceId, { userId });
}

/** Un pedido de vínculo que espera la confirmación de la persona. */
interface SlackLinkRequest {
  slack_team_id: string;
  slack_user_id: string;
  slack_handle: string;
  token_hash: string;
  expires_at: string;
  dm_channel: string | null;
  dm_ts: string | null;
}

async function getLinkRequest(userId: string, workspaceId: string): Promise<SlackLinkRequest | undefined> {
  return (await getDb()
    .prepare(
      'SELECT slack_team_id, slack_user_id, slack_handle, token_hash, expires_at, dm_channel, dm_ts FROM track_slack_link_requests WHERE user_id = ? AND workspace_id = ?',
    )
    .get(userId, workspaceId)) as SlackLinkRequest | undefined;
}

/**
 * Borra el vínculo de la persona en ese workspace; si no le queda ninguno, apaga los DMs. El aviso de confirmar (si
 * quedó sin leer) se da por leído: ya no hay nada que confirmar (pasa a invitada, la cuenta cambió, se desvinculó).
 */
async function unlink(userId: string, workspaceId: string): Promise<void> {
  const db = getDb();
  await clearPauseNotice(userId, workspaceId).catch(() => undefined);
  await db.prepare('DELETE FROM track_slack_links WHERE user_id = ? AND workspace_id = ?').run(userId, workspaceId);
  await db
    .prepare('UPDATE track_notify_prefs SET slack_enabled = 0 WHERE user_id = ? AND NOT EXISTS (SELECT 1 FROM track_slack_links l WHERE l.user_id = ?)')
    .run(userId, userId);
}

/**
 * Guarda prendido/apagado y tipos. Al prender, el cursor arranca ahora: no
 * llega de golpe lo viejo. La fila nueva nace con el email apagado (el default
 * de la columna es 'digest', pero sin fila la persona tiene 'off').
 */
export async function setSlackDmPrefs(
  userId: string,
  input: { enabled?: boolean; types?: SlackDmType[]; locale?: string | null },
  now = new Date(),
): Promise<void> {
  const ts = now.toISOString();
  const enabled = input.enabled === undefined ? null : input.enabled ? 1 : 0;
  const types = input.types === undefined ? null : JSON.stringify(SLACK_DM_TYPES.filter((t) => input.types!.includes(t)));
  const locale = input.locale ? mailLocale(input.locale) : null;
  await getDb()
    .prepare(
      `INSERT INTO track_notify_prefs (user_id, email_mode, locale, slack_enabled, slack_types, slack_cursor_at, updated_at)
       VALUES (?, ?, ?, COALESCE(?, 0), ?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET
         locale = COALESCE(track_notify_prefs.locale, excluded.locale),
         slack_cursor_at = CASE WHEN ? = 1 AND track_notify_prefs.slack_enabled != 1 THEN excluded.slack_cursor_at ELSE track_notify_prefs.slack_cursor_at END,
         slack_enabled = COALESCE(?, track_notify_prefs.slack_enabled),
         slack_types = COALESCE(?, track_notify_prefs.slack_types),
         updated_at = excluded.updated_at`,
    )
    .run(userId, DEFAULT_EMAIL_MODE, locale, enabled, types, ts, ts, enabled, enabled, types);
}

export type SlackDmAccess = 'ok' | 'guest' | 'no_access';

/**
 * ¿La persona es de este workspace de Track? Un equipo de antes de 128 (Track
 * cuelga del id del equipo): su dueño o un miembro no invitado. Si no, el
 * workspace es el id del owner: el owner o un miembro de su ficha
 * (lib/workspace ownerSpaceSql).
 */
async function memberOfWorkspace(workspaceId: string, personId: string): Promise<boolean> {
  const db = getDb();
  const team = (await db.prepare('SELECT owner_id FROM teams WHERE id = ?').get(workspaceId)) as { owner_id: string } | undefined;
  if (team) {
    if (team.owner_id === personId) return true;
    return Boolean(await db.prepare("SELECT 1 AS ok FROM team_members WHERE team_id = ? AND user_id = ? AND role != 'guest'").get(workspaceId, personId));
  }
  const { ownerSpaceSql } = await import('./workspace');
  return Boolean(await db.prepare(`SELECT 1 AS ok WHERE ${ownerSpaceSql('?', '?')}`).get(workspaceId, personId, workspaceId, personId));
}

/**
 * ¿La persona puede recibir DMs de este workspace? Tiene que ser de él, tener
 * Track ahí (Miembros, Apps del workspace) y no ser invitada (del workspace o
 * de Track).
 */
export async function slackDmAccess(workspaceId: string, personId: string): Promise<SlackDmAccess> {
  if (!(await memberOfWorkspace(workspaceId, personId))) return 'no_access';
  const { personCanUseApp } = await import('./workspace-apps');
  const access = await personCanUseApp(await workspaceOwnerId(workspaceId), personId, 'track').catch(() => null);
  if (!access) return 'no_access';
  if (access.role === 'guest') return 'guest';
  const { isGuest } = await import('./track-access');
  if (await isGuest(workspaceId, personId)) return 'guest';
  return 'ok';
}

export interface SlackDmState {
  available: boolean;
  reason: 'not_configured' | 'not_connected' | 'guest' | 'no_access' | null;
  /** El nombre del Slack conectado al workspace, tal como lo dio Slack (nunca el del workspace de zerosoft). */
  teamName: string | null;
  /** El email de la persona (el que se busca en Slack). */
  email: string | null;
  /** La cuenta vinculada (confirmada). */
  link: { handle: string } | null;
  /** La cuenta a la que se le mandó el DM para confirmar, mientras no venza. */
  pending: { handle: string } | null;
  /** Un vínculo de antes de la confirmación: no recibe nada hasta que la persona lo confirme. */
  reconfirm: { handle: string } | null;
  enabled: boolean;
  types: SlackDmType[];
}

/** Lo que muestran los ajustes de la persona en este workspace. */
export async function slackDmState(workspaceId: string, personId: string, now = new Date()): Promise<SlackDmState> {
  const prefs = await getSlackDmPrefs(personId);
  const base = { teamName: null, email: null, link: null, pending: null, reconfirm: null, enabled: false, types: prefs.types };
  if (!slackConfigured()) return { ...base, available: false, reason: 'not_configured' };
  const access = await slackDmAccess(workspaceId, personId);
  if (access !== 'ok') return { ...base, available: false, reason: access };
  const conn = await getSlackConnection(workspaceId);
  if (!conn) return { ...base, available: false, reason: 'not_connected' };
  const row = await getSlackLinkRow(personId, workspaceId);
  const sameTeam = row && row.slack_team_id === conn.teamId ? row : null;
  const linked = sameTeam?.confirmed_at ? sameTeam : null;
  const unconfirmed = sameTeam && !sameTeam.confirmed_at ? sameTeam : null;
  const request = await getLinkRequest(personId, workspaceId);
  const pending = request && request.slack_team_id === conn.teamId && request.expires_at > now.toISOString() ? request : null;
  const user = (await getDb().prepare('SELECT email FROM users WHERE id = ?').get(personId)) as { email: string | null } | undefined;
  return {
    available: true,
    reason: null,
    teamName: slackTeamLabel(conn),
    email: user?.email ?? null,
    link: linked ? { handle: slackShownText(linked.slack_handle) } : null,
    pending: pending ? { handle: slackShownText(pending.slack_handle) } : null,
    reconfirm: unconfirmed ? { handle: slackShownText(unconfirmed.slack_handle) } : null,
    enabled: Boolean(linked) && prefs.enabled,
    types: prefs.types,
  };
}

/**
 * La cuenta de Slack con ese email en el Slack del workspace, o null si no hay
 * (o está desactivada o es un bot). Otros errores (token, red) se lanzan.
 */
export async function lookupSlackUser(workspaceId: string, email: string): Promise<{ id: string; handle: string } | null> {
  let out: Record<string, unknown>;
  try {
    out = await slackCall(workspaceId, 'users.lookupByEmail', { email });
  } catch (err) {
    if (err instanceof Error && err.message === 'users_not_found') return null;
    throw err;
  }
  const u = out.user as { id?: string; name?: string; deleted?: boolean; is_bot?: boolean; profile?: { display_name?: string } } | undefined;
  if (!u?.id || u.deleted || u.is_bot) return null;
  return { id: u.id, handle: (u.profile?.display_name || u.name || '').slice(0, 80) };
}

export type SlackDmConnect =
  | { ok: true; status: 'pending' | 'active' }
  | { ok: false; reason: 'not_configured' | 'not_connected' | 'guest' | 'no_access' | 'no_match' | 'slack_error' };

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

/** Nombre del workspace que la persona ve en Track (el del equipo); null en un espacio personal. */
async function workspaceName(workspaceId: string): Promise<string | null> {
  const team = (await getDb().prepare('SELECT name FROM teams WHERE id = ?').get(workspaceId)) as { name: string | null } | undefined;
  const name = team?.name?.trim();
  return name ? name.slice(0, 80) : null;
}

/**
 * Pedir o confirmar el vínculo: solo JSON (el tipo empieza con application/json, así un fetch sin CORS de otra web no
 * lo puede mandar) y, si el navegador dice de dónde viene, desde esta misma app. Vale el host del pedido (o el
 * primero que dejó el proxy) y el de la URL configurada del sitio (un proxy que no pasa el host original).
 * Devuelve por qué no, o null.
 */
export function slackRequestRefusal(req: Request): 'json' | 'origin' | null {
  if (!(req.headers.get('content-type') ?? '').trim().toLowerCase().startsWith('application/json')) return 'json';
  const site = req.headers.get('sec-fetch-site');
  if (site && site !== 'same-origin') return 'origin';
  const origin = req.headers.get('origin');
  if (!origin) return null;
  const hostOf = (url: string): string => {
    try {
      return new URL(url).host.toLowerCase();
    } catch {
      return '';
    }
  };
  const host = hostOf(origin);
  if (!host) return 'origin';
  const allowed = [
    req.headers.get('x-forwarded-host')?.split(',')[0]?.trim().toLowerCase(),
    req.headers.get('host')?.trim().toLowerCase(),
    hostOf(req.url),
    hostOf(siteUrl()),
  ];
  return allowed.includes(host) ? null : 'origin';
}

/** El link del DM: Ajustes de Track › Avisos, con el token en el fragmento. */
export function slackDmConfirmUrl(token: string, locale: TrackMailLocale): string {
  return `${siteUrl()}/${locale}/app/track/settings?tab=notifications#${SLACK_DM_CONFIRM_FRAGMENT}=${token}`;
}

/**
 * El DM que pide confirmar la cuenta: texto plano (el nombre del workspace no
 * se vuelve formato ni mención) y un botón con el link a Track. Nada más.
 */
export function slackDmConfirmMessage(token: string, locale: TrackMailLocale, workspace: string | null): { text: string; blocks: Array<Record<string, unknown>> } {
  const m = DM[locale];
  const line = workspace ? m.confirmAsk.replace('{workspace}', () => workspace) : m.confirmAskPersonal;
  return {
    text: slackEscape(line),
    blocks: [
      { type: 'section', text: { type: 'plain_text', emoji: false, text: line.slice(0, 3000) } },
      {
        type: 'actions',
        elements: [
          { type: 'button', action_id: SLACK_DM_CONFIRM_ACTION, style: 'primary', text: { type: 'plain_text', text: m.confirmButton }, url: slackDmConfirmUrl(token, locale) },
        ],
      },
    ],
  };
}

/**
 * Prende los DMs: busca a la persona en el Slack del workspace por su email,
 * guarda el pedido y le manda a esa cuenta el DM para confirmar (uno por
 * pedido; volver a pedirlo reemplaza el token anterior). Un vínculo que ya
 * existía no se toca hasta la confirmación. Si ya está vinculada a esa misma
 * cuenta, no manda nada.
 */
export async function connectSlackDm(workspaceId: string, personId: string, opts: { locale?: string | null; now?: Date } = {}): Promise<SlackDmConnect> {
  if (!slackConfigured()) return { ok: false, reason: 'not_configured' };
  const access = await slackDmAccess(workspaceId, personId);
  if (access !== 'ok') return { ok: false, reason: access };
  const conn = await getSlackConnection(workspaceId);
  if (!conn) return { ok: false, reason: 'not_connected' };
  const db = getDb();
  const user = (await db.prepare('SELECT email FROM users WHERE id = ?').get(personId)) as { email: string | null } | undefined;
  if (!user?.email) return { ok: false, reason: 'no_match' };
  let found: { id: string; handle: string } | null;
  try {
    found = await lookupSlackUser(workspaceId, user.email);
  } catch {
    return { ok: false, reason: 'slack_error' };
  }
  const dropRequest = () => db.prepare('DELETE FROM track_slack_link_requests WHERE user_id = ? AND workspace_id = ?').run(personId, workspaceId);
  if (!found) {
    // Un pedido a una cuenta que ya no tiene ese email no sirve más.
    await dropRequest();
    return { ok: false, reason: 'no_match' };
  }
  const current = await getSlackLink(personId, workspaceId);
  if (current && current.slack_team_id === conn.teamId && current.slack_user_id === found.id) {
    await dropRequest();
    return { ok: true, status: 'active' };
  }
  const now = opts.now ?? new Date();
  const token = randomBytes(32).toString('base64url');
  const hash = hashToken(token);
  await db
    .prepare(
      `INSERT INTO track_slack_link_requests (user_id, workspace_id, slack_team_id, slack_user_id, slack_handle, token_hash, expires_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (user_id, workspace_id) DO UPDATE SET slack_team_id = excluded.slack_team_id, slack_user_id = excluded.slack_user_id,
         slack_handle = excluded.slack_handle, token_hash = excluded.token_hash, expires_at = excluded.expires_at,
         created_at = excluded.created_at, dm_channel = NULL, dm_ts = NULL`,
    )
    .run(personId, workspaceId, conn.teamId, found.id, found.handle, hash, new Date(now.getTime() + SLACK_DM_CONFIRM_TTL_MS).toISOString(), now.toISOString());
  const locale = mailLocale(opts.locale ?? (await getSlackDmPrefs(personId)).locale);
  const message = slackDmConfirmMessage(token, locale, await workspaceName(workspaceId));
  let sent: Record<string, unknown>;
  try {
    // Sin log: el log de la integración lo ven los admins.
    sent = await slackCall(workspaceId, 'chat.postMessage', { channel: found.id, text: message.text, blocks: message.blocks, unfurl_links: false, unfurl_media: false }, { log: false });
  } catch {
    // Solo se va el pedido: un vínculo que ya existía sigue como estaba.
    await db.prepare('DELETE FROM track_slack_link_requests WHERE user_id = ? AND workspace_id = ? AND token_hash = ?').run(personId, workspaceId, hash);
    return { ok: false, reason: 'slack_error' };
  }
  // Dónde quedó el DM, para cambiarlo por "Confirmed" cuando confirme.
  await db
    .prepare('UPDATE track_slack_link_requests SET dm_channel = ?, dm_ts = ? WHERE user_id = ? AND workspace_id = ? AND token_hash = ?')
    .run(typeof sent.channel === 'string' ? sent.channel : null, typeof sent.ts === 'string' ? sent.ts : null, personId, workspaceId, hash);
  return { ok: true, status: 'pending' };
}

export type SlackDmConfirm = { ok: true } | { ok: false; reason: 'invalid' | 'guest' | 'no_access' };

/**
 * Confirma el vínculo desde Track, con la sesión de la persona (Ajustes ›
 * Avisos, el link del DM). Vincula solo si el pedido es de esta persona y de
 * este workspace, el token es el suyo, no venció, y el Slack conectado al
 * workspace sigue siendo el del pedido. Un solo uso (compare-and-set). Después
 * cambia el DM por "Confirmed" (sin el link).
 */
export async function confirmSlackDmLink(
  workspaceId: string,
  personId: string,
  token: string,
  opts: { locale?: string | null; now?: Date } = {},
): Promise<SlackDmConfirm> {
  const now = opts.now ?? new Date();
  if (!slackConfigured() || !TOKEN_RE.test(token)) return { ok: false, reason: 'invalid' };
  const request = await getLinkRequest(personId, workspaceId);
  const hash = hashToken(token);
  const nowTs = now.toISOString();
  if (!request || request.token_hash.length !== hash.length || !timingSafeEqual(Buffer.from(request.token_hash), Buffer.from(hash))) {
    return { ok: false, reason: 'invalid' };
  }
  if (request.expires_at <= nowTs) return { ok: false, reason: 'invalid' };
  const access = await slackDmAccess(workspaceId, personId);
  if (access !== 'ok') return { ok: false, reason: access };
  const conn = await getSlackConnection(workspaceId);
  if (!conn || conn.teamId !== request.slack_team_id) return { ok: false, reason: 'invalid' };
  const db = getDb();
  const claimed = await db
    .prepare('DELETE FROM track_slack_link_requests WHERE user_id = ? AND workspace_id = ? AND token_hash = ? AND slack_team_id = ? AND expires_at > ?')
    .run(personId, workspaceId, hash, conn.teamId, nowTs);
  if (!claimed.changes) return { ok: false, reason: 'invalid' };
  await db
    .prepare(
      `INSERT INTO track_slack_links (user_id, workspace_id, slack_team_id, slack_user_id, slack_handle, confirmed_at) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (user_id, workspace_id) DO UPDATE SET slack_team_id = excluded.slack_team_id, slack_user_id = excluded.slack_user_id,
         slack_handle = excluded.slack_handle, confirmed_at = excluded.confirmed_at`,
    )
    .run(personId, workspaceId, request.slack_team_id, request.slack_user_id, request.slack_handle, nowTs);
  await setSlackDmPrefs(personId, { enabled: true, locale: opts.locale }, now);
  const locale = mailLocale(opts.locale ?? (await getSlackDmPrefs(personId)).locale);
  // Cada vínculo arranca de ahora: lo que quedó sin mandar mientras no estaba vinculada no llega de golpe.
  await db.prepare('UPDATE track_notify_prefs SET slack_cursor_at = ? WHERE user_id = ?').run(nowTs, personId);
  // El aviso de "en pausa hasta que confirmes" (si lo tenía) ya no corresponde.
  // El vínculo ya cambió: si marcar el aviso falla, no se informa como error.
  await clearPauseNotice(personId, workspaceId).catch(() => undefined);
  if (request.dm_channel && request.dm_ts) {
    const text = DM[locale].confirmed;
    await slackCall(
      workspaceId,
      'chat.update',
      { channel: request.dm_channel, ts: request.dm_ts, text: slackEscape(text), blocks: [{ type: 'section', text: { type: 'plain_text', emoji: false, text } }] },
      { log: false },
    ).catch(() => undefined);
  }
  return { ok: true };
}

/** Cancela el pedido de vínculo pendiente (el vínculo que ya existía queda). */
export async function cancelSlackDmRequest(workspaceId: string, personId: string): Promise<void> {
  await getDb().prepare('DELETE FROM track_slack_link_requests WHERE user_id = ? AND workspace_id = ?').run(personId, workspaceId);
}

/** Desvincula la cuenta de Slack de la persona en este workspace (confirmada o no) y cancela el pedido pendiente. */
export async function disconnectSlackDm(workspaceId: string, personId: string): Promise<void> {
  await cancelSlackDmRequest(workspaceId, personId);
  await unlink(personId, workspaceId);
  await clearPauseNotice(personId, workspaceId).catch(() => undefined);
}

// ---------- Workspace de cada aviso ----------

/** Workspace de Track (team o persona) dueño de lo que nombra cada aviso. Sin entrada: ya no existe. */
export async function notificationWorkspaces(rows: ReadonlyArray<{ id: string; source_type: string | null; source_id: string | null; href: string | null }>): Promise<Map<string, string>> {
  const db = getDb();
  const out = new Map<string, string>();
  const groups: Array<{ ids: Map<string, string[]>; sql: (marks: string) => string }> = [
    { ids: new Map(), sql: (m) => `SELECT i.id, COALESCE(p.team_id, p.owner_id) AS ws FROM track_issues_live i JOIN track_projects p ON p.id = i.project_id WHERE i.id IN (${m})` },
    { ids: new Map(), sql: (m) => `SELECT id, COALESCE(team_id, owner_id) AS ws FROM track_plans WHERE id IN (${m})` },
    { ids: new Map(), sql: (m) => `SELECT id, COALESCE(team_id, owner_id) AS ws FROM track_initiatives WHERE id IN (${m})` },
  ];
  for (const n of rows) {
    const issue = issueIdOf(n);
    const plan = issue ? null : planIdOf(n);
    const initiative = issue || plan ? null : initiativeIdOf(n);
    const [g, id] = issue ? [groups[0], issue] : plan ? [groups[1], plan] : initiative ? [groups[2], initiative] : [null, null];
    if (!g || !id) continue;
    g.ids.set(id, [...(g.ids.get(id) ?? []), n.id]);
  }
  for (const g of groups) {
    for (const part of chunks([...g.ids.keys()], 400)) {
      const found = (await db.prepare(g.sql(part.map(() => '?').join(', '))).all(...part)) as Array<{ id: string; ws: string | null }>;
      for (const r of found) if (r.ws) for (const nid of g.ids.get(r.id) ?? []) out.set(nid, r.ws);
    }
  }
  return out;
}

// ---------- El mensaje ----------

type DmItem = TrackMailItem & { read_at?: string | null };

/** El DM de un aviso: una línea como la bandeja, el detalle y el botón "Open in Track" (Block Kit). */
export function slackDmMessage(item: TrackMailItem, locale: TrackMailLocale, current?: { title: string } | null): { text: string; blocks: Array<Record<string, unknown>> } {
  const m = DM[locale];
  let meta: Record<string, unknown> = {};
  try {
    meta = JSON.parse(item.meta || '{}') as Record<string, unknown>;
  } catch {
    meta = {};
  }
  const identifier = String(meta.issueIdentifier ?? '');
  const line =
    item.source_type === 'track_sla'
      ? (meta.kind === 'sla_breach' ? m.slaBreach : m.slaRisk).replace('{identifier}', identifier)
      : describeItem(item, locale);
  // El título de hoy del issue (pudo cambiar); en un cambio de estado, el detalle del cambio.
  const detail = (current && item.type !== 'status_change' ? current.title : item.body ?? '').trim().slice(0, 300);
  const url = itemUrl(item, locale);
  const settings = `${siteUrl()}/${locale}/app/track/settings?tab=notifications`;
  return {
    text: slackEscape(detail ? `${line}: ${detail}` : line),
    blocks: [
      // Texto plano: lo que escribió otra persona (un título) no se vuelve formato ni link en el DM.
      { type: 'section', text: { type: 'plain_text', emoji: false, text: (detail ? `${line}\n${detail}` : line).slice(0, 3000) } },
      { type: 'actions', elements: [{ type: 'button', action_id: 'track_open', text: { type: 'plain_text', text: m.open }, url }] },
      { type: 'context', elements: [{ type: 'mrkdwn', text: `<${settings}|${slackEscape(m.manage)}>` }] },
    ],
  };
}

// ---------- Envío ----------

/** Borra los pedidos de vínculo vencidos (índice por expires_at). */
export async function purgeStaleSlackDmPending(now = new Date()): Promise<number> {
  const res = await getDb().prepare('DELETE FROM track_slack_link_requests WHERE expires_at <= ?').run(now.toISOString());
  return res.changes;
}

/**
 * Vínculos de antes de la confirmación: un aviso en Track a la persona, uno
 * por vínculo, diciéndole que sus mensajes de Slack están en pausa hasta que
 * confirme (con link a Ajustes › Avisos). Cada vínculo se reclama primero
 * (reconfirm_notice_at, compare-and-set): dos corridas a la vez dejan un solo
 * aviso. Solo para quien tenía los DMs prendidos, al dueño del vínculo y si
 * todavía tiene Track en ese workspace (una invitada se desvincula, como al
 * mandar). Si crear el aviso falla, se suelta el reclamo y lo intenta la
 * próxima corrida. Devuelve cuántos avisos creó.
 */
export async function noticeUnconfirmedSlackLinks(opts: { now?: Date; limit?: number } = {}): Promise<number> {
  if (!slackConfigured()) return 0;
  const now = opts.now ?? new Date();
  const ts = now.toISOString();
  const db = getDb();
  const rows = (await db
    .prepare(
      `SELECT l.user_id, l.workspace_id, l.slack_team_id FROM track_slack_links l
       WHERE l.confirmed_at IS NULL AND l.reconfirm_notice_at IS NULL
         AND EXISTS (SELECT 1 FROM track_notify_prefs p WHERE p.user_id = l.user_id AND p.slack_enabled = 1)
       LIMIT ?`,
    )
    .all(Math.min(Math.max(opts.limit ?? 200, 1), 1000))) as Array<{ user_id: string; workspace_id: string; slack_team_id: string }>;
  let created = 0;
  for (const r of rows) {
    const claimed = await db
      .prepare('UPDATE track_slack_links SET reconfirm_notice_at = ? WHERE user_id = ? AND workspace_id = ? AND confirmed_at IS NULL AND reconfirm_notice_at IS NULL')
      .run(ts, r.user_id, r.workspace_id);
    if (!claimed.changes) continue;
    try {
      const conn = await getSlackConnection(r.workspace_id);
      // Un vínculo de otro Slack (o sin Slack) no está en pausa: no sirve (se borra al reconectar).
      if (!conn || conn.teamId !== r.slack_team_id) continue;
      const access = await slackDmAccess(r.workspace_id, r.user_id);
      if (access === 'guest') await unlink(r.user_id, r.workspace_id);
      if (access !== 'ok') continue;
      const { createNotificationUnlessUnread } = await import('./notifications');
      const { localized } = await import('./notification-copy');
      // Si ya hay uno sin leer (un reintento después de un error a medias), no se repite.
      await createNotificationUnlessUnread({
        userId: r.user_id,
        type: 'track_slack_dm',
        title: localized('slackDmPaused'),
        body: localized('slackDmPausedBody', { team: slackTeamLabel(conn) }),
        // Con el workspace: quien está en varios abre los ajustes de ese (o se le ofrece cambiar).
        href: `/app/track/settings?tab=notifications&ws=${encodeURIComponent(r.workspace_id)}`,
        sourceType: PAUSE_SOURCE,
        sourceId: r.workspace_id,
        meta: { kind: 'slack_reconfirm' },
      });
      // Si el vínculo se borró mientras tanto (se desconectó Slack, se desvinculó), el aviso no pide nada.
      const still = await db
        .prepare('SELECT 1 FROM track_slack_links WHERE user_id = ? AND workspace_id = ? AND confirmed_at IS NULL')
        .get(r.user_id, r.workspace_id);
      if (!still) await clearPauseNotice(r.user_id, r.workspace_id).catch(() => undefined);
      else created += 1;
    } catch {
      await db
        .prepare('UPDATE track_slack_links SET reconfirm_notice_at = NULL WHERE user_id = ? AND workspace_id = ? AND confirmed_at IS NULL AND reconfirm_notice_at = ?')
        .run(r.user_id, r.workspace_id, ts);
    }
  }
  return created;
}

/**
 * DMs de Slack (cron de cada minuto). Devuelve cuántos se encolaron. Cada
 * persona se reclama moviendo slack_cursor_at (compare-and-set): dos corridas
 * a la vez no mandan nada dos veces. Solo por vínculos confirmados; antes,
 * el aviso a quien tiene uno de antes de la confirmación.
 */
export async function sendSlackNotifications(opts: { now?: Date; limit?: number; budgetMs?: number } = {}): Promise<number> {
  const now = opts.now ?? new Date();
  const nowTs = now.toISOString();
  const cutoff = new Date(now.getTime() - SLACK_DM_DELAY_MS).toISOString();
  // Con tiempo acotado: lo que no se manda acá queda en la cola de integraciones (la vacía su propio paso del cron).
  const deadline = Date.now() + (opts.budgetMs ?? 20_000);
  const db = getDb();
  await purgeStaleSlackDmPending(now);
  await noticeUnconfirmedSlackLinks({ now, limit: opts.limit }).catch(() => 0);
  const users = (await db
    .prepare(
      `SELECT p.user_id, p.slack_cursor_at, p.slack_types FROM track_notify_prefs p
       WHERE p.slack_enabled = 1
         AND EXISTS (SELECT 1 FROM track_slack_links l WHERE l.user_id = p.user_id AND l.confirmed_at IS NOT NULL)
         AND EXISTS (
           SELECT 1 FROM notifications n
           WHERE n.user_id = p.user_id AND ${DM_ROWS} AND n.created_at > COALESCE(p.slack_cursor_at, '') AND n.created_at <= ?
         )
       LIMIT ?`,
    )
    .all(nowTs, cutoff, Math.min(Math.max(opts.limit ?? 200, 1), 1000))) as Array<{ user_id: string; slack_cursor_at: string | null; slack_types: string | null }>;
  let queued = 0;
  for (const u of users) {
    if (Date.now() > deadline) break;
    const claimed = await db
      .prepare("UPDATE track_notify_prefs SET slack_cursor_at = ? WHERE user_id = ? AND slack_enabled = 1 AND COALESCE(slack_cursor_at, '') = ?")
      .run(cutoff, u.user_id, u.slack_cursor_at ?? '');
    if (!claimed.changes) continue;
    const types = parseDmTypes(u.slack_types);
    const slackViews = await slackViewSubscriptions(u.user_id);
    const rows = (await db
      .prepare(
        `SELECT n.id, n.type, n.source_type, n.source_id, n.title, n.body, n.href, n.meta, n.created_at FROM notifications n
         WHERE n.user_id = ? AND ${DM_ROWS} AND n.created_at > ? AND n.created_at <= ?
         ORDER BY n.created_at ASC, n.id ASC LIMIT ?`,
      )
      .all(u.user_id, nowTs, u.slack_cursor_at ?? '', cutoff, SLACK_DM_SCAN)) as TrackMailItem[];
    // Los tipos que eligió, y como mucho SLACK_DM_MAX_PER_RUN por minuto (una edición masiva no manda cien DMs):
    // primero lo más importante (asignaciones y menciones), así un cambio de estado en masa no deja afuera una
    // asignación. Lo que queda afuera sigue en la bandeja y en el email.
    const wanted = rows
      .map((r) => ({ r, c: dmWanted(r, types, slackViews) }))
      .filter((x): x is { r: TrackMailItem; c: DmCategory } => x.c !== null)
      .sort((a, b) => DM_PRIORITY[a.c] - DM_PRIORITY[b.c] || a.r.created_at.localeCompare(b.r.created_at))
      .map((x) => x.r);
    if (!wanted.length) continue;
    const access = await notificationAccess(
      u.user_id,
      wanted.map((r) => ({ id: r.id, source_type: r.source_type ?? null, source_id: r.source_id ?? null, href: r.href })),
    );
    const visible = wanted.filter((r) => !access.hidden.has(r.id));
    const wsOf = await notificationWorkspaces(visible.map((r) => ({ id: r.id, source_type: r.source_type ?? null, source_id: r.source_id ?? null, href: r.href })));
    // Solo los confirmados: uno de antes de la confirmación no recibe nada (ni ahora ni después, el cursor sigue).
    const links = (await db
      .prepare('SELECT workspace_id, confirmed_at AS linked_at FROM track_slack_links WHERE user_id = ? AND confirmed_at IS NOT NULL')
      .all(u.user_id)) as Array<{ workspace_id: string; linked_at: string }>;
    const linked = new Map(links.map((l) => [l.workspace_id, l.linked_at]));
    const ids: string[] = [];
    for (const r of visible) {
      if (ids.length >= SLACK_DM_MAX_PER_RUN) break;
      const ws = wsOf.get(r.id);
      // Solo por el Slack del workspace dueño del aviso, y solo si la persona se vinculó ahí (y a esa cuenta: linkedAt).
      if (!ws || !linked.has(ws)) continue;
      ids.push(await enqueueOutbox(ws, 'slack', 'dm', { notificationId: r.id, userId: u.user_id, linkedAt: linked.get(ws) }));
    }
    // Se mandan ahora mientras haya tiempo; el resto sale con la cola.
    for (const id of ids) {
      if (Date.now() > deadline) break;
      await runOutboxItem(id);
    }
    queued += ids.length;
  }
  return queued;
}

/** Errores de Slack al mandar a la cuenta guardada que piden volver a buscarla por email. */
const RECHECK = new Set(['channel_not_found', 'user_not_found', 'users_not_found', 'user_disabled', 'cannot_dm_bot']);

async function postDm(workspaceId: string, link: SlackLink, message: { text: string; blocks: Array<Record<string, unknown>> }): Promise<void> {
  const post = (channel: string) =>
    slackCall(workspaceId, 'chat.postMessage', { channel, text: message.text, blocks: message.blocks, unfurl_links: false, unfurl_media: false }, { log: false });
  try {
    await post(link.slack_user_id);
    return;
  } catch (err) {
    const error = err instanceof Error ? err.message : 'error';
    if (!RECHECK.has(error)) {
      // Solo el nombre del error: el log lo ven los admins.
      if (err instanceof IntegrationSkip) await logIntegrationEvent(workspaceId, 'slack', 'out', 'dm', `chat.postMessage · ${error}`, false);
      throw err;
    }
    const user = (await getDb().prepare('SELECT email FROM users WHERE id = ?').get(link.user_id)) as { email: string | null } | undefined;
    let found: { id: string; handle: string } | null = null;
    try {
      found = user?.email ? await lookupSlackUser(workspaceId, user.email) : null;
    } catch (lookupErr) {
      const le = lookupErr instanceof Error ? lookupErr.message : 'error';
      // account_inactive es del token del bot (app apagada, workspace borrado): no es de la persona, no se desvincula.
      if (le !== 'user_not_found' && le !== 'users_not_found') throw lookupErr;
      found = null;
    }
    if (!found) {
      await unlink(link.user_id, workspaceId);
      await logIntegrationEvent(workspaceId, 'slack', 'out', 'dm', `chat.postMessage · ${error} · unlinked`, false);
      throw new IntegrationSkip(error);
    }
    if (found.id === link.slack_user_id) {
      await logIntegrationEvent(workspaceId, 'slack', 'out', 'dm', `chat.postMessage · ${error}`, false);
      throw new IntegrationSkip(error);
    }
    // Ese email ahora es de otra cuenta de Slack: no se le manda nada a esa cuenta sin que la persona lo confirme
    // (se desvincula; vuelve a vincularse desde Ajustes y la persona confirma con su sesión el link del DM).
    await unlink(link.user_id, workspaceId);
    await logIntegrationEvent(workspaceId, 'slack', 'out', 'dm', `chat.postMessage · ${error} · account changed · unlinked`, false);
    throw new IntegrationSkip('account_changed');
  }
}

/**
 * Manda un DM de la cola (lib/track-slack runSlackOutbox). Todo se vuelve a
 * mirar acá, también en cada reintento; lo que ya no corresponde se descarta
 * (IntegrationSkip) sin reintentar.
 */
export async function runSlackDm(workspaceId: string, payload: Record<string, unknown>): Promise<void> {
  const notificationId = typeof payload.notificationId === 'string' ? payload.notificationId : '';
  const userId = typeof payload.userId === 'string' ? payload.userId : '';
  if (!notificationId || !userId) throw new IntegrationSkip('invalid_payload');
  const link = await getSlackLink(userId, workspaceId);
  if (!link) {
    // Un vínculo de antes de la confirmación: nada sale a esa cuenta hasta que la persona lo confirme.
    throw new IntegrationSkip((await getSlackLinkRow(userId, workspaceId)) ? 'not_confirmed' : 'not_linked');
  }
  // Encolado para otra cuenta o antes de confirmar esta (sin linkedAt: de antes de que existiera la confirmación):
  // no va a la cuenta confirmada.
  if (typeof payload.linkedAt !== 'string' || payload.linkedAt !== link.linked_at) throw new IntegrationSkip('link_changed');
  const conn = await getSlackConnection(workspaceId);
  if (!conn) throw new IntegrationSkip('slack_not_connected');
  if (conn.teamId !== link.slack_team_id) {
    await unlink(userId, workspaceId);
    throw new IntegrationSkip('team_changed');
  }
  const prefs = await getSlackDmPrefs(userId);
  if (!prefs.enabled) throw new IntegrationSkip('dm_off');
  const item = (await getDb()
    .prepare('SELECT id, type, source_type, source_id, title, body, href, meta, created_at, read_at FROM notifications WHERE id = ? AND user_id = ?')
    .get(notificationId, userId)) as DmItem | undefined;
  if (!item) throw new IntegrationSkip('gone');
  if (item.read_at) throw new IntegrationSkip('read');
  // La casilla, o que la suscripción de la vista siga pidiendo Slack (pudo apagarse o borrarse desde que se encoló).
  const slackViews = dmCategory(item) === 'views' ? await slackViewSubscriptions(userId) : new Set<string>();
  if (!dmWanted(item, prefs.types, slackViews)) throw new IntegrationSkip('type_off');
  const access = await slackDmAccess(workspaceId, userId);
  if (access !== 'ok') {
    if (access === 'guest') await unlink(userId, workspaceId);
    throw new IntegrationSkip(access);
  }
  const ref = { id: item.id, source_type: item.source_type ?? null, source_id: item.source_id ?? null, href: item.href };
  // Solo por el bot del workspace dueño de lo que nombra el aviso.
  if ((await notificationWorkspaces([ref])).get(item.id) !== workspaceId) throw new IntegrationSkip('other_workspace');
  const cache: LinesAccessCache = new Map();
  const seen = await notificationAccess(userId, [ref], cache);
  if (seen.hidden.has(item.id)) throw new IntegrationSkip('not_visible');
  const issueId = issueIdOf(ref);
  const current = issueId ? seen.issues.get(issueId) : undefined;
  if (issueId && !current) throw new IntegrationSkip('not_visible');
  await postDm(workspaceId, link, slackDmMessage(item, prefs.locale ?? 'en', current ?? null));
}

/**
 * Track › Ajustes › Avisos abierto desde el aviso de Slack (?ws=): el workspace de ese link, si no es el activo
 * (`current`) y la persona (`realId`) es parte de él, con a cuál cambiar (/api/teams/switch) y su nombre. El id es el
 * de Track: el del equipo, o el de quien es dueño (workspaces de después de 128 y el espacio personal). Si es el
 * activo, o la persona no es parte, null: no se dice nada de un workspace ajeno.
 */
export async function slackNoticeWorkspace(opts: { realId: string; current: string; ws: string; personalLabel: string }): Promise<{ teamId: string | null; name: string } | null> {
  const { realId, current, ws } = opts;
  if (!ws || ws.length > 128 || ws === current) return null;
  const { listMyWorkspaces, teamKeyed } = await import('./workspace');
  const entries = await listMyWorkspaces({ id: realId });
  const ids = entries.map((e) => e.teamId).filter((id): id is string => Boolean(id));
  const teams = ids.length
    ? ((await getDb()
        .prepare(`SELECT id, owner_id, keyed_by, name FROM teams WHERE id IN (${ids.map(() => '?').join(',')})`)
        .all(...ids)) as Array<{ id: string; owner_id: string; keyed_by: 'team' | 'owner' | null; name: string }>)
    : [];
  const byId = new Map(teams.map((t) => [t.id, t]));
  for (const e of entries) {
    // El propio (teamId null): en Track es el id de la persona. Los demás: el del equipo, o el de su dueño.
    const team = e.teamId ? byId.get(e.teamId) : undefined;
    if (e.teamId && !team) continue;
    const trackId = team ? (teamKeyed(team as never) ? team.id : team.owner_id) : realId;
    if (trackId !== ws) continue;
    return { teamId: e.teamId, name: team?.name || e.name || opts.personalLabel };
  }
  return null;
}
