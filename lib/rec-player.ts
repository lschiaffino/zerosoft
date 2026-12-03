/**
 * Cuentas del reproductor de Rec que no son React (se prueban aparte):
 * velocidades, lo que ya bajó (buffered) en la línea de tiempo del video
 * recortado, y dónde seguir mirando.
 */

/** Las de Loom: incluye 1.2x y 1.7x. */
export const REC_SPEEDS = [0.5, 0.8, 1, 1.2, 1.5, 1.7, 2, 2.5] as const;

/** La velocidad que sigue (o la anterior) en la lista; se queda en los extremos. */
export function stepSpeed(current: number, dir: 1 | -1): number {
  const list: readonly number[] = REC_SPEEDS;
  const i = list.indexOf(current);
  if (i >= 0) return list[Math.max(0, Math.min(list.length - 1, i + dir))];
  // Una que no está en la lista: la más cercana en esa dirección.
  if (dir > 0) return list.find((s) => s > current) ?? list[list.length - 1];
  return [...list].reverse().find((s) => s < current) ?? list[0];
}

/** Una velocidad guardada que sigue siendo válida, o 1. */
export function parseSpeed(raw: string | null | undefined): number {
  const n = Number(raw);
  return (REC_SPEEDS as readonly number[]).includes(n) ? n : 1;
}

/**
 * Tramos ya bajados, en fracción (0 a 1) de la parte visible del video. `ranges` son los del
 * elemento (segundos del archivo entero); se corren por el inicio del recorte, se cortan a lo
 * visible y se juntan los que se tocan (los navegadores a veces dan tramos pegados).
 */
export function bufferedFractions(ranges: Array<[number, number]>, trimStart: number, visible: number): Array<[number, number]> {
  if (!(visible > 0)) return [];
  const out: Array<[number, number]> = [];
  const sorted = ranges
    .map(([a, b]) => [Math.max(0, a - trimStart), Math.min(visible, b - trimStart)] as [number, number])
    .filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b) && b > a)
    .sort((x, y) => x[0] - y[0]);
  for (const [a, b] of sorted) {
    const last = out[out.length - 1];
    if (last && a <= last[1] + 0.25) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out.map(([a, b]) => [Math.round((a / visible) * 10000) / 10000, Math.round((b / visible) * 10000) / 10000]);
}

/** Lee los TimeRanges del video como pares. */
export function rangesOf(tr: TimeRanges | null | undefined): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  if (!tr) return out;
  for (let i = 0; i < tr.length; i++) out.push([tr.start(i), tr.end(i)]);
  return out;
}

/**
 * Clave para recordar por dónde iba, por video: la ruta del archivo (sin la versión ni el tipo),
 * que tiene el id del video o el de su link. No lleva nada de quien mira.
 */
export function resumeKey(src: string): string | null {
  const path = src.split('?')[0];
  if (!/^\/api\/rec\//.test(path)) return null;
  return `zs-rec-pos:${path}`;
}

/** Margen al final: si quedaba menos que esto, se empieza de nuevo. */
const END_MARGIN = 5;
/** Menos que esto visto no se recuerda. */
const MIN_RESUME = 3;

/**
 * Segundo (del video recortado) donde seguir, o null para empezar desde el principio. También dice
 * qué se guarda al pausar o salir: null borra (terminado, casi al final o recién empezado).
 */
export function resumeAt(saved: number | null, visible: number): number | null {
  if (saved === null || !Number.isFinite(saved) || !(visible > 0)) return null;
  if (saved < MIN_RESUME) return null;
  if (saved > visible - END_MARGIN) return null;
  return Math.round(saved * 10) / 10;
}

export function readResume(key: string | null): number | null {
  if (!key) return null;
  try {
    const raw = window.localStorage.getItem(key);
    return raw === null ? null : Number(raw);
  } catch {
    return null;
  }
}

export function writeResume(key: string | null, t: number | null): void {
  if (!key) return;
  try {
    if (t === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, String(t));
  } catch {
    // Sin almacenamiento (ventana privada, bloqueado): no se recuerda.
  }
}

export const SPEED_KEY = 'zs-rec-speed';

export function readSpeed(): number {
  try {
    return parseSpeed(window.localStorage.getItem(SPEED_KEY));
  } catch {
    return 1;
  }
}

export function writeSpeed(s: number): void {
  try {
    if (s === 1) window.localStorage.removeItem(SPEED_KEY);
    else window.localStorage.setItem(SPEED_KEY, String(s));
  } catch {
    // Sin almacenamiento: la velocidad vale solo para esta página.
  }
}
