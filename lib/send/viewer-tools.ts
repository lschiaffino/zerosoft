/**
 * Herramientas del visor público de Send (components/send/SendViewer): zoom
 * propio y saltar a una página. Sin dependencias del servidor: lo usa el
 * cliente y lo prueban los unit tests.
 */

/** Niveles de zoom, en proporción del ancho de lectura (1 = ajustado al ancho). */
export const ZOOM_STEPS = [0.5, 0.75, 1, 1.25, 1.5, 2] as const;
export type Zoom = (typeof ZOOM_STEPS)[number];

/** El nivel siguiente (dir 1) o anterior (dir -1); en un extremo se queda ahí. */
export function stepZoom(current: number, dir: 1 | -1): Zoom {
  if (dir === 1) return ZOOM_STEPS.find((z) => z > current + 1e-9) ?? ZOOM_STEPS[ZOOM_STEPS.length - 1];
  return [...ZOOM_STEPS].reverse().find((z) => z < current - 1e-9) ?? ZOOM_STEPS[0];
}

/** "100 %" con el formato del idioma. */
export function zoomLabel(zoom: number, locale: string): string {
  return new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 0 }).format(zoom);
}

/**
 * La página a la que saltar desde lo que escribió la persona: un entero entre
 * 1 y el total, recortado a los bordes; null si no es un número.
 */
export function parsePageJump(input: string, total: number): number | null {
  const s = input.trim();
  if (!/^\d{1,6}$/.test(s) || total < 1) return null;
  return Math.max(1, Math.min(total, Number(s)));
}
