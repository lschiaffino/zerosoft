/**
 * Agrupa los productos por carpeta para el selector de line items del deal:
 * primero las carpetas por nombre, al final los que no tienen carpeta. Dentro
 * de cada grupo se respeta el orden que trae la lista. Puro.
 */
export interface ProductGroup<T> {
  /** Nombre de la carpeta; null = sin carpeta. */
  folder: string | null;
  items: T[];
}

export function groupProductsByFolder<T extends { folder?: string | null }>(products: T[]): Array<ProductGroup<T>> {
  const byFolder = new Map<string | null, T[]>();
  for (const p of products) {
    const key = p.folder || null;
    const list = byFolder.get(key);
    if (list) list.push(p);
    else byFolder.set(key, [p]);
  }
  const named = [...byFolder.keys()]
    .filter((k): k is string => k !== null)
    .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
  const groups: Array<ProductGroup<T>> = named.map((folder) => ({ folder, items: byFolder.get(folder)! }));
  const loose = byFolder.get(null);
  if (loose) groups.push({ folder: null, items: loose });
  return groups;
}
