/**
 * La vista de trabajo de un cycle: qué de la lista cambia los números de arriba (avance, alcance, carga por persona).
 * Sin imports de servidor: lo usa el cliente.
 */

interface SignatureIssue {
  id: string;
  status_id: string | null;
  estimate: number | null;
  assignee_id: string | null;
  cycle_id: string | null;
}

/**
 * Firma de los issues cargados para saber si hay que volver a pedir las métricas: cambia con un alta o una baja, o
 * cuando cambia el estado, la estimación, el asignado o el cycle de un issue. Reordenar o renombrar no la cambia.
 * Las filas todavía sin guardar (id provisorio) no cuentan: la métrica se pide cuando el issue ya existe.
 */
export function cycleListSignature(issues: readonly SignatureIssue[], isPending: (id: string) => boolean = (id) => id.startsWith('tmp-') || id.startsWith('offline-')): string {
  return issues
    .filter((i) => !isPending(i.id))
    .map((i) => `${i.id}:${i.status_id ?? ''}:${i.estimate ?? ''}:${i.assignee_id ?? ''}:${i.cycle_id ?? ''}`)
    .sort()
    .join('|');
}
