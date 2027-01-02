/**
 * Track — vistas guardadas de Linear (custom views) → vistas de Track.
 *
 * Linear guarda el filtro de una vista como un IssueFilter de su API
 * (`filterData`: `{ and: [...], assignee: { id: { in: [...] } }, state: { type:
 * { nin: ['completed'] } }, ... }`) y la forma de verla en
 * `viewPreferencesValues` (layout, agrupado, orden, sub-issues, completados).
 * Esto lo traduce a lo que guarda una vista de Track (lib/track-filter: reglas
 * "campo + operador + valores" unidas con AND u OR, y lib/track-issue-list:
 * agrupado, orden, layout).
 *
 * Puro: los ids de Linear (estados, personas, labels, projects, cycles, teams)
 * se resuelven con un Resolver que arma quien escribe (lib/track-import), con
 * lo que ya se importó. Lo que Track no puede expresar (un OR anidado dentro de
 * un AND sobre campos distintos, "cycle activo", milestones, SLA...) no se
 * inventa: se cuenta en `dropped` y la vista se importa con el resto.
 */
import { fieldKind, NONE_VALUE, type FilterMatch, type FilterRule } from './track-filter';
import { clip, linearStateCategory, normalizeDate } from './track-import-map';
import type { ListLayout } from './track-issue-list';
import type { IssueGroupBy, IssueSort } from './track-views';

/** Vista de Linear normalizada (item `view` del import). */
export interface LinearViewItem {
  extId: string;
  name: string;
  /** Team de la vista (linearTeamExtId) o null: vista del workspace. */
  teamExtId: string | null;
  shared: boolean;
  owner: { email: string | null; name: string | null } | null;
  /** IssueFilter de Linear tal cual (recortado a 50 KB). */
  filterData: unknown;
  layout: string | null;
  grouping: string | null;
  subGrouping: string | null;
  ordering: string | null;
  showSubIssues: boolean | null;
  showCompletedIssues: string | null;
  updatedAt: string | null;
}

/* eslint-disable @typescript-eslint/no-explicit-any -- nodos de la respuesta GraphQL */
/** Nodo CustomView de la API → item; null si no es una vista de issues (Linear también tiene vistas de projects). */
export function linearCustomViewToItem(n: any, teamExtId: (team: { name?: string; key?: string }) => string): LinearViewItem | null {
  const model = String(n?.modelName ?? '').toLowerCase();
  if (model && model !== 'issue') return null;
  const name = clip(String(n?.name ?? '').trim(), 120);
  if (!n?.id || !name) return null;
  const filterData = n.filterData && typeof n.filterData === 'object' && JSON.stringify(n.filterData).length <= 50_000 ? n.filterData : {};
  const prefs = n.viewPreferencesValues ?? {};
  const owner = n.owner ?? n.creator ?? null;
  const str = (v: unknown) => (typeof v === 'string' && v ? clip(v, 60) : null);
  return {
    extId: String(n.id),
    name,
    teamExtId: n.team && (n.team.name || n.team.key) ? teamExtId(n.team) : null,
    shared: n.shared === true,
    owner: owner ? { email: owner.email ? String(owner.email).trim().toLowerCase() : null, name: owner.name || owner.displayName || null } : null,
    filterData,
    layout: str(prefs.layout),
    grouping: str(prefs.issueGrouping),
    subGrouping: str(prefs.issueSubGrouping),
    ordering: str(prefs.viewOrdering),
    showSubIssues: typeof prefs.showSubIssues === 'boolean' ? prefs.showSubIssues : null,
    showCompletedIssues: str(prefs.showCompletedIssues),
    updatedAt: normalizeDate(n.updatedAt),
  };
}
/* eslint-enable @typescript-eslint/no-explicit-any */

// ---------- Filtro ----------

/** Ids de Linear → ids de Track (null si no se importó o no es miembro). */
export interface LinearViewResolver {
  /** Statuses de Track para estados de Linear: por id, por tipo (backlog, started...) o por nombre. */
  statuses(by: { ids?: string[]; types?: string[]; names?: string[] }): string[];
  user(linearId: string): string | null;
  userByEmail(email: string): string | null;
  /** Quien es "yo" en la vista: su dueño si es personal; null en una compartida (el "yo" de cada uno no existe en Track). */
  me: string | null;
  label(linearId: string): string | null;
  labelByName(name: string): string | null;
  plan(linearId: string): string | null;
  cycle(linearId: string): string | null;
  team(linearIdOrKey: string): string | null;
}

export interface ConvertedFilter {
  match: FilterMatch;
  rules: FilterRule[];
  q: string;
  /** Condiciones de Linear que Track no puede expresar (o con valores que no se importaron). */
  dropped: number;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
const strs = (v: unknown): string[] => (Array.isArray(v) ? v : v === undefined || v === null ? [] : [v]).filter((x): x is string => typeof x === 'string' && !!x);

/** Comparador de Linear ({ eq, in, neq, nin }) → "is" o "is not" con sus valores. */
function setCmp(c: unknown): { op: 'is' | 'is_not'; values: string[] } | null {
  if (!isObj(c)) return null;
  if (c.eq !== undefined || c.in !== undefined) return { op: 'is', values: [...strs(c.eq), ...strs(c.in)] };
  if (c.neq !== undefined || c.nin !== undefined) return { op: 'is_not', values: [...strs(c.neq), ...strs(c.nin)] };
  return null;
}

const MAX_VALUES = 50;

function setRule(field: FilterRule['field'], op: 'is' | 'is_not', values: string[]): FilterRule | null {
  const unique = [...new Set(values)];
  if (!unique.length || unique.length > MAX_VALUES) return null;
  return { field, op, values: unique };
}

const PRIORITY_BY_NUMBER = ['none', 'urgent', 'high', 'medium', 'low'] as const;

/** Duración ISO 8601 relativa de Linear (-P1W, P2D, -P1M) o fecha → valor de fecha de Track. */
export function linearDateValue(raw: unknown, shiftDays = 0): string | null {
  if (typeof raw !== 'string') return null;
  const v = raw.trim();
  const rel = /^(-)?P(?:(\d+)Y)?(?:(\d+)M)?(?:(\d+)W)?(?:(\d+)D)?$/i.exec(v);
  if (rel && (rel[2] || rel[3] || rel[4] || rel[5])) {
    const days = Number(rel[2] ?? 0) * 365 + Number(rel[3] ?? 0) * 30 + Number(rel[4] ?? 0) * 7 + Number(rel[5] ?? 0);
    const signed = (rel[1] ? -days : days) + shiftDays;
    if (Math.abs(signed) > 999) return null;
    if (signed === 0) return 'today';
    return `${signed > 0 ? '+' : '-'}${Math.abs(signed)}d`;
  }
  const day = /^(\d{4}-\d{2}-\d{2})/.exec(v)?.[1];
  if (!day) return null;
  if (!shiftDays) return day;
  const d = new Date(`${day}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return null;
  d.setUTCDate(d.getUTCDate() + shiftDays);
  return d.toISOString().slice(0, 10);
}

const DATE_FIELDS: Record<string, FilterRule['field']> = { dueDate: 'due', createdAt: 'created', updatedAt: 'updated' };
const RELATION_FIELDS: Record<string, string> = {
  hasBlockedByRelations: 'blocked',
  hasBlockingRelations: 'blocking',
  hasRelatedRelations: 'related',
  hasDuplicateRelations: 'duplicate',
};

/**
 * Una condición de Linear (campo + valor) → reglas de Track (varias si
 * combina, p. ej. fecha entre dos días), o null si no se puede expresar.
 * `q` recibe la búsqueda de texto.
 */
function conditionToRules(field: string, value: unknown, r: LinearViewResolver, q: { text: string }): FilterRule[] | null {
  if (!isObj(value)) return null;

  // Personas: asignado y creador.
  if (field === 'assignee' || field === 'creator') {
    const target = field;
    if (Array.isArray(value.or)) {
      // "Asignado a X o sin asignar".
      const values: string[] = [];
      for (const part of value.or) {
        const one = conditionToRules(field, part, r, q);
        if (!one || one.length !== 1 || one[0].op === 'is_not' || one[0].op === 'not_empty') return null;
        values.push(...(one[0].op === 'empty' ? [NONE_VALUE] : one[0].values));
      }
      const rule = setRule(target, 'is', values);
      return rule ? [rule] : null;
    }
    if (value.null === true) return [{ field: target, op: 'empty', values: [] }];
    if (value.null === false) return [{ field: target, op: 'not_empty', values: [] }];
    if (isObj(value.isMe)) {
      if (!r.me) return null;
      if (value.isMe.eq === true) return [{ field: target, op: 'is', values: [r.me] }];
      if (value.isMe.eq === false || value.isMe.neq === true) return [{ field: target, op: 'is_not', values: [r.me] }];
      return null;
    }
    const byId = setCmp(value.id);
    const byEmail = setCmp(value.email);
    const cmp = byId ?? byEmail;
    if (!cmp) return null;
    const ids = cmp.values.map((v) => (byId ? r.user(v) : r.userByEmail(v.toLowerCase())));
    // Una persona que no se pudo traer cambiaría el sentido de la vista: no se adivina.
    if (ids.some((x) => !x)) return null;
    const rule = setRule(target, cmp.op, ids as string[]);
    return rule ? [rule] : null;
  }

  if (field === 'state') {
    const rules: FilterRule[] = [];
    for (const [key, c] of Object.entries(value)) {
      const cmp = setCmp(c);
      if (!cmp || !['id', 'type', 'name'].includes(key)) return null;
      const ids = r.statuses(key === 'id' ? { ids: cmp.values } : key === 'type' ? { types: cmp.values } : { names: cmp.values });
      // Triage no es un status en Track: "estado es Triage" no tiene equivalente.
      if (!ids.length) return null;
      const rule = setRule('status', cmp.op, ids);
      if (!rule) return null;
      rules.push(rule);
    }
    return rules.length ? rules : null;
  }

  if (field === 'priority') {
    if (value.null === true) return [{ field: 'priority', op: 'is', values: ['none'] }];
    const n = (x: unknown) => (typeof x === 'number' ? x : NaN);
    const keep = [0, 1, 2, 3, 4].filter((p) => {
      if (value.eq !== undefined && p !== n(value.eq)) return false;
      if (value.neq !== undefined && p === n(value.neq)) return false;
      if (Array.isArray(value.in) && !value.in.includes(p)) return false;
      if (Array.isArray(value.nin) && value.nin.includes(p)) return false;
      if (value.lt !== undefined && !(p < n(value.lt))) return false;
      if (value.lte !== undefined && !(p <= n(value.lte))) return false;
      if (value.gt !== undefined && !(p > n(value.gt))) return false;
      if (value.gte !== undefined && !(p >= n(value.gte))) return false;
      return true;
    });
    if (keep.length === 5 || !keep.length) return null;
    return [{ field: 'priority', op: 'is', values: keep.map((p) => PRIORITY_BY_NUMBER[p]) }];
  }

  if (field === 'labels') {
    if (value.null === true) return [{ field: 'label', op: 'empty', values: [] }];
    if (value.null === false) return [{ field: 'label', op: 'not_empty', values: [] }];
    // some = "incluye alguno"; every con nin / none = "no incluye ninguno".
    const pick = (inner: unknown, negate: boolean): FilterRule[] | null => {
      if (!isObj(inner)) return null;
      const byId = setCmp(inner.id);
      const byName = setCmp(inner.name);
      const cmp = byId ?? byName;
      if (!cmp) return null;
      const ids = cmp.values.map((v) => (byId ? r.label(v) : r.labelByName(v)));
      if (ids.some((x) => !x)) return null;
      const op = negate ? (cmp.op === 'is' ? 'is_not' : 'is') : cmp.op;
      const rule = setRule('label', op, ids as string[]);
      return rule ? [rule] : null;
    };
    if (value.some !== undefined) return pick(value.some, false);
    if (value.none !== undefined) return pick(value.none, true);
    if (value.every !== undefined) {
      const every = value.every as Obj;
      const c = setCmp(isObj(every) ? (every.id ?? every.name) : null);
      // "Todos sus labels no son X" = no incluye X. "Todos son X" no tiene equivalente.
      return c?.op === 'is_not' ? pick(every, false) : null;
    }
    if (value.id !== undefined || value.name !== undefined) return pick(value, false);
    return null;
  }

  if (field === 'project' || field === 'cycle' || field === 'team') {
    const target: FilterRule['field'] = field === 'project' ? 'project' : field;
    if (value.null === true && field !== 'team') return [{ field: target, op: 'empty', values: [] }];
    if (value.null === false && field !== 'team') return [{ field: target, op: 'not_empty', values: [] }];
    const byId = setCmp(value.id);
    const byKey = field === 'team' ? setCmp(value.key) : null;
    const cmp = byId ?? byKey;
    if (!cmp || Object.keys(value).some((k) => !['id', 'key'].includes(k))) return null;
    const resolve = field === 'project' ? r.plan : field === 'cycle' ? r.cycle : r.team;
    const ids = cmp.values.map((v) => resolve(v));
    if (ids.some((x) => !x)) return null;
    const rule = setRule(target, cmp.op, ids as string[]);
    return rule ? [rule] : null;
  }

  if (field === 'estimate') {
    if (value.null === true) return [{ field: 'estimate', op: 'empty', values: [] }];
    if (value.null === false) return [{ field: 'estimate', op: 'not_empty', values: [] }];
    const rules: FilterRule[] = [];
    const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : null);
    for (const [k, c] of Object.entries(value)) {
      if (k === 'eq' || k === 'in') {
        const vals = strs(Array.isArray(c) ? c.map(String) : num(c) !== null ? String(c) : null);
        if (!vals.length) return null;
        rules.push({ field: 'estimate', op: 'is', values: vals });
      } else if (k === 'neq' || k === 'nin') {
        const vals = strs(Array.isArray(c) ? c.map(String) : num(c) !== null ? String(c) : null);
        if (!vals.length) return null;
        rules.push({ field: 'estimate', op: 'is_not', values: vals });
      } else if (k === 'gte' || k === 'gt') {
        const v = num(c);
        if (v === null) return null;
        rules.push({ field: 'estimate', op: 'gte', values: [String(k === 'gt' ? v + 1 : v)] });
      } else if (k === 'lte' || k === 'lt') {
        const v = num(c);
        if (v === null) return null;
        rules.push({ field: 'estimate', op: 'lte', values: [String(k === 'lt' ? v - 1 : v)] });
      } else return null;
    }
    return rules.length ? rules : null;
  }

  if (DATE_FIELDS[field]) {
    const target = DATE_FIELDS[field];
    if (value.null === true) return field === 'dueDate' ? [{ field: target, op: 'empty', values: [] }] : null;
    if (value.null === false) return field === 'dueDate' ? [{ field: target, op: 'not_empty', values: [] }] : [];
    const rules: FilterRule[] = [];
    for (const [k, c] of Object.entries(value)) {
      // Track compara "antes de" y "después de" sin incluir el día: lte y gte corren un día.
      const shift = k === 'lte' ? 1 : k === 'gte' ? -1 : 0;
      // eq / neq: un día calendario (Hoy, Ayer o una fecha), como el "is / is not" de Track.
      const op =
        k === 'lt' || k === 'lte' ? 'before' : k === 'gt' || k === 'gte' ? 'after' : k === 'eq' ? 'is' : k === 'neq' ? 'is_not' : null;
      const day = op ? linearDateValue(c, shift) : null;
      if (!op || !day) return null;
      rules.push({ field: target, op, values: [day] });
    }
    return rules.length ? rules : null;
  }

  if (field === 'parent') {
    if (value.null === true) return [{ field: 'hierarchy', op: 'is', values: ['top'] }];
    if (value.null === false) return [{ field: 'hierarchy', op: 'is', values: ['sub'] }];
    return null;
  }

  if (RELATION_FIELDS[field]) {
    const yes = value.eq === true || value.neq === false;
    const no = value.eq === false || value.neq === true;
    if (!yes && !no) return null;
    return [{ field: 'relation', op: yes ? 'is' : 'is_not', values: [RELATION_FIELDS[field]] }];
  }

  if (field === 'searchableContent' || field === 'title') {
    const text = [value.contains, value.containsIgnoreCase, value.containsIgnoreCaseAndAccent].find((x) => typeof x === 'string' && x.trim());
    if (typeof text !== 'string' || q.text) return null;
    q.text = text.trim().slice(0, 200);
    return [];
  }

  return null;
}

/** Condiciones de un IssueFilter (sin and/or): una por clave. */
function entries(f: Obj): Array<[string, unknown]> {
  return Object.entries(f).filter(([k]) => k !== 'and' && k !== 'or');
}

/** OR dentro de un AND: solo si todas sus partes son "es" del mismo campo (se juntan en una regla). */
function mergeOr(parts: unknown[], r: LinearViewResolver, q: { text: string }): FilterRule | null {
  let merged = null as FilterRule | null;
  for (const part of parts) {
    if (!isObj(part)) return null;
    const conds = entries(part);
    if (conds.length !== 1 || part.and || part.or) return null;
    const rules = conditionToRules(conds[0][0], conds[0][1], r, q);
    if (!rules || rules.length !== 1) return null;
    const rule = rules[0];
    const values = rule.op === 'empty' ? [NONE_VALUE] : rule.op === 'is' ? rule.values : null;
    // Una regla de fecha compara un solo día: "hoy o ayer" no entra en una regla.
    if (!values || rule.field === 'relation' || rule.field === 'hierarchy' || fieldKind(rule.field) === 'date') return null;
    if (merged && merged.field !== rule.field) return null;
    const prev: string[] = merged ? merged.values : [];
    merged = { field: rule.field, op: 'is', values: [...new Set([...prev, ...values])] };
  }
  return merged && merged.values.length <= MAX_VALUES ? merged : null;
}

/** IssueFilter de Linear → filtro de una vista de Track. */
export function convertLinearFilter(data: unknown, r: LinearViewResolver): ConvertedFilter {
  const out: ConvertedFilter = { match: 'and', rules: [], q: '', dropped: 0 };
  if (!isObj(data)) return out;
  const q = { text: '' };

  // Solo un OR arriba: "alguna de estas condiciones".
  if (Array.isArray(data.or) && !entries(data).length && !data.and) {
    out.match = 'or';
    for (const part of data.or) {
      const conds = isObj(part) ? entries(part) : [];
      const nested = isObj(part) && (part.and || part.or);
      const rules = conds.length === 1 && !nested ? conditionToRules(conds[0][0], conds[0][1], r, { text: 'x' }) : null;
      // En un OR cada parte tiene que ser una sola regla (y la búsqueda de texto no es una regla).
      if (rules && rules.length === 1) out.rules.push(rules[0]);
      else out.dropped += 1;
    }
    return finish(out);
  }

  const walk = (f: Obj) => {
    for (const [field, value] of entries(f)) {
      const rules = conditionToRules(field, value, r, q);
      if (rules) out.rules.push(...rules);
      else out.dropped += 1;
    }
    if (Array.isArray(f.and)) for (const part of f.and) if (isObj(part)) walk(part);
    if (Array.isArray(f.or)) {
      const merged = mergeOr(f.or, r, q);
      if (merged) out.rules.push(merged);
      else out.dropped += 1;
    }
  };
  walk(data);
  out.q = q.text;
  return finish(out);
}

const MAX_RULES = 20;

function finish(out: ConvertedFilter): ConvertedFilter {
  if (out.rules.length > MAX_RULES) {
    out.dropped += out.rules.length - MAX_RULES;
    out.rules = out.rules.slice(0, MAX_RULES);
  }
  return out;
}

// ---------- Cómo se ve ----------

/** Agrupado de Linear → agrupado de Track, según la lista (team o Issues del workspace). */
export function linearGrouping(value: string | null, kind: 'team' | 'workspace'): IssueGroupBy {
  switch (value) {
    case 'workflowState':
    case 'state':
      return 'status';
    case 'assignee':
      return 'assignee';
    case 'priority':
      return 'priority';
    case 'cycle':
      return 'cycle';
    case 'label':
      return 'label';
    case 'release':
      return 'release';
    case 'project':
      return kind === 'workspace' ? 'plan' : 'none';
    case 'team':
      return kind === 'workspace' ? 'project' : 'none';
    case 'noGrouping':
    case 'none':
      return 'none';
    default:
      return 'status';
  }
}

export function linearOrdering(value: string | null): IssueSort {
  switch (value) {
    case 'manual':
      return 'manual';
    case 'priority':
      return 'priority';
    case 'createdAt':
      return 'newest';
    case 'updatedAt':
      return 'updated';
    case 'dueDate':
      return 'due';
    case 'estimate':
      return 'estimate';
    case 'customerCount':
      return 'customers';
    case 'customerRevenue':
      return 'revenue';
    case 'timeInCurrentStatus':
    case 'timeInStatus':
      return 'status_time';
    default:
      return 'priority';
  }
}

export function linearLayout(value: string | null): ListLayout {
  if (value === 'board') return 'board';
  if (value === 'timeline') return 'gantt';
  return 'list';
}

/** Completados de Linear (all, past week, none...) → los de Track (all, week, none). */
export function linearCompleted(value: string | null): 'all' | 'week' | 'none' {
  const v = (value ?? '').toLowerCase();
  if (!v || v === 'all') return 'all';
  if (v.includes('none') || v === 'hide') return 'none';
  return 'week';
}

/** Lo que se guarda en la columna `filters` de la vista (lo mismo que arma viewPayload en lib/track-issue-list). */
export function linearViewFilters(item: LinearViewItem, f: ConvertedFilter, kind: 'team' | 'workspace'): Record<string, unknown> {
  const group = linearGrouping(item.grouping, kind);
  const sub = item.subGrouping ? linearGrouping(item.subGrouping, kind) : 'none';
  const completed = linearCompleted(item.showCompletedIssues);
  return {
    match: f.match,
    rules: f.rules,
    q: f.q,
    groupBy: group,
    ...(sub !== 'none' && sub !== group ? { subGroupBy: sub } : {}),
    ...(item.showSubIssues === false ? { subIssues: 'hide' } : {}),
    ...(completed !== 'all' ? { completed } : {}),
  };
}

/** Categoría de Track para un tipo de estado de Linear (null: Triage, que en Track es una cola). */
export function linearTypeCategory(type: string): string | null {
  return type === 'triage' ? null : linearStateCategory(type);
}
