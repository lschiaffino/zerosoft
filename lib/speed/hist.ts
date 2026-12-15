/**
 * Histogramas de tiempos con baldes fijos: se suman entre instancias y entre días sin guardar cada medición.
 * Un histograma es un arreglo de BOUNDS.length + 1 contadores; el último junta todo lo que pasó el tope.
 * Sin DB ni React (lo prueban los tests unitarios).
 */

/** Techo de cada balde en ms. */
export const BOUNDS = [25, 50, 75, 100, 150, 200, 250, 300, 400, 500, 650, 800, 1000, 1300, 1600, 2000, 2500, 3200, 4000, 5000, 6500, 8000, 10_000, 15_000] as const;
export const SLOTS = BOUNDS.length + 1;
/** Más que esto no es una medición (una pestaña dormida, un reloj que saltó): se descarta. */
export const MAX_MS = 120_000;

export type Hist = number[];

export function emptyHist(): Hist {
  return new Array(SLOTS).fill(0);
}

export function slotOf(ms: number): number {
  for (let i = 0; i < BOUNDS.length; i++) if (ms <= BOUNDS[i]) return i;
  return BOUNDS.length;
}

export function addTo(h: Hist, ms: number): boolean {
  if (!Number.isFinite(ms) || ms < 0 || ms > MAX_MS) return false;
  h[slotOf(ms)]++;
  return true;
}

export function mergeInto(into: Hist, from: readonly number[]): Hist {
  for (let i = 0; i < SLOTS; i++) into[i] = (into[i] ?? 0) + (Number(from[i]) || 0);
  return into;
}

export function countOf(h: readonly number[]): number {
  let n = 0;
  for (const v of h) n += v;
  return n;
}

/** Un arreglo guardado, limpio: SLOTS enteros no negativos (lo que venga de la base o de JSON viejo). */
export function cleanHist(v: unknown): Hist | null {
  if (!Array.isArray(v)) return null;
  const h = emptyHist();
  for (let i = 0; i < SLOTS; i++) {
    const n = Number(v[i] ?? 0);
    if (!Number.isFinite(n) || n < 0) return null;
    h[i] = Math.floor(n);
  }
  return h;
}

/**
 * Percentil (0..1) interpolando dentro del balde. null sin datos. Si cae en el último balde devuelve el tope
 * (15 s): la página lo muestra como "más de".
 */
export function percentile(h: readonly number[], p: number): number | null {
  const n = countOf(h);
  if (!n) return null;
  const target = Math.max(1, Math.ceil(p * n));
  let acc = 0;
  for (let i = 0; i < SLOTS; i++) {
    const c = h[i];
    if (acc + c >= target) {
      if (i === BOUNDS.length) return BOUNDS[BOUNDS.length - 1];
      const lo = i === 0 ? 0 : BOUNDS[i - 1];
      const hi = BOUNDS[i];
      return Math.round(lo + ((target - acc) / c) * (hi - lo));
    }
    acc += c;
  }
  return BOUNDS[BOUNDS.length - 1];
}
