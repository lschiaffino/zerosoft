/**
 * Lo que la persona crea en Analytics, por proyecto: insights guardados,
 * tableros, cohortes y feature flags. Todo se busca por (project_id, id): el
 * proyecto ya se validó contra el workspace en la ruta. Server-only.
 */
import { normalizeSettings, transferTile, type TileRef } from './dashboard-core';
import { templateContent, type DashboardTemplate } from './dashboard-templates';
import { nanoid } from 'nanoid';
import { getDb } from '../db';
import { likeContains } from '../track-views';
import {
  ACTION_PREFIX,
  cohortDefinitionSchema,
  insightQuerySchema,
  type ActionStep,
  type CohortDefinition,
  type CohortDto,
  type DashboardDto,
  type DashboardSettings,
  dashboardSettingsSchema,
  type FlagDto,
  type FlagInput,
  type InsightDto,
  type InsightQuery,
} from './types';
import { forgetFlagsCache } from './flags';

const now = () => new Date().toISOString();
const cleanName = (s: string, fallback: string) => s.trim().slice(0, 200) || fallback;

function parseJson<T>(raw: unknown, fallback: T): T {
  try {
    return JSON.parse(String(raw ?? '')) as T;
  } catch {
    return fallback;
  }
}

/** Acciones que aparecen en una lista de eventos, por id (para no leer la base si no hay ninguna). */
export type ActionMap = Map<string, { name: string; steps: ActionStep[] }>;

export async function loadActions(projectId: string, events: string[]): Promise<ActionMap> {
  const ids = [...new Set(events.filter((e) => e.startsWith(ACTION_PREFIX)).map((e) => e.slice(ACTION_PREFIX.length)))];
  const out: ActionMap = new Map();
  if (!ids.length) return out;
  const rows = (await getDb()
    .prepare(`SELECT id, name, steps FROM analytics_actions WHERE project_id = ? AND id IN (${ids.map(() => '?').join(',')})`)
    .all(projectId, ...ids)) as Array<{ id: string; name: string; steps: string }>;
  for (const r of rows) out.set(r.id, { name: r.name, steps: parseJson<ActionStep[]>(r.steps, []) });
  return out;
}

// ---------- Insights ----------

interface InsightRow {
  id: string;
  kind: string;
  name: string;
  description: string;
  query: string;
  created_at: string;
  updated_at: string;
}

function toInsight(r: InsightRow): InsightDto {
  const parsed = insightQuerySchema.safeParse(parseJson(r.query, {}));
  const query: InsightQuery = parsed.success ? parsed.data : insightQuerySchema.parse({ kind: 'trends', series: [{ event: '$pageview' }] });
  return { id: r.id, kind: query.kind, name: r.name, description: r.description, query, createdAt: r.created_at, updatedAt: r.updated_at };
}

export async function listInsights(projectId: string, q?: string): Promise<InsightDto[]> {
  const rows = q
    ? await getDb()
        .prepare(`SELECT * FROM analytics_insights WHERE project_id = ? AND name LIKE ? ESCAPE '\\' ORDER BY updated_at DESC LIMIT 200`)
        .all(projectId, likeContains(q))
    : await getDb().prepare('SELECT * FROM analytics_insights WHERE project_id = ? ORDER BY updated_at DESC LIMIT 500').all(projectId);
  return (rows as unknown as InsightRow[]).map(toInsight);
}

/** Un insight en la lista de guardados: lo justo para buscar y filtrar por tipo y autor. */
export interface InsightLibraryItem {
  id: string;
  name: string;
  kind: InsightQuery['kind'];
  createdBy: string | null;
  creatorName: string | null;
  updatedAt: string;
}

/**
 * Insights guardados del proyecto con el nombre de quien los creó (o su email si
 * no tiene nombre), los más recientes primero. El tipo sale de la consulta
 * guardada, igual que en `toInsight`.
 */
export async function listInsightLibrary(projectId: string): Promise<InsightLibraryItem[]> {
  const rows = (await getDb()
    .prepare(
      `SELECT i.id, i.name, i.query, i.created_by, i.updated_at, COALESCE(NULLIF(u.name, ''), u.email) AS creator_name
       FROM analytics_insights i LEFT JOIN users u ON u.id = i.created_by
       WHERE i.project_id = ? ORDER BY i.updated_at DESC LIMIT 500`,
    )
    .all(projectId)) as Array<{ id: string; name: string; query: string; created_by: string | null; updated_at: string; creator_name: string | null }>;
  return rows.map((r) => {
    const parsed = insightQuerySchema.safeParse(parseJson(r.query, {}));
    return {
      id: r.id,
      name: r.name,
      kind: parsed.success ? parsed.data.kind : 'trends',
      createdBy: r.created_by,
      creatorName: r.created_by ? (r.creator_name ?? null) : null,
      updatedAt: r.updated_at,
    };
  });
}

export async function getInsight(projectId: string, id: string): Promise<InsightDto | null> {
  const r = (await getDb().prepare('SELECT * FROM analytics_insights WHERE id = ? AND project_id = ?').get(id, projectId)) as InsightRow | undefined;
  return r ? toInsight(r) : null;
}

export async function createInsight(projectId: string, personId: string, input: { name: string; description?: string; query: InsightQuery }): Promise<InsightDto> {
  const id = `ai_${nanoid(12)}`;
  const ts = now();
  await getDb()
    .prepare('INSERT INTO analytics_insights (id, project_id, kind, name, description, query, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(id, projectId, input.query.kind, cleanName(input.name, 'Untitled insight'), (input.description ?? '').slice(0, 2000), JSON.stringify(input.query), personId, ts, ts);
  return (await getInsight(projectId, id))!;
}

export async function updateInsight(
  projectId: string,
  id: string,
  patch: { name?: string; description?: string; query?: InsightQuery },
): Promise<InsightDto | null> {
  const cur = await getInsight(projectId, id);
  if (!cur) return null;
  const query = patch.query ?? cur.query;
  await getDb()
    .prepare('UPDATE analytics_insights SET name = ?, description = ?, kind = ?, query = ?, updated_at = ? WHERE id = ? AND project_id = ?')
    .run(
      patch.name !== undefined ? cleanName(patch.name, cur.name) : cur.name,
      patch.description !== undefined ? patch.description.slice(0, 2000) : cur.description,
      query.kind,
      JSON.stringify(query),
      now(),
      id,
      projectId,
    );
  return getInsight(projectId, id);
}

export async function deleteInsight(projectId: string, id: string): Promise<boolean> {
  const res = await getDb().prepare('DELETE FROM analytics_insights WHERE id = ? AND project_id = ?').run(id, projectId);
  return res.changes > 0;
}

// ---------- Tableros ----------

interface DashboardRow {
  id: string;
  name: string;
  description: string;
  created_at: string;
  updated_at: string;
  items: string | null;
  settings?: string | null;
}

function parseDashboardSettings(raw: string | null | undefined): DashboardSettings {
  try {
    const parsed = dashboardSettingsSchema.safeParse(JSON.parse(raw || '{}'));
    return parsed.success ? parsed.data : normalizeSettings(null);
  } catch {
    return normalizeSettings(null);
  }
}

function toDashboard(r: DashboardRow): DashboardDto {
  return {
    id: r.id,
    name: r.name,
    description: r.description,
    // "posición:id" separados por coma, en el orden del tablero.
    insightIds: r.items
      ? String(r.items)
          .split(',')
          .map((x) => x.split(':'))
          .filter((x) => x.length === 2 && x[1])
          .sort((a, b) => Number(a[0]) - Number(b[0]))
          .map((x) => x[1])
      : [],
    settings: parseDashboardSettings(r.settings),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

const DASHBOARD_SELECT = `SELECT d.*, (SELECT group_concat(i.position || ':' || i.insight_id) FROM analytics_dashboard_items i WHERE i.dashboard_id = d.id) AS items
  FROM analytics_dashboards d`;

export async function listDashboards(projectId: string, q?: string): Promise<DashboardDto[]> {
  const rows = q
    ? await getDb().prepare(`${DASHBOARD_SELECT} WHERE d.project_id = ? AND d.name LIKE ? ESCAPE '\\' ORDER BY d.name LIMIT 200`).all(projectId, likeContains(q))
    : await getDb().prepare(`${DASHBOARD_SELECT} WHERE d.project_id = ? ORDER BY d.name COLLATE NOCASE LIMIT 500`).all(projectId);
  return (rows as unknown as DashboardRow[]).map(toDashboard);
}

export async function getDashboard(projectId: string, id: string): Promise<DashboardDto | null> {
  const r = (await getDb().prepare(`${DASHBOARD_SELECT} WHERE d.id = ? AND d.project_id = ?`).get(id, projectId)) as DashboardRow | undefined;
  return r ? toDashboard(r) : null;
}

export async function createDashboard(projectId: string, personId: string, input: { name: string; description?: string }): Promise<DashboardDto> {
  const id = `ad_${nanoid(12)}`;
  const ts = now();
  await getDb()
    .prepare('INSERT INTO analytics_dashboards (id, project_id, name, description, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(id, projectId, cleanName(input.name, 'Untitled dashboard'), (input.description ?? '').slice(0, 2000), personId, ts, ts);
  return (await getDashboard(projectId, id))!;
}

export async function updateDashboard(projectId: string, id: string, patch: { name?: string; description?: string; insightIds?: string[]; settings?: DashboardSettings }): Promise<DashboardDto | null> {
  const cur = await getDashboard(projectId, id);
  if (!cur) return null;
  const db = getDb();
  await db
    .prepare('UPDATE analytics_dashboards SET name = ?, description = ?, settings = ?, updated_at = ? WHERE id = ? AND project_id = ?')
    .run(
      patch.name !== undefined ? cleanName(patch.name, cur.name) : cur.name,
      patch.description !== undefined ? patch.description.slice(0, 2000) : cur.description,
      JSON.stringify(patch.settings ?? cur.settings),
      now(),
      id,
      projectId,
    );
  if (patch.insightIds) {
    // Solo insights del mismo proyecto, en el orden pedido.
    const valid = new Set((await listInsights(projectId)).map((i) => i.id));
    const ids = [...new Set(patch.insightIds)].filter((x) => valid.has(x)).slice(0, 50);
    await db.prepare('DELETE FROM analytics_dashboard_items WHERE dashboard_id = ?').run(id);
    for (const [i, insightId] of ids.entries()) {
      await db.prepare('INSERT INTO analytics_dashboard_items (dashboard_id, insight_id, position) VALUES (?, ?, ?)').run(id, insightId, i);
    }
  }
  return getDashboard(projectId, id);
}

/** Tope de insights por tablero (el mismo que recorta updateDashboard). */
export const DASHBOARD_MAX_INSIGHTS = 50;

/**
 * Pone o saca un insight de un tablero leyendo la lista del momento, así dos
 * cambios seguidos desde la pantalla del insight no se pisan. Agregar va al
 * final; si ya estaba, no se mueve. 'full' si el tablero ya tiene el tope.
 */
export async function setDashboardInsight(projectId: string, dashboardId: string, insightId: string, on: boolean): Promise<DashboardDto | 'full' | null> {
  const cur = await getDashboard(projectId, dashboardId);
  if (!cur || !(await getInsight(projectId, insightId))) return null;
  const has = cur.insightIds.includes(insightId);
  if (on === has) return cur;
  if (on && cur.insightIds.length >= DASHBOARD_MAX_INSIGHTS) return 'full';
  return updateDashboard(projectId, dashboardId, { insightIds: on ? [...cur.insightIds, insightId] : cur.insightIds.filter((x) => x !== insightId) });
}

/** Copia o mueve una tarjeta a otro tablero del mismo proyecto. */
export async function transferDashboardTile(projectId: string, fromId: string, toId: string, ref: TileRef, move: boolean): Promise<DashboardDto | null> {
  const from = await getDashboard(projectId, fromId);
  const to = await getDashboard(projectId, toId);
  if (!from || !to || fromId === toId) return null;
  const next = transferTile(from, to, ref, move, () => `at_${nanoid(10)}`);
  await updateDashboard(projectId, toId, next.to);
  if (move) await updateDashboard(projectId, fromId, next.from);
  return getDashboard(projectId, fromId);
}

/** Crea un tablero armado con sus insights. */
export async function createDashboardFromTemplate(projectId: string, personId: string, template: DashboardTemplate, locale: string): Promise<DashboardDto> {
  const content = templateContent(template, locale);
  const dashboard = await createDashboard(projectId, personId, { name: content.name });
  const ids: string[] = [];
  for (const i of content.insights) ids.push((await createInsight(projectId, personId, i)).id);
  return (await updateDashboard(projectId, dashboard.id, { insightIds: ids }))!;
}

export async function deleteDashboard(projectId: string, id: string): Promise<boolean> {
  const res = await getDb().prepare('DELETE FROM analytics_dashboards WHERE id = ? AND project_id = ?').run(id, projectId);
  return res.changes > 0;
}

// ---------- Cohortes ----------

interface CohortRow {
  id: string;
  name: string;
  definition: string;
  created_at: string;
  updated_at: string;
}

function toCohort(r: CohortRow): CohortDto {
  const parsed = cohortDefinitionSchema.safeParse(parseJson(r.definition, {}));
  return {
    id: r.id,
    name: r.name,
    definition: parsed.success ? parsed.data : { properties: [], behavior: null, groups: [], type: 'dynamic' },
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export async function listCohorts(projectId: string, q?: string): Promise<CohortDto[]> {
  const rows = q
    ? await getDb().prepare(`SELECT * FROM analytics_cohorts WHERE project_id = ? AND name LIKE ? ESCAPE '\\' ORDER BY name LIMIT 200`).all(projectId, likeContains(q))
    : await getDb().prepare('SELECT * FROM analytics_cohorts WHERE project_id = ? ORDER BY updated_at DESC LIMIT 500').all(projectId);
  return (rows as unknown as CohortRow[]).map(toCohort);
}

export async function getCohort(projectId: string, id: string): Promise<CohortDto | null> {
  const r = (await getDb().prepare('SELECT * FROM analytics_cohorts WHERE id = ? AND project_id = ?').get(id, projectId)) as CohortRow | undefined;
  return r ? toCohort(r) : null;
}

export async function createCohort(projectId: string, personId: string, input: { name: string; definition: CohortDefinition }): Promise<CohortDto> {
  const id = `ac_${nanoid(12)}`;
  const ts = now();
  await getDb()
    .prepare('INSERT INTO analytics_cohorts (id, project_id, name, definition, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(id, projectId, cleanName(input.name, 'Untitled cohort'), JSON.stringify(input.definition), personId, ts, ts);
  return (await getCohort(projectId, id))!;
}

export async function updateCohort(projectId: string, id: string, patch: { name?: string; definition?: CohortDefinition }): Promise<CohortDto | null> {
  const cur = await getCohort(projectId, id);
  if (!cur) return null;
  await getDb()
    .prepare('UPDATE analytics_cohorts SET name = ?, definition = ?, updated_at = ? WHERE id = ? AND project_id = ?')
    .run(patch.name !== undefined ? cleanName(patch.name, cur.name) : cur.name, JSON.stringify(patch.definition ?? cur.definition), now(), id, projectId);
  return getCohort(projectId, id);
}

export async function deleteCohort(projectId: string, id: string): Promise<boolean> {
  const res = await getDb().prepare('DELETE FROM analytics_cohorts WHERE id = ? AND project_id = ?').run(id, projectId);
  return res.changes > 0;
}

// ---------- Flags ----------

interface FlagRow {
  id: string;
  key: string;
  name: string;
  active: number;
  rollout: number;
  variants: string;
  conditions: string;
  groups: string;
  payloads: string;
  created_at: string;
  updated_at: string;
}

export function toFlag(r: FlagRow): FlagDto {
  return {
    id: r.id,
    key: r.key,
    name: r.name,
    active: Number(r.active) === 1,
    rollout: Number(r.rollout),
    variants: parseJson(r.variants, []),
    conditions: parseJson(r.conditions, []),
    groups: parseJson(r.groups, []),
    payloads: parseJson(r.payloads, {}),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export async function listFlags(projectId: string, q?: string): Promise<FlagDto[]> {
  const rows = q
    ? await getDb()
        .prepare(`SELECT * FROM analytics_flags WHERE project_id = ? AND (key LIKE ? ESCAPE '\\' OR name LIKE ? ESCAPE '\\') ORDER BY key LIMIT 200`)
        .all(projectId, likeContains(q), likeContains(q))
    : await getDb().prepare('SELECT * FROM analytics_flags WHERE project_id = ? ORDER BY updated_at DESC LIMIT 500').all(projectId);
  return (rows as unknown as FlagRow[]).map(toFlag);
}

export async function getFlag(projectId: string, id: string): Promise<FlagDto | null> {
  const r = (await getDb().prepare('SELECT * FROM analytics_flags WHERE id = ? AND project_id = ?').get(id, projectId)) as FlagRow | undefined;
  return r ? toFlag(r) : null;
}

export async function createFlag(projectId: string, personId: string, input: Omit<FlagInput, 'groups' | 'payloads'> & Partial<Pick<FlagInput, 'groups' | 'payloads'>>): Promise<FlagDto | 'duplicate_key'> {
  const id = `af_${nanoid(12)}`;
  const ts = now();
  try {
    await getDb()
      .prepare(
        `INSERT INTO analytics_flags (id, project_id, key, name, active, rollout, variants, conditions, groups, payloads, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(id, projectId, input.key, input.name, input.active ? 1 : 0, input.rollout, JSON.stringify(input.variants), JSON.stringify(input.conditions), JSON.stringify(input.groups ?? []), JSON.stringify(input.payloads ?? {}), personId, ts, ts);
  } catch (err) {
    if (/UNIQUE/i.test(String(err))) return 'duplicate_key';
    throw err;
  }
  forgetFlagsCache(projectId);
  return (await getFlag(projectId, id))!;
}

export async function updateFlag(projectId: string, id: string, patch: Partial<FlagInput>): Promise<FlagDto | null | 'duplicate_key'> {
  const cur = await getFlag(projectId, id);
  if (!cur) return null;
  const next = { ...cur, ...patch };
  try {
    await getDb()
      .prepare(
        `UPDATE analytics_flags SET key = ?, name = ?, active = ?, rollout = ?, variants = ?, conditions = ?, groups = ?, payloads = ?, updated_at = ? WHERE id = ? AND project_id = ?`,
      )
      .run(next.key, next.name, next.active ? 1 : 0, next.rollout, JSON.stringify(next.variants), JSON.stringify(next.conditions), JSON.stringify(next.groups), JSON.stringify(next.payloads), now(), id, projectId);
  } catch (err) {
    if (/UNIQUE/i.test(String(err))) return 'duplicate_key';
    throw err;
  }
  forgetFlagsCache(projectId);
  return getFlag(projectId, id);
}

export async function deleteFlag(projectId: string, id: string): Promise<boolean> {
  const res = await getDb().prepare('DELETE FROM analytics_flags WHERE id = ? AND project_id = ?').run(id, projectId);
  forgetFlagsCache(projectId);
  return res.changes > 0;
}
