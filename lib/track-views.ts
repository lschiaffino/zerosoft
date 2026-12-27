/**
 * Track — orden, búsqueda y agrupado de las vistas de issues (lista y tablero).
 *
 * El orden y la búsqueda se resuelven en SQL (listIssues / listAllIssues); el
 * agrupado se hace en el cliente sobre las filas ya cargadas, respetando el
 * orden que vino del servidor dentro de cada grupo. Sin dependencias de
 * servidor: lo importan también los componentes.
 */
import type { TrackIssueWithStatus } from './track-data';
import { FOCUS_KEYS, focusKey } from './track-focus';
import { searchGlob, searchTerms, typoGlobs } from './track-search-text';

// ---------- Display properties ----------

/** Propiedades que se muestran en cada fila o tarjeta (Display properties de Linear). */
export const DISPLAY_PROPS = [
  'id',
  'priority',
  'status',
  'labels',
  'cycle',
  'milestone',
  'due',
  'assignee',
  'project',
  'release',
  'estimate',
  'links',
  'status_time',
  'created',
  'updated',
] as const;
export type DisplayProp = (typeof DISPLAY_PROPS)[number];

// ---------- Orden ----------

export const ISSUE_SORTS = ['manual', 'newest', 'oldest', 'updated', 'status_time', 'priority', 'due', 'estimate', 'identifier', 'customers', 'revenue'] as const;
export type IssueSort = (typeof ISSUE_SORTS)[number];

export function parseIssueSort(value: unknown): IssueSort {
  return ISSUE_SORTS.includes(value as IssueSort) ? (value as IssueSort) : 'newest';
}

const PRIORITY_ORDER = "CASE i.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 WHEN 'low' THEN 3 ELSE 4 END";

/** Clientes distintos que pidieron el issue (pedidos de clientes). */
export const ISSUE_CUSTOMERS_SQL =
  '(SELECT COUNT(DISTINCT COALESCE(cr.company_id, cr.contact_id, cr.customer_email, cr.customer_name)) FROM track_customer_requests cr WHERE cr.issue_id = i.id)';
/** Ingresos de esos clientes: suma de deals ganados de sus empresas en el CRM. */
export const ISSUE_REVENUE_SQL = `(SELECT COALESCE(SUM(d.amount), 0) FROM crm_deals d
  JOIN crm_stages st ON st.id = d.stage_id AND st.is_won = 1
  JOIN crm_deal_companies dc ON dc.deal_id = d.id
  WHERE dc.company_id IN (SELECT cr.company_id FROM track_customer_requests cr WHERE cr.issue_id = i.id AND cr.company_id IS NOT NULL))`;

/**
 * ORDER BY para cada orden. Todos desempatan por fecha de creación (y luego
 * id) para que la paginación con OFFSET sea estable.
 */
export function issueOrderBy(sort: IssueSort | undefined): string {
  switch (sort) {
    case 'oldest':
      return 'i.created_at ASC, i.id ASC';
    case 'updated':
      return 'i.updated_at DESC, i.created_at DESC, i.id DESC';
    // Time in status: los que llevan más tiempo en su status primero (sin dato, al final).
    case 'status_time':
      return 'i.status_changed_at IS NULL, i.status_changed_at ASC, i.created_at DESC, i.id DESC';
    case 'priority':
      return `${PRIORITY_ORDER}, i.created_at DESC, i.id DESC`;
    case 'due':
      // Sin fecha al final.
      return 'i.due_date IS NULL, i.due_date ASC, ' + `${PRIORITY_ORDER}, i.created_at DESC, i.id DESC`;
    // Por prefijo y después por número (ENG-2 antes que ENG-10), como compareIdentifiers.
    case 'identifier':
      return "rtrim(i.identifier, '0123456789') ASC, CAST(substr(i.identifier, length(rtrim(i.identifier, '0123456789')) + 1) AS INTEGER) ASC, i.identifier ASC, i.id ASC";
    case 'estimate':
      // Los más grandes primero; sin estimación al final.
      return 'i.estimate IS NULL, i.estimate DESC, i.created_at DESC, i.id DESC';
    // Orden manual (arrastrar filas, como Linear): sub_order; sin ordenar, por orden de alta (el nuevo
    // queda abajo, donde está la fila "+ Nuevo issue"), igual que los sub-issues de un issue.
    case 'manual':
      return 'i.sub_order IS NULL, i.sub_order ASC, i.created_at ASC, i.id ASC';
    case 'customers':
      return `${ISSUE_CUSTOMERS_SQL} DESC, ${PRIORITY_ORDER}, i.created_at DESC, i.id DESC`;
    case 'revenue':
      return `${ISSUE_REVENUE_SQL} DESC, ${ISSUE_CUSTOMERS_SQL} DESC, i.created_at DESC, i.id DESC`;
    default:
      return 'i.created_at DESC, i.id DESC';
  }
}

const PRIORITY_RANK: Record<string, number> = { urgent: 0, high: 1, medium: 2, low: 3, none: 4 };

type SortableIssue = Pick<TrackIssueWithStatus, 'id' | 'created_at' | 'updated_at' | 'priority' | 'due_date' | 'identifier'> &
  Partial<Pick<TrackIssueWithStatus, 'customer_count' | 'customer_revenue' | 'sub_order' | 'estimate' | 'status_changed_at'>>;

function cmp(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Prefijo y número de un ID (ENG-12 → ['ENG-', 12]); sin número al final, null. */
function splitIdentifier(identifier: string): [string, number | null] {
  const m = /^(.*?)(\d+)$/.exec(identifier);
  return m ? [m[1], Number(m[2])] : [identifier, null];
}

/**
 * Orden por ID como Linear: el prefijo del team y después el número
 * (ENG-2 antes que ENG-10). Igual que el `identifier` de `issueOrderBy`.
 */
export function compareIdentifiers(a: string, b: string): number {
  const [pa, na] = splitIdentifier(a);
  const [pb, nb] = splitIdentifier(b);
  return cmp(pa, pb) || (na ?? -1) - (nb ?? -1) || cmp(a, b);
}

/**
 * El mismo orden que `issueOrderBy`, en el cliente: sirve para ubicar un issue
 * recién creado sin recargar la lista. Negativo si `a` va antes que `b`.
 */
export function compareIssues(sort: IssueSort | undefined, a: SortableIssue, b: SortableIssue): number {
  const newest = () => cmp(b.created_at, a.created_at) || cmp(b.id, a.id);
  const prio = () => (PRIORITY_RANK[a.priority] ?? 3) - (PRIORITY_RANK[b.priority] ?? 3);
  switch (sort) {
    case 'oldest':
      return cmp(a.created_at, b.created_at) || cmp(a.id, b.id);
    case 'updated':
      return cmp(b.updated_at, a.updated_at) || newest();
    case 'status_time': {
      const x = a.status_changed_at ?? null;
      const y = b.status_changed_at ?? null;
      if ((x === null) !== (y === null)) return x === null ? 1 : -1;
      return cmp(x ?? '', y ?? '') || newest();
    }
    case 'priority':
      return prio() || newest();
    case 'due': {
      if (!a.due_date !== !b.due_date) return a.due_date ? -1 : 1;
      return cmp(a.due_date ?? '', b.due_date ?? '') || prio() || newest();
    }
    case 'identifier':
      return compareIdentifiers(a.identifier, b.identifier) || cmp(a.id, b.id);
    case 'estimate': {
      const x = a.estimate ?? null;
      const y = b.estimate ?? null;
      if ((x === null) !== (y === null)) return x === null ? 1 : -1;
      return (y ?? 0) - (x ?? 0) || newest();
    }
    case 'manual': {
      const x = a.sub_order ?? null;
      const y = b.sub_order ?? null;
      if ((x === null) !== (y === null)) return x === null ? 1 : -1;
      return (x ?? 0) - (y ?? 0) || cmp(a.created_at, b.created_at) || cmp(a.id, b.id);
    }
    case 'customers':
      return (b.customer_count ?? 0) - (a.customer_count ?? 0) || prio() || newest();
    case 'revenue':
      return (b.customer_revenue ?? 0) - (a.customer_revenue ?? 0) || (b.customer_count ?? 0) - (a.customer_count ?? 0) || newest();
    default:
      return newest();
  }
}

/**
 * Inserta `issue` en `list` (ya ordenada por `sort`) en su lugar: antes del
 * primer issue que debería ir después. Sin orden conocido, va al final.
 */
export function insertIssueSorted<T extends SortableIssue>(list: T[], issue: T, sort: IssueSort | undefined): T[] {
  const at = list.findIndex((other) => compareIssues(sort, issue, other) < 0);
  if (at === -1) return [...list, issue];
  return [...list.slice(0, at), issue, ...list.slice(at)];
}

// ---------- Búsqueda ----------

/** Escapa los comodines de LIKE (% y _) y el propio escape; va con ESCAPE '\'. */
export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (c) => `\\${c}`);
}

/** `%texto%` literal para un LIKE ... ESCAPE '\'. */
export function likeContains(value: string): string {
  return `%${escapeLike(value)}%`;
}

/** `n` comparaciones GLOB de `expr` unidas con OR. */
const anyGlob = (expr: string, n: number) => Array.from({ length: n }, () => `${expr} GLOB ?`).join(' OR ');

/**
 * Texto de la descripción: es un array JSON de bloques `{ type, text }`. Se
 * buscan solo los textos (no las claves del JSON); si la columna no es JSON
 * válido (datos viejos) se busca el texto crudo. Los CASE evitan que
 * json_each / json_extract fallen con valores mal formados.
 * `n`: cuántos patrones se prueban (uno, o varios con tolerancia a errores de tipeo).
 */
function descriptionMatch(n: number): string {
  return `(
  EXISTS (
    SELECT 1 FROM json_each(CASE WHEN json_valid(i.description) THEN CASE WHEN json_type(i.description) = 'array' THEN i.description ELSE '[]' END ELSE '[]' END) d
    WHERE ${anyGlob("(CASE WHEN d.type = 'object' THEN json_extract(d.value, '$.text') END)", n)}
  )
  OR (CASE WHEN json_valid(i.description) THEN 0 ELSE (${anyGlob('i.description', n)}) END)
)`;
}

export interface IssueSearchOptions {
  /**
   * Tolerar un error de tipeo por palabra (lib/track-search-text typoGlobs). Suma muchas comparaciones: lo usa
   * Track › Search solo cuando la búsqueda exacta no encontró nada; las listas filtran exacto.
   */
  fuzzy?: boolean;
}

/** Los patrones de una palabra: el exacto y, con `fuzzy`, sus variantes a un error. */
const termGlobs = (term: string, fuzzy: boolean) => [searchGlob(term), ...(fuzzy ? typoGlobs(term) : [])];

/**
 * Filtro de búsqueda: título, identificador, descripción y comentarios, sin distinguir acentos ni mayúsculas.
 * Devuelve null si la búsqueda está vacía.
 */
export function issueSearchClause(q: string | undefined, options: IssueSearchOptions = {}): { sql: string; args: string[] } | null {
  // Cada palabra tiene que estar en el issue, en cualquier orden y en cualquier parte (lib/track-search-text).
  const terms = searchTerms(q);
  if (!terms.length) return null;
  // GLOB con una clase por letra (searchGlob): no distingue acentos ni mayúsculas, en una sola pasada.
  const parts = terms.map((term) => {
    const globs = termGlobs(term, Boolean(options.fuzzy));
    const n = globs.length;
    return {
      sql: `((${anyGlob('i.title', n)}) OR i.identifier LIKE ? ESCAPE '\\' OR ${descriptionMatch(n)}
      OR EXISTS (SELECT 1 FROM track_issue_comments cm WHERE cm.issue_id = i.id AND (${anyGlob('cm.body', n)})))`,
      args: [...globs, likeContains(term), ...globs, ...globs, ...globs],
    };
  });
  return {
    sql: parts.length === 1 ? parts[0].sql : `(${parts.map((p) => p.sql).join(' AND ')})`,
    args: parts.flatMap((p) => p.args),
  };
}

/**
 * Orden de los resultados de una búsqueda (antes del orden elegido), como Linear: el ID exacto, los IDs que
 * empiezan así, los títulos que empiezan así, los títulos que tienen todas las palabras y después el resto
 * (lo que coincide en la descripción o en un comentario). Vacío si no hay búsqueda.
 */
export function issueSearchRank(q: string | undefined, options: IssueSearchOptions = {}): { sql: string; args: string[] } {
  const needle = q?.trim() ?? '';
  const terms = searchTerms(needle);
  if (!needle || !terms.length) return { sql: '', args: [] };
  const prefix = `${escapeLike(needle)}%`;
  const globs = terms.map((t) => termGlobs(t, Boolean(options.fuzzy)));
  return {
    sql: `CASE WHEN UPPER(i.identifier) = UPPER(?) THEN 0 WHEN UPPER(i.identifier) LIKE UPPER(?) ESCAPE '\\' THEN 1 WHEN i.title GLOB ? THEN 2 WHEN ${globs
      .map((g) => `(${anyGlob('i.title', g.length)})`)
      .join(' AND ')} THEN 3 ELSE 4 END, `,
    args: [needle, prefix, searchGlob(needle, 'prefix'), ...globs.flat()],
  };
}

/** LIKE que encuentra un label por id dentro del JSON de labels del issue. */
export function labelIdLike(labelId: string): string {
  return `%${escapeLike(`"id":"${labelId}"`)}%`;
}

// ---------- Agrupado ----------

/** Agrupados que pueden ser filas del tablero (swimlanes): un issue tiene un solo valor de cada uno. */
export const BOARD_ROW_GROUPS = ['assignee', 'priority', 'cycle', 'plan', 'project', 'status'] as const;
export const ISSUE_GROUPS = ['none', 'status', 'assignee', 'priority', 'cycle', 'label', 'project', 'release'] as const;
/** Agrupados de la pestaña Issues de un project (track_plans): por milestone del project y por team. */
export const PLAN_ISSUE_GROUPS = ['none', 'status', 'assignee', 'priority', 'planMilestone', 'label', 'project'] as const;
/** Listas de varios teams (Issues, My issues): también por project (track_plans). */
export const WORKSPACE_ISSUE_GROUPS = ['none', 'status', 'assignee', 'priority', 'plan', 'project', 'cycle', 'label', 'release'] as const;
/** My issues › Assigned: además, el orden de foco de Linear (lib/track-focus), que es el que abre. */
export const MY_ISSUE_GROUPS = ['focus', ...WORKSPACE_ISSUE_GROUPS] as const;
/**
 * Agrupados que solo tiene el tablero (como Linear): por issue padre, una
 * columna por padre con sus sub-issues. En la lista se usa "Show sub-issues".
 */
export const BOARD_ONLY_GROUPS = ['parent'] as const;
export type IssueGroupBy =
  | (typeof ISSUE_GROUPS)[number]
  | (typeof PLAN_ISSUE_GROUPS)[number]
  | (typeof WORKSPACE_ISSUE_GROUPS)[number]
  | (typeof MY_ISSUE_GROUPS)[number]
  | (typeof BOARD_ONLY_GROUPS)[number];

/** Agrupados disponibles en el tablero (las columnas): sin "ninguno". */
export const BOARD_GROUPS = ['status', 'assignee', 'priority', 'cycle', 'label', 'project', 'plan', 'planMilestone', 'release', 'parent'] as const;
export type BoardGroupBy = (typeof BOARD_GROUPS)[number];

export function parseIssueGroup(value: unknown, allowed: readonly IssueGroupBy[] = ISSUE_GROUPS): IssueGroupBy {
  return allowed.includes(value as IssueGroupBy) ? (value as IssueGroupBy) : allowed[0];
}

export interface IssueGroup<T> {
  /** Valor del campo (id, prioridad); '' = sin valor. */
  key: string;
  /** Nombre a mostrar (status, persona, cycle, label, proyecto); vacío para prioridad o sin valor. */
  name: string;
  color?: string | null;
  category?: string | null;
  issues: T[];
}

type GroupableIssue = Pick<
  TrackIssueWithStatus,
  | 'id'
  | 'project_id'
  | 'status_id'
  | 'status_name'
  | 'status_color'
  | 'status_category'
  | 'priority'
  | 'assignee_id'
  | 'assignee_name'
  | 'assignee_email'
  | 'cycle_id'
  | 'cycle_name'
  | 'labels'
> & {
  parent_id?: string | null;
  parent_identifier?: string | null;
  parent_title?: string | null;
  plan_milestone_id?: string | null;
  plan_milestone_name?: string | null;
  plan_id?: string | null;
  plan_name?: string | null;
  release_id?: string | null;
  release_name?: string | null;
  release_version?: string | null;
  sla_due_at?: string | null;
  blocking?: number;
  cycle_start_at?: string | null;
  cycle_end_at?: string | null;
};

export interface GroupContext {
  /** Día local de quien mira (YYYY-MM-DD): el cycle en curso del orden de foco. */
  today?: string;
  /**
   * Releases que se conocen (agrupar por release): los que no están publicados
   * son grupos aunque estén vacíos, así se les puede soltar issues, y "Sin
   * release" también está siempre (para sacarlos).
   */
  releases?: Array<{ id: string; name: string; version?: string | null; status?: string; team?: string }>;
  /** Statuses en orden: definen columnas aunque estén vacías (agrupar por status). */
  statuses?: Array<{ id: string; name: string; color: string; category: string }>;
  /** Nombres de proyecto por id. */
  projectNames?: Record<string, string>;
  /** Incluye los grupos vacíos que se conocen de antemano (status y prioridad). */
  includeEmpty?: boolean;
  /**
   * Varios proyectos: cada uno tiene sus propios status, así que se agrupan
   * por nombre (dos "Todo" van juntos) y se ordenan por categoría.
   */
  statusByName?: boolean;
  /**
   * Lista como Linear: primero lo empezado, después por hacer, backlog y al
   * final lo terminado y cancelado (dentro de cada categoría, el orden del team).
   */
  activeFirst?: boolean;
  /** Milestones del project en orden (agrupar por milestone): definen el orden de los grupos. */
  milestones?: Array<{ id: string; name: string }>;
}

const ACTIVE_FIRST_ORDER = ['in_progress', 'todo', 'backlog', 'done', 'cancelled'];

/** Prefijo de las claves de status agrupados por nombre (no son ids asignables). */
export const STATUS_NAME_KEY = 'name:';

const CATEGORY_ORDER = ['backlog', 'todo', 'in_progress', 'done', 'cancelled'];

const PRIORITY_KEYS = ['urgent', 'high', 'medium', 'low', 'none'] as const;

function parseLabelList(raw: string): Array<{ id: string; name: string; color: string }> {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((l) => l && typeof l.id === 'string') : [];
  } catch {
    return [];
  }
}

/**
 * Agrupa issues por un campo, manteniendo el orden de entrada dentro de cada
 * grupo. El grupo "sin valor" (key '') va siempre al final. Por label un
 * issue aparece en cada uno de sus labels.
 */
export function groupIssues<T extends GroupableIssue>(
  issues: T[],
  groupBy: IssueGroupBy,
  ctx: GroupContext = {},
): IssueGroup<T>[] {
  if (groupBy === 'none') return [{ key: 'all', name: '', issues }];
  const groups = new Map<string, IssueGroup<T>>();
  const add = (key: string, init: Omit<IssueGroup<T>, 'issues' | 'key'>, issue: T | null) => {
    let g = groups.get(key);
    if (!g) {
      g = { key, ...init, issues: [] };
      groups.set(key, g);
    }
    if (issue) g.issues.push(issue);
  };

  if (groupBy === 'status' && ctx.statuses) {
    for (const s of ctx.statuses) add(s.id, { name: s.name, color: s.color, category: s.category }, null);
  }
  if (groupBy === 'priority' && ctx.includeEmpty) {
    for (const p of PRIORITY_KEYS) add(p, { name: '' }, null);
  }
  if (groupBy === 'planMilestone' && ctx.milestones) {
    for (const m of ctx.milestones) add(m.id, { name: m.name }, null);
  }
  // Nombre del release: "Spring 1.0", con el team al lado si la vista tiene varios ("Spring 1.0 · Web").
  const releaseName = new Map((ctx.releases ?? []).map((r) => [r.id, [[r.name, r.version].filter(Boolean).join(' '), r.team].filter(Boolean).join(' · ')]));
  if (groupBy === 'release' && ctx.releases && ctx.includeEmpty) {
    for (const r of ctx.releases) {
      if (r.status !== 'released') add(r.id, { name: releaseName.get(r.id) ?? r.name }, null);
    }
    add('', { name: '' }, null);
  }

  for (const issue of issues) {
    switch (groupBy) {
      case 'focus':
        add(focusKey(issue, ctx.today ?? new Date().toISOString().slice(0, 10)), { name: '' }, issue);
        break;
      case 'status':
        add(
          issue.status_id ? (ctx.statusByName ? `${STATUS_NAME_KEY}${(issue.status_name ?? '').toLowerCase()}` : issue.status_id) : '',
          { name: issue.status_name ?? '', color: issue.status_color, category: issue.status_category },
          issue,
        );
        break;
      case 'assignee':
        add(issue.assignee_id ?? '', { name: issue.assignee_name ?? issue.assignee_email ?? '' }, issue);
        break;
      case 'priority':
        add(issue.priority, { name: '' }, issue);
        break;
      case 'cycle':
        add(issue.cycle_id ?? '', { name: issue.cycle_name ?? '' }, issue);
        break;
      case 'project':
        add(issue.project_id, { name: ctx.projectNames?.[issue.project_id] ?? '' }, issue);
        break;
      case 'planMilestone':
        add(issue.plan_milestone_id ?? '', { name: issue.plan_milestone_name ?? '' }, issue);
        break;
      case 'plan':
        add(issue.plan_id ?? '', { name: issue.plan_name ?? '' }, issue);
        break;
      case 'release':
        add(
          issue.release_id ?? '',
          { name: (issue.release_id && releaseName.get(issue.release_id)) || [issue.release_name, issue.release_version].filter(Boolean).join(' ') },
          issue,
        );
        break;
      case 'parent':
        add(issue.parent_id ?? '', { name: [issue.parent_identifier, issue.parent_title].filter(Boolean).join(' ') }, issue);
        break;
      case 'label': {
        const list = parseLabelList(issue.labels);
        if (list.length === 0) add('', { name: '' }, issue);
        for (const l of list) add(l.id, { name: l.name, color: l.color }, issue);
        break;
      }
    }
  }

  let out = Array.from(groups.values());
  if (!ctx.includeEmpty) out = out.filter((g) => g.issues.length > 0);
  if (groupBy === 'priority') {
    out.sort((a, b) => PRIORITY_KEYS.indexOf(a.key as never) - PRIORITY_KEYS.indexOf(b.key as never));
  } else if (groupBy === 'focus') {
    out.sort((a, b) => FOCUS_KEYS.indexOf(a.key as never) - FOCUS_KEYS.indexOf(b.key as never));
  } else if (groupBy === 'status' && ctx.statusByName) {
    const rank = (g: IssueGroup<T>) => {
      const i = CATEGORY_ORDER.indexOf(g.category ?? '');
      return i < 0 ? CATEGORY_ORDER.length : i;
    };
    out.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
  } else if (groupBy === 'planMilestone' && ctx.milestones) {
    // El orden de los milestones del project (como Linear), no el alfabético.
  } else if (groupBy !== 'status' || !ctx.statuses) {
    // Por nombre; status sin lista de referencia también. Las versiones de los releases, en orden (1.9 antes que 1.10).
    const opts = groupBy === 'release' || groupBy === 'parent' ? { numeric: true } : undefined;
    out.sort((a, b) => (a.key === '' ? 1 : b.key === '' ? -1 : a.name.localeCompare(b.name, undefined, opts)));
  }
  if (groupBy === 'status' && ctx.activeFirst) {
    const rank = (g: IssueGroup<T>) => {
      const i = ACTIVE_FIRST_ORDER.indexOf(g.category ?? '');
      return i < 0 ? ACTIVE_FIRST_ORDER.length : i;
    };
    out = out.map((g, i) => ({ g, i })).sort((a, b) => rank(a.g) - rank(b.g) || a.i - b.i).map((x) => x.g);
  }
  // "Sin valor" al final siempre.
  const none = out.findIndex((g) => g.key === '');
  if (none >= 0 && none !== out.length - 1) out.push(...out.splice(none, 1));
  return out;
}

// ---------- Orden propio de los grupos (arrastrar encabezados y columnas, como Linear) ----------

/** Orden guardado por campo de agrupado: claves de grupo en el orden elegido. */
export type GroupOrder = Partial<Record<IssueGroupBy, string[]>>;

/** Tope de claves guardadas por campo (una vista con cientos de labels no crece sin fin). */
export const GROUP_ORDER_MAX = 200;

/**
 * Aplica el orden guardado: los grupos que están en `order` ocupan los mismos
 * lugares que antes pero en ese orden; los que no están (un status nuevo, un
 * label que apareció) quedan donde los pone el orden natural.
 */
export function orderGroups<G extends { key: string }>(groups: G[], order: readonly string[] | undefined): G[] {
  if (!order?.length || groups.length < 2) return groups;
  const rank = new Map(order.map((k, i) => [k, i]));
  const known = groups.filter((g) => rank.has(g.key)).sort((a, b) => (rank.get(a.key) ?? 0) - (rank.get(b.key) ?? 0));
  let next = 0;
  return groups.map((g) => (rank.has(g.key) ? known[next++] : g));
}

/** Mueve `key` a la posición `to` de la lista visible (fuera de rango se acota). */
export function moveGroupKey(keys: readonly string[], key: string, to: number): string[] {
  const from = keys.indexOf(key);
  if (from < 0) return [...keys];
  const out = keys.filter((k) => k !== key);
  out.splice(Math.max(0, Math.min(to, out.length)), 0, key);
  return out;
}

/**
 * Orden a guardar después de mover: el visible nuevo y, detrás, lo que se
 * había guardado de grupos que hoy no se ven (así no pierden su lugar).
 */
export function mergeGroupOrder(visible: readonly string[], saved: readonly string[] | undefined): string[] {
  const seen = new Set(visible);
  return [...visible, ...(saved ?? []).filter((k) => !seen.has(k))].slice(0, GROUP_ORDER_MAX);
}

/** Orden guardado validado (de localStorage o de una vista guardada). */
export function parseGroupOrder(raw: unknown): GroupOrder {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: GroupOrder = {};
  const fields = new Set<string>([...ISSUE_GROUPS, ...PLAN_ISSUE_GROUPS, ...WORKSPACE_ISSUE_GROUPS, ...MY_ISSUE_GROUPS, ...BOARD_ONLY_GROUPS]);
  for (const [field, list] of Object.entries(raw as Record<string, unknown>)) {
    if (!fields.has(field) || field === 'none' || !Array.isArray(list)) continue;
    const keys = [...new Set(list.filter((k): k is string => typeof k === 'string' && k.length <= 200))].slice(0, GROUP_ORDER_MAX);
    if (keys.length) out[field as IssueGroupBy] = keys;
  }
  return out;
}

export interface GroupPreset {
  statusId?: string;
  priority?: TrackIssueWithStatus['priority'];
  assigneeId?: string | null;
  cycleId?: string | null;
  /** Milestone del project (pestaña Issues de un project). */
  planMilestoneId?: string | null;
  /** Project (track_plans) del grupo. */
  planId?: string | null;
  /** Varios teams agrupados por nombre de status: el status se elige en el team del alta. */
  statusName?: string;
  /** Issue padre (tablero agrupado por padre). */
  parentId?: string | null;
}

/**
 * Valor que toma un issue al crearlo (o soltarlo) en un grupo. null si ese
 * grupo no se puede asignar: label (varios por issue), proyecto, o un status
 * vacío. `movable` deja afuera cycle, que no se cambia arrastrando.
 */
export function groupPreset(groupBy: IssueGroupBy, key: string, opts: { movable?: boolean } = {}): GroupPreset | null {
  switch (groupBy) {
    case 'status':
      if (key.startsWith(STATUS_NAME_KEY)) return opts.movable ? null : { statusName: key.slice(STATUS_NAME_KEY.length) };
      return key ? { statusId: key } : null;
    case 'priority':
      return (PRIORITY_KEYS as readonly string[]).includes(key) ? { priority: key as GroupPreset['priority'] } : null;
    case 'focus':
      // Solo "Urgent" define un valor; los demás grupos salen de varias cosas.
      return key === 'urgent' && !opts.movable ? { priority: 'urgent' } : null;
    case 'assignee':
      return { assigneeId: key || null };
    case 'cycle':
      return opts.movable ? null : { cycleId: key || null };
    case 'planMilestone':
      return { planMilestoneId: key || null };
    case 'plan':
      return opts.movable ? null : { planId: key || null };
    case 'parent':
      return { parentId: key || null };
    default:
      return null;
  }
}

/**
 * Destino de arrastre de un grupo o columna (TrackIssueDnd lee
 * data-track-drop): status, prioridad, cycle, asignado, team, project o
 * milestone del project. Label no (un issue tiene varios) ni los status
 * juntados por nombre de varios teams (cada team tiene los suyos).
 */
export function groupDropTarget(groupBy: IssueGroupBy, key: string, byName = false): string | undefined {
  if (groupBy === 'status') return key && !byName && !key.startsWith(STATUS_NAME_KEY) ? `status:${key}` : undefined;
  if (groupBy === 'priority') return key ? `priority:${key}` : undefined;
  if (groupBy === 'cycle') return `cycle:${key || 'none'}`;
  if (groupBy === 'assignee') return `assignee:${key || 'none'}`;
  if (groupBy === 'project') return key ? `team:${key}` : undefined;
  if (groupBy === 'planMilestone') return `planMilestone:${key || 'none'}`;
  if (groupBy === 'plan') return `plan:${key || 'none'}`;
  // Release: solo issues de su team (TrackIssueDnd lo mira en la lista de releases); "Sin release" los saca.
  if (groupBy === 'release') return `release:${key || 'none'}`;
  // Padre: soltar en su columna lo vuelve sub-issue de ese padre; "Sin padre" lo saca.
  if (groupBy === 'parent') return `parent:${key || 'none'}`;
  return undefined;
}

// ---------- Sub-issues bajo el padre ----------

/**
 * Ordena para mostrar cada sub-issue debajo de su padre (si el padre está en
 * la lista), manteniendo el orden de la vista entre hermanos. Devuelve la
 * profundidad de cada uno (0 = primer nivel en la lista).
 */
export function nestIssues<T extends Pick<TrackIssueWithStatus, 'id' | 'parent_id'>>(
  issues: T[],
): Array<{ issue: T; depth: number }> {
  const ids = new Set(issues.map((i) => i.id));
  const kids = new Map<string, T[]>();
  for (const i of issues) {
    if (i.parent_id && ids.has(i.parent_id)) {
      const list = kids.get(i.parent_id) ?? [];
      list.push(i);
      kids.set(i.parent_id, list);
    }
  }
  const out: Array<{ issue: T; depth: number }> = [];
  const seen = new Set<string>();
  const walk = (issue: T, depth: number) => {
    if (seen.has(issue.id)) return;
    seen.add(issue.id);
    out.push({ issue, depth });
    for (const k of kids.get(issue.id) ?? []) walk(k, Math.min(depth + 1, 4));
  };
  for (const i of issues) {
    if (!i.parent_id || !ids.has(i.parent_id)) walk(i, 0);
  }
  // Ciclos raros (no debería haber): lo que quedó afuera va al final.
  for (const i of issues) if (!seen.has(i.id)) out.push({ issue: i, depth: 0 });
  return out;
}

/**
 * Árbol en una lista agrupada: los sub-issues van debajo de su padre (en el
 * grupo del padre) aunque su propio estado sea otro, como "Show sub-issues"
 * de Linear. `groups` se arma con las raíces; esto devuelve, por raíz, la
 * raíz y todos sus descendientes presentes en la lista.
 */
export function treeRoots<T extends Pick<TrackIssueWithStatus, 'id' | 'parent_id'>>(issues: T[]): {
  roots: T[];
  expand: (rows: T[]) => T[];
} {
  const byId = new Map(issues.map((i) => [i.id, i]));
  const kids = new Map<string, T[]>();
  const rootOf = (i: T): T => {
    let cur = i;
    const seen = new Set<string>();
    while (cur.parent_id && byId.has(cur.parent_id) && !seen.has(cur.id)) {
      seen.add(cur.id);
      cur = byId.get(cur.parent_id)!;
    }
    return cur;
  };
  for (const i of issues) {
    if (i.parent_id && byId.has(i.parent_id)) {
      const list = kids.get(i.parent_id) ?? [];
      list.push(i);
      kids.set(i.parent_id, list);
    }
  }
  const roots = issues.filter((i) => rootOf(i) === i);
  const expand = (rows: T[]) => {
    const out: T[] = [];
    const seen = new Set<string>();
    const walk = (i: T, depth: number) => {
      if (seen.has(i.id) || depth > 8) return;
      seen.add(i.id);
      out.push(i);
      for (const k of kids.get(i.id) ?? []) walk(k, depth + 1);
    };
    for (const r of rows) walk(r, 0);
    return out;
  };
  return { roots, expand };
}

/** Pestañas del team como en Linear: todos, activos (sin empezar y empezados) y backlog. */
export type TeamScope = 'all' | 'active' | 'backlog';
export const TEAM_SCOPES: TeamScope[] = ['all', 'active', 'backlog'];

/** Status que entran en la pestaña y con "completados" visibles o no (null = todos). */
export function scopeStatusIds(
  statuses: Array<{ id: string; category: string }>,
  scope: TeamScope,
  showCompleted: boolean,
): string[] | null {
  if (scope === 'all' && showCompleted) return null;
  const keep = statuses.filter((s) => {
    if (scope === 'active' && s.category !== 'todo' && s.category !== 'in_progress') return false;
    if (scope === 'backlog' && s.category !== 'backlog') return false;
    if (!showCompleted && (s.category === 'done' || s.category === 'cancelled')) return false;
    return true;
  });
  return keep.length ? keep.map((s) => s.id) : ['__none__'];
}
