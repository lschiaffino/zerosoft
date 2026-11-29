/**
 * Diagramas Mermaid (Track y Docs): lo que se puede probar sin navegador.
 *
 * El diagrama se dibuja en el cliente (components/mermaid.ts) con
 * securityLevel "strict", el SVG pasa por DOMPurify y se muestra como una
 * imagen (`<img src="data:image/svg+xml…">`): un SVG cargado como imagen no
 * corre scripts ni pide nada de afuera. Antes de mostrarlo, mermaidSvgIsSafe
 * lo vuelve a revisar como texto: si algo se coló, no se muestra.
 */

/** Tope del texto de un diagrama (Mermaid acepta 50 000; uno de verdad entra en mucho menos). */
export const MERMAID_MAX = 20_000;

/** ¿El lenguaje del bloque de código es Mermaid? (```mermaid, "Mermaid" en Docs). */
export function isMermaidLang(lang: string | null | undefined): boolean {
  return (lang ?? '').trim().split(/\s+/)[0]?.toLowerCase() === 'mermaid';
}

// Lo que un SVG de diagrama nunca necesita: scripts, manejadores de eventos, HTML embebido,
// links o recursos de afuera.
const UNSAFE = [
  /<\s*script/i,
  /<\s*foreignObject/i,
  /<\s*iframe/i,
  /<\s*object/i,
  /<\s*embed/i,
  /<\s*image\b/i,
  /<\s*a\b/i,
  /\son[a-z]+\s*=/i,
  /(?:java|vb)script\s*:/i,
  /\s(?:xlink:)?href\s*=/i,
  /@import/i,
  /url\(\s*['"]?\s*(?!#)/i,
];

/** Revisión final del SVG ya saneado: true si se puede mostrar. */
export function mermaidSvgIsSafe(svg: string): boolean {
  if (!svg || !/^\s*<svg[\s>]/i.test(svg)) return false;
  return !UNSAFE.some((re) => re.test(svg));
}

/** Ancho y alto del viewBox del SVG (para darle tamaño a la imagen), o null. */
export function svgViewBoxSize(svg: string): { width: number; height: number } | null {
  const m = /viewBox\s*=\s*["']\s*(-?[\d.]+)[\s,]+(-?[\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)\s*["']/i.exec(svg);
  if (!m) return null;
  const width = Number(m[3]);
  const height = Number(m[4]);
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) return null;
  return { width: Math.ceil(width), height: Math.ceil(height) };
}
