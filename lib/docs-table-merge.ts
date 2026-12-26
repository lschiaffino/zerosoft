/**
 * Celdas combinadas de una tabla simple de Docs (como en Notion). El bloque guarda `cell_merges`: una
 * lista de rectángulos `[fila, columna, filas, columnas]`, cada uno con su celda de arriba a la izquierda
 * (el ancla) y más de una celda. Las celdas tapadas siguen en `rows` pero vacías: al combinar, su texto
 * pasa al ancla; al separar, el ancla conserva todo y las demás quedan vacías. Así el Markdown (que no
 * sabe combinar) y cualquier lector viejo ven el texto en la celda de arriba a la izquierda.
 *
 * Puro y sin dependencias: lo usan el editor, el saneado del servidor, la vista de lectura y las
 * exportaciones a HTML y PDF.
 */

/** [fila del ancla, columna del ancla, filas que ocupa, columnas que ocupa]. */
export type TableMerge = [r: number, c: number, rs: number, cs: number];

/** Cómo se ve una celda: ancla (con su tamaño), tapada por otra, o suelta (1 × 1). */
export interface CellSpan {
  /** Tapada por una combinación cuyo ancla es otra celda: no se dibuja. */
  covered: boolean;
  rowSpan: number;
  colSpan: number;
  /** El ancla de la combinación que la contiene (ella misma si no está tapada). */
  anchor: [number, number];
}

const isCount = (v: unknown, min: number, max: number): v is number => typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;

/**
 * Las combinaciones válidas para una tabla de `rowCount` × `cols`: dentro de la tabla, de más de una
 * celda y sin pisarse (la que pisa a una anterior se descarta). Sin ninguna devuelve [].
 */
export function normalizeMerges(value: unknown, rowCount: number, cols: number): TableMerge[] {
  if (!Array.isArray(value) || rowCount < 1 || cols < 1) return [];
  const taken = new Set<number>();
  const out: TableMerge[] = [];
  for (const m of value.slice(0, 400)) {
    if (!Array.isArray(m) || m.length !== 4) continue;
    const [r, c, rs, cs] = m as unknown[];
    if (!isCount(r, 0, rowCount - 1) || !isCount(c, 0, cols - 1) || !isCount(rs, 1, rowCount - r) || !isCount(cs, 1, cols - c)) continue;
    if (rs * cs < 2) continue;
    let free = true;
    for (let i = r; i < r + rs && free; i++) for (let j = c; j < c + cs; j++) if (taken.has(i * cols + j)) free = false;
    if (!free) continue;
    for (let i = r; i < r + rs; i++) for (let j = c; j < c + cs; j++) taken.add(i * cols + j);
    out.push([r, c, rs, cs]);
  }
  return out;
}

/** Para guardar: las combinaciones válidas, o undefined si no queda ninguna. */
export function normalizeCellMerges(value: unknown, rowCount: number, cols: number): TableMerge[] | undefined {
  if (value === undefined) return undefined;
  const merges = normalizeMerges(value, rowCount, cols);
  return merges.length ? merges : undefined;
}

/** La matriz de spans de una tabla: qué celda se dibuja, con qué tamaño, y cuáles quedan tapadas. */
export function spanGrid(merges: readonly TableMerge[], rowCount: number, cols: number): CellSpan[][] {
  const grid: CellSpan[][] = Array.from({ length: rowCount }, (_, r) =>
    Array.from({ length: cols }, (_, c) => ({ covered: false, rowSpan: 1, colSpan: 1, anchor: [r, c] as [number, number] })),
  );
  for (const [r, c, rs, cs] of merges) {
    for (let i = r; i < r + rs && i < rowCount; i++) {
      for (let j = c; j < c + cs && j < cols; j++) {
        grid[i][j] = i === r && j === c ? { covered: false, rowSpan: rs, colSpan: cs, anchor: [r, c] } : { covered: true, rowSpan: 1, colSpan: 1, anchor: [r, c] };
      }
    }
  }
  return grid;
}

/** La combinación que contiene la celda (r, c), si hay. */
export function mergeAt(merges: readonly TableMerge[], r: number, c: number): TableMerge | null {
  return merges.find(([mr, mc, rs, cs]) => r >= mr && r < mr + rs && c >= mc && c < mc + cs) ?? null;
}

/** Texto de una celda HTML-lite sin etiquetas ni espacios: para saber si está vacía. */
const isBlank = (html: string) => !html.replace(/<br[^>]*>/gi, '').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').trim();

/**
 * Combina el rectángulo de (r1, c1) a (r2, c2), en cualquier orden. Si toca otra combinación, el
 * rectángulo crece hasta cubrirla entera (como en Notion). El texto de las celdas no vacías pasa al
 * ancla, en orden de lectura y separado por saltos de línea. Un rectángulo de una sola celda no hace nada.
 */
export function mergeRange(rows: string[][], merges: readonly TableMerge[], r1: number, c1: number, r2: number, c2: number): { rows: string[][]; merges: TableMerge[] } {
  const rowCount = rows.length;
  const cols = Math.max(1, ...rows.map((r) => r.length));
  let top = Math.max(0, Math.min(r1, r2));
  let left = Math.max(0, Math.min(c1, c2));
  let bottom = Math.min(rowCount - 1, Math.max(r1, r2));
  let right = Math.min(cols - 1, Math.max(c1, c2));
  // Crece hasta cubrir enteras las combinaciones que toca (puede tocar otras al crecer: se repite).
  for (let grew = true; grew; ) {
    grew = false;
    for (const [r, c, rs, cs] of merges) {
      const hit = r <= bottom && r + rs - 1 >= top && c <= right && c + cs - 1 >= left;
      if (!hit) continue;
      const nt = Math.min(top, r);
      const nl = Math.min(left, c);
      const nb = Math.max(bottom, r + rs - 1);
      const nr = Math.max(right, c + cs - 1);
      if (nt !== top || nl !== left || nb !== bottom || nr !== right) {
        [top, left, bottom, right] = [nt, nl, nb, nr];
        grew = true;
      }
    }
  }
  const square = rows.map((row) => Array.from({ length: cols }, (_, c) => row[c] ?? ''));
  if (top === bottom && left === right) return { rows: square, merges: [...merges] };
  const texts: string[] = [];
  for (let r = top; r <= bottom; r++) {
    for (let c = left; c <= right; c++) {
      const v = square[r][c];
      if (!isBlank(v)) texts.push(v);
      square[r][c] = '';
    }
  }
  square[top][left] = texts.join('\n');
  const kept = merges.filter(([r, c, rs, cs]) => !(r >= top && r + rs - 1 <= bottom && c >= left && c + cs - 1 <= right));
  return { rows: square, merges: [...kept, [top, left, bottom - top + 1, right - left + 1]] };
}

/** Separa la combinación que contiene (r, c): el ancla conserva el texto y las demás celdas quedan vacías. */
export function unmergeAt(merges: readonly TableMerge[], r: number, c: number): TableMerge[] {
  const hit = mergeAt(merges, r, c);
  return hit ? merges.filter((m) => m !== hit) : [...merges];
}

/**
 * Las combinaciones después de una operación de filas o columnas (insertar, borrar, mover o duplicar:
 * las mismas funciones de lib/docs-table-ops.ts, aplicadas a una matriz de ids de celda). Una combinación
 * sigue si sus celdas quedan juntas en un rectángulo, y crece con las filas o columnas nuevas que caen
 * adentro; si quedó partida (se movió una fila de adentro hacia afuera) o el ancla dejó de estar arriba a
 * la izquierda, se separa y su texto vuelve a verse. Lo que quede tapado después (una columna duplicada
 * adentro de una combinación copia el ancla) lo vacía clearCovered.
 */
export function transformMerges(
  merges: readonly TableMerge[],
  rowCount: number,
  cols: number,
  op: (matrix: string[][]) => string[][],
): TableMerge[] {
  if (!merges.length) return [];
  const ids = Array.from({ length: rowCount }, (_, r) => Array.from({ length: cols }, (_, c) => `${r}:${c}`));
  // Una fila o columna duplicada copia los ids: la copia cuenta como celda nueva (no agranda la combinación).
  const seen = new Set<string>();
  const next = op(ids).map((row) =>
    row.map((v) => {
      if (!v) return v;
      if (seen.has(v)) return '';
      seen.add(v);
      return v;
    }),
  );
  const nRows = next.length;
  const nCols = Math.max(1, ...next.map((r) => r.length));
  const out: TableMerge[] = [];
  for (const [r, c, rs, cs] of merges) {
    const mine = new Set<string>();
    for (let i = r; i < r + rs; i++) for (let j = c; j < c + cs; j++) mine.add(`${i}:${j}`);
    let top = Infinity;
    let left = Infinity;
    let bottom = -1;
    let right = -1;
    for (let i = 0; i < nRows; i++) {
      for (let j = 0; j < nCols; j++) {
        if (!mine.has(next[i][j] ?? '')) continue;
        top = Math.min(top, i);
        left = Math.min(left, j);
        bottom = Math.max(bottom, i);
        right = Math.max(right, j);
      }
    }
    if (bottom < 0) continue;
    // Adentro del rectángulo solo puede haber celdas suyas o nuevas (vacías): si hay otra, quedó partida.
    let whole = true;
    for (let i = top; i <= bottom && whole; i++) for (let j = left; j <= right; j++) if (next[i][j] && !mine.has(next[i][j])) whole = false;
    if (!whole) continue;
    // El ancla tiene que seguir arriba a la izquierda; si se borró su fila o su columna, se separa.
    if (next[top][left] !== `${r}:${c}`) continue;
    out.push([top, left, bottom - top + 1, right - left + 1]);
  }
  return normalizeMerges(out, nRows, nCols);
}

/**
 * Para guardar lo que llega de afuera (API, MCP): las combinaciones válidas y, si una tapa celdas con
 * texto, ese texto pasa al ancla (como al combinar en el editor). Nada queda escondido.
 */
export function absorbCovered(rows: string[][], merges: readonly TableMerge[]): string[][] {
  if (!merges.length) return rows;
  const out = rows.map((r) => [...r]);
  for (const [r, c, rs, cs] of merges) {
    const texts: string[] = [];
    for (let i = r; i < r + rs; i++) {
      for (let j = c; j < c + cs; j++) {
        const v = out[i]?.[j] ?? '';
        if (i === r && j === c) continue;
        if (!isBlank(v)) texts.push(v);
        if (out[i]) out[i][j] = '';
      }
    }
    if (texts.length) out[r][c] = [out[r][c], ...texts].filter((v) => !isBlank(v ?? '')).join('\n');
  }
  return out;
}

/** Vacía las celdas tapadas (lo que quedara escondido ahí no se ve ni se exporta). */
export function clearCovered(rows: string[][], merges: readonly TableMerge[]): string[][] {
  if (!merges.length) return rows;
  const cols = Math.max(1, ...rows.map((r) => r.length));
  const grid = spanGrid(merges, rows.length, cols);
  return rows.map((row, r) => row.map((v, c) => (grid[r]?.[c]?.covered ? '' : v)));
}
