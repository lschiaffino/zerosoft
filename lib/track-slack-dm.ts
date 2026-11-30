/**
 * Track — avisos personales por DM de Slack (como las notificaciones de Slack
 * de Linear: en los ajustes de avisos de cada persona, Slack con un tipo de
 * aviso por casilla).
 *
 * Vínculo: sin OAuth propio. Al prenderlo, el bot del workspace (el que conectó
 * un admin, lib/track-slack.ts) busca a la persona en su Slack con
 * users.lookupByEmail y su email de zerosoft (el del login). Si la encuentra,
 * guarda la cuenta en track_slack_links (persona + workspace); si no, no se
 * prende. Los invitados (del workspace o de Track) no se vinculan.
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
 * Si Slack rechaza la cuenta guardada (no existe o está desactivada), se busca
 * de nuevo por email: si cambió de id se actualiza y se manda; si ya no está,
 * se borra el vínculo (y se apaga si no le queda otro). El log de la
 * integración (que ven los admins) solo guarda el nombre del error.
 */
import { getDb } from './db';
import { DEFAULT_EMAIL_MODE, describeItem, itemUrl, mailLocale, type TrackMailItem, type TrackMailLocale } from './track-notify';
import { chunks, initiativeIdOf, issueIdOf, notificationAccess, planIdOf, type LinesAccessCache } from './notification-access';
import { enqueueOutbox, IntegrationSkip, logIntegrationEvent, runOutboxItem, workspaceOwnerId } from './track-integrations';
import { getSlackConnection, slackCall, slackConfigured, slackEscape } from './track-slack';
import { siteUrl } from './board-urls';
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
/** Qué va primero cuando hay más que el tope. */
const DM_PRIORITY: Record<SlackDmType, number> = { assigned: 0, mentions: 1, reminders: 2, comments: 3, status: 4 };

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
export function dmCategory(n: { type: string; source_type?: string | null }): SlackDmType | null {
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
}

export async function getSlackLink(userId: string, workspaceId: string): Promise<SlackLink | undefined> {
  return (await getDb()
    .prepare('SELECT user_id, workspace_id, slack_team_id, slack_user_id, slack_handle FROM track_slack_links WHERE user_id = ? AND workspace_id = ?')
    .get(userId, workspaceId)) as SlackLink | undefined;
}

/** Borra el vínculo de la persona en ese workspace; si no le queda ninguno, apaga los DMs. */
async function unlink(userId: string, workspaceId: string): Promise<void> {
  const db = getDb();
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
  teamName: string | null;
  /** El email de la persona (el que se busca en Slack). */
  email: string | null;
  link: { handle: string } | null;
  enabled: boolean;
  types: SlackDmType[];
}

/** Lo que muestran los ajustes de la persona en este workspace. */
export async function slackDmState(workspaceId: string, personId: string): Promise<SlackDmState> {
  const prefs = await getSlackDmPrefs(personId);
  const base = { teamName: null, email: null, link: null, enabled: false, types: prefs.types };
  if (!slackConfigured()) return { ...base, available: false, reason: 'not_configured' };
  const access = await slackDmAccess(workspaceId, personId);
  if (access !== 'ok') return { ...base, available: false, reason: access };
  const conn = await getSlackConnection(workspaceId);
  if (!conn) return { ...base, available: false, reason: 'not_connected' };
  const link = await getSlackLink(personId, workspaceId);
  const linked = link && link.slack_team_id === conn.teamId ? link : null;
  const user = (await getDb().prepare('SELECT email FROM users WHERE id = ?').get(personId)) as { email: string | null } | undefined;
  return {
    available: true,
    reason: null,
    teamName: conn.teamName || conn.teamId,
    email: user?.email ?? null,
    link: linked ? { handle: linked.slack_handle } : null,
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
  | { ok: true }
  | { ok: false; reason: 'not_configured' | 'not_connected' | 'guest' | 'no_access' | 'no_match' | 'slack_error' };

/** Prende los DMs: busca a la persona en el Slack del workspace por su email y guarda la cuenta. */
export async function connectSlackDm(workspaceId: string, personId: string, opts: { locale?: string | null; now?: Date } = {}): Promise<SlackDmConnect> {
  if (!slackConfigured()) return { ok: false, reason: 'not_configured' };
  const access = await slackDmAccess(workspaceId, personId);
  if (access !== 'ok') return { ok: false, reason: access };
  const conn = await getSlackConnection(workspaceId);
  if (!conn) return { ok: false, reason: 'not_connected' };
  const user = (await getDb().prepare('SELECT email FROM users WHERE id = ?').get(personId)) as { email: string | null } | undefined;
  if (!user?.email) return { ok: false, reason: 'no_match' };
  let found: { id: string; handle: string } | null;
  try {
    found = await lookupSlackUser(workspaceId, user.email);
  } catch {
    return { ok: false, reason: 'slack_error' };
  }
  if (!found) return { ok: false, reason: 'no_match' };
  await getDb()
    .prepare(
      `INSERT INTO track_slack_links (user_id, workspace_id, slack_team_id, slack_user_id, slack_handle) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (user_id, workspace_id) DO UPDATE SET slack_team_id = excluded.slack_team_id,
         slack_user_id = excluded.slack_user_id, slack_handle = excluded.slack_handle`,
    )
    .run(personId, workspaceId, conn.teamId, found.id, found.handle);
  await setSlackDmPrefs(personId, { enabled: true, locale: opts.locale }, opts.now);
  // Cada vínculo arranca de ahora: lo que quedó sin mandar mientras no estaba vinculada no llega de golpe.
  await getDb().prepare('UPDATE track_notify_prefs SET slack_cursor_at = ? WHERE user_id = ?').run((opts.now ?? new Date()).toISOString(), personId);
  return { ok: true };
}

/** Desvincula la cuenta de Slack de la persona en este workspace. */
export async function disconnectSlackDm(workspaceId: string, personId: string): Promise<void> {
  await unlink(personId, workspaceId);
}

// ---------- Workspace de cada aviso ----------

/** Workspace de Track (team o persona) dueño de lo que nombra cada aviso. Sin entrada: ya no existe. */
export async function notificationWorkspaces(rows: ReadonlyArray<{ id: string; source_type: string | null; source_id: string | null; href: string | null }>): Promise<Map<string, string>> {
  const db = getDb();
  const out = new Map<string, string>();
  const groups: Array<{ ids: Map<string, string[]>; sql: (marks: string) => string }> = [
    { ids: new Map(), sql: (m) => `SELECT i.id, COALESCE(p.team_id, p.owner_id) AS ws FROM track_issues i JOIN track_projects p ON p.id = i.project_id WHERE i.id IN (${m})` },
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

/**
 * DMs de Slack (cron de cada minuto). Devuelve cuántos se encolaron. Cada
 * persona se reclama moviendo slack_cursor_at (compare-and-set): dos corridas
 * a la vez no mandan nada dos veces.
 */
export async function sendSlackNotifications(opts: { now?: Date; limit?: number; budgetMs?: number } = {}): Promise<number> {
  const now = opts.now ?? new Date();
  const nowTs = now.toISOString();
  const cutoff = new Date(now.getTime() - SLACK_DM_DELAY_MS).toISOString();
  // Con tiempo acotado: lo que no se manda acá queda en la cola de integraciones (la vacía su propio paso del cron).
  const deadline = Date.now() + (opts.budgetMs ?? 20_000);
  const db = getDb();
  const users = (await db
    .prepare(
      `SELECT p.user_id, p.slack_cursor_at, p.slack_types FROM track_notify_prefs p
       WHERE p.slack_enabled = 1
         AND EXISTS (SELECT 1 FROM track_slack_links l WHERE l.user_id = p.user_id)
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
      .map((r) => ({ r, c: dmCategory(r) }))
      .filter((x): x is { r: TrackMailItem; c: SlackDmType } => x.c !== null && types.includes(x.c))
      .sort((a, b) => DM_PRIORITY[a.c] - DM_PRIORITY[b.c] || a.r.created_at.localeCompare(b.r.created_at))
      .map((x) => x.r);
    if (!wanted.length) continue;
    const access = await notificationAccess(
      u.user_id,
      wanted.map((r) => ({ id: r.id, source_type: r.source_type ?? null, source_id: r.source_id ?? null, href: r.href })),
    );
    const visible = wanted.filter((r) => !access.hidden.has(r.id));
    const wsOf = await notificationWorkspaces(visible.map((r) => ({ id: r.id, source_type: r.source_type ?? null, source_id: r.source_id ?? null, href: r.href })));
    const links = (await db
      .prepare('SELECT workspace_id FROM track_slack_links WHERE user_id = ?')
      .all(u.user_id)) as Array<{ workspace_id: string }>;
    const linked = new Set(links.map((l) => l.workspace_id));
    const ids: string[] = [];
    for (const r of visible) {
      if (ids.length >= SLACK_DM_MAX_PER_RUN) break;
      const ws = wsOf.get(r.id);
      // Solo por el Slack del workspace dueño del aviso, y solo si la persona se vinculó ahí.
      if (!ws || !linked.has(ws)) continue;
      ids.push(await enqueueOutbox(ws, 'slack', 'dm', { notificationId: r.id, userId: u.user_id }));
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
    // (se desvincula y vuelve a vincularse desde Ajustes, donde ve a qué cuenta).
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
  if (!link) throw new IntegrationSkip('not_linked');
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
  const category = dmCategory(item);
  if (!category || !prefs.types.includes(category)) throw new IntegrationSkip('type_off');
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
