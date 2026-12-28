/**
 * Track — grupos de labels como en Linear ("Type › Bug"). Un label con hijos
 * es un grupo: no se aplica a issues, solo ordena. Por defecto un issue lleva
 * un solo label de cada grupo (elegir "Feature" saca "Bug"); un grupo con
 * `multi_select` admite varios.
 *
 * Sin imports de servidor: lo usan la API (lib/track-labels) y los selectores.
 */

export interface GroupableLabel {
  id: string;
  name: string;
  parent_id?: string | null;
  /** Solo en grupos: 1 = admite varios labels a la vez. */
  multi_select?: number | boolean | null;
}

/** Ids de los labels que son grupo (tienen al menos un hijo). */
export function labelGroupIds(all: readonly GroupableLabel[]): Set<string> {
  const ids = new Set<string>();
  for (const l of all) if (l.parent_id) ids.add(l.parent_id);
  return ids;
}

/** Grupo de un solo label (null si el label no está en un grupo o el grupo admite varios). */
function exclusiveGroupOf(id: string, byId: Map<string, GroupableLabel>): string | null {
  const parent = byId.get(id)?.parent_id;
  if (!parent) return null;
  const group = byId.get(parent);
  if (group && group.multi_select) return null;
  return parent;
}

/**
 * Deja un solo label por grupo exclusivo: el último de la lista (el que se
 * acaba de elegir va al final). Con `previousIds` (los labels que el issue ya
 * tenía) solo se ordena un grupo si se le sumó un label nuevo: un issue que
 * ya traía dos del mismo grupo no pierde uno cuando se cambia otro label.
 */
export function applyLabelGroups<T extends { id: string }>(
  labels: readonly T[],
  all: readonly GroupableLabel[],
  previousIds?: Iterable<string>,
): T[] {
  const byId = new Map(all.map((l) => [l.id, l]));
  const before = previousIds ? new Set(previousIds) : null;
  const touched = new Set<string>();
  for (const l of labels) {
    const g = exclusiveGroupOf(l.id, byId);
    if (g && (!before || !before.has(l.id))) touched.add(g);
  }
  if (touched.size === 0) return [...labels];
  const keep = new Map<string, string>();
  for (const l of labels) {
    const g = exclusiveGroupOf(l.id, byId);
    if (g && touched.has(g)) keep.set(g, l.id);
  }
  return labels.filter((l) => {
    const g = exclusiveGroupOf(l.id, byId);
    return !g || !touched.has(g) || keep.get(g) === l.id;
  });
}

/**
 * Lo que queda al sumar `added` a `current` en un selector: en un grupo
 * exclusivo reemplaza a su hermano, si no se agrega al final.
 */
export function addLabelInGroup<T extends { id: string }>(current: readonly T[], added: T, all: readonly GroupableLabel[]): T[] {
  const rest = current.filter((l) => l.id !== added.id);
  return applyLabelGroups([...rest, added], all, rest.map((l) => l.id));
}

/** Nombre con su grupo delante ("Type › Bug"), para los selectores. */
export function labelPath(label: GroupableLabel, all: readonly GroupableLabel[]): string {
  const parent = label.parent_id ? all.find((l) => l.id === label.parent_id) : null;
  return parent ? `${parent.name} › ${label.name}` : label.name;
}

/**
 * Labels que se pueden aplicar a un issue (sin los grupos), con los de cada
 * grupo juntos detrás de su nombre, como el menú L de Linear.
 */
export function applicableLabels<T extends GroupableLabel>(all: readonly T[]): T[] {
  const groups = labelGroupIds(all);
  const sortKey = (l: T) => labelPath(l, all).toLowerCase();
  return all.filter((l) => !groups.has(l.id)).sort((a, b) => sortKey(a).localeCompare(sortKey(b)));
}
