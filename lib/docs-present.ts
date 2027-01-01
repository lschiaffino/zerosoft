import type { DocsBlock } from './docs-types';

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

/** Número de diapositivas contando la portada. */
export function slideCount(slides: DocsBlock[][]): number {
  return slides.length + 1;
}

/** Siguiente índice con los extremos fijos (no da la vuelta, como Notion y Keynote). */
export function stepSlide(index: number, delta: number, count: number): number {
  return Math.min(Math.max(index + delta, 0), Math.max(count - 1, 0));
}
