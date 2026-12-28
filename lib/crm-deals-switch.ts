/**
 * Links del listado de deals que cambian de board a tabla o de pipeline:
 * llevan lo que la persona tiene puesto (búsqueda, filtros, orden, columnas y
 * la vista activa), como ya hacen Tickets y Leads. Antes solo llevaban la
 * vista guardada y lo que no estaba guardado se perdía al cambiar.
 *
 * En otro pipeline, una etapa del anterior no filtra nada: la page solo usa
 * etapas de su pipeline y valida contra ellas los filtros avanzados.
 */
export function dealsSwitchQuery(
  current: Readonly<Record<string, string>>,
  target: { pipeline: string; view: 'board' | 'table' },
): Record<string, string> {
  const next: Record<string, string> = {};
  for (const [k, v] of Object.entries(current)) {
    if (k === 'pipeline' || k === 'view' || k === 'page' || !v) continue;
    next[k] = v;
  }
  next.pipeline = target.pipeline;
  if (target.view === 'table') next.view = 'table';
  return next;
}
