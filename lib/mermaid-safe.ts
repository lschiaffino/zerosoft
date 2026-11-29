/**
 * Diagramas Mermaid (Track y Docs): lo que se puede probar sin navegador.
 *
 * El diagrama se dibuja en el cliente (components/mermaid.ts) con
 * securityLevel "strict" y la config bloqueada, el SVG pasa por DOMPurify y
 * se muestra como una imagen (`<img src="data:image/svg+xml…">`): un SVG
 * cargado como imagen no corre scripts ni pide nada de afuera. Antes de
 * dibujar, mermaidSourceIsAllowed descarta lo que haría que Mermaid pida algo
 * mientras dibuja; antes de mostrarlo, mermaidSvgIsSafe revisa el SVG.
 */

/** Tope del texto de un diagrama (Mermaid acepta 50 000; uno de verdad entra en mucho menos). */
export const MERMAID_MAX = 20_000;

/** ¿El lenguaje del bloque de código es Mermaid? (```mermaid, "Mermaid" en Docs). */
export function isMermaidLang(lang: string | null | undefined): boolean {
  return (lang ?? '').trim().split(/\s+/)[0]?.toLowerCase() === 'mermaid';
}

/**
 * Tipos de diagrama que se dibujan (los revisados: ninguno pide nada afuera al dibujarse con esta config). Los
 * demás (architecture, eventmodeling, block, packet, kanban…) se muestran como código.
 */
export const MERMAID_TYPES: ReadonlySet<string> = new Set([
  'flowchart',
  'flowchart-v2',
  'graph',
  'sequence',
  'classDiagram',
  'class',
  'stateDiagram',
  'state',
  'er',
  'gantt',
  'pie',
  'gitGraph',
  'journey',
  'timeline',
  'quadrantChart',
  'xychart',
  'mindmap',
  'requirement',
]);

/**
 * ¿Se puede dibujar este texto (antes de saber su tipo)? Fuera:
 * - la sintaxis extendida (`A@{ … }`), que permite `img:` (y escapes que lo esconden);
 * - las propiedades y detalles de un participante (`properties A: {"icon": …}`, `details A: …`), que ponen una
 *   imagen o leen un elemento de la página: se mira cada sentencia (por línea y por `;`, también pegada al
 *   encabezado `sequenceDiagram`);
 * - CSS que carga algo (`url(`, `image(`, `image-set(`…) en estilos y classDef, y cualquier barra invertida
 *   (los escapes de CSS, como `u\rl(` o `\72`, lo esconderían).
 * Igual, el iframe donde se dibuja no puede pedir nada a la red: esto es una capa más.
 * Mermaid pediría eso mientras dibuja, desde el navegador de cada persona que mira. Se ven como código.
 */
export function mermaidSourceIsAllowed(source: string): boolean {
  if (/@\s*\{/.test(source)) return false;
  if (source.includes('\\') || /\b(?:url|image|image-set|cross-fade|element|src|paint)\s*\(/i.test(source)) return false;
  // Los que agregan íconos o datos a un participante (properties/details con JSON), en cualquier lugar.
  if (/\b(?:properties|details)\s+[^:\r\n;]+:\s*\{/i.test(source)) return false;
  // Mermaid toma \r (y \r\n) como fin de línea: cuenta como separador. Una sentencia puede ir pegada al encabezado
  // o después de un `end` en la misma línea.
  const statements = source.split(/[\r\n;]/).map((s) => s.replace(/^\s*(?:(?:sequenceDiagram|end)\b\s*)*/i, ''));
  return !statements.some((s) => /^\s*(properties|details)\b/i.test(s));
}

// Etiquetas que un diagrama nunca necesita: scripts, HTML embebido, links o recursos de afuera.
const BAD_TAGS = /^(script|foreignobject|iframe|object|embed|image|a|use|link|meta|base|audio|video|animate|set)$/i;
// Lo que no se acepta en un valor de atributo o en un <style>: scripts y recursos de afuera.
const BAD_VALUE = [/(?:java|vb)script\s*:/i, /@import/i, /url\(\s*['"]?\s*(?!#)/i, /expression\s*\(/i];

/**
 * Revisión final del SVG ya saneado: true si se puede mostrar. Mira las etiquetas, los atributos y el CSS
 * (no el texto de las etiquetas del diagrama: "javascript: tips" puede ser un título).
 */
export function mermaidSvgIsSafe(svg: string): boolean {
  if (!svg || !/^\s*<svg[\s>]/i.test(svg)) return false;
  for (const m of svg.matchAll(/<\s*\/?\s*([a-zA-Z][\w:-]*)([^>]*)>/g)) {
    const tag = m[1];
    const attrs = m[2] ?? '';
    if (BAD_TAGS.test(tag.replace(/^svg:/i, ''))) return false;
    for (const a of attrs.matchAll(/([^\s=/]+)\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/g)) {
      const name = a[1].toLowerCase();
      const value = a[2];
      if (/^on/.test(name) || name === 'href' || name === 'xlink:href' || name === 'src') return false;
      if (BAD_VALUE.some((re) => re.test(value))) return false;
    }
  }
  for (const s of svg.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)) {
    if (BAD_VALUE.some((re) => re.test(s[1]))) return false;
  }
  return true;
}

/** Lado máximo de la imagen de un diagrama: uno más grande se achica sin deformarse, así no estira la página. */
export const MERMAID_MAX_SIDE = 4096;

/** El tamaño con que se muestra un diagrama de `size`: el mismo, o achicado hasta MERMAID_MAX_SIDE por lado. */
export function fitDiagramSize(size: { width: number; height: number }): { width: number; height: number } {
  const k = Math.min(1, MERMAID_MAX_SIDE / Math.max(size.width, size.height));
  return { width: Math.max(1, Math.round(size.width * k)), height: Math.max(1, Math.round(size.height * k)) };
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
