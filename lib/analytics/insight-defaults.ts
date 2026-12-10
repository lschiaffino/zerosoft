/**
 * Las consultas con las que arranca un insight nuevo, con `excludeInternal`
 * prendido si el proyecto lo pide (Ajustes, gente interna). Solo cambia las
 * que tienen ese campo (caminos y SQL no lo tienen) y no toca los insights
 * guardados.
 */
export function withInternalDefault<T extends Record<string, object>>(drafts: T, excludeInternal: boolean): T {
  if (!excludeInternal) return drafts;
  const out = { ...drafts };
  for (const k of Object.keys(out) as Array<keyof T>) {
    const q = out[k];
    if ('excludeInternal' in q) out[k] = { ...q, excludeInternal: true };
  }
  return out;
}
