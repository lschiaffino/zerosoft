/**
 * Lista de propiedades de Ajustes › Datos: búsqueda, filtros por objeto, tipo
 * y grupo, y export a CSV (como la página de propiedades de HubSpot). Módulo
 * puro: lo usan el panel (cliente) y los tests.
 */

/** Días que el archivo guarda una propiedad antes de borrarla para siempre (como HubSpot). */
export const ARCHIVE_RETENTION_DAYS = 90;

export interface PropertyListField {
  id: string;
  entity: string;
  name: string;
  label: string;
  type: string;
  group_name?: string | null;
  description?: string | null;
  options?: string;
  is_unique?: number | null;
}

export interface PropertyListFilter {
  query: string;
  /** '' = todos los objetos. */
  entity: string;
  /** '' = todos los tipos. */
  type: string;
  /** '' = todos los grupos; NO_GROUP = sin grupo. */
  group: string;
}

/** Valor del filtro de grupo para las propiedades sin grupo. */
export const NO_GROUP = '\u0000none';

function fold(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim();
}

/** ¿La propiedad pasa la búsqueda (etiqueta, nombre interno, grupo o descripción) y los filtros? */
export function matchesPropertyFilter(f: PropertyListField, filter: PropertyListFilter): boolean {
  if (filter.entity && f.entity !== filter.entity) return false;
  if (filter.type && f.type !== filter.type) return false;
  const group = (f.group_name ?? '').trim();
  if (filter.group === NO_GROUP ? group !== '' : filter.group && fold(group) !== fold(filter.group)) return false;
  const q = fold(filter.query);
  if (!q) return true;
  return [f.label, f.name, group, f.description ?? ''].some((v) => fold(v).includes(q));
}

/** Grupos usados (sin repetir, sin distinguir mayúsculas), en orden alfabético. */
export function propertyGroups(fields: Array<Pick<PropertyListField, 'group_name'>>): string[] {
  const seen = new Map<string, string>();
  for (const f of fields) {
    const g = (f.group_name ?? '').trim();
    if (g && !seen.has(fold(g))) seen.set(fold(g), g);
  }
  return [...seen.values()].sort((a, b) => a.localeCompare(b));
}

/** Celda CSV a salvo de fórmulas (= + - @ al principio se prefijan con '). */
function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  const s = String(value);
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

function optionList(raw: string | undefined): string {
  try {
    const v: unknown = JSON.parse(raw ?? '[]');
    return Array.isArray(v) ? v.filter((o) => typeof o === 'string').join('; ') : '';
  } catch {
    return '';
  }
}

export interface PropertyCsvLabels {
  headers: [label: string, name: string, object: string, type: string, group: string, description: string, options: string, unique: string, records: string];
  entity: (entity: string) => string;
  type: (type: string) => string;
  yes: string;
  no: string;
}

/** CSV de la lista (lo que se ve con los filtros puestos). `usage` vacío = sin columna de registros. */
export function propertiesCsv(fields: PropertyListField[], labels: PropertyCsvLabels, usage?: Record<string, number>): string {
  const withUsage = !!usage;
  const head = withUsage ? labels.headers : labels.headers.slice(0, 8);
  const lines = [head.map(csvCell).join(',')];
  for (const f of fields) {
    const cells: unknown[] = [
      f.label,
      f.name,
      labels.entity(f.entity),
      labels.type(f.type),
      f.group_name ?? '',
      f.description ?? '',
      optionList(f.options),
      f.is_unique ? labels.yes : labels.no,
    ];
    if (withUsage) cells.push(usage?.[f.id] ?? 0);
    lines.push(cells.map(csvCell).join(','));
  }
  // BOM: Excel abre bien los acentos.
  return `﻿${lines.join('\r\n')}\r\n`;
}
