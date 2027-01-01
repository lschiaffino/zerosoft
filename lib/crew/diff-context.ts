import type { DiffFile, DiffLine } from './types';

/** Cuántas líneas ocultas abre cada clic, como en GitHub. */
export const CONTEXT_STEP = 20;

/**
 * Las líneas sin cambios que el diff no muestra: antes del primer bloque, entre dos bloques o después del último. Se
 * cuentan con la numeración vieja (`oldFrom`..`oldTo`, inclusive); la nueva es la vieja + `shift`. `oldTo` es null en
 * la del final: hasta dónde llega se sabe recién al leer el archivo.
 */
export interface DiffGap {
  /** 0 antes del primer bloque, k antes del bloque k (la fila `hunk` k), `hunks` para la del final. */
  index: number;
  oldFrom: number;
  oldTo: number | null;
  shift: number;
}

/** Lo que se abrió de un hueco: desde arriba (pegado al bloque anterior) y desde abajo (pegado al siguiente). */
export interface GapOpen {
  top: number;
  bottom: number;
}

const HUNK = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;

/** Los huecos de un archivo modificado o renombrado; ninguno para uno nuevo, borrado o binario. */
export function diffGaps(f: Pick<DiffFile, 'status' | 'binary' | 'lines'>): DiffGap[] {
  if (f.binary || f.status === 'added' || f.status === 'deleted') return [];
  const out: DiffGap[] = [];
  let oldNext = 1;
  let newNext = 1;
  let index = 0;
  for (const l of f.lines) {
    if (l.kind !== 'hunk') continue;
    const m = HUNK.exec(l.text);
    if (!m) return [];
    const oldStart = Number(m[1]);
    const oldLen = m[2] === undefined ? 1 : Number(m[2]);
    const newStart = Number(m[3]);
    const newLen = m[4] === undefined ? 1 : Number(m[4]);
    // `-0,0`: el bloque no tiene líneas viejas y va después de la línea 0.
    const oldFirst = oldLen === 0 ? oldStart + 1 : oldStart;
    const newFirst = newLen === 0 ? newStart + 1 : newStart;
    if (oldFirst > oldNext && oldFirst - oldNext === newFirst - newNext) {
      out.push({ index, oldFrom: oldNext, oldTo: oldFirst - 1, shift: newNext - oldNext });
    }
    oldNext = oldFirst + oldLen;
    newNext = newFirst + newLen;
    index += 1;
  }
  if (index > 0) out.push({ index, oldFrom: oldNext, oldTo: null, shift: newNext - oldNext });
  return out;
}

/** El archivo del que salen las líneas: el viejo (commit base) o el nuevo (la VM), partido en líneas. */
export interface ContextSource {
  side: 'old' | 'new';
  lines: string[];
}

/** El texto de un archivo en líneas, sin la línea vacía que deja el salto final. */
export function sourceLines(text: string): string[] {
  const rows = text.split('\n');
  if (rows.length && rows[rows.length - 1] === '') rows.pop();
  return rows.map((r) => (r.endsWith('\r') ? r.slice(0, -1) : r));
}

/** Dónde termina de verdad un hueco: el del final, donde termina el archivo (si ya se leyó). */
export function gapEnd(g: DiffGap, src: ContextSource | null): number | null {
  if (g.oldTo !== null) return g.oldTo;
  if (!src) return null;
  // El archivo nuevo tiene `shift` líneas más antes del final: su última línea es la vieja `length - shift`.
  return (src.side === 'old' ? src.lines.length : src.lines.length - g.shift);
}

/** Cuántas líneas del hueco siguen ocultas; null si todavía no se sabe (el del final sin leer el archivo). */
export function hiddenCount(g: DiffGap, open: GapOpen, src: ContextSource | null): number | null {
  const end = gapEnd(g, src);
  if (end === null) return null;
  return Math.max(0, end - g.oldFrom + 1 - open.top - open.bottom);
}

/** Una línea de contexto con sus dos números, para la vieja `oldNo`. */
function ctxLine(g: DiffGap, src: ContextSource, oldNo: number): DiffLine | null {
  const at = src.side === 'old' ? oldNo : oldNo + g.shift;
  const text = src.lines[at - 1];
  return text === undefined ? null : { kind: 'ctx', text, oldNo, newNo: oldNo + g.shift };
}

/** Las líneas abiertas del hueco: las de arriba y las de abajo, cada grupo en orden. */
export function openLines(g: DiffGap, open: GapOpen, src: ContextSource | null): { top: DiffLine[]; bottom: DiffLine[] } {
  const end = gapEnd(g, src);
  if (!src || end === null) return { top: [], bottom: [] };
  const size = Math.max(0, end - g.oldFrom + 1);
  const top = Math.min(open.top, size);
  const bottom = Math.min(open.bottom, size - top);
  const pick = (from: number, n: number) => {
    const out: DiffLine[] = [];
    for (let i = 0; i < n; i += 1) {
      const l = ctxLine(g, src, from + i);
      if (l) out.push(l);
    }
    return out;
  };
  return { top: pick(g.oldFrom, top), bottom: pick(end - bottom + 1, bottom) };
}

/**
 * Lo que abre un clic: `up` suma líneas pegadas al bloque de abajo (se ve más de lo que hay arriba de él), `down`
 * pegadas al de arriba, `all` todo lo que queda. Nunca más de lo que hay; el del final sin leer suma 20 hacia abajo.
 */
export function expandGap(g: DiffGap, open: GapOpen, dir: 'up' | 'down' | 'all', src: ContextSource | null): GapOpen {
  const left = hiddenCount(g, open, src);
  const n = left === null ? CONTEXT_STEP : dir === 'all' ? left : Math.min(CONTEXT_STEP, left);
  return dir === 'up' ? { top: open.top, bottom: open.bottom + n } : dir === 'all' ? { top: open.top + n, bottom: open.bottom } : { top: open.top + n, bottom: open.bottom };
}
