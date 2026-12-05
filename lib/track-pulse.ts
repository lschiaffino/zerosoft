/**
 * Track — Updates (Pulse de Linear): un feed con los updates de projects e
 * initiatives del workspace, del más nuevo al más viejo.
 *
 * - "Para mí": projects donde la persona es lead, miembro o seguidora (y no
 *   dejó de seguir), e initiatives que lidera o que contienen uno de esos
 *   projects.
 * - "Populares": updates de projects de los últimos 30 días con reacciones o
 *   comentarios, los de más movimiento primero (el "Popular" de Linear). Los
 *   updates de initiatives no tienen comentarios ni reacciones: no entran.
 * - "Recientes" (`all`): todo el workspace.
 * - Un feed propio (lib/track-pulse-feeds.ts): los updates de los equipos, projects e iniciativas que eligió la
 *   persona (en vez de la pestaña).
 *
 * Los invitados no ven planificación (planningClosed): el feed queda vacío.
 * Paginado por fecha (cursor `before` = created_at del último que se vio).
 */
import { getDb } from './db';
import { planningClosed, scopeWhere, type WorkspaceScope } from './track-plans';
import type { PlanHealth } from './track-planning-schema';
import type { PlanUpdateReaction } from './track-plan-updates';
import type { PulseTab } from './track-pulse-tabs';
import type { PulseFeedFilter } from './track-pulse-feeds';

export { PULSE_TABS, parsePulseTab, type PulseTab } from './track-pulse-tabs';

/** Días hacia atrás que mira "Populares". */
export const POPULAR_DAYS = 30;

export interface PulseItem {
  kind: 'project' | 'initiative';
  id: string;
  parent_id: string;
  parent_name: string;
  parent_icon: string | null;
  user_id: string;
  user_name: string | null;
  user_email: string;
  health: PlanHealth;
  body: string;
  progress: number | null;
  meta: string;
  created_at: string;
  updated_at: string | null;
  comment_count: number;
  /** Reacciones del update y de sus comentarios (solo projects). */
  reaction_count: number;
  /** Reacciones puestas en el update mismo (no en sus comentarios). */
  reactions: PlanUpdateReaction[];
}

export const PULSE_PAGE = 30;

/** Cursor "<created_at>|<id>" del último que se vio; cualquier otra cosa no corta. */
export function parseCursor(raw: string | null | undefined): { at: string; id: string } | null {
  if (!raw || raw.length > 120) return null;
  const m = /^(\d{4}-\d{2}-\d{2}T[\d:.]+Z?)\|([A-Za-z0-9_-]{1,64})$/.exec(raw);
  return m ? { at: m[1], id: m[2] } : null;
}

export function cursorOf(item: Pick<PulseItem, 'created_at' | 'id'>): string {
  return `${item.created_at}|${item.id}`;
}

const FOR_ME_PLAN = `(
  p.lead_id = :me
  OR EXISTS (SELECT 1 FROM track_plan_members m WHERE m.plan_id = p.id AND m.user_id = :me)
  OR EXISTS (SELECT 1 FROM track_plan_followers f WHERE f.plan_id = p.id AND f.user_id = :me AND f.following = 1)
) AND NOT EXISTS (SELECT 1 FROM track_plan_followers f WHERE f.plan_id = p.id AND f.user_id = :me AND f.following = 0)`;

export async function listPulse(
  scope: WorkspaceScope,
  me: string,
  opts: { tab?: PulseTab; feed?: PulseFeedFilter | null; before?: string | null; limit?: number; sinceDay?: string | null; now?: Date } = {},
): Promise<{ items: PulseItem[]; nextBefore: string | null }> {
  if (await planningClosed(scope)) return { items: [], nextBefore: null };
  if (opts.tab === 'popular' && !opts.feed) return { items: await withReactions(await listPopular(scope, opts)), nextBefore: null };
  const limit = Math.min(Math.max(opts.limit ?? PULSE_PAGE, 1), 100);
  const before = parseCursor(opts.before);
  const forMe = opts.tab === 'for_me' && !opts.feed;
  const sp = scopeWhere(scope, 'p');
  const si = scopeWhere(scope, 'i');
  let planFilter = forMe ? FOR_ME_PLAN.replace(/:me/g, '?') : '1 = 1';
  let planFilterArgs: string[] = forMe ? [me, me, me, me] : [];
  // Una initiative es "para mí" si la lidero o tiene uno de mis projects.
  let iniFilter = forMe
    ? `(i.lead_id = ? OR EXISTS (SELECT 1 FROM track_initiative_plans ip JOIN track_plans p ON p.id = ip.plan_id WHERE ip.initiative_id = i.id AND ${FOR_ME_PLAN.replace(/:me/g, '?')}))`
    : '1 = 1';
  let iniFilterArgs: string[] = forMe ? [me, me, me, me, me] : [];
  if (opts.feed) {
    const f = feedFilter(opts.feed);
    planFilter = f.plan.sql;
    planFilterArgs = f.plan.args;
    iniFilter = f.initiative.sql;
    iniFilterArgs = f.initiative.args;
  }
  // Mismo orden que el ORDER BY de afuera: (created_at, id) descendente.
  const cursorParts: string[] = [];
  const cursorArgs: string[] = [];
  if (before) {
    cursorParts.push('AND (x.created_at < ? OR (x.created_at = ? AND x.id < ?))');
    cursorArgs.push(before.at, before.at, before.id);
  }
  // Desde un día (YYYY-MM-DD, el resumen por email): lo de antes ni se lee.
  const sinceDay = opts.sinceDay && /^\d{4}-\d{2}-\d{2}$/.test(opts.sinceDay) ? opts.sinceDay : null;
  if (sinceDay) {
    cursorParts.push('AND x.created_at >= ?');
    cursorArgs.push(sinceDay);
  }
  const cursor = cursorParts.join(' ');

  const rows = (await getDb()
    .prepare(
      `SELECT * FROM (
         SELECT 'project' AS kind, x.id, p.id AS parent_id, p.name AS parent_name, p.icon AS parent_icon,
           x.user_id, u.name AS user_name, u.email AS user_email, x.health, x.body, x.progress, x.meta, x.created_at, x.updated_at,
           (SELECT COUNT(*) FROM track_plan_update_comments c WHERE c.update_id = x.id) AS comment_count,
           (SELECT COUNT(*) FROM track_plan_update_reactions r WHERE r.update_id = x.id) AS reaction_count
         FROM track_plan_updates x
         JOIN track_plans p ON p.id = x.plan_id
         JOIN users u ON u.id = x.user_id
         WHERE ${sp.where} AND p.archived_at IS NULL AND ${planFilter} ${cursor}
         UNION ALL
         SELECT 'initiative' AS kind, x.id, i.id AS parent_id, i.name AS parent_name, i.icon AS parent_icon,
           x.user_id, u.name AS user_name, u.email AS user_email, x.health, x.body, NULL AS progress, '{}' AS meta, x.created_at, x.updated_at,
           0 AS comment_count, 0 AS reaction_count
         FROM track_initiative_updates x
         JOIN track_initiatives i ON i.id = x.initiative_id
         JOIN users u ON u.id = x.user_id
         WHERE ${si.where} AND ${iniFilter} ${cursor}
       ) ORDER BY created_at DESC, id DESC LIMIT ?`,
    )
    .all(sp.arg, ...planFilterArgs, ...cursorArgs, si.arg, ...iniFilterArgs, ...cursorArgs, limit + 1)) as PulseItem[];
  const items = rows.slice(0, limit).map(normalize);
  return { items: await withReactions(items), nextBefore: rows.length > limit ? cursorOf(items[items.length - 1]) : null };
}

const marks = (n: number) => Array.from({ length: n }, () => '?').join(', ');

/**
 * El filtro de un feed propio: un update de project entra si el project es uno de los elegidos, está vinculado a uno
 * de los equipos o es parte de una de las iniciativas; uno de iniciativa, si la iniciativa es una de las elegidas.
 */
export function feedFilter(f: PulseFeedFilter): { plan: { sql: string; args: string[] }; initiative: { sql: string; args: string[] } } {
  const parts: string[] = [];
  const args: string[] = [];
  if (f.plans.length) {
    parts.push(`p.id IN (${marks(f.plans.length)})`);
    args.push(...f.plans);
  }
  if (f.teams.length) {
    parts.push(`EXISTS (SELECT 1 FROM track_plan_teams ft WHERE ft.plan_id = p.id AND ft.project_id IN (${marks(f.teams.length)}))`);
    args.push(...f.teams);
  }
  if (f.initiatives.length) {
    parts.push(`EXISTS (SELECT 1 FROM track_initiative_plans fi WHERE fi.plan_id = p.id AND fi.initiative_id IN (${marks(f.initiatives.length)}))`);
    args.push(...f.initiatives);
  }
  return {
    plan: { sql: parts.length ? `(${parts.join(' OR ')})` : '0 = 1', args },
    initiative: f.initiatives.length ? { sql: `i.id IN (${marks(f.initiatives.length)})`, args: [...f.initiatives] } : { sql: '0 = 1', args: [] },
  };
}

function normalize(r: PulseItem): PulseItem {
  return {
    ...r,
    comment_count: Number(r.comment_count) || 0,
    reaction_count: Number(r.reaction_count) || 0,
    progress: r.progress === null ? null : Number(r.progress),
    reactions: [],
  };
}

/**
 * "Populares": updates de projects de los últimos POPULAR_DAYS días con al
 * menos una reacción o un comentario, ordenados por reacciones + comentarios
 * y, a igual movimiento, del más nuevo al más viejo. Una sola página.
 */
async function listPopular(scope: WorkspaceScope, opts: { limit?: number; now?: Date }): Promise<PulseItem[]> {
  const limit = Math.min(Math.max(opts.limit ?? PULSE_PAGE, 1), 100);
  const since = new Date((opts.now ?? new Date()).getTime() - POPULAR_DAYS * 86_400_000).toISOString();
  const sp = scopeWhere(scope, 'p');
  const rows = (await getDb()
    .prepare(
      `SELECT * FROM (
         SELECT 'project' AS kind, x.id, p.id AS parent_id, p.name AS parent_name, p.icon AS parent_icon,
           x.user_id, u.name AS user_name, u.email AS user_email, x.health, x.body, x.progress, x.meta, x.created_at, x.updated_at,
           (SELECT COUNT(*) FROM track_plan_update_comments c WHERE c.update_id = x.id) AS comment_count,
           (SELECT COUNT(*) FROM track_plan_update_reactions r WHERE r.update_id = x.id) AS reaction_count
         FROM track_plan_updates x
         JOIN track_plans p ON p.id = x.plan_id
         JOIN users u ON u.id = x.user_id
         WHERE ${sp.where} AND p.archived_at IS NULL AND x.created_at >= ?
       ) WHERE comment_count + reaction_count > 0
       ORDER BY comment_count + reaction_count DESC, created_at DESC, id DESC LIMIT ?`,
    )
    .all(sp.arg, since, limit)) as PulseItem[];
  return rows.map(normalize);
}

/** Suma a los updates de projects las reacciones puestas en el update mismo. */
async function withReactions(items: PulseItem[]): Promise<PulseItem[]> {
  const ids = items.filter((i) => i.kind === 'project' && i.reaction_count > 0).map((i) => i.id);
  if (!ids.length) return items;
  const rows = (await getDb()
    .prepare(
      `SELECT r.target_id, r.update_id, r.user_id, u.name AS user_name, r.emoji FROM track_plan_update_reactions r
       JOIN users u ON u.id = r.user_id
       WHERE r.update_id IN (${ids.map(() => '?').join(', ')}) AND r.target_id = r.update_id ORDER BY r.created_at ASC`,
    )
    .all(...ids)) as PlanUpdateReaction[];
  return items.map((i) => (i.kind === 'project' ? { ...i, reactions: rows.filter((r) => r.update_id === i.id) } : i));
}
