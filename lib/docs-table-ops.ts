/** Operaciones puras sobre las filas de una tabla simple de Docs (insertar y borrar fila o columna). */
export const TABLE_MAX_ROWS = 200;
export const TABLE_MAX_COLS = 20;

function square(rows: string[][]): string[][] {
  const cols = Math.max(1, ...rows.map((r) => r.length));
  return rows.map((r) => Array.from({ length: cols }, (_, c) => r[c] ?? ''));
}

export function insertRow(rows: string[][], at: number): string[][] {
  const base = square(rows);
  if (base.length >= TABLE_MAX_ROWS) return base;
  const i = Math.max(0, Math.min(at, base.length));
  base.splice(i, 0, new Array(base[0]?.length ?? 1).fill(''));
  return base;
}

export function deleteRow(rows: string[][], at: number): string[][] {
  const base = square(rows);
  if (base.length <= 1 || at < 0 || at >= base.length) return base;
  base.splice(at, 1);
  return base;
}

export function insertCol(rows: string[][], at: number): string[][] {
  const base = square(rows);
  if ((base[0]?.length ?? 1) >= TABLE_MAX_COLS) return base;
  return base.map((r) => {
    const next = [...r];
    next.splice(Math.max(0, Math.min(at, next.length)), 0, '');
    return next;
  });
}

export function deleteCol(rows: string[][], at: number): string[][] {
  const base = square(rows);
  if ((base[0]?.length ?? 1) <= 1 || at < 0 || at >= base[0].length) return base;
  return base.map((r) => r.filter((_, c) => c !== at));
}
