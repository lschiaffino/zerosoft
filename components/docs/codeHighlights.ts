import { tokenizeCode, type CodeTokenType } from '@/lib/docs-code-highlight';

/**
 * Colores de sintaxis sobre un bloque de código editable, con la API de resaltados del navegador
 * (CSS Custom Highlight): se pintan rangos sobre el texto que ya está, sin agregar ni cambiar nodos.
 * Así el cursor, la selección, deshacer y la edición simultánea no se enteran. Los estilos están en
 * styles/docs-blocks-shared.css (`::highlight(docs-tok-…)`). En un navegador sin esa API el código
 * queda sin color y todo lo demás anda igual.
 */

/** Rangos pintados por cada bloque, para sacarlos al repintar o al desmontar. */
const painted = new WeakMap<HTMLElement, Array<{ type: CodeTokenType; range: Range }>>();

function registry(): HighlightRegistry | null {
  if (typeof CSS === 'undefined' || typeof Highlight === 'undefined') return null;
  return (CSS as typeof CSS & { highlights?: HighlightRegistry }).highlights ?? null;
}

function highlightOf(reg: HighlightRegistry, type: CodeTokenType): Highlight {
  const name = `docs-tok-${type}`;
  let h = reg.get(name);
  if (!h) {
    h = new Highlight();
    reg.set(name, h);
  }
  return h;
}

/** Saca los colores de un bloque (antes de repintarlo o cuando deja de existir). */
export function clearCodeHighlights(el: HTMLElement): void {
  const reg = registry();
  const mine = painted.get(el);
  if (!reg || !mine) return;
  for (const { type, range } of mine) reg.get(`docs-tok-${type}`)?.delete(range);
  painted.delete(el);
}

/** Pinta los colores del código que hay en `el` según su lenguaje. */
export function paintCodeHighlights(el: HTMLElement, language: string | null | undefined): void {
  const reg = registry();
  if (!reg) return;
  clearCodeHighlights(el);
  // Texto plano del bloque y dónde empieza cada nodo de texto (un <br> cuenta como salto de línea).
  const nodes: Array<{ node: Text; start: number }> = [];
  let text = '';
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (n.nodeType === Node.TEXT_NODE) {
      nodes.push({ node: n as Text, start: text.length });
      text += (n as Text).data;
    } else if ((n as Element).tagName === 'BR') {
      text += '\n';
    }
  }
  const tokens = tokenizeCode(text, language);
  if (!tokens.length || !nodes.length) return;
  const mine: Array<{ type: CodeTokenType; range: Range }> = [];
  let k = 0;
  /** Nodo de texto y offset de una posición del texto plano (`end`: prefiere el final del nodo anterior). */
  const locate = (offset: number, end: boolean): { node: Text; offset: number } | null => {
    while (k < nodes.length - 1 && nodes[k + 1].start <= (end ? offset - 1 : offset)) k++;
    const at = nodes[k];
    const local = offset - at.start;
    if (local < 0 || local > at.node.data.length) return null;
    return { node: at.node, offset: local };
  };
  for (const tok of tokens) {
    const from = locate(tok.start, false);
    const to = from ? locate(tok.end, true) : null;
    if (!from || !to) continue;
    const range = document.createRange();
    range.setStart(from.node, from.offset);
    range.setEnd(to.node, to.offset);
    highlightOf(reg, tok.type).add(range);
    mine.push({ type: tok.type, range });
  }
  painted.set(el, mine);
}
