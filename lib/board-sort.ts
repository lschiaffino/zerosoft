/** Orden de la lista de Board: puro, sin base de datos, para usarlo también en el cliente. */
export const BOARD_SORTS = ['updated', 'created', 'name'] as const;
export type BoardListSort = (typeof BOARD_SORTS)[number];

export function parseBoardListSort(value: unknown): BoardListSort {
  return BOARD_SORTS.includes(value as BoardListSort) ? (value as BoardListSort) : 'updated';
}

interface Sortable {
  name: string;
  created_at: string;
  updated_at: string;
}

/** 'updated' y 'created' de más nuevo a más viejo; 'name' de A a Z sin distinguir mayúsculas ni acentos ni el orden natural de los números. */
export function sortBoards<T extends Sortable>(items: readonly T[], sort: BoardListSort): T[] {
  const copy = [...items];
  if (sort === 'name') {
    const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });
    return copy.sort((a, b) => collator.compare(a.name, b.name));
  }
  const key = sort === 'created' ? 'created_at' : 'updated_at';
  return copy.sort((a, b) => (a[key] < b[key] ? 1 : a[key] > b[key] ? -1 : 0));
}
