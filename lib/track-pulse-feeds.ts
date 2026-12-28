/**
 * Track › Updates: feeds propios (los "custom feeds" del Pulse de Linear). Cada persona arma, en el workspace en el
 * que está, feeds con los updates de los equipos, projects e iniciativas que elige: un update entra si su project es
 * uno de los elegidos, está vinculado a uno de los equipos o es parte de una de las iniciativas; los de iniciativas,
 * si la iniciativa es una de las elegidas. Son de la persona (nadie más los ve) y del workspace (en otro no aparecen).
 *
 * Al guardar solo quedan los equipos, projects e iniciativas que la persona ve hoy en ese workspace. Al leer el feed,
 * el filtro corre dentro de listPulse con el alcance del workspace: algo que ya no es del workspace no aparece.
 * Server-only.
 */
import { z } from 'zod';
import { getDb } from './db';
import { scopeWhere, type WorkspaceScope } from './track-plans';
import { listProjects } from './track-data';
import { currentTrackVia, runAsTrackViewer } from './track-access';

/** Feeds por persona y workspace. */
export const PULSE_FEEDS_MAX = 20;
/** Equipos, projects o iniciativas por feed (de cada uno). */
export const PULSE_FEED_SOURCES_MAX = 50;
export const PULSE_FEED_NAME_MAX = 60;

const sourceIds = z.array(z.string().min(1).max(64)).max(PULSE_FEED_SOURCES_MAX * 2).default([]);
/** Lo que llega al crear o editar un feed (las fuentes se limpian después contra lo que la persona ve). */
export const pulseFeedSchema = z.object({
  name: z.string().trim().min(1).max(PULSE_FEED_NAME_MAX),
  teams: sourceIds,
  plans: sourceIds,
  initiatives: sourceIds,
});

export interface PulseFeedFilter {
  teams: string[];
  plans: string[];
  initiatives: string[];
}

export interface PulseFeed extends PulseFeedFilter {
  id: string;
  name: string;
  created_at: string;
  updated_at: string;
}

export interface PulseFeedOptions {
  teams: Array<{ id: string; name: string }>;
  plans: Array<{ id: string; name: string }>;
  initiatives: Array<{ id: string; name: string }>;
}

interface FeedRow {
  id: string;
  name: string;
  teams: string;
  plans: string;
  initiatives: string;
  created_at: string;
  updated_at: string;
}

function ids(raw: string): string[] {
  try {
    const v = JSON.parse(raw) as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function toFeed(r: FeedRow): PulseFeed {
  return { id: r.id, name: r.name, teams: ids(r.teams), plans: ids(r.plans), initiatives: ids(r.initiatives), created_at: r.created_at, updated_at: r.updated_at };
}

/** Clave del workspace (la misma que la del resumen de updates: `<team>:<dueño>`). */
function keyOf(scope: WorkspaceScope): string {
  return `${scope.teamId ?? ''}:${scope.ownerId}`;
}

export async function listPulseFeeds(scope: WorkspaceScope, userId: string): Promise<PulseFeed[]> {
  const rows = (await getDb()
    .prepare('SELECT id, name, teams, plans, initiatives, created_at, updated_at FROM track_pulse_feeds WHERE user_id = ? AND workspace_key = ? ORDER BY created_at, id')
    .all(userId, keyOf(scope))) as FeedRow[];
  return rows.map(toFeed);
}

export async function getPulseFeed(scope: WorkspaceScope, userId: string, id: string): Promise<PulseFeed | null> {
  const row = (await getDb()
    .prepare('SELECT id, name, teams, plans, initiatives, created_at, updated_at FROM track_pulse_feeds WHERE id = ? AND user_id = ? AND workspace_key = ?')
    .get(id, userId, keyOf(scope))) as FeedRow | undefined;
  return row ? toFeed(row) : null;
}

/**
 * Lo que se puede elegir: los equipos que la persona ve (los privados, solo si es parte), y los projects e
 * iniciativas del workspace (sin los archivados).
 */
export async function pulseFeedOptions(scope: WorkspaceScope, viewerId: string): Promise<PulseFeedOptions> {
  const db = getDb();
  // Los equipos como los ve la persona (un equipo privado, solo si es parte).
  const teams = (await runAsTrackViewer(viewerId, () => listProjects(scope.teamId, scope.ownerId, { pageSize: 100 }), currentTrackVia())).rows
    .filter((p) => p.status !== 'archived')
    .map((p) => ({ id: p.id, name: p.name }));
  const sp = scopeWhere(scope, 'p');
  const plans = (await db
    .prepare(`SELECT p.id, p.name FROM track_plans p WHERE ${sp.where} AND p.archived_at IS NULL ORDER BY p.name COLLATE NOCASE LIMIT 500`)
    .all(sp.arg)) as Array<{ id: string; name: string }>;
  const si = scopeWhere(scope, 'i');
  const initiatives = (await db
    .prepare(`SELECT i.id, i.name FROM track_initiatives i WHERE ${si.where} ORDER BY i.name COLLATE NOCASE LIMIT 500`)
    .all(si.arg)) as Array<{ id: string; name: string }>;
  return { teams, plans, initiatives };
}

export type FeedInput = { name: string } & PulseFeedFilter;
export type FeedResult = { ok: true; feed: PulseFeed } | { ok: false; error: 'invalid_input' | 'not_found' | 'too_many' };

/** Nombre y fuentes limpias: solo lo que la persona puede elegir hoy en ese workspace, sin repetidos. */
async function clean(scope: WorkspaceScope, viewerId: string, input: FeedInput): Promise<(FeedInput & { empty: boolean }) | null> {
  const name = input.name.trim().slice(0, PULSE_FEED_NAME_MAX);
  if (!name) return null;
  const opts = await pulseFeedOptions(scope, viewerId);
  const keep = (wanted: string[], allowed: Array<{ id: string }>) => {
    const ok = new Set(allowed.map((a) => a.id));
    return [...new Set(wanted)].filter((id) => ok.has(id)).slice(0, PULSE_FEED_SOURCES_MAX);
  };
  const teams = keep(input.teams, opts.teams);
  const plans = keep(input.plans, opts.plans);
  const initiatives = keep(input.initiatives, opts.initiatives);
  return { name, teams, plans, initiatives, empty: !teams.length && !plans.length && !initiatives.length };
}

export async function createPulseFeed(scope: WorkspaceScope, userId: string, input: FeedInput, now = new Date()): Promise<FeedResult> {
  const c = await clean(scope, userId, input);
  if (!c || c.empty) return { ok: false, error: 'invalid_input' };
  const db = getDb();
  const id = crypto.randomUUID();
  const at = now.toISOString();
  // Tope por persona y workspace en la misma sentencia (dos altas a la vez no lo pasan).
  const res = await db
    .prepare(
      `INSERT INTO track_pulse_feeds (id, user_id, workspace_key, name, teams, plans, initiatives, created_at, updated_at)
       SELECT ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE (SELECT COUNT(*) FROM track_pulse_feeds WHERE user_id = ? AND workspace_key = ?) < ?`,
    )
    .run(id, userId, keyOf(scope), c.name, JSON.stringify(c.teams), JSON.stringify(c.plans), JSON.stringify(c.initiatives), at, at, userId, keyOf(scope), PULSE_FEEDS_MAX);
  if (!res.changes) return { ok: false, error: 'too_many' };
  return { ok: true, feed: (await getPulseFeed(scope, userId, id))! };
}

export async function updatePulseFeed(scope: WorkspaceScope, userId: string, id: string, input: FeedInput, now = new Date()): Promise<FeedResult> {
  if (!(await getPulseFeed(scope, userId, id))) return { ok: false, error: 'not_found' };
  const c = await clean(scope, userId, input);
  if (!c || c.empty) return { ok: false, error: 'invalid_input' };
  await getDb()
    .prepare('UPDATE track_pulse_feeds SET name = ?, teams = ?, plans = ?, initiatives = ?, updated_at = ? WHERE id = ? AND user_id = ? AND workspace_key = ?')
    .run(c.name, JSON.stringify(c.teams), JSON.stringify(c.plans), JSON.stringify(c.initiatives), now.toISOString(), id, userId, keyOf(scope));
  return { ok: true, feed: (await getPulseFeed(scope, userId, id))! };
}

export async function deletePulseFeed(scope: WorkspaceScope, userId: string, id: string): Promise<boolean> {
  const res = await getDb().prepare('DELETE FROM track_pulse_feeds WHERE id = ? AND user_id = ? AND workspace_key = ?').run(id, userId, keyOf(scope));
  return res.changes > 0;
}
