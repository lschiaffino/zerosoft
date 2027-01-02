/**
 * Crew: juntar en un solo árbol los cambios de las partes de un pedido repartido (el coordinador), como un merge de git
 * de 3 vías por líneas. Puro: no lee la base ni GitHub.
 *
 * Cada parte trae sus archivos completos (lib/crew/types ChangedFile, en base64) contra el mismo commit base. Un archivo
 * que tocó una sola parte pasa tal cual. Uno que tocaron varias se junta contra el texto del commit base: los cambios en
 * lugares distintos entran todos; los que caen sobre las mismas líneas (o pegados) son un conflicto, salvo que sean
 * iguales. Sin texto base (binario, muy grande o nuevo en las dos), solo se junta si quedaron idénticos.
 */
import type { ChangedFile } from './types';

/** Un tramo del texto base [start, end) que un lado reemplazó por `lines`. */
interface Hunk {
  start: number;
  end: number;
  lines: string[];
}

/** Lo más distinto que pueden ser dos versiones para buscar el diff (Myers O((N+M)·D)); más, no se junta. */
const MAX_D = 2000;

/** Las líneas con su fin de línea, así el texto vuelve a armarse igual (también la última sin "\n"). */
export function splitLines(text: string): string[] {
  return text ? text.split(/(?<=\n)/) : [];
}

/**
 * Los tramos del texto base que cambian para llegar a `b` (Myers, el diff más corto por líneas). null si la distancia
 * pasa de `maxD`.
 */
export function hunks(a: string[], b: string[], maxD = MAX_D): Hunk[] | null {
  const n = a.length;
  const m = b.length;
  const max = Math.min(n + m, maxD);
  const off = max + 1;
  const v = new Int32Array(2 * max + 3);
  const trace: Int32Array[] = [];
  let found = n === 0 && m === 0;
  if (!found) {
    outer: for (let d = 0; d <= max; d++) {
      // Solo la franja k ∈ [-d, d]: guardar el vector entero en cada paso pesa (N+M)·D.
      trace.push(v.slice(off - d, off + d + 1));
      for (let k = -d; k <= d; k += 2) {
        let x = k === -d || (k !== d && v[off + k - 1] < v[off + k + 1]) ? v[off + k + 1] : v[off + k - 1] + 1;
        let y = x - k;
        while (x < n && y < m && a[x] === b[y]) {
          x++;
          y++;
        }
        v[off + k] = x;
        if (x >= n && y >= m) {
          found = true;
          break outer;
        }
      }
    }
  }
  if (!found) return null;
  // Del final al principio: los pares de líneas iguales del camino más corto.
  const same: Array<[number, number]> = [];
  let x = n;
  let y = m;
  for (let d = trace.length - 1; d >= 0 && (x > 0 || y > 0); d--) {
    const vd = trace[d];
    const at = (kk: number) => vd[kk + d];
    const k = x - y;
    const prevK = k === -d || (k !== d && at(k - 1) < at(k + 1)) ? k + 1 : k - 1;
    const prevX = d === 0 ? 0 : at(prevK);
    const prevY = prevX - prevK;
    while (x > prevX && y > prevY) {
      same.push([x - 1, y - 1]);
      x--;
      y--;
    }
    if (d > 0) {
      x = prevX;
      y = prevY;
    }
  }
  same.reverse();
  const out: Hunk[] = [];
  let ai = 0;
  let bi = 0;
  for (const [sa, sb] of [...same, [n, m] as [number, number]]) {
    if (sa > ai || sb > bi) out.push({ start: ai, end: sa, lines: b.slice(bi, sb) });
    ai = sa + 1;
    bi = sb + 1;
  }
  return out;
}

/**
 * Junta dos versiones de un texto hechas sobre el mismo `base`. null si se pisan: cambios distintos sobre las mismas
 * líneas, pegados, o dos inserciones distintas en el mismo lugar (como git).
 */
export function merge3(base: string, a: string, b: string): string | null {
  if (a === b) return a;
  if (a === base) return b;
  if (b === base) return a;
  const lb = splitLines(base);
  const ha = hunks(lb, splitLines(a));
  const hb = hunks(lb, splitLines(b));
  if (!ha || !hb) return null;
  const all = [...ha.map((h) => ({ ...h, side: 0 })), ...hb.map((h) => ({ ...h, side: 1 }))].sort((p, q) => p.start - q.start || p.end - q.end);
  const out: string[] = [];
  let pos = 0;
  for (let i = 0; i < all.length; ) {
    // Un grupo: los tramos que se tocan entre sí (el que empieza donde termina otro también cuenta).
    let end = all[i].end;
    let j = i + 1;
    while (j < all.length && all[j].start <= end) {
      end = Math.max(end, all[j].end);
      j++;
    }
    const start = all[i].start;
    const cluster = all.slice(i, j);
    const sides = [0, 1].map((side) => {
      const mine = cluster.filter((h) => h.side === side);
      if (!mine.length) return null;
      const lines: string[] = [];
      let p = start;
      for (const h of mine) {
        lines.push(...lb.slice(p, h.start), ...h.lines);
        p = h.end;
      }
      lines.push(...lb.slice(p, end));
      return lines.join('');
    });
    const [sa, sb] = sides;
    if (sa !== null && sb !== null && sa !== sb) return null;
    out.push(...lb.slice(pos, start), (sa ?? sb)!);
    pos = end;
    i = j;
  }
  out.push(...lb.slice(pos));
  return out.join('');
}

function decode(b64: string): string | null {
  const buf = Buffer.from(b64, 'base64');
  if (buf.includes(0)) return null;
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch {
    return null;
  }
}

export interface MergeResult {
  files: ChangedFile[];
  /** Archivos que dos partes cambiaron sobre las mismas líneas, con las partes (desde 1) que los tocaron. */
  conflicts: Array<{ path: string; parts: number[] }>;
}

/**
 * Junta los archivos de las partes (en orden: `parts[i].part` es su número). `baseText(path)` da el texto del archivo
 * en el commit base, o null si no está, es binario o es muy grande; se pide solo para los que tocó más de una parte.
 */
export async function mergeParts(parts: Array<{ part: number; files: ChangedFile[] }>, baseText: (path: string) => Promise<string | null>): Promise<MergeResult> {
  const byPath = new Map<string, Array<{ part: number; file: ChangedFile }>>();
  for (const p of parts) for (const f of p.files) byPath.set(f.path, [...(byPath.get(f.path) ?? []), { part: p.part, file: f }]);
  const files: ChangedFile[] = [];
  const conflicts: MergeResult['conflicts'] = [];
  for (const [path, list] of byPath) {
    const [first, ...rest] = list;
    if (!rest.length || rest.every((x) => x.file.status === first.file.status && x.file.content === first.file.content && x.file.mode === first.file.mode)) {
      files.push(first.file);
      continue;
    }
    const clash = () => conflicts.push({ path, parts: list.map((x) => x.part) });
    // Borrado en una y cambiado en otra, o binario: no hay cómo juntarlos.
    if (list.some((x) => x.file.status === 'deleted')) {
      clash();
      continue;
    }
    const texts = list.map((x) => decode(x.file.content));
    const base = list.some((x) => x.file.status === 'added') ? '' : await baseText(path);
    if (base === null || texts.some((t) => t === null)) {
      clash();
      continue;
    }
    let merged: string | null = texts[0]!;
    for (const t of texts.slice(1)) {
      merged = merged === null ? null : merge3(base, merged, t!);
    }
    if (merged === null) {
      clash();
      continue;
    }
    const mode = list.find((x) => x.file.mode === '100755') ? '100755' : '100644';
    files.push({ path, status: first.file.status, content: Buffer.from(merged, 'utf8').toString('base64'), mode });
  }
  return { files: files.sort((p, q) => (p.path < q.path ? -1 : p.path > q.path ? 1 : 0)), conflicts };
}
