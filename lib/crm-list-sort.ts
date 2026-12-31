/**
 * CRM — orden de las tablas por owner y por custom fields (contactos,
 * empresas y deals). Puro: arma el ORDER BY y valida el valor de `?sort=`.
 *
 * Valores:
 * - `owner` / `owner_desc`: por nombre (o email) del owner; sin owner al final.
 * - `cf:<name>` / `cf:<name>:desc`: por el custom field `<name>`; vacíos al final.
 *   Números y monedas ordenan como número; el resto como texto sin mayúsculas.
 */
import type { CustomFilterType as FilterFieldType } from './crm-custom-fields';

export const OWNER_SORTS = ['owner', 'owner_desc'] as const;
export type OwnerSort = (typeof OWNER_SORTS)[number];
export type CustomSort = `cf:${string}`;
export type ExtraSort = OwnerSort | CustomSort;

const NAME = /^[A-Za-z0-9_\-]{1,100}$/;

/** `cf:<name>[:desc]` → { name, desc }; null si no es un orden por custom field. */
export function parseCustomSort(sort: string | undefined | null): { name: string; desc: boolean } | null {
  if (!sort || !sort.startsWith('cf:')) return null;
  const rest = sort.slice(3);
  const desc = rest.endsWith(':desc');
  const name = desc ? rest.slice(0, -5) : rest;
  return NAME.test(name) ? { name, desc } : null;
}

export function customSortValue(name: string, desc = false): CustomSort {
  return `cf:${name}${desc ? ':desc' : ''}`;
}

/** ¿Es un orden extra válido? Los de custom field tienen que existir en `customTypes`. */
export function isExtraSort(
  sort: string | undefined | null,
  customTypes: Record<string, FilterFieldType> = {},
): sort is ExtraSort {
  if (!sort) return false;
  if ((OWNER_SORTS as readonly string[]).includes(sort)) return true;
  const cs = parseCustomSort(sort);
  return !!cs && Object.prototype.hasOwnProperty.call(customTypes, cs.name);
}

/**
 * Columna de un valor de `?sort=` (sin la dirección): `amount` y `amount_asc`
 * son la misma, igual que `cf:x` y `cf:x:desc`, `owner` y `owner_desc`, o
 * `newest` y `oldest` (la fecha de creación).
 */
export function sortColumn(sort: string): string {
  if (sort === 'newest' || sort === 'oldest') return 'created';
  if (sort.startsWith('cf:')) return sort.replace(/:desc$/, '');
  return sort.replace(/_(asc|desc)$/, '');
}

/** Divide un ORDER BY en sus términos, sin cortar dentro de paréntesis ni de comillas. */
function orderTerms(order: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let quote: string | null = null;
  let cur = '';
  for (const ch of order) {
    if (quote) {
      if (ch === quote) quote = null;
    } else if (ch === "'" || ch === '"') quote = ch;
    else if (ch === '(') depth++;
    else if (ch === ')') depth--;
    else if (ch === ',' && depth === 0) {
      out.push(cur.trim());
      cur = '';
      continue;
    }
    cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

const UNIQUE_TIE = /^\w+\.(id|rowid)(\s+(ASC|DESC))?$/i;
const CREATED_TIE = /^\w+\.created_at(\s+(ASC|DESC))?$/i;

/**
 * "Ordenar por X y después por Y" (HubSpot no lo tiene): el ORDER BY del
 * primero sin sus desempates (`id`, `rowid` y la fecha de creación que va
 * detrás de la clave) y después el del segundo completo, con los suyos.
 */
export function combineOrders(primary: string, secondary: string): string {
  const terms = orderTerms(primary);
  while (terms.length > 1 && UNIQUE_TIE.test(terms[terms.length - 1])) terms.pop();
  while (terms.length > 1 && CREATED_TIE.test(terms[terms.length - 1])) terms.pop();
  return `${terms.join(', ')}, ${secondary}`;
}

/**
 * El "después por" que vale para `sort`: '' si no hay, si es de la misma
 * columna, si alguno de los dos es por fecha de creación (no deja empates) o
 * si `isValid` no lo conoce.
 */
export function thenBySort(sort: string, sort2: string | undefined | null, isValid: (s: string) => boolean): string {
  if (!sort2 || sortColumn(sort) === 'created' || sortColumn(sort2) === 'created') return '';
  if (sortColumn(sort2) === sortColumn(sort)) return '';
  return isValid(sort2) ? sort2 : '';
}

/**
 * ORDER BY de `sort` con `sort2` para los empates. `orderOf` da el de un
 * valor (null si no lo conoce); `fallback` es el de siempre.
 */
export function orderWithThenBy(
  sort: string | undefined,
  sort2: string | undefined,
  orderOf: (s: string) => string | null,
  fallback: string,
): string {
  const key = sort ?? 'newest';
  const primary = orderOf(key);
  // Un primer orden que no existe es el de siempre (Más nuevos): sin empates que desempatar.
  if (primary === null) return fallback;
  const second = thenBySort(key, sort2, (s) => orderOf(s) !== null);
  return second ? combineOrders(primary, orderOf(second)!) : primary;
}

/**
 * ORDER BY para un orden extra sobre la tabla con alias `alias`; null si
 * `sort` no es uno (el llamador usa su orden de siempre).
 */
export function extraSortOrder(
  alias: 'c' | 'co' | 'd',
  sort: string | undefined | null,
  customTypes: Record<string, FilterFieldType> = {},
): string | null {
  if (!isExtraSort(sort, customTypes)) return null;
  if (sort === 'owner' || sort === 'owner_desc') {
    const expr = `(SELECT COALESCE(NULLIF(ou.name, ''), ou.email) FROM users ou WHERE ou.id = ${alias}.owner_id)`;
    const dir = sort === 'owner' ? 'ASC' : 'DESC';
    return `${expr} IS NULL, ${expr} COLLATE NOCASE ${dir}, ${alias}.created_at DESC, ${alias}.id`;
  }
  const cs = parseCustomSort(sort)!;
  const base = `json_extract(${alias}.custom, '$."${cs.name}"')`;
  const type = customTypes[cs.name];
  const dir = cs.desc ? 'DESC' : 'ASC';
  // multiselect se guarda como lista JSON: ordena por su texto (primera opción primero).
  const expr = type === 'number' ? `CAST(${base} AS REAL)` : `${base}`;
  const empty = type === 'number' ? `${base} IS NULL OR ${base} = ''` : `${base} IS NULL OR ${base} = '' OR ${base} = '[]'`;
  const collate = type === 'number' ? '' : ' COLLATE NOCASE';
  return `(${empty}), ${expr}${collate} ${dir}, ${alias}.created_at DESC, ${alias}.id`;
}
