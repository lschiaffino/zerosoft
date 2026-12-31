/** Selección de filas de las tablas de tickets y leads (RecordSelection), sin React para probarla sola. */

/** Cambia la selección según el clic: agrega o saca un id; con todos marcados, el de la cabecera los saca a todos. */
export function nextSelection(prev: Set<string>, rowIds: string[], id: string | 'all'): Set<string> {
  if (id === 'all') {
    const all = rowIds.length > 0 && rowIds.every((r) => prev.has(r));
    return all ? new Set() : new Set(rowIds);
  }
  const next = new Set(prev);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}

/** Lo que queda elegido cuando cambian las filas (otra página, filtro o refresco): solo lo que sigue a la vista. */
export function keepShown(prev: Set<string>, rowIds: string[]): Set<string> {
  if (!prev.size) return prev;
  const shown = new Set(rowIds);
  return [...prev].every((id) => shown.has(id)) ? prev : new Set([...prev].filter((id) => shown.has(id)));
}

/** Tope de "Elegir los N de esta vista" en tickets y leads (el mismo que en contactos, empresas y deals). */
export const RECORD_MATCHING_CAP = 1000;

/** Lo que toma "Elegir los N de esta vista": cuántos (con el tope) de cuántos coinciden. */
export function matchingCount(total: number): { count: number; total: number } {
  const n = Math.max(0, Math.floor(total));
  return { count: Math.min(n, RECORD_MATCHING_CAP), total: n };
}
