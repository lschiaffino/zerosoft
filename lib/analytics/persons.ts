/**
 * Personas de Analytics: lista con búsqueda (por distinct_id, email, nombre u
 * otra propiedad), detalle con su línea de tiempo y borrado (con todos sus
 * eventos y sesiones). Server-only.
 */
import { getDb } from '../db';
import { likeContains } from '../track-views';
import { filtersSql, type Arg } from './sql-build';
import { cohortSqlFor } from './cohort-refs';
import { toLiveEvent } from './query';
import { deleteRecordingsOf } from './replay';
import { cohortDefinitionSchema, type CohortDefinition, type LiveEvent, type PersonRow, type PropertyFilter } from './types';

type Row = Record<string, unknown>;

function props(raw: unknown): Record<string, unknown> {
  try {
    const v = JSON.parse(String(raw ?? '{}'));
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  } catch {
    return {};
  }
}

function toPerson(r: Row): PersonRow {
  return {
    id: String(r.id),
    distinctIds: r.ids ? String(r.ids).split('\u0001').filter(Boolean) : [],
    properties: props(r.properties),
    isIdentified: Number(r.is_identified) === 1,
    createdAt: Number(r.created_at),
    lastSeen: Number(r.last_seen),
  };
}

const IDS = `(SELECT group_concat(distinct_id, char(1)) FROM (SELECT distinct_id FROM analytics_person_ids WHERE project_id = p.project_id AND person_id = p.id LIMIT 20)) AS ids`;

export interface PersonsQuery {
  q?: string | null;
  cohort?: CohortDefinition | null;
  cohortId?: string | null;
  ids?: string[] | null;
  limit?: number;
  offset?: number;
}

export async function listPersons(projectId: string, opts: PersonsQuery = {}, now = Date.now()): Promise<{ persons: PersonRow[]; hasMore: boolean }> {
  const limit = Math.min(Math.max(opts.limit ?? 50, 1), 200);
  const parts = ['p.project_id = ?'];
  const args: Arg[] = [projectId];
  const q = opts.q?.trim();
  if (q) {
    parts.push(
      `(p.properties LIKE ? ESCAPE '\\' OR EXISTS (SELECT 1 FROM analytics_person_ids s WHERE s.project_id = p.project_id AND s.person_id = p.id AND s.distinct_id LIKE ? ESCAPE '\\'))`,
    );
    args.push(likeContains(q), likeContains(q));
  }
  if (opts.cohort) {
    const sub = await cohortSqlFor(projectId, opts.cohort, now, opts.cohortId ?? undefined);
    parts.push(`p.id IN (${sub.sql})`);
    args.push(...sub.args);
  }
  if (opts.ids) {
    const ids = opts.ids.slice(0, 200);
    if (!ids.length) return { persons: [], hasMore: false };
    parts.push(`p.id IN (${ids.map(() => '?').join(',')})`);
    args.push(...ids);
  }
  // Una lista de ids llega ya ordenada (por ejemplo, los de más eventos de un punto primero): se respeta ese orden.
  const order = opts.ids?.length ? { sql: "instr(?, ',' || p.id || ','), ", args: [`,${opts.ids.slice(0, 200).join(',')},`] } : { sql: '', args: [] };
  const rows = (await getDb()
    .prepare(`SELECT p.*, ${IDS} FROM analytics_persons p WHERE ${parts.join(' AND ')} ORDER BY ${order.sql}p.last_seen DESC, p.id LIMIT ? OFFSET ?`)
    .all(...args, ...order.args, limit + 1, Math.max(0, opts.offset ?? 0))) as Row[];
  return { persons: rows.slice(0, limit).map(toPerson), hasMore: rows.length > limit };
}

export async function countPersons(projectId: string, cohort: CohortDefinition, now = Date.now(), cohortId?: string): Promise<number> {
  const sub = await cohortSqlFor(projectId, cohort, now, cohortId);
  const row = (await getDb().prepare(`SELECT COUNT(*) AS n FROM (${sub.sql})`).get(...sub.args)) as { n: number } | undefined;
  return Number(row?.n ?? 0);
}

/** Cohortes que se miran por persona: cada una es una consulta. */
export const PERSON_COHORTS_CHECKED = 100;

export interface PersonCohort {
  id: string;
  name: string;
  static: boolean;
}

/**
 * Cohortes del proyecto en las que está la persona hoy: las estáticas por su
 * lista y las dinámicas evaluando su definición ahora. Se miran las primeras
 * PERSON_COHORTS_CHECKED por nombre; `truncated` avisa si había más.
 */
export async function personCohorts(projectId: string, personId: string, now = Date.now()): Promise<{ cohorts: PersonCohort[]; truncated: boolean }> {
  const db = getDb();
  const rows = (await db
    .prepare('SELECT id, name, definition FROM analytics_cohorts WHERE project_id = ? ORDER BY name COLLATE NOCASE, id LIMIT ?')
    .all(projectId, PERSON_COHORTS_CHECKED + 1)) as Array<{ id: string; name: string; definition: string }>;
  const cohorts: PersonCohort[] = [];
  const defs = new Map<string, CohortDefinition>();
  for (const r of rows) {
    try {
      const def = cohortDefinitionSchema.safeParse(JSON.parse(String(r.definition ?? '{}')));
      if (def.success) defs.set(String(r.id), def.data);
    } catch {
      // Una definición rota no entra.
    }
  }
  for (const r of rows.slice(0, PERSON_COHORTS_CHECKED)) {
    const def = defs.get(String(r.id));
    if (!def) continue;
    // Las cohortes de adentro salen del mismo mapa: no se vuelven a leer.
    const sub = await cohortSqlFor(projectId, def, now, r.id, defs);
    const hit = await db.prepare(`SELECT 1 AS ok WHERE ? IN (${sub.sql})`).get(personId, ...sub.args);
    if (hit) cohorts.push({ id: String(r.id), name: String(r.name), static: def.type === 'static' });
  }
  return { cohorts, truncated: rows.length > PERSON_COHORTS_CHECKED };
}

export async function getPerson(projectId: string, id: string): Promise<PersonRow | null> {
  const r = (await getDb().prepare(`SELECT p.*, ${IDS} FROM analytics_persons p WHERE p.id = ? AND p.project_id = ?`).get(id, projectId)) as Row | undefined;
  return r ? toPerson(r) : null;
}

/** Persona de un distinct_id (para el endpoint de borrado por key secreta). */
export async function personIdByDistinctId(projectId: string, distinctId: string): Promise<string | null> {
  const r = (await getDb()
    .prepare('SELECT person_id FROM analytics_person_ids WHERE project_id = ? AND distinct_id = ?')
    .get(projectId, distinctId)) as { person_id: string } | undefined;
  return r?.person_id ?? null;
}

/** Eventos de la persona (todos sus distinct_ids), lo más nuevo primero. */
/**
 * Filtros de la línea de tiempo de una persona: nombre exacto del evento, texto
 * en el evento, la ruta o la URL, y propiedades del evento (AND, como en Actividad).
 */
export interface PersonEventsFilter {
  before?: number | null;
  limit?: number;
  event?: string | null;
  q?: string | null;
  filters?: ReadonlyArray<Pick<PropertyFilter, 'key' | 'op' | 'value' | 'type'>>;
}

export async function personEvents(projectId: string, personId: string, opts: PersonEventsFilter = {}): Promise<LiveEvent[]> {
  const limit = Math.min(Math.max(opts.limit ?? 100, 1), 500);
  const parts: string[] = [];
  const args: Arg[] = [projectId, projectId, personId];
  if (opts.before) {
    parts.push('AND e.ts < ?');
    args.push(opts.before);
  }
  const event = opts.event?.trim().slice(0, 200);
  if (event) {
    parts.push('AND e.event = ?');
    args.push(event);
  }
  const q = opts.q?.trim().slice(0, 200);
  if (q) {
    parts.push(`AND (e.event LIKE ? ESCAPE '\\' OR COALESCE(e.pathname, '') LIKE ? ESCAPE '\\' OR COALESCE(e.url, '') LIKE ? ESCAPE '\\')`);
    args.push(likeContains(q), likeContains(q), likeContains(q));
  }
  // Solo propiedades del evento: las de la persona son las mismas en toda su línea de tiempo.
  const f = filtersSql((opts.filters ?? []).filter((x) => (x.type ?? 'event') === 'event'));
  if (f.sql) {
    parts.push(`AND (${f.sql})`);
    args.push(...f.args);
  }
  args.push(limit);
  const rows = (await getDb()
    .prepare(
      `SELECT e.id, e.event, e.distinct_id, e.ts, e.url, e.pathname, e.browser, e.os, e.device, e.country, e.properties FROM analytics_events e
       WHERE e.project_id = ? AND e.distinct_id IN (SELECT distinct_id FROM analytics_person_ids WHERE project_id = ? AND person_id = ?)
       ${parts.join(' ')} ORDER BY e.ts DESC LIMIT ?`,
    )
    .all(...args)) as Row[];
  return rows.map(toLiveEvent);
}

/** Los eventos que mandó la persona, con cuántas veces (los 50 más frecuentes), para el filtro de su línea de tiempo. */
export async function personEventNames(projectId: string, personId: string): Promise<Array<{ event: string; count: number }>> {
  const rows = (await getDb()
    .prepare(
      `SELECT event, COUNT(*) AS n FROM analytics_events
       WHERE project_id = ? AND distinct_id IN (SELECT distinct_id FROM analytics_person_ids WHERE project_id = ? AND person_id = ?)
       GROUP BY event ORDER BY n DESC, event ASC LIMIT 50`,
    )
    .all(projectId, projectId, personId)) as Row[];
  return rows.map((r) => ({ event: String(r.event), count: Number(r.n) }));
}

/**
 * Borra la persona con sus eventos, sesiones y distinct_ids (privacidad: el
 * "delete person" de PostHog). Por tandas para no pasar el tiempo de la
 * función con una persona de muchos eventos; devuelve los eventos borrados.
 */
export async function deletePerson(projectId: string, personId: string): Promise<{ deleted: boolean; events: number }> {
  const db = getDb();
  const ids = ((await db
    .prepare('SELECT distinct_id FROM analytics_person_ids WHERE project_id = ? AND person_id = ?')
    .all(projectId, personId)) as Array<{ distinct_id: string }>).map((r) => r.distinct_id);
  const exists = await db.prepare('SELECT 1 AS x FROM analytics_persons WHERE id = ? AND project_id = ?').get(personId, projectId);
  if (!exists && !ids.length) return { deleted: false, events: 0 };
  let events = 0;
  for (let i = 0; i < ids.length; i += 50) {
    const chunk = ids.slice(i, i + 50);
    const marks = chunk.map(() => '?').join(',');
    for (let round = 0; round < 200; round++) {
      const res = await db
        .prepare(`DELETE FROM analytics_events WHERE id IN (SELECT id FROM analytics_events WHERE project_id = ? AND distinct_id IN (${marks}) LIMIT 5000)`)
        .run(projectId, ...chunk);
      events += res.changes;
      if (res.changes < 5000) break;
    }
    await db.prepare(`DELETE FROM analytics_sessions WHERE project_id = ? AND distinct_id IN (${marks})`).run(projectId, ...chunk);
    await deleteRecordingsOf(projectId, chunk);
  }
  await db.prepare('DELETE FROM analytics_person_ids WHERE project_id = ? AND person_id = ?').run(projectId, personId);
  await db.prepare('DELETE FROM analytics_persons WHERE id = ? AND project_id = ?').run(personId, projectId);
  return { deleted: true, events };
}
