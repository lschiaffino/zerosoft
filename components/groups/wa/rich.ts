/**
 * Formato de WhatsApp (*negrita*, _cursiva_, ~tachado~, ```mono``` y `código`)
 * a nodos puros (para RichText y los tests). Nunca HTML.
 *
 * Reglas como en WhatsApp: el marcador abre al principio o después de algo que
 * no es letra ni número (espacio, signo, emoji), y cierra antes de algo así o
 * del final; el texto de adentro no puede empezar ni terminar con espacio.
 */
export type Kind = 'b' | 'i' | 's' | 'code';
const MARKS: Array<{ ch: string; kind: Kind }> = [
  { ch: '*', kind: 'b' },
  { ch: '_', kind: 'i' },
  { ch: '~', kind: 's' },
  { ch: '`', kind: 'code' },
];

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Partes del texto (puro, para tests): texto suelto o un tramo con formato. */
export type WaNode = string | { kind: Kind | 'pre'; children: WaNode[] };

/**
 * Dónde hay links en el texto ([inicio, fin)), sin el marcador o el signo pegado al final: adentro de un link no hay
 * formato. Los ids de archivos y videos llevan "-" y "_" ("1Qx-_ab3_-Zt9"), y eso parecía cursiva y partía el link.
 */
function urlSpans(text: string): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (const m of text.matchAll(/\b(?:https?:\/\/|www\.)[^\s<>"']+/gi)) {
    const url = m[0].replace(/[*_~`.,;:!?)\]]+$/, '');
    out.push([m.index, m.index + url.length]);
  }
  return out;
}

export function parseWa(text: string, depth = 0): WaNode[] {
  if (!text) return [];
  // Bloques ```...``` primero (adentro no hay más formato).
  if (depth === 0 && text.includes('```')) {
    const out: WaNode[] = [];
    const re = /```([\s\S]+?)```/g;
    let last = 0;
    for (let m = re.exec(text); m; m = re.exec(text)) {
      if (m.index > last) out.push(...parseWa(text.slice(last, m.index), 1));
      out.push({ kind: 'pre', children: [m[1]] });
      last = m.index + m[0].length;
    }
    if (last < text.length) out.push(...parseWa(text.slice(last), 1));
    return out;
  }
  if (depth > 4) return [text];
  let best: { start: number; end: number; inner: string; kind: Kind } | null = null;
  const urls = urlSpans(text);
  const inUrl = (i: number) => urls.some(([s, e]) => i > s && i < e);
  for (const { ch, kind } of MARKS) {
    const c = escapeRe(ch);
    // Pegado a algo que no es letra ni número: un espacio, un signo, un emoji o lo que pone el teléfono solo (“ ” … —).
    const re = new RegExp(`(^|[^\\p{L}\\p{N}${c}])${c}([^\\s${c}](?:[^${c}\\n]*?[^\\s${c}])?)${c}(?=$|[^\\p{L}\\p{N}${c}])`, 'gu');
    for (let m = re.exec(text); m; m = re.exec(text)) {
      const start = m.index + m[1].length;
      const close = start + m[2].length + 1;
      // Un marcador adentro de un link no cuenta: se sigue buscando desde el carácter siguiente.
      if (inUrl(start) || inUrl(close)) {
        re.lastIndex = m.index + 1;
        continue;
      }
      if (!best || start < best.start) best = { start, end: close + 1, inner: m[2], kind };
      break;
    }
  }
  if (!best) return [text];
  const out: WaNode[] = [];
  if (best.start > 0) out.push(text.slice(0, best.start));
  out.push({ kind: best.kind, children: best.kind === 'code' ? [best.inner] : parseWa(best.inner, depth + 1) });
  out.push(...parseWa(text.slice(best.end), Math.max(depth, 1)));
  return out;
}

/** El texto sin los marcadores (para la vista previa de la lista, como WhatsApp). */
export function plainWa(text: string): string {
  const walk = (nodes: WaNode[]): string => nodes.map((n) => (typeof n === 'string' ? n : walk(n.children))).join('');
  return walk(parseWa(text));
}

/**
 * Un fragmento de la búsqueda (lo encontrado entre \u0002 y \u0003) partido en tramos, sin los marcadores de formato:
 * "*Factura* de marzo" se veía con los asteriscos en los resultados, y la fila de la lista ya los saca.
 */
export function snippetParts(snippet: string): Array<{ text: string; hit: boolean }> {
  return plainWa(snippet)
    .split(/(\u0002[^\u0003]*\u0003)/)
    .filter(Boolean)
    .map((p) => (p.startsWith('\u0002') ? { text: p.slice(1, -1), hit: true } : { text: p, hit: false }));
}
