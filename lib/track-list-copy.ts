/**
 * Copiar (o cortar) una lista del editor de Track. Chrome deja el texto plano
 * sin "1." ni "-": "Abrir\nExportar". Si lo elegido toca una lista, el texto
 * plano pasa a ser el markdown de lo elegido ("1. Abrir\n2. Exportar",
 * "- [ ] tarea"), como Linear. Si se empieza a mitad de una lista numerada, la
 * numeración sigue desde ese ítem (3., 4.…), no desde 1.
 */
import { nodesToMarkdown, type RtNode } from './track-richtext';

const LIST = new Set(['OL', 'UL']);

function isList(n: Node | null): n is HTMLElement {
  return !!n && n.nodeType === 1 && LIST.has((n as Element).nodeName);
}

/** Texto plano y HTML para el portapapeles, o null si lo elegido no toca una lista (queda lo del navegador). */
export function listCopyPayload(range: Range): { text: string; html: string } | null {
  if (range.collapsed) return null;
  const doc = range.startContainer.ownerDocument ?? document;
  const common = range.commonAncestorContainer;
  const startEl = range.startContainer.nodeType === 1 ? (range.startContainer as Element) : range.startContainer.parentElement;

  // La lista más de afuera que contiene el comienzo, dentro del ancestro común (o el ancestro común mismo).
  let startList: HTMLElement | null = null;
  let startItem: Element | null = null;
  for (let n: Element | null = startEl; n; n = n.parentElement) {
    if (n.nodeName === 'LI' && n.parentElement && isList(n.parentElement)) {
      startItem = n;
      startList = n.parentElement;
    }
    if (n === common || (common.nodeType !== 1 && n === common.parentElement)) break;
  }

  const frag = range.cloneContents();
  const holder = doc.createElement('div');
  // Ítems de una misma lista: el fragmento trae los <li> sueltos, sin su <ol>/<ul>.
  if (isList(common)) {
    const wrap = common.cloneNode(false) as HTMLElement;
    wrap.appendChild(frag);
    holder.appendChild(wrap);
  } else holder.appendChild(frag);

  if (!holder.querySelector('li')) return null;

  if (startList && startItem && startList.nodeName === 'OL') {
    const index = Array.from(startList.children)
      .filter((c) => c.nodeName === 'LI')
      .indexOf(startItem);
    const first = Number(startList.getAttribute('start') ?? '1') || 1;
    const clone = holder.querySelector('ol');
    if (clone && index > 0) clone.setAttribute('start', String(first + index));
  }

  const text = nodesToMarkdown(holder as unknown as RtNode);
  if (!text) return null;
  return { text, html: holder.innerHTML };
}
