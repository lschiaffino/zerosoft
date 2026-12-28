/**
 * Track — updates de initiatives (los "initiative updates" de Linear): salud
 * (on track, at risk, off track) y texto. La salud de la initiative es la de
 * su último update; sin updates, la peor de sus projects activos. Avisan en el
 * Inbox al responsable, a quien la creó y a los leads de sus projects; llevan
 * comentarios y reacciones (en el update y en cada comentario); solo el
 * autor edita su update y el autor o un admin lo borra. El tick horario
 * recuerda al responsable que escriba el update (claim por compare-and-set
 * sobre next_reminder_at), como en los projects.
 */
import { getDb } from './db';
import { createNotification } from './notifications';
import type { TrackInitiativeRow } from './track-initiatives';
import { cadenceDays } from './track-planning-core';
import type { PlanHealth } from './track-planning-schema';

export interface InitiativeUpdate {
  id: string;
  initiative_id: string;
  user_id: string;
  user_name: string | null;
  user_email: string;
  health: PlanHealth;
  body: string;
  created_at: string;
  updated_at: string | null;
  comment_count: number;
  /** Reacciones del update y de sus comentarios. */
  reactions?: InitiativeUpdateReaction[];
}

/** Reacción en un update (target_id = id del update) o en un comentario suyo (target_id = id del comentario). */
export interface InitiativeUpdateReaction {
  target_id: string;
  update_id: string;
  user_id: string;
  user_name: string | null;
  emoji: string;
}

export interface InitiativeUpdateComment {
  id: string;
  update_id: string;
  user_id: string;
  user_name: string | null;
  user_email: string;
  body: string;
  created_at: string;
}

/** El último update de cada initiative (para la salud y "Latest update" en las listas). */
export interface LatestInitiativeUpdate {
  initiative_id: string;
  health: PlanHealth;
  created_at: string;
  user_name: string | null;
}

function nowIso(): string {
  return new Date().toISOString();
}

export async function listInitiativeUpdates(initiativeId: string): Promise<InitiativeUpdate[]> {
  const db = getDb();
  const rows = (await db
    .prepare(
      `SELECT x.*, u.name AS user_name, u.email AS user_email,
         (SELECT COUNT(*) FROM track_initiative_update_comments c WHERE c.update_id = x.id) AS comment_count
       FROM track_initiative_updates x JOIN users u ON u.id = x.user_id
       WHERE x.initiative_id = ? ORDER BY x.created_at DESC, x.id DESC LIMIT 200`,
    )
    .all(initiativeId)) as InitiativeUpdate[];
  if (!rows.length) return rows;
  const reactions = (await db
    .prepare(
      `SELECT r.target_id, r.update_id, r.user_id, u.name AS user_name, r.emoji FROM track_initiative_update_reactions r
       JOIN users u ON u.id = r.user_id
       WHERE r.update_id IN (SELECT id FROM track_initiative_updates WHERE initiative_id = ?) ORDER BY r.created_at ASC, r.emoji ASC`,
    )
    .all(initiativeId)) as InitiativeUpdateReaction[];
  return rows.map((r) => ({ ...r, comment_count: Number(r.comment_count), reactions: reactions.filter((x) => x.update_id === r.id) }));
}

export async function getInitiativeUpdate(id: string): Promise<InitiativeUpdate | undefined> {
  return (await getDb()
    .prepare(
      `SELECT x.*, u.name AS user_name, u.email AS user_email,
         (SELECT COUNT(*) FROM track_initiative_update_comments c WHERE c.update_id = x.id) AS comment_count
       FROM track_initiative_updates x JOIN users u ON u.id = x.user_id WHERE x.id = ?`,
    )
    .get(id)) as InitiativeUpdate | undefined;
}

export async function latestInitiativeUpdates(ids: string[]): Promise<Map<string, LatestInitiativeUpdate>> {
  const out = new Map<string, LatestInitiativeUpdate>();
  if (!ids.length) return out;
  const rows = (await getDb()
    .prepare(
      `SELECT x.initiative_id, x.health, x.created_at, u.name AS user_name
       FROM track_initiative_updates x JOIN users u ON u.id = x.user_id
       WHERE x.initiative_id IN (${ids.map(() => '?').join(', ')})
       ORDER BY x.created_at DESC, x.id DESC`,
    )
    .all(...ids)) as LatestInitiativeUpdate[];
  for (const r of rows) if (!out.has(r.initiative_id)) out.set(r.initiative_id, r);
  return out;
}

async function actorName(userId: string): Promise<string> {
  const u = (await getDb().prepare('SELECT name, email FROM users WHERE id = ?').get(userId)) as
    | { name: string | null; email: string }
    | undefined;
  return u?.name || u?.email || 'Someone';
}

/** Quién se entera de un update: responsable, quien la creó y los leads de sus projects. */
async function recipients(initiative: TrackInitiativeRow): Promise<string[]> {
  const leads = (await getDb()
    .prepare(
      `SELECT DISTINCT p.lead_id FROM track_initiative_plans ip JOIN track_plans p ON p.id = ip.plan_id
       WHERE ip.initiative_id = ? AND p.lead_id IS NOT NULL`,
    )
    .all(initiative.id)) as Array<{ lead_id: string }>;
  const set = new Set<string>();
  for (const id of [initiative.lead_id, initiative.created_by, ...leads.map((l) => l.lead_id)]) if (id) set.add(id);
  return [...set];
}

export async function createInitiativeUpdate(
  initiative: TrackInitiativeRow,
  userId: string,
  payload: { health: PlanHealth; body: string },
  /** `now` se inyecta en los tests; en producción es el reloj. */
  opts: { now?: Date } = {},
): Promise<InitiativeUpdate> {
  const db = getDb();
  const id = crypto.randomUUID();
  const at = opts.now ?? new Date();
  const now = at.toISOString();
  await db
    .prepare('INSERT INTO track_initiative_updates (id, initiative_id, user_id, health, body, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(id, initiative.id, userId, payload.health, payload.body, now);
  await db.prepare('UPDATE track_initiatives SET updated_at = ? WHERE id = ?').run(now, initiative.id);
  // El próximo recordatorio cuenta desde este update.
  await (await import('./track-initiatives')).scheduleInitiativeReminder(initiative.id, at);
  const name = await actorName(userId);
  for (const r of await recipients(initiative)) {
    if (r === userId) continue;
    await createNotification({
      userId: r,
      type: 'project_update',
      title: `${name} posted an update on ${initiative.name}`,
      body: payload.body.slice(0, 280),
      href: `/app/track/initiatives/${initiative.id}#updates`,
      sourceType: 'track_initiative',
      sourceId: initiative.id,
      meta: { initiativeName: initiative.name, actorName: name, actorId: userId, health: payload.health, kind: 'update' },
    }).catch(() => undefined);
  }
  return (await getInitiativeUpdate(id)) as InitiativeUpdate;
}

export async function editInitiativeUpdate(id: string, payload: { health?: PlanHealth; body?: string }): Promise<void> {
  const fields: string[] = [];
  const args: Array<string | null> = [];
  if (payload.health !== undefined) {
    fields.push('health = ?');
    args.push(payload.health);
  }
  if (payload.body !== undefined) {
    fields.push('body = ?');
    args.push(payload.body);
  }
  if (!fields.length) return;
  fields.push('updated_at = ?');
  args.push(nowIso());
  await getDb().prepare(`UPDATE track_initiative_updates SET ${fields.join(', ')} WHERE id = ?`).run(...args, id);
}

export async function deleteInitiativeUpdate(id: string): Promise<void> {
  await getDb().prepare('DELETE FROM track_initiative_updates WHERE id = ?').run(id);
}

/** Reacciones de un update y de sus comentarios. */
export async function listInitiativeUpdateReactions(updateId: string): Promise<InitiativeUpdateReaction[]> {
  return (await getDb()
    .prepare(
      `SELECT r.target_id, r.update_id, r.user_id, u.name AS user_name, r.emoji FROM track_initiative_update_reactions r
       JOIN users u ON u.id = r.user_id WHERE r.update_id = ? ORDER BY r.created_at ASC, r.emoji ASC`,
    )
    .all(updateId)) as InitiativeUpdateReaction[];
}

/**
 * Pone o saca una reacción. El destino es el update o uno de sus comentarios;
 * otro id no vale (null). Devuelve si quedó puesta.
 */
export async function toggleInitiativeUpdateReaction(
  updateId: string,
  targetId: string,
  userId: string,
  emoji: string,
): Promise<boolean | null> {
  const db = getDb();
  if (targetId !== updateId) {
    const own = await db.prepare('SELECT 1 AS x FROM track_initiative_update_comments WHERE id = ? AND update_id = ?').get(targetId, updateId);
    if (!own) return null;
  }
  const del = await db
    .prepare('DELETE FROM track_initiative_update_reactions WHERE target_id = ? AND user_id = ? AND emoji = ?')
    .run(targetId, userId, emoji);
  if (del.changes > 0) return false;
  await db
    .prepare('INSERT OR IGNORE INTO track_initiative_update_reactions (target_id, update_id, user_id, emoji, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(targetId, updateId, userId, emoji, nowIso());
  return true;
}

export async function listInitiativeUpdateComments(updateId: string): Promise<InitiativeUpdateComment[]> {
  return (await getDb()
    .prepare(
      `SELECT c.*, u.name AS user_name, u.email AS user_email FROM track_initiative_update_comments c
       JOIN users u ON u.id = c.user_id WHERE c.update_id = ? ORDER BY c.created_at ASC, c.id ASC LIMIT 500`,
    )
    .all(updateId)) as InitiativeUpdateComment[];
}

/** Comentario en un update: avisa al autor del update y a quienes ya comentaron (nunca a quien comenta). */
export async function createInitiativeUpdateComment(
  update: InitiativeUpdate,
  initiative: TrackInitiativeRow,
  userId: string,
  body: string,
): Promise<InitiativeUpdateComment> {
  const db = getDb();
  const id = crypto.randomUUID();
  await db
    .prepare('INSERT INTO track_initiative_update_comments (id, update_id, user_id, body, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(id, update.id, userId, body.trim(), nowIso());
  const name = await actorName(userId);
  const thread = (await db.prepare('SELECT DISTINCT user_id FROM track_initiative_update_comments WHERE update_id = ?').all(update.id)) as Array<{
    user_id: string;
  }>;
  const to = new Set([update.user_id, ...thread.map((t) => t.user_id)]);
  to.delete(userId);
  for (const r of to) {
    await createNotification({
      userId: r,
      type: 'comment',
      title: `${name} commented on an update of ${initiative.name}`,
      body: body.slice(0, 280),
      href: `/app/track/initiatives/${initiative.id}#updates`,
      sourceType: 'track_initiative',
      sourceId: initiative.id,
      // updateId: es un comentario de un update (los de la initiative no lo llevan).
      meta: { initiativeName: initiative.name, actorName: name, actorId: userId, kind: 'comment', updateId: update.id },
    }).catch(() => undefined);
  }
  return (await listInitiativeUpdateComments(update.id)).find((c) => c.id === id) as InitiativeUpdateComment;
}

/** Borra un comentario propio de ese update, con sus reacciones. */
export async function deleteInitiativeUpdateComment(updateId: string, commentId: string, userId: string): Promise<boolean> {
  const db = getDb();
  const res = await db
    .prepare('DELETE FROM track_initiative_update_comments WHERE id = ? AND update_id = ? AND user_id = ?')
    .run(commentId, updateId, userId);
  if (!res.changes) return false;
  await db.prepare('DELETE FROM track_initiative_update_reactions WHERE target_id = ? AND update_id = ?').run(commentId, updateId);
  return true;
}

/**
 * Tick: recuerda al responsable los updates que tocan. Cada initiative se
 * reclama moviendo next_reminder_at al próximo turno (compare-and-set con el
 * valor leído), así dos corridas no mandan dos avisos. Si hubo un update dentro
 * del período, no avisa.
 */
export async function runInitiativeUpdateReminders(opts: { now?: Date; limit?: number } = {}): Promise<number> {
  const now = opts.now ?? new Date();
  const db = getDb();
  const { scheduleInitiativeReminder } = await import('./track-initiatives');
  const due = (await db
    .prepare(
      `SELECT * FROM track_initiatives WHERE next_reminder_at IS NOT NULL AND next_reminder_at <= ?
       ORDER BY next_reminder_at ASC LIMIT ?`,
    )
    .all(now.toISOString(), Math.min(Math.max(opts.limit ?? 200, 1), 1000))) as TrackInitiativeRow[];
  let sent = 0;
  for (const row of due) {
    const claimed = await db
      .prepare('UPDATE track_initiatives SET next_reminder_at = NULL, reminder_claimed_at = ? WHERE id = ? AND next_reminder_at = ?')
      .run(now.toISOString(), row.id, row.next_reminder_at);
    if (!claimed.changes) continue;
    await scheduleInitiativeReminder(row.id, new Date(now.getTime() + 60_000));
    if (row.status !== 'active' || !row.lead_id || row.update_cadence === 'off') continue;
    const windowStart = new Date(now.getTime() - (cadenceDays(row.update_cadence) - 1) * 86_400_000).toISOString();
    const recent = await db.prepare('SELECT id FROM track_initiative_updates WHERE initiative_id = ? AND created_at >= ? LIMIT 1').get(row.id, windowStart);
    if (recent) continue;
    await createNotification({
      userId: row.lead_id,
      type: 'track_reminder',
      title: `Time to post an update on ${row.name}`,
      href: `/app/track/initiatives/${row.id}#updates`,
      sourceType: 'track_initiative',
      sourceId: row.id,
      meta: { initiativeName: row.name, kind: 'reminder' },
    }).catch(() => undefined);
    sent++;
  }
  return sent;
}
