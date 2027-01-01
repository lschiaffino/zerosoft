/**
 * CRM — visibilidad por owner y equipos de venta. Server-only.
 *
 * Setting del workspace para el rol member (admins y owner ven todo):
 *   'all'  → todos los registros
 *   'mine' → solo los registros cuyo owner es la persona
 *   'team' → los suyos + los de sus compañeros de equipo (crm_sales_teams) y
 *            los de los miembros de sus subequipos (lib/crm-team-tree.ts)
 *
 * Un "scope" es la lista de owners visibles (null = sin restricción). Los
 * listados, búsquedas, exports, reportes y la API v1 (la key actúa como la
 * persona que la creó) lo aplican con ownerScopeSql(); los GET de un registro
 * con canSeeOwner() (404 si no se ve, para no confirmar que existe).
 * Registros sin owner cuentan como del dueño del workspace (COALESCE).
 */
import { getDb, type CrmSalesTeamRow, type Db } from './db';
import { CrmRefError, isWorkspacePerson } from './crm-refs';
import { roleAtLeast, type TeamRole } from './teams';
import { accessRuleOf, canAccessPipeline } from './crm-pipeline-rules';
import { salesTeamParents, visibleSalesTeamIds, wouldCycle } from './crm-team-tree';
import { getPersonAccess } from './crm-member-access';

export const MEMBER_VISIBILITIES = ['all', 'mine', 'team'] as const;
export type MemberVisibility = (typeof MEMBER_VISIBILITIES)[number];

/**
 * null = ve todo; si no, ids de owners visibles. El array puede llevar dos
 * extras (no enumerables, los arma makeScope):
 * - allOwners: ve los registros de todos los owners (el setting 'all') y el
 *   alcance existe solo por los pipelines ocultos (abajo);
 * - hiddenPipelines: pipelines de deals limitados a otras personas o equipos
 *   (crm_pipelines.access_rule, lib/crm-pipeline-rules.ts → accessRuleOf).
 *   Sus deals no se ven en ningún lado: ownerScopeSql los descarta para
 *   cualquier tabla (por id, contra crm_deals), canSeeRecord/filterByScope
 *   por pipeline_id.
 * Para preguntar por un owner usar canSeeOwner/scopeHasOwner, no includes().
 */
export type OwnerScope = string[] | null;

type ScopeList = string[] & { allOwners?: boolean; hiddenPipelines?: readonly string[] };

/** Arma un alcance. 'all' sin pipelines ocultos = null (ve todo). */
export function makeScope(owners: readonly string[] | 'all', hiddenPipelines: readonly string[] = []): OwnerScope {
  if (owners === 'all' && !hiddenPipelines.length) return null;
  const list = (owners === 'all' ? [] : [...owners]) as ScopeList;
  if (owners === 'all') Object.defineProperty(list, 'allOwners', { value: true, enumerable: false });
  if (hiddenPipelines.length) {
    Object.defineProperty(list, 'hiddenPipelines', { value: Object.freeze([...new Set(hiddenPipelines)]), enumerable: false });
  }
  return list;
}

/** ¿El alcance limita por owner? (false si ve todo o si solo oculta pipelines). */
export function ownersRestricted(scope: OwnerScope | undefined): scope is string[] {
  return !!scope && !(scope as ScopeList).allOwners;
}

/** Pipelines de deals que quien mira no ve. */
export function hiddenPipelinesOf(scope: OwnerScope | undefined): readonly string[] {
  return (scope as ScopeList | null | undefined)?.hiddenPipelines ?? [];
}

/** ¿Quien mira ve este pipeline de deals? */
export function canSeePipeline(scope: OwnerScope | undefined, pipelineId: string | null | undefined): boolean {
  return !pipelineId || !hiddenPipelinesOf(scope).includes(pipelineId);
}

/** ¿Ve los registros de esta persona? (en vez de scope.includes(id)). */
export function scopeHasOwner(scope: OwnerScope | undefined, personId: string): boolean {
  return !ownersRestricted(scope) || scope.includes(personId);
}

export interface Viewer {
  /** Workspace (dueño). */
  workspaceId: string;
  /** Persona real que mira. */
  personId: string;
  role: TeamRole;
}

export function normalizeVisibility(v: unknown): MemberVisibility {
  return v === 'mine' || v === 'team' ? v : 'all';
}

export async function getMemberVisibility(workspaceId: string, db: Db = getDb()): Promise<MemberVisibility> {
  const row = (await db
    .prepare('SELECT member_visibility FROM crm_settings WHERE user_id = ?')
    .get(workspaceId)) as { member_visibility: string } | undefined;
  return normalizeVisibility(row?.member_visibility);
}

export async function setMemberVisibility(
  workspaceId: string,
  visibility: MemberVisibility,
  db: Db = getDb(),
): Promise<MemberVisibility> {
  const v = normalizeVisibility(visibility);
  await db
    .prepare(
      `INSERT INTO crm_settings (user_id, member_visibility, updated_at) VALUES (?, ?, datetime('now'))
       ON CONFLICT(user_id) DO UPDATE SET member_visibility = excluded.member_visibility, updated_at = excluded.updated_at`,
    )
    .run(workspaceId, v);
  return v;
}

/**
 * Personas cuyos registros ve con visibilidad "del equipo" (incluida ella):
 * los miembros de sus equipos y de todos sus subequipos, nunca los del equipo
 * padre ni los de equipos hermanos.
 */
export async function teammatesOf(workspaceId: string, personId: string, db: Db = getDb()): Promise<string[]> {
  const teams = await visibleSalesTeamIds(workspaceId, personId, db);
  if (!teams.length) return [personId];
  const rows = (await db
    .prepare(`SELECT DISTINCT person_id FROM crm_sales_team_members WHERE user_id = ? AND team_id IN (${teams.map(() => '?').join(',')})`)
    .all(workspaceId, ...teams)) as Array<{ person_id: string }>;
  return [...new Set([personId, ...rows.map((r) => r.person_id)])];
}

/** Equipos de venta de la persona. */
export async function salesTeamIdsOf(workspaceId: string, personId: string, db: Db = getDb()): Promise<string[]> {
  const rows = (await db
    .prepare('SELECT team_id FROM crm_sales_team_members WHERE user_id = ? AND person_id = ?')
    .all(workspaceId, personId)) as Array<{ team_id: string }>;
  return rows.map((r) => r.team_id);
}

/** Owners y admins ven todo: no cumplen la visibilidad ni el acceso a pipelines. */
export function seesEverything(viewer: Viewer): boolean {
  return roleAtLeast(viewer.role, 'admin') || viewer.personId === viewer.workspaceId;
}

/** Pipelines de deals limitados a otras personas o equipos, ni a un subequipo de los suyos (vacío para owners y admins). */
export async function hiddenPipelineIds(viewer: Viewer, db: Db = getDb()): Promise<string[]> {
  if (seesEverything(viewer)) return [];
  const rows = (await db
    .prepare("SELECT id, access_rule FROM crm_pipelines WHERE user_id = ? AND access_rule != ''")
    .all(viewer.workspaceId)) as Array<{ id: string; access_rule: string }>;
  if (!rows.length) return [];
  // Como HubSpot: un pipeline limitado a un subequipo también lo ven los equipos padre de ese subequipo
  // (sus equipos y todos los de abajo, lib/crm-team-tree.ts). Nunca sube: un subequipo no ve lo del padre.
  const teams = await visibleSalesTeamIds(viewer.workspaceId, viewer.personId, db);
  return rows.filter((r) => !canAccessPipeline(accessRuleOf(r), viewer.personId, teams)).map((r) => r.id);
}

/** Scope de un viewer. Admins/owner → null (todo); el nivel 'all' de la persona → null salvo pipelines ocultos. */
export async function ownerScopeFor(viewer: Viewer, db: Db = getDb()): Promise<OwnerScope> {
  if (seesEverything(viewer)) return null;
  // El nivel de la persona: su excepción (lib/crm-member-access.ts) o el de todos los members.
  const [{ visibility }, hidden] = await Promise.all([getPersonAccess(viewer.workspaceId, viewer.personId, db), hiddenPipelineIds(viewer, db)]);
  if (visibility === 'all') return makeScope('all', hidden);
  if (visibility === 'mine') return makeScope([viewer.personId], hidden);
  return makeScope(await teammatesOf(viewer.workspaceId, viewer.personId, db), hidden);
}

/** Scope de la sesión (usuario de lib/session.ts). */
export async function sessionScope(user: {
  id: string;
  role: TeamRole;
  actingUser?: { id: string } | null;
}): Promise<OwnerScope> {
  return ownerScopeFor({ workspaceId: user.id, personId: user.actingUser?.id ?? user.id, role: user.role });
}

/** Scope de una API key (actúa como la persona que la creó). */
export async function apiScope(auth: { user: { id: string }; personId: string; role: TeamRole }): Promise<OwnerScope> {
  return ownerScopeFor({ workspaceId: auth.user.id, personId: auth.personId, role: auth.role });
}

const marks = (n: number) => Array.from({ length: n }, () => '?').join(',');

/** `alias` (de cualquier tabla con id) no es un deal de un pipeline oculto. '' si no oculta ninguno. */
function hiddenPipelineSql(alias: string, scope: OwnerScope | undefined): { sql: string; args: string[] } {
  const hp = hiddenPipelinesOf(scope);
  if (!hp.length) return { sql: '', args: [] };
  return {
    sql: `${alias}.id NOT IN (SELECT hpd.id FROM crm_deals hpd WHERE hpd.pipeline_id IN (${marks(hp.length)}))`,
    args: [...hp],
  };
}

/** Solo el owner: '' si no limita por owner, '0' si no ve a nadie. */
function ownerOnlySql(alias: string, scope: OwnerScope | undefined): { sql: string; args: string[] } {
  if (!ownersRestricted(scope)) return { sql: '', args: [] };
  if (!scope.length) return { sql: '0', args: [] };
  return { sql: `COALESCE(${alias}.owner_id, ${alias}.user_id) IN (${marks(scope.length)})`, args: [...scope] };
}

function andAll(...conds: Array<{ sql: string; args: string[] }>): { sql: string; args: string[] } {
  const use = conds.filter((c) => c.sql);
  if (!use.length) return { sql: '', args: [] };
  if (use.length === 1) return use[0];
  return { sql: `(${use.map((c) => c.sql).join(' AND ')})`, args: use.flatMap((c) => c.args) };
}

/**
 * Condición SQL (sin AND inicial) para la fila `alias` dentro del scope: su
 * owner (`alias.owner_id`) y, si hay pipelines ocultos, que no sea un deal de
 * ellos (sirve con cualquier tabla con id: en las que no son deals no
 * descarta nada). '' si no restringe (null); '1' si el alcance existe pero no
 * limita nada de esto.
 */
export function ownerScopeSql(alias: string, scope: OwnerScope | undefined): { sql: string; args: string[] } {
  if (!scope) return { sql: '', args: [] };
  const c = andAll(ownerOnlySql(alias, scope), hiddenPipelineSql(alias, scope));
  return c.sql ? c : { sql: '1', args: [] };
}

/** ' AND <cond>' para agregar a un WHERE sobre `alias` (o una tabla sin alias); '' si no restringe. */
export function scopeAnd(alias: string, scope: OwnerScope | undefined): { sql: string; args: string[] } {
  const c = ownerScopeSql(alias, scope);
  return c.sql ? { sql: ` AND ${c.sql}`, args: c.args } : { sql: '', args: [] };
}

const SAFE_ID = /^[A-Za-z0-9_-]{1,80}$/;

/**
 * ownerScopeSql con los valores escritos en el SQL, para expresiones de
 * filtros que no llevan argumentos. '1' si no restringe. Un id raro (no
 * debería haber) deja la fila fuera.
 */
export function inlineScopeSql(alias: string, scope: OwnerScope | undefined): string {
  if (!scope) return '1';
  const quoted = (ids: readonly string[]) => (ids.every((id) => SAFE_ID.test(id)) ? ids.map((id) => `'${id}'`) : null);
  const parts: string[] = [];
  if (ownersRestricted(scope)) {
    const ids = quoted(scope.filter((id) => SAFE_ID.test(id)));
    parts.push(ids?.length ? `COALESCE(${alias}.owner_id, ${alias}.user_id) IN (${ids.join(',')})` : '0');
  }
  const hp = hiddenPipelinesOf(scope);
  if (hp.length) {
    const ids = quoted(hp);
    if (!ids) return '0';
    parts.push(`${alias}.id NOT IN (SELECT hpd.id FROM crm_deals hpd WHERE hpd.pipeline_id IN (${ids.join(',')}))`);
  }
  return parts.length ? `(${parts.join(' AND ')})` : '1';
}

/** ¿Se ve un registro con ese owner? (owner null = dueño del workspace). Para un deal, canSeeDeal. */
export function canSeeOwner(scope: OwnerScope | undefined, ownerId: string | null, workspaceId: string): boolean {
  return scopeHasOwner(scope, ownerId ?? workspaceId);
}

/** ¿Se ve este deal? Su owner y su pipeline. */
export function canSeeDeal(
  scope: OwnerScope | undefined,
  deal: { owner_id: string | null; pipeline_id?: string | null },
  workspaceId: string,
): boolean {
  return canSeeOwner(scope, deal.owner_id, workspaceId) && canSeePipeline(scope, deal.pipeline_id);
}

/** Filtra filas con owner_id por scope (y las que traen pipeline_id, los deals, por pipeline). */
export function filterByScope<T extends { owner_id: string | null; user_id: string }>(
  rows: T[],
  scope: OwnerScope | undefined,
): T[] {
  if (!scope) return rows;
  return rows.filter((r) => {
    const pipelineId = (r as { pipeline_id?: unknown }).pipeline_id;
    return canSeeOwner(scope, r.owner_id, r.user_id) && (typeof pipelineId !== 'string' || canSeePipeline(scope, pipelineId));
  });
}

/** Columnas de una actividad que la vinculan a un registro. */
const ACTIVITY_REF_COLUMNS = ['contact_id', 'company_id', 'deal_id', 'lead_id', 'ticket_id', 'object_record_id'] as const;

/**
 * Actividades visibles (tareas, notas, llamadas): si están vinculadas a
 * registros (contacto, empresa, deal, lead, ticket o registro de un objeto propio),
 * todos esos registros deben verse y ser del mismo workspace; si no tienen
 * registro, cuenta su owner. Es la única regla: el índice de Tareas, la ficha
 * de la tarea, el email diario, los recordatorios, el timeline y la API la usan
 * (en SQL con activityScopeSql, de a una con canSeeActivity).
 */
export function activityScopeSql(alias: string, scope: OwnerScope | undefined): { sql: string; args: string[] } {
  if (!scope) return { sql: '', args: [] };
  if (ownersRestricted(scope) && !scope.length) return { sql: '0', args: [] };
  const args: string[] = [];
  // Owner de `a` dentro del alcance ('1' si no limita por owner).
  const ownerIn = (a: string) => {
    const c = ownerOnlySql(a, scope);
    args.push(...c.args);
    return c.sql || '1';
  };
  const linked = (col: string, table: string, a: string) => {
    let cond = `${a}.id = ${alias}.${col} AND ${a}.user_id = ${alias}.user_id AND ${ownerIn(a)}`;
    if (table === 'crm_deals') {
      const hp = hiddenPipelineSql(a, scope);
      if (hp.sql) {
        cond += ` AND ${hp.sql}`;
        args.push(...hp.args);
      }
    }
    return `(${alias}.${col} IS NULL OR EXISTS (SELECT 1 FROM ${table} ${a} WHERE ${cond}))`;
  };
  const own = `(${ACTIVITY_REF_COLUMNS.map((c) => `${alias}.${c} IS NOT NULL`).join(' OR ')}
      OR ${ownerIn(alias)})`;
  const sql = `(
    ${own}
    AND ${linked('contact_id', 'crm_contacts', 'vsc')}
    AND ${linked('company_id', 'crm_companies', 'vsco')}
    AND ${linked('deal_id', 'crm_deals', 'vsd')}
    AND ${linked('lead_id', 'crm_leads', 'vsl')}
    AND ${linked('ticket_id', 'crm_tickets', 'vst')}
    AND ${linked('object_record_id', 'crm_object_records', 'vsor')}
  )`;
  return { sql, args };
}

/** Registros a los que apunta una actividad (los que falten cuentan como sin vínculo). */
export interface ActivityRefs {
  contact_id?: string | null;
  company_id?: string | null;
  deal_id?: string | null;
  lead_id?: string | null;
  ticket_id?: string | null;
  object_record_id?: string | null;
  owner_id?: string | null;
}

type RecordTable = 'crm_contacts' | 'crm_companies' | 'crm_deals';

/** ¿El viewer ve este registro? false también si no existe en el workspace. */
export async function canSeeRecord(
  workspaceId: string,
  table: RecordTable,
  id: string,
  scope: OwnerScope | undefined,
  db: Db = getDb(),
): Promise<boolean> {
  const cols = table === 'crm_deals' ? 'owner_id, pipeline_id' : 'owner_id';
  const row = (await db.prepare(`SELECT ${cols} FROM ${table} WHERE id = ? AND user_id = ?`).get(id, workspaceId)) as
    | { owner_id: string | null; pipeline_id?: string | null }
    | undefined;
  if (!row) return false;
  return canSeeDeal(scope, row, workspaceId);
}

/** Igual que canSeeRecord pero con el tipo de entidad ('contact' | 'company' | 'deal'). */
export async function canSeeEntity(
  workspaceId: string,
  entity: 'contact' | 'company' | 'deal',
  id: string,
  scope: OwnerScope | undefined,
): Promise<boolean> {
  if (!scope) return true;
  const table: RecordTable = entity === 'contact' ? 'crm_contacts' : entity === 'company' ? 'crm_companies' : 'crm_deals';
  return canSeeRecord(workspaceId, table, id, scope);
}

/**
 * ¿Ve una fila con owner (lead, ticket, registro de objeto propio)? false si no
 * existe en el workspace.
 */
export async function canSeeOwnedRow(
  workspaceId: string,
  table: 'crm_leads' | 'crm_tickets' | 'crm_object_records',
  id: string,
  scope: OwnerScope | undefined,
  db: Db = getDb(),
): Promise<boolean> {
  const row = (await db.prepare(`SELECT owner_id FROM ${table} WHERE id = ? AND user_id = ?`).get(id, workspaceId)) as
    | { owner_id: string | null }
    | undefined;
  if (!row) return false;
  return canSeeOwner(scope, row.owner_id, workspaceId);
}

/** ¿Ve todos los registros referenciados por una actividad? (misma regla que activityScopeSql) */
export async function canSeeActivityRefs(
  workspaceId: string,
  refs: ActivityRefs,
  scope: OwnerScope | undefined,
  db: Db = getDb(),
): Promise<boolean> {
  if (!scope) return true;
  if (refs.contact_id && !(await canSeeRecord(workspaceId, 'crm_contacts', refs.contact_id, scope, db))) return false;
  if (refs.company_id && !(await canSeeRecord(workspaceId, 'crm_companies', refs.company_id, scope, db))) return false;
  if (refs.deal_id && !(await canSeeRecord(workspaceId, 'crm_deals', refs.deal_id, scope, db))) return false;
  if (refs.lead_id && !(await canSeeOwnedRow(workspaceId, 'crm_leads', refs.lead_id, scope, db))) return false;
  if (refs.ticket_id && !(await canSeeOwnedRow(workspaceId, 'crm_tickets', refs.ticket_id, scope, db))) return false;
  if (refs.object_record_id && !(await canSeeOwnedRow(workspaceId, 'crm_object_records', refs.object_record_id, scope, db))) return false;
  if (!ACTIVITY_REF_COLUMNS.some((c) => refs[c])) return canSeeOwner(scope, refs.owner_id ?? null, workspaceId);
  return true;
}

/** Ids (del workspace) que el viewer ve; descarta el resto. Para acciones en lote. */
export async function visibleIds(
  workspaceId: string,
  table: RecordTable | 'crm_tickets' | 'crm_leads' | 'crm_object_records',
  ids: string[],
  scope: OwnerScope | undefined,
  db: Db = getDb(),
): Promise<string[]> {
  if (!scope) return ids;
  const unique = [...new Set(ids)];
  if (!unique.length) return [];
  const cond = ownerScopeSql('x', scope);
  const rows = (await db
    .prepare(
      `SELECT x.id FROM ${table} x WHERE x.user_id = ? AND x.id IN (${unique.map(() => '?').join(',')}) AND ${cond.sql}`,
    )
    .all(workspaceId, ...unique, ...cond.args)) as Array<{ id: string }>;
  const ok = new Set(rows.map((r) => r.id));
  return unique.filter((id) => ok.has(id));
}

/**
 * Lista de asociaciones de un registro (lib/crm-assoc → listAssociations) sin
 * los registros asociados que el viewer no ve.
 */
export async function scopeAssociationList<
  T extends {
    companies?: Array<{ id: string }>;
    contacts?: Array<{ id: string }>;
    deals?: Array<{ id: string }>;
    parent?: { id: string } | null;
    children?: Array<{ id: string }>;
  },
>(workspaceId: string, list: T, scope: OwnerScope | undefined, db: Db = getDb()): Promise<T> {
  if (!scope) return list;
  const keep = async <R extends { id: string }>(rows: R[] | undefined, table: RecordTable): Promise<R[] | undefined> => {
    if (!rows) return rows;
    const ok = new Set(await visibleIds(workspaceId, table, rows.map((r) => r.id), scope, db));
    return rows.filter((r) => ok.has(r.id));
  };
  const out: T = { ...list };
  if (list.companies) out.companies = await keep(list.companies, 'crm_companies');
  if (list.contacts) out.contacts = await keep(list.contacts, 'crm_contacts');
  if (list.deals) out.deals = await keep(list.deals, 'crm_deals');
  if (list.children) out.children = await keep(list.children, 'crm_companies');
  if (list.parent) {
    out.parent = (await canSeeRecord(workspaceId, 'crm_companies', list.parent.id, scope, db)) ? list.parent : null;
  }
  return out;
}

/** ¿El viewer ve ambos extremos de una asociación? */
export async function canSeeBoth(
  workspaceId: string,
  a: { fromType: 'contact' | 'company' | 'deal'; fromId: string; toType: 'contact' | 'company' | 'deal'; toId: string },
  scope: OwnerScope | undefined,
): Promise<boolean> {
  if (!scope) return true;
  return (
    (await canSeeEntity(workspaceId, a.fromType, a.fromId, scope)) &&
    (await canSeeEntity(workspaceId, a.toType, a.toId, scope))
  );
}

/** ¿El viewer ve este quote? Se ve si ve su deal. */
export async function canSeeQuote(
  workspaceId: string,
  quoteId: string,
  scope: OwnerScope | undefined,
  db: Db = getDb(),
): Promise<boolean> {
  const row = (await db.prepare('SELECT deal_id FROM crm_quotes WHERE id = ? AND user_id = ?').get(quoteId, workspaceId)) as
    | { deal_id: string }
    | undefined;
  if (!row) return false;
  return canSeeRecord(workspaceId, 'crm_deals', row.deal_id, scope, db);
}

/** Condición SQL: el deal `dealExpr` (columna) está dentro del scope. '' si no restringe. */
export function dealScopeSql(dealExpr: string, scope: OwnerScope | undefined): { sql: string; args: string[] } {
  if (!scope) return { sql: '', args: [] };
  const c = ownerScopeSql('vdq', scope);
  return {
    sql: `EXISTS (SELECT 1 FROM crm_deals vdq WHERE vdq.id = ${dealExpr} AND ${c.sql})`,
    args: c.args,
  };
}

/** ¿El viewer ve esta actividad? (false si no existe en el workspace). */
export async function canSeeActivity(
  workspaceId: string,
  id: string,
  scope: OwnerScope | undefined,
  db: Db = getDb(),
): Promise<boolean> {
  const row = (await db
    .prepare('SELECT contact_id, company_id, deal_id, lead_id, ticket_id, object_record_id, owner_id FROM crm_activities WHERE id = ? AND user_id = ?')
    .get(id, workspaceId)) as ActivityRefs | undefined;
  if (!row) return false;
  return canSeeActivityRefs(workspaceId, row, scope, db);
}

// ---------- Equipos de venta ----------

export interface SalesTeam extends CrmSalesTeamRow {
  members: string[];
  /** Equipo de venta padre (null = de primer nivel). Sus miembros ven lo de este equipo. */
  parentId: string | null;
  /**
   * Miembros para los que este es su equipo principal (como "Main team" de
   * HubSpot). Los demás miembros lo tienen de equipo extra: ven sus registros
   * pero no cuentan en los reportes por equipo.
   */
  primaryMembers: string[];
}

/**
 * Equipo principal de cada persona, puro: el elegido si sigue en ese equipo;
 * si no, el primero de los suyos en `memberships` (que vienen ordenados por
 * creación del equipo). Solo personas que están en algún equipo.
 */
export function resolvePrimaryTeams(
  memberships: ReadonlyArray<{ person_id: string; team_id: string }>,
  chosen: ReadonlyMap<string, string>,
): Map<string, string> {
  const teamsOf = new Map<string, string[]>();
  for (const m of memberships) {
    const list = teamsOf.get(m.person_id);
    if (list) list.push(m.team_id);
    else teamsOf.set(m.person_id, [m.team_id]);
  }
  const out = new Map<string, string>();
  for (const [person, teams] of teamsOf) {
    const pick = chosen.get(person);
    out.set(person, pick && teams.includes(pick) ? pick : teams[0]);
  }
  return out;
}

/** Equipos de cada persona, del más viejo al más nuevo (el orden decide el principal por defecto). */
async function membershipsByAge(workspaceId: string, db: Db): Promise<Array<{ person_id: string; team_id: string }>> {
  return (await db
    .prepare(
      `SELECT m.person_id, m.team_id FROM crm_sales_team_members m JOIN crm_sales_teams t ON t.id = m.team_id AND t.user_id = m.user_id
       WHERE m.user_id = ? ORDER BY t.created_at ASC, t.id ASC`,
    )
    .all(workspaceId)) as Array<{ person_id: string; team_id: string }>;
}

async function chosenPrimaryTeams(workspaceId: string, db: Db): Promise<Map<string, string>> {
  try {
    const rows = (await db.prepare('SELECT person_id, team_id FROM crm_sales_team_primary WHERE user_id = ?').all(workspaceId)) as Array<{
      person_id: string;
      team_id: string;
    }>;
    return new Map(rows.map((r) => [r.person_id, r.team_id]));
  } catch (err) {
    if (/no such table/i.test(String(err))) return new Map();
    throw err;
  }
}

/** Equipo principal de cada persona del workspace que está en algún equipo de venta. */
export async function primaryTeamMap(workspaceId: string, db: Db = getDb()): Promise<Map<string, string>> {
  return resolvePrimaryTeams(await membershipsByAge(workspaceId, db), await chosenPrimaryTeams(workspaceId, db));
}

/**
 * Hace de `teamId` el equipo principal de esas personas. Solo cuenta para
 * quien ya es miembro del equipo (las demás se ignoran). Devuelve a quiénes
 * se les cambió.
 */
export async function setPrimaryTeam(workspaceId: string, teamId: string, people: string[], db: Db = getDb()): Promise<string[]> {
  const members = new Set(
    ((await db
      .prepare('SELECT m.person_id FROM crm_sales_team_members m JOIN crm_sales_teams t ON t.id = m.team_id WHERE m.team_id = ? AND m.user_id = ? AND t.user_id = ?')
      .all(teamId, workspaceId, workspaceId)) as Array<{ person_id: string }>).map((r) => r.person_id),
  );
  const out: string[] = [];
  for (const person of [...new Set(people)]) {
    if (!members.has(person)) continue;
    await db
      .prepare(
        `INSERT INTO crm_sales_team_primary (user_id, person_id, team_id, updated_at) VALUES (?, ?, ?, datetime('now'))
         ON CONFLICT(user_id, person_id) DO UPDATE SET team_id = excluded.team_id, updated_at = excluded.updated_at`,
      )
      .run(workspaceId, person, teamId);
    out.push(person);
  }
  return out;
}

export async function listSalesTeams(workspaceId: string, db: Db = getDb()): Promise<SalesTeam[]> {
  const teams = (await db
    .prepare('SELECT * FROM crm_sales_teams WHERE user_id = ? ORDER BY name COLLATE NOCASE ASC')
    .all(workspaceId)) as CrmSalesTeamRow[];
  if (!teams.length) return [];
  const members = await membershipsByAge(workspaceId, db);
  const primary = resolvePrimaryTeams(members, await chosenPrimaryTeams(workspaceId, db));
  const parents = await salesTeamParents(workspaceId, db);
  return teams.map((t) => {
    const mine = members.filter((m) => m.team_id === t.id).map((m) => m.person_id);
    return {
      ...t,
      members: mine,
      parentId: parents.get(t.id) ?? null,
      primaryMembers: mine.filter((p) => primary.get(p) === t.id),
    };
  });
}

export async function getSalesTeam(workspaceId: string, id: string, db: Db = getDb()): Promise<SalesTeam | null> {
  return (await listSalesTeams(workspaceId, db)).find((t) => t.id === id) ?? null;
}

/** Deja solo personas del workspace (descarta ids ajenos). */
async function validPeople(workspaceId: string, ids: string[], db: Db): Promise<string[]> {
  const out: string[] = [];
  for (const id of [...new Set(ids)]) {
    if (await isWorkspacePerson(workspaceId, id, db)) out.push(id);
  }
  return out;
}

/** Error de una escritura de equipo de venta (padre inválido, demasiados niveles). */
export class SalesTeamError extends Error {
  constructor(public code: 'invalid_parent' | 'too_deep') {
    super(code);
  }
}

/**
 * El padre de un equipo de venta tiene que ser otro equipo de venta del
 * workspace, sin ciclos ni más niveles que el tope (lib/workspace-groups.ts).
 */
async function applySalesTeamParent(workspaceId: string, id: string, parentId: string | null, db: Db): Promise<void> {
  const { setGroupParent, WorkspaceGroupError } = await import('./workspace-groups');
  if (parentId) {
    const parents = await salesTeamParents(workspaceId, db);
    if (!parents.has(parentId) || wouldCycle(id, parentId, parents)) throw new SalesTeamError('invalid_parent');
  }
  try {
    await setGroupParent(workspaceId, id, parentId, db);
  } catch (err) {
    if (err instanceof WorkspaceGroupError) throw new SalesTeamError(err.code === 'too_deep' ? 'too_deep' : 'invalid_parent');
    throw err;
  }
}

export async function createSalesTeam(
  workspaceId: string,
  input: { name: string; members?: string[]; parentId?: string | null },
  db: Db = getDb(),
): Promise<SalesTeam> {
  if (input.parentId && !(await salesTeamParents(workspaceId, db)).has(input.parentId)) throw new SalesTeamError('invalid_parent');
  const id = crypto.randomUUID();
  await db
    .prepare('INSERT INTO crm_sales_teams (id, user_id, name) VALUES (?, ?, ?)')
    .run(id, workspaceId, input.name.trim().slice(0, 80));
  if (input.members) await setSalesTeamMembers(workspaceId, id, input.members, db);
  await syncWorkspaceGroup(workspaceId, id, db);
  if (input.parentId) {
    try {
      await applySalesTeamParent(workspaceId, id, input.parentId, db);
    } catch (err) {
      // Un padre inválido no deja el equipo creado a medias.
      await deleteSalesTeam(workspaceId, id, db);
      throw err;
    }
  }
  return (await getSalesTeam(workspaceId, id, db))!;
}

export async function updateSalesTeam(
  workspaceId: string,
  id: string,
  input: { name?: string; members?: string[]; parentId?: string | null; primaryFor?: string[] },
  db: Db = getDb(),
): Promise<SalesTeam | null> {
  const existing = await getSalesTeam(workspaceId, id, db);
  if (!existing) return null;
  // Primero el padre (lo único que puede fallar): sin cambios a medias. El equipo ya está en el directorio.
  if (input.parentId !== undefined) {
    await syncWorkspaceGroup(workspaceId, id, db);
    await applySalesTeamParent(workspaceId, id, input.parentId, db);
  }
  if (input.name !== undefined) {
    await db
      .prepare('UPDATE crm_sales_teams SET name = ? WHERE id = ? AND user_id = ?')
      .run(input.name.trim().slice(0, 80), id, workspaceId);
  }
  if (input.members) await setSalesTeamMembers(workspaceId, id, input.members, db);
  await syncWorkspaceGroup(workspaceId, id, db);
  // Después de los miembros: solo quien queda en el equipo lo puede tener de principal.
  if (input.primaryFor?.length) await setPrimaryTeam(workspaceId, id, input.primaryFor, db);
  return getSalesTeam(workspaceId, id, db);
}

export async function setSalesTeamMembers(
  workspaceId: string,
  teamId: string,
  members: string[],
  db: Db = getDb(),
): Promise<string[]> {
  const people = await validPeople(workspaceId, members, db);
  await db.prepare('DELETE FROM crm_sales_team_members WHERE team_id = ? AND user_id = ?').run(teamId, workspaceId);
  for (const p of people) {
    await db
      .prepare('INSERT OR IGNORE INTO crm_sales_team_members (team_id, user_id, person_id) VALUES (?, ?, ?)')
      .run(teamId, workspaceId, p);
  }
  return people;
}

export async function deleteSalesTeam(workspaceId: string, id: string, db: Db = getDb()): Promise<boolean> {
  const ok = (await db.prepare('DELETE FROM crm_sales_teams WHERE id = ? AND user_id = ?').run(id, workspaceId)).changes > 0;
  if (ok) await syncWorkspaceGroup(workspaceId, id, db);
  return ok;
}

/** El equipo de venta es un subequipo del workspace: el directorio de Ajustes › Equipos y las demás apps se enteran. */
async function syncWorkspaceGroup(workspaceId: string, id: string, db: Db): Promise<void> {
  const { syncGroupFromApp } = await import('./workspace-groups');
  await syncGroupFromApp('crm', workspaceId, id, db);
}

// ---------- Fichas: registros asociados que el viewer no ve ----------

type Owned = { owner_id: string | null; user_id: string };

/** Ficha de contacto sin las empresas/deals que el viewer no ve. */
export function scopeContactDetail<
  T extends { company: Owned | null; companies: Owned[]; deals: Owned[] },
>(detail: T, scope: OwnerScope | undefined): T {
  if (!scope) return detail;
  return {
    ...detail,
    company: detail.company && canSeeOwner(scope, detail.company.owner_id, detail.company.user_id) ? detail.company : null,
    companies: filterByScope(detail.companies, scope),
    deals: filterByScope(detail.deals, scope),
  };
}

/** Ficha de empresa sin contactos/deals/hijas que el viewer no ve. */
export function scopeCompanyDetail<T extends { contacts: Owned[]; deals: Owned[]; children: Owned[] }>(
  detail: T,
  scope: OwnerScope | undefined,
): T {
  if (!scope) return detail;
  return {
    ...detail,
    contacts: filterByScope(detail.contacts, scope),
    deals: filterByScope(detail.deals, scope),
    children: filterByScope(detail.children, scope),
  };
}

/** Ficha de deal sin contactos/empresas que el viewer no ve. */
export function scopeDealDetail<T extends { contacts: Owned[]; company: Owned | null; companies: Owned[] }>(
  detail: T,
  scope: OwnerScope | undefined,
): T {
  if (!scope) return detail;
  return {
    ...detail,
    contacts: filterByScope(detail.contacts, scope),
    company: detail.company && canSeeOwner(scope, detail.company.owner_id, detail.company.user_id) ? detail.company : null,
    companies: filterByScope(detail.companies, scope),
  };
}

// ---------- Referencias en una escritura ----------

/** Registros que nombra una escritura (alta o edición) por id. */
export interface WriteRefs {
  contactId?: string | null;
  contactIds?: string[] | null;
  addContactIds?: string[] | null;
  removeContactIds?: string[] | null;
  companyId?: string | null;
  companyIds?: readonly string[] | null;
  parentCompanyId?: string | null;
  dealId?: string | null;
  /** Actividades: más contactos, empresas y deals (lib/crm-activity-links.ts). */
  extraContactIds?: readonly string[] | null;
  extraCompanyIds?: readonly string[] | null;
  extraDealIds?: readonly string[] | null;
  leadId?: string | null;
  ticketId?: string | null;
  objectRecordId?: string | null;
  /** Pipeline / etapa de un deal: uno limitado a otras personas no se puede usar. */
  pipelineId?: string | null;
  stageId?: string | null;
}

/**
 * El pipeline (o la etapa) que nombra una escritura de deal no puede ser uno
 * oculto para quien escribe: lanza el mismo CrmRefError que un id que no
 * existe ('invalid_pipeline' / 'invalid_stage'), para no confirmar que está.
 */
export async function assertPipelineUsable(
  refs: Pick<WriteRefs, 'pipelineId' | 'stageId'>,
  scope: OwnerScope | undefined,
  db: Db = getDb(),
): Promise<void> {
  const hp = hiddenPipelinesOf(scope);
  if (!hp.length) return;
  if (refs.pipelineId && hp.includes(refs.pipelineId)) throw new CrmRefError('invalid_pipeline');
  if (refs.stageId) {
    const row = (await db.prepare('SELECT pipeline_id FROM crm_stages WHERE id = ?').get(refs.stageId)) as
      | { pipeline_id: string }
      | undefined;
    if (row && hp.includes(row.pipeline_id)) throw new CrmRefError('invalid_stage');
  }
}

/**
 * Una escritura no puede vincular un registro que la persona no ve, y la
 * respuesta no confirma que existe: un id suelto (contacto, empresa, deal,
 * lead, registro) lanza el mismo CrmRefError que un id que no existe; de las
 * listas de contactos (contactIds, addContactIds, removeContactIds) se sacan,
 * como la escritura ya descarta los ids que no existen (modifica esos arrays).
 * Sin alcance (todo visible) no hace nada; la existencia la valida después
 * assertRefs.
 */
export async function assertVisibleRefs(
  workspaceId: string,
  refs: WriteRefs,
  scope: OwnerScope | undefined,
  db: Db = getDb(),
): Promise<void> {
  if (!scope) return;
  // Un pipeline limitado a otras personas (o una etapa suya) cuenta como inexistente: no se crean ni mueven deals ahí.
  await assertPipelineUsable(refs, scope, db);
  const all = async (table: RecordTable, ids: Array<string | null | undefined>, code: string) => {
    const list = ids.filter((v): v is string => typeof v === 'string' && v !== '');
    if (!list.length) return;
    const ok = new Set(await visibleIds(workspaceId, table, list, scope, db));
    if (list.some((id) => !ok.has(id))) throw new CrmRefError(code);
  };
  await all('crm_contacts', [refs.contactId], 'invalid_contact');
  for (const key of ['contactIds', 'addContactIds', 'removeContactIds'] as const) {
    const list = refs[key];
    if (!list?.length) continue;
    const ok = new Set(await visibleIds(workspaceId, 'crm_contacts', list, scope, db));
    // En el mismo array: la ruta puede haber copiado el objeto antes (el array es el mismo).
    const keep = list.filter((id) => ok.has(id));
    list.splice(0, list.length, ...keep);
  }
  await all('crm_companies', [refs.companyId, ...(refs.companyIds ?? [])], 'invalid_company');
  await all('crm_companies', [refs.parentCompanyId], 'invalid_company');
  await all('crm_deals', [refs.dealId], 'invalid_deal');
  await all('crm_contacts', [...(refs.extraContactIds ?? [])], 'invalid_contact');
  await all('crm_companies', [...(refs.extraCompanyIds ?? [])], 'invalid_company');
  await all('crm_deals', [...(refs.extraDealIds ?? [])], 'invalid_deal');
  if (refs.leadId && !(await canSeeOwnedRow(workspaceId, 'crm_leads', refs.leadId, scope, db))) throw new CrmRefError('invalid_lead');
  if (refs.ticketId && !(await canSeeOwnedRow(workspaceId, 'crm_tickets', refs.ticketId, scope, db))) throw new CrmRefError('invalid_ticket');
  if (refs.objectRecordId && !(await canSeeOwnedRow(workspaceId, 'crm_object_records', refs.objectRecordId, scope, db))) {
    throw new CrmRefError('invalid_record');
  }
}
