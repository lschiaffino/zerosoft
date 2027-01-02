import type { DocsBlock } from './docs-types';
import { normalizeDatabase } from './docs-database';

/**
 * Modo presentación de Docs (como Notion): los divisores de primer nivel parten la página en diapositivas.
 * Un divisor adentro de un toggle, una columna o una lista (indent > 0) queda como divisor en su diapositiva.
 * Los párrafos vacíos del borde de cada diapositiva se sacan y las diapositivas que quedan vacías no cuentan.
 * La portada (título e ícono) no sale de acá: la agrega quien presenta, como diapositiva 0.
 */
export function splitSlides(blocks: DocsBlock[]): DocsBlock[][] {
  const slides: DocsBlock[][] = [];
  let current: DocsBlock[] = [];
  const flush = () => {
    const trimmed = trimEmpty(current);
    if (trimmed.length) slides.push(trimmed);
    current = [];
  };
  for (const b of blocks) {
    if (b.type === 'divider' && !(b.indent ?? 0)) flush();
    else current.push(b);
  }
  flush();
  return slides;
}

/** Párrafo sin texto visible (solo espacios, <br> o &nbsp;) y sin hijos. */
function isEmptyParagraph(b: DocsBlock): boolean {
  if (b.type !== 'paragraph') return false;
  const text = (b.content ?? '')
    .replace(/<br\s*\/?>/gi, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/<[^>]*>/g, '');
  return text.trim() === '' && !/<(img|a)\b/i.test(b.content ?? '');
}

function trimEmpty(slide: DocsBlock[]): DocsBlock[] {
  let start = 0;
  let end = slide.length;
  // Solo en primer nivel: un párrafo vacío con indent es hijo de otro bloque y se queda con él.
  while (start < end && !(slide[start].indent ?? 0) && isEmptyParagraph(slide[start])) start++;
  while (end > start && !(slide[end - 1].indent ?? 0) && isEmptyParagraph(slide[end - 1])) end--;
  return slide.slice(start, end);
}

/**
 * "Presentar desde acá" (menú del bloque): el índice de la diapositiva, con la portada como 0, donde está el bloque.
 * Un divisor o un párrafo vacío que se recortó abre la diapositiva siguiente (o la última si no hay). 0 si no está.
 */
export function slideOfBlock(blocks: DocsBlock[], blockId: string): number {
  const pos = blocks.findIndex((b) => b.id === blockId);
  if (pos === -1) return 0;
  const slides = splitSlides(blocks);
  const at = new Map(blocks.map((b, i) => [b.id, i]));
  for (const [i, slide] of slides.entries()) {
    const first = at.get(slide[0].id) ?? 0;
    const last = at.get(slide[slide.length - 1].id) ?? 0;
    if (pos <= last || first >= pos) return i + 1;
  }
  return slides.length;
}

/** Número de diapositivas contando la portada. */
export function slideCount(slides: DocsBlock[][]): number {
  return slides.length + 1;
}

/** Siguiente índice con los extremos fijos (no da la vuelta, como Notion y Keynote). */
export function stepSlide(index: number, delta: number, count: number): number {
  return Math.min(Math.max(index + delta, 0), Math.max(count - 1, 0));
}

const PERSON_TYPES = new Set(['person', 'created_by', 'last_edited_by']);

/**
 * Hay una base con columnas de personas: sin los nombres (`people`), el render de solo lectura las saca.
 * Desde el editor nadie los pasa, así que la presentación los pide (las vistas enlazadas no se muestran).
 */
export function presentNeedsPeople(blocks: DocsBlock[]): boolean {
  return blocks.some((b) => b.type === 'database' && !b.linked && normalizeDatabase(b).properties.some((p) => PERSON_TYPES.has(p.type)));
}
