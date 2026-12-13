/**
 * Equipos anidados: funciones puras (sin base), para el servidor y la UI.
 * Las reglas están en lib/crm-team-tree.ts.
 */
/** id de equipo → id del padre (null = primer nivel). */
export type TeamParents = ReadonlyMap<string, string | null>;

/** Los equipos dados y todos sus descendientes. Tolera ciclos e ids que no están. */
export function withDescendants(teamIds: Iterable<string>, parents: TeamParents): Set<string> {
  const children = new Map<string, string[]>();
  for (const [id, parent] of parents) {
    if (!parent || !parents.has(parent)) continue;
    const list = children.get(parent);
    if (list) list.push(id);
    else children.set(parent, [id]);
  }
  const out = new Set<string>();
  const queue = [...teamIds].filter((id) => parents.has(id));
  while (queue.length) {
    const id = queue.shift()!;
    if (out.has(id)) continue;
    out.add(id);
    for (const c of children.get(id) ?? []) if (!out.has(c)) queue.push(c);
  }
  return out;
}

/** Los equipos dados y todos sus ancestros. Tolera ciclos e ids que no están. */
export function withAncestors(teamIds: Iterable<string>, parents: TeamParents): Set<string> {
  const out = new Set<string>();
  for (const start of teamIds) {
    let id: string | null | undefined = start;
    while (id && parents.has(id) && !out.has(id)) {
      out.add(id);
      id = parents.get(id);
    }
  }
  return out;
}

/** ¿Poner a `teamId` bajo `parentId` armaría un ciclo? (el padre es él mismo o uno de sus descendientes). */
export function wouldCycle(teamId: string, parentId: string, parents: TeamParents): boolean {
  if (teamId === parentId) return true;
  return withDescendants([teamId], parents).has(parentId);
}

/** Profundidad de un equipo (1 = primer nivel). */
export function depthOf(teamId: string, parents: TeamParents): number {
  return withAncestors([teamId], parents).size;
}

/**
 * Orden de árbol para mostrar: cada padre seguido de sus hijos (por nombre),
 * con la profundidad para la sangría. Los que quedaron en un ciclo (no debería
 * haber) salen al final como de primer nivel.
 */
export function treeOrder<T extends { id: string; name: string; parentId: string | null }>(teams: T[]): Array<T & { depth: number }> {
  const byId = new Map(teams.map((t) => [t.id, t]));
  const kids = new Map<string | null, T[]>();
  for (const t of teams) {
    const p = t.parentId && byId.has(t.parentId) && t.parentId !== t.id ? t.parentId : null;
    const list = kids.get(p);
    if (list) list.push(t);
    else kids.set(p, [t]);
  }
  for (const list of kids.values()) list.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  const out: Array<T & { depth: number }> = [];
  const seen = new Set<string>();
  const walk = (parent: string | null, depth: number) => {
    for (const t of kids.get(parent) ?? []) {
      if (seen.has(t.id)) continue;
      seen.add(t.id);
      out.push({ ...t, depth });
      walk(t.id, depth + 1);
    }
  };
  walk(null, 0);
  for (const t of teams) if (!seen.has(t.id)) out.push({ ...t, depth: 0 });
  return out;
}
