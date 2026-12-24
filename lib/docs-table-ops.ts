/** Operaciones puras sobre las filas de una tabla simple de Docs (insertar, borrar, mover y duplicar fila o columna). */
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

/** Mueve una fila de `from` a `to` (las demás se corren). Fuera de rango o sin cambio: la tabla igual. */
export function moveRow(rows: string[][], from: number, to: number): string[][] {
  const base = square(rows);
  if (from === to || from < 0 || to < 0 || from >= base.length || to >= base.length) return base;
  const [row] = base.splice(from, 1);
  base.splice(to, 0, row);
  return base;
}

function moveItem<T>(list: T[], from: number, to: number): T[] {
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

/** Mueve una columna de `from` a `to` en todas las filas. */
export function moveCol(rows: string[][], from: number, to: number): string[][] {
  const base = square(rows);
  const cols = base[0]?.length ?? 1;
  if (from === to || from < 0 || to < 0 || from >= cols || to >= cols) return base;
  return base.map((r) => moveItem(r, from, to));
}

/** Copia una fila y la deja debajo de la original. */
export function duplicateRow(rows: string[][], at: number): string[][] {
  const base = square(rows);
  if (base.length >= TABLE_MAX_ROWS || at < 0 || at >= base.length) return base;
  base.splice(at + 1, 0, [...base[at]]);
  return base;
}

/** Copia una columna y la deja a la derecha de la original. */
export function duplicateCol(rows: string[][], at: number): string[][] {
  const base = square(rows);
  const cols = base[0]?.length ?? 1;
  if (cols >= TABLE_MAX_COLS || at < 0 || at >= cols) return base;
  return base.map((r) => {
    const next = [...r];
    next.splice(at + 1, 0, r[at]);
    return next;
  });
}

/** Ancho de una columna con ancho propio (px). 0 en `col_widths` = sin ancho propio. */
export const TABLE_MIN_COL_WIDTH = 64;
export const TABLE_MAX_COL_WIDTH = 800;
/** Ancho de una columna sin ancho propio dentro de una tabla que ya tiene anchos (una recién insertada). */
export const TABLE_DEFAULT_COL_WIDTH = 160;
/** Ancho mínimo de cada columna cuando la tabla reparte el espacio sola. */
export const TABLE_MIN_AUTO_COL_WIDTH = 110;

export function clampColWidth(width: number): number {
  if (!Number.isFinite(width)) return TABLE_MIN_COL_WIDTH;
  return Math.max(TABLE_MIN_COL_WIDTH, Math.min(TABLE_MAX_COL_WIDTH, Math.round(width)));
}

/**
 * Anchos guardados de una tabla de `cols` columnas: uno por columna, 0 donde no hay ancho propio.
 * undefined si ninguna columna tiene ancho (la tabla reparte el espacio sola).
 */
export function normalizeColWidths(widths: unknown, cols: number): number[] | undefined {
  if (!Array.isArray(widths)) return undefined;
  const out = Array.from({ length: cols }, (_, c) => {
    const w: unknown = widths[c];
    return typeof w === 'number' && Number.isFinite(w) && w > 0 ? clampColWidth(w) : 0;
  });
  return out.some((w) => w > 0) ? out : undefined;
}

/** Los anchos acompañan a la columna que se inserta (sin ancho propio) o se borra. */
export function insertColWidth(widths: number[] | undefined, cols: number, at: number): number[] | undefined {
  const base = normalizeColWidths(widths, cols);
  if (!base || cols >= TABLE_MAX_COLS) return base;
  base.splice(Math.max(0, Math.min(at, base.length)), 0, 0);
  return base;
}

export function deleteColWidth(widths: number[] | undefined, cols: number, at: number): number[] | undefined {
  const base = normalizeColWidths(widths, cols);
  if (!base || cols <= 1 || at < 0 || at >= cols) return base;
  base.splice(at, 1);
  return normalizeColWidths(base, cols - 1);
}

/** El ancho viaja con la columna que se mueve. */
export function moveColWidth(widths: number[] | undefined, cols: number, from: number, to: number): number[] | undefined {
  const base = normalizeColWidths(widths, cols);
  if (!base || from === to || from < 0 || to < 0 || from >= cols || to >= cols) return base;
  return moveItem(base, from, to);
}

/** La copia de una columna nace con el ancho de la original. */
export function duplicateColWidth(widths: number[] | undefined, cols: number, at: number): number[] | undefined {
  const base = normalizeColWidths(widths, cols);
  if (!base || cols >= TABLE_MAX_COLS || at < 0 || at >= cols) return base;
  base.splice(at + 1, 0, base[at]);
  return base;
}

/**
 * Celdas de un texto copiado de una planilla (Sheets, Excel, Numbers): columnas separadas por tab,
 * filas por salto de línea, y las celdas con saltos o comillas entre comillas dobles (`""` = una comilla).
 * null si el texto no trae ninguna tab: es texto común y se pega dentro de la celda.
 */
export function parseGrid(text: string): string[][] | null {
  if (!text.includes('\t')) return null;
  const src = text.replace(/\r\n?/g, '\n');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let i = 0;
  const endCell = () => {
    row.push(cell);
    cell = '';
  };
  while (i < src.length) {
    const ch = src[i];
    if (ch === '"' && cell === '') {
      // Celda entre comillas: hasta la comilla de cierre que antecede a tab, salto o fin.
      let j = i + 1;
      let buf = '';
      let closed = false;
      while (j < src.length) {
        if (src[j] === '"') {
          if (src[j + 1] === '"') {
            buf += '"';
            j += 2;
            continue;
          }
          const after = src[j + 1];
          if (after === undefined || after === '\t' || after === '\n') closed = true;
          break;
        }
        buf += src[j];
        j++;
      }
      if (closed) {
        cell = buf;
        i = j + 1;
        continue;
      }
    }
    if (ch === '\t') {
      endCell();
    } else if (ch === '\n') {
      endCell();
      rows.push(row);
      row = [];
    } else {
      cell += ch;
    }
    i++;
  }
  if (cell !== '' || row.length) {
    endCell();
    rows.push(row);
  }
  // Las planillas cierran con un salto: esa última fila vacía no cuenta.
  while (rows.length > 1 && rows[rows.length - 1].every((c) => c === '')) rows.pop();
  return rows.length ? rows : null;
}

/**
 * Pega una grilla desde la celda (r, c): pisa las celdas que alcanza y agrega las filas y columnas
 * que falten, hasta los topes de la tabla (lo que no entra se descarta).
 */
export function pasteGrid(rows: string[][], r: number, c: number, cells: string[][]): string[][] {
  const base = square(rows);
  if (!cells.length) return base;
  const wide = Math.max(1, ...cells.map((line) => line.length));
  const cols = Math.min(TABLE_MAX_COLS, Math.max(base[0]?.length ?? 1, c + wide));
  const height = Math.min(TABLE_MAX_ROWS, Math.max(base.length, r + cells.length));
  const out = Array.from({ length: height }, (_, y) => Array.from({ length: cols }, (_, x) => base[y]?.[x] ?? ''));
  cells.forEach((line, dy) => {
    const y = r + dy;
    if (y >= height) return;
    line.forEach((value, dx) => {
      const x = c + dx;
      if (x < cols) out[y][x] = value;
    });
  });
  return out;
}
