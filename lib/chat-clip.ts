/**
 * Chat: recortar un texto a un largo máximo sin partir un emoji. `slice` corta
 * por unidades UTF-16 y, si el corte cae entre las dos mitades de un par
 * sustituto, queda media letra que se ve como "�" en la bandeja.
 */
export function clipText(text: string, max: number): string {
  if (text.length <= max) return text;
  const code = text.charCodeAt(max - 1);
  return text.slice(0, code >= 0xd800 && code <= 0xdbff ? max - 1 : max);
}
