/**
 * Piezas de SQL de las consultas de Analytics (puras): filtros de
 * propiedades, cohortes y joins. Todo valor va como parámetro; las claves de
 * propiedades van dentro del path JSON como parámetro también (`$."clave"`).
 */
import { filterRange, filterValues, type ActionStep, type CohortDefinition, type PropertyFilter } from './types';

export type Arg = string | number | null;
export interface Frag {
  sql: string;
  args: Arg[];
}

/** Propiedades de evento con columna propia (más rápidas que json_extract). */
export const EVENT_COLUMNS: Record<string, string> = {
  event: 'e.event',
  distinct_id: 'e.distinct_id',
  $current_url: 'e.url',
  $pathname: 'e.pathname',
  $host: 'e.host',
  $referrer: 'e.referrer',
  $referring_domain: 'e.referring_domain',
  utm_source: 'e.utm_source',
  utm_medium: 'e.utm_medium',
  utm_campaign: 'e.utm_campaign',
  $browser: 'e.browser',
  $os: 'e.os',
  $device_type: 'e.device',
  $geoip_country_code: 'e.country',
  $session_id: 'e.session_id',
};

/** Path JSON de una clave (la clave ya viene validada: sin comillas ni barras). */
export function jsonPath(key: string): string {
  if (/["\\]/.test(key)) throw new Error('invalid_property_key');
  return `$."${key}"`;
}

/** Valor de una propiedad como texto ('true'/'false' para booleanos, como en JS). */
export function propText(key: string, type: 'event' | 'person', eventAlias = 'e', personAlias = 'p'): Frag {
  if (type === 'event' && EVENT_COLUMNS[key]) return { sql: EVENT_COLUMNS[key].replace(/^e\./, `${eventAlias}.`), args: [] };
  const col = type === 'person' ? `${personAlias}.properties` : `${eventAlias}.properties`;
  const path = jsonPath(key);
  return {
    sql: `(CASE json_type(${col}, ?) WHEN 'true' THEN 'true' WHEN 'false' THEN 'false' ELSE CAST(json_extract(${col}, ?) AS TEXT) END)`,
    args: [path, path],
  };
}

/** Propiedad del grupo al que pertenece el evento (la dice analytics_groups). */
export function groupPropText(key: string, groupType: string, eventAlias = 'e'): Frag {
  return {
    sql: `(SELECT CAST(json_extract(g.properties, ?) AS TEXT) FROM analytics_groups g WHERE g.project_id = ${eventAlias}.project_id AND g.group_type = ? AND g.group_key = json_extract(${eventAlias}.properties, ?))`,
    args: [jsonPath(key), groupType, `$."$groups"."${groupType.replace(/"/g, '')}"`],
  };
}

function propRaw(key: string, type: 'event' | 'person', eventAlias = 'e', personAlias = 'p'): Frag {
  if (type === 'event' && EVENT_COLUMNS[key]) return { sql: EVENT_COLUMNS[key].replace(/^e\./, `${eventAlias}.`), args: [] };
  const col = type === 'person' ? `${personAlias}.properties` : `${eventAlias}.properties`;
  return { sql: `json_extract(${col}, ?)`, args: [jsonPath(key)] };
}

const NUMERIC_SQL_OPS = { gt: '>', gte: '>=', lt: '<', lte: '<=' } as const;

const likeEscape = (v: string) => v.replace(/[\\%_]/g, (m) => `\\${m}`);

/** Un filtro → condición SQL. Igualdades sin distinguir mayúsculas (como matchProperty). */
export function filterSql(f: Pick<PropertyFilter, 'key' | 'op' | 'value' | 'type'>, eventAlias = 'e', personAlias = 'p'): Frag {
  const type = f.type ?? 'event';
  const value = f.value === undefined || f.value === null ? '' : String(f.value);
  switch (f.op) {
    case 'is_set': {
      const r = propRaw(f.key, type, eventAlias, personAlias);
      return { sql: `${r.sql} IS NOT NULL`, args: r.args };
    }
    case 'is_not_set': {
      const r = propRaw(f.key, type, eventAlias, personAlias);
      return { sql: `${r.sql} IS NULL`, args: r.args };
    }
    case 'eq':
    case 'neq': {
      const t = propText(f.key, type, eventAlias, personAlias);
      // Una lista: igual a cualquiera de los valores, o distinto de todos. Una lista vacía no filtra nada de más.
      const values = Array.isArray(f.value) ? filterValues(f.value) : [value];
      if (!values.length) return { sql: f.op === 'eq' ? '0' : '1', args: [] };
      const list = values.map(() => 'lower(?)').join(', ');
      if (f.op === 'eq') return { sql: `lower(${t.sql}) IN (${list})`, args: [...t.args, ...values] };
      return { sql: `(${t.sql} IS NULL OR lower(${t.sql}) NOT IN (${list}))`, args: [...t.args, ...t.args, ...values] };
    }
    case 'contains': {
      const t = propText(f.key, type, eventAlias, personAlias);
      return { sql: `${t.sql} LIKE ? ESCAPE '\\'`, args: [...t.args, `%${likeEscape(value)}%`] };
    }
    case 'not_contains': {
      const t = propText(f.key, type, eventAlias, personAlias);
      return { sql: `(${t.sql} IS NULL OR ${t.sql} NOT LIKE ? ESCAPE '\\')`, args: [...t.args, ...t.args, `%${likeEscape(value)}%`] };
    }
    case 'starts_with':
    case 'ends_with': {
      const t = propText(f.key, type, eventAlias, personAlias);
      const pattern = f.op === 'starts_with' ? `${likeEscape(value)}%` : `%${likeEscape(value)}`;
      return { sql: `${t.sql} LIKE ? ESCAPE '\\'`, args: [...t.args, pattern] };
    }
    case 'gt':
    case 'gte':
    case 'lt':
    case 'lte': {
      const r = propRaw(f.key, type, eventAlias, personAlias);
      const n = Number(f.value);
      if (f.value === null || f.value === undefined || f.value === '' || Array.isArray(f.value) || !Number.isFinite(n)) return { sql: '0', args: [] };
      return { sql: `(${r.sql} IS NOT NULL AND CAST(${r.sql} AS REAL) ${NUMERIC_SQL_OPS[f.op]} ?)`, args: [...r.args, ...r.args, n] };
    }
    case 'between':
    case 'not_between': {
      const range = filterRange(f.value);
      if (!range) return { sql: '0', args: [] };
      const r = propRaw(f.key, type, eventAlias, personAlias);
      return { sql: `(${r.sql} IS NOT NULL AND CAST(${r.sql} AS REAL) ${f.op === 'between' ? 'BETWEEN' : 'NOT BETWEEN'} ? AND ?)`, args: [...r.args, ...r.args, range[0], range[1]] };
    }
    default:
      return { sql: '1', args: [] };
  }
}

/** Varios filtros (AND). '' si no hay. */
export function filtersSql(filters: ReadonlyArray<Pick<PropertyFilter, 'key' | 'op' | 'value' | 'type'>>, eventAlias = 'e', personAlias = 'p'): Frag {
  if (!filters.length) return { sql: '', args: [] };
  const parts = filters.map((f) => filterSql(f, eventAlias, personAlias));
  return { sql: parts.map((p) => p.sql).join(' AND '), args: parts.flatMap((p) => p.args) };
}

export function needsPerson(filters: ReadonlyArray<Pick<PropertyFilter, 'type'>>): boolean {
  return filters.some((f) => f.type === 'person');
}

/** Joins a la persona de cada evento (la clave de persona es m.person_id, o el distinct_id si no hay). */
export function personJoins(withProps: boolean, eventAlias = 'e'): string {
  const ids = `LEFT JOIN analytics_person_ids m ON m.project_id = ${eventAlias}.project_id AND m.distinct_id = ${eventAlias}.distinct_id`;
  return withProps ? `${ids} LEFT JOIN analytics_persons p ON p.id = m.person_id` : ids;
}

export const PERSON_KEY = 'COALESCE(m.person_id, e.distinct_id)';

/** Clave del grupo de un evento: un parámetro con el path `$."$groups"."tipo"`. */
export function groupKeySql(eventAlias = 'e'): string {
  return `json_extract(${eventAlias}.properties, ?)`;
}

/** Valor numérico de una propiedad del evento (lo que no es número queda NULL y no suma). */
export function numericProp(key: string, eventAlias = 'e'): Frag {
  const path = jsonPath(key);
  const col = `${eventAlias}.properties`;
  return {
    sql: `(CASE WHEN json_type(${col}, ?) IN ('integer', 'real') THEN CAST(json_extract(${col}, ?) AS REAL) WHEN json_type(${col}, ?) = 'text' AND CAST(json_extract(${col}, ?) AS REAL) != 0 THEN CAST(json_extract(${col}, ?) AS REAL) END)`,
    args: [path, path, path, path, path],
  };
}

/** Una acción: cualquiera de sus pasos (evento, URL que contiene y filtros). */
export function actionSql(steps: ActionStep[], eventAlias = 'e', personAlias = 'p'): Frag {
  if (!steps.length) return { sql: '0', args: [] };
  const parts = steps.map((st) => {
    const sql: string[] = [];
    const args: Arg[] = [];
    if (st.event !== '*') {
      sql.push(`${eventAlias}.event = ?`);
      args.push(st.event);
    }
    if (st.urlContains) {
      sql.push(`${eventAlias}.url LIKE ? ESCAPE '\\'`);
      args.push(`%${likeEscape(st.urlContains)}%`);
    }
    const f = filtersSql((st.filters ?? []).filter((x) => x.type !== 'person'), eventAlias, personAlias);
    if (f.sql) {
      sql.push(f.sql);
      args.push(...f.args);
    }
    return { sql: sql.length ? `(${sql.join(' AND ')})` : '1', args };
  });
  return { sql: `(${parts.map((x) => x.sql).join(' OR ')})`, args: parts.flatMap((x) => x.args) };
}

function behaviorSql(projectId: string, b: { event: string; days: number; minCount: number }, now: number): Frag {
  return {
    sql: `SELECT COALESCE(cm.person_id, ce.distinct_id) FROM analytics_events ce
          LEFT JOIN analytics_person_ids cm ON cm.project_id = ce.project_id AND cm.distinct_id = ce.distinct_id
          WHERE ce.project_id = ? AND ce.event = ? AND ce.ts >= ?
          GROUP BY 1 HAVING COUNT(*) >= ?`,
    args: [projectId, b.event, now - b.days * 86_400_000, b.minCount],
  };
}

/** Hasta cuántos niveles se sigue una cohorte dentro de otra. */
export const COHORT_NESTING_MAX_DEPTH = 5;

/** Ninguna persona (una cohorte que ya no existe, un ciclo o demasiada profundidad). */
const NOBODY: Frag = { sql: 'SELECT NULL WHERE 0', args: [] };

/**
 * Personas de una cohorte (subconsulta de ids de persona): las que cumplen
 * las propiedades y/o hicieron el evento al menos N veces en los últimos D días.
 * `refs` trae las definiciones de las cohortes que esta usa adentro (ver
 * loadCohortRefs); una que falta, un ciclo o más de COHORT_NESTING_MAX_DEPTH
 * niveles no suman a nadie.
 */
export function cohortSql(
  projectId: string,
  def: CohortDefinition,
  now: number,
  cohortId?: string,
  refs: ReadonlyMap<string, CohortDefinition> = new Map(),
  chain: readonly string[] = cohortId ? [cohortId] : [],
): Frag {
  if (def.type === 'static') {
    return { sql: 'SELECT cmm.person_key FROM analytics_cohort_members cmm WHERE cmm.cohort_id = ? AND cmm.project_id = ?', args: [cohortId ?? '', projectId] };
  }
  if (def.groups?.length) {
    // INTERSECT y EXCEPT van sin precedencia en SQLite: cada grupo en su propia subconsulta, unidos con UNION.
    const groups = def.groups.map((g, gi) => {
      const parts: Frag[] = [];
      const negated: Frag[] = [];
      const allPersons: Frag = { sql: 'SELECT cp.id FROM analytics_persons cp WHERE cp.project_id = ?', args: [projectId] };
      if (g.properties.length) {
        const f = filtersSql(g.properties.map((x) => ({ ...x, type: 'person' as const })), 'e', 'cp');
        parts.push({ sql: `SELECT cp.id FROM analytics_persons cp WHERE cp.project_id = ? AND ${f.sql}`, args: [projectId, ...f.args] });
      }
      for (const b of g.behaviors) (b.negate ? negated : parts).push(behaviorSql(projectId, b, now));
      for (const c of g.cohorts ?? []) {
        const inner = refs.get(c.cohortId);
        const sub = inner && !chain.includes(c.cohortId) && chain.length < COHORT_NESTING_MAX_DEPTH ? cohortSql(projectId, inner, now, c.cohortId, refs, [...chain, c.cohortId]) : NOBODY;
        // Cada cohorte en su subconsulta: la de adentro puede ser un UNION.
        (c.negate ? negated : parts).push({ sql: `SELECT * FROM (${sub.sql})`, args: sub.args });
      }
      if (!parts.length) parts.push(allPersons);
      const positive = parts.map((p) => p.sql).join(' INTERSECT ');
      const sql = negated.length ? `${positive} EXCEPT SELECT * FROM (${negated.map((n) => n.sql).join(' UNION ')})` : positive;
      return { sql: `SELECT * FROM (${sql}) g${gi}`, args: [...parts.flatMap((p) => p.args), ...negated.flatMap((n) => n.args)] };
    });
    return { sql: groups.map((g) => g.sql).join(' UNION '), args: groups.flatMap((g) => g.args) };
  }
  const parts: Frag[] = [];
  if (def.properties.length) {
    const f = filtersSql(def.properties.map((x) => ({ ...x, type: 'person' as const })), 'e', 'cp');
    parts.push({ sql: `SELECT cp.id FROM analytics_persons cp WHERE cp.project_id = ? AND ${f.sql}`, args: [projectId, ...f.args] });
  }
  if (def.behavior) {
    parts.push({
      sql: `SELECT COALESCE(cm.person_id, ce.distinct_id) FROM analytics_events ce
            LEFT JOIN analytics_person_ids cm ON cm.project_id = ce.project_id AND cm.distinct_id = ce.distinct_id
            WHERE ce.project_id = ? AND ce.event = ? AND ce.ts >= ?
            GROUP BY 1 HAVING COUNT(*) >= ?`,
      args: [projectId, def.behavior.event, now - def.behavior.days * 86_400_000, def.behavior.minCount],
    });
  }
  if (!parts.length) return { sql: 'SELECT cp.id FROM analytics_persons cp WHERE cp.project_id = ?', args: [projectId] };
  return { sql: parts.map((p) => p.sql).join(' INTERSECT '), args: parts.flatMap((p) => p.args) };
}

/** Ids de las cohortes que una definición usa adentro ("está en" / "no está en"). */
export function cohortRefIds(def: CohortDefinition): string[] {
  if (def.type === 'static') return [];
  return [...new Set((def.groups ?? []).flatMap((g) => (g.cohorts ?? []).map((c) => c.cohortId)))];
}

/**
 * Qué tiene de malo usar estas cohortes adentro de `selfId`: una que no está
 * en `refs` (no existe en el proyecto), un camino que vuelve a `selfId` o más
 * de COHORT_NESTING_MAX_DEPTH niveles. null si se puede guardar.
 */
export function cohortNestingError(
  selfId: string | null,
  def: CohortDefinition,
  refs: ReadonlyMap<string, CohortDefinition>,
): 'cohort_not_found' | 'cohort_cycle' | 'cohort_too_deep' | null {
  const walk = (d: CohortDefinition, chain: string[]): 'cohort_not_found' | 'cohort_cycle' | 'cohort_too_deep' | null => {
    for (const id of cohortRefIds(d)) {
      if (id === selfId || chain.includes(id)) return 'cohort_cycle';
      const inner = refs.get(id);
      if (!inner) return chain.length ? null : 'cohort_not_found';
      // Mismo corte que cohortSql: la cadena cuenta la cohorte que se guarda.
      if (1 + chain.length >= COHORT_NESTING_MAX_DEPTH) return 'cohort_too_deep';
      const err = walk(inner, [...chain, id]);
      if (err) return err;
    }
    return null;
  };
  return walk(def, []);
}
