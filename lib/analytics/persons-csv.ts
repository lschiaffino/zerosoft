import { personLabel, type PersonRow } from './types';

/** Tope de personas en un CSV de una lista (un punto, una celda, una cohorte). */
export const PERSONS_CSV_MAX = 2000;

/** Celda CSV: comillas cuando hace falta, y un apóstrofo antes de lo que una planilla tomaría como fórmula. */
function cell(v: unknown): string {
  let s = v === null || v === undefined ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** CSV de personas: id, nombre, email, distinct ids, identificada, primera y última vez y propiedades en JSON. */
export function personsCsv(persons: PersonRow[]): string {
  const head = ['person_id', 'name', 'email', 'distinct_ids', 'identified', 'first_seen', 'last_seen', 'properties'];
  const rows = persons.slice(0, PERSONS_CSV_MAX).map((p) => [
    p.id,
    personLabel(p),
    typeof p.properties.email === 'string' ? p.properties.email : '',
    p.distinctIds.join(' '),
    p.isIdentified ? 'true' : 'false',
    new Date(p.createdAt).toISOString(),
    new Date(p.lastSeen).toISOString(),
    JSON.stringify(p.properties),
  ]);
  return [head, ...rows].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
}
