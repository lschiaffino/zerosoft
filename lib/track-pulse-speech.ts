/**
 * Track › Updates: el texto que se lee en voz alta (el "Play" del Pulse de
 * Linear). Lo lee la voz del navegador (speechSynthesis), así que no sale
 * nada del dispositivo. Acá solo se arma el texto: markdown a frases
 * legibles, sin código, links, imágenes ni marcas.
 *
 * Sin imports de la base: lo usa el cliente.
 */

/** Hasta cuántos caracteres se lee de un update (algunas voces cortan los textos largos). */
export const SPEECH_MAX = 1200;

/** Markdown a texto para leer: saca código, imágenes, URLs y marcas; cada línea termina en punto. */
export function speakableMarkdown(md: string, max = SPEECH_MAX): string {
  let s = (md || '').replace(/\r\n?/g, '\n');
  // Bloques de código (y diagramas) no se leen.
  s = s.replace(/```[\s\S]*?(```|$)/g, '\n');
  s = s.replace(/~~~[\s\S]*?(~~~|$)/g, '\n');
  // Imágenes fuera; links quedan con su texto.
  s = s.replace(/!\[[^\]]*\]\([^)]*\)/g, ' ');
  s = s.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1');
  s = s.replace(/<https?:\/\/[^>]*>/g, ' ');
  s = s.replace(/https?:\/\/\S+/g, ' ');
  // HTML suelto.
  s = s.replace(/<[^>]+>/g, ' ');
  const lines = s
    .split('\n')
    .map((line) =>
      line
        // Encabezados, citas, listas, tareas y callouts al principio de la línea.
        .replace(/^\s{0,3}(#{1,6}\s+|>\s*(\[![a-z]+\]\s*)?|[-*+]\s+(\[[ xX]\]\s+)?|\d+[.)]\s+)/i, '')
        .replace(/^\s*\[![a-z]+\]\s*/i, '')
        // Separadores y filas de tabla vacías.
        .replace(/^\s*([-*_]\s*){3,}$/, '')
        .replace(/\|/g, ' ')
        // Énfasis, tachado y código en línea: queda el texto.
        .replace(/(\*\*|__|~~|\*|_|`)/g, '')
        .replace(/\s+/g, ' ')
        .trim(),
    )
    .filter((line) => /[\p{L}\p{N}]/u.test(line));
  let out = lines.map((line) => (/[.!?…:;]$/.test(line) ? line : `${line}.`)).join(' ');
  if (out.length > max) {
    const cut = out.slice(0, max);
    const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '));
    out = end > max / 2 ? cut.slice(0, end + 1) : `${cut.replace(/\s+\S*$/, '')}…`;
  }
  return out;
}
