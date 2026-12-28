/**
 * Tamaño de letra de un campo de texto (fecha, nombre, email, texto,
 * desplegable) dentro del PDF firmado. Lo usan el PDF final
 * (lib/sign/pdf.ts flattenFields) y la página de firma, para que lo que ve
 * el firmante sea lo que queda en el documento: arranca en el 70 % del alto
 * del campo (entre 5 y 12 pt) y achica de a medio punto hasta que el texto
 * entra en el ancho. Sin imports de Node: corre también en el navegador.
 */

export const FIELD_FONT_MIN_PT = 5;
export const FIELD_FONT_MAX_PT = 12;

/** Familia del texto en pantalla: la Helvetica del PDF, o una de las mismas medidas. */
export const FIELD_FONT_FAMILY = 'Helvetica, Arial, "Liberation Sans", sans-serif';

/**
 * @param widthAt ancho del texto a un tamaño dado, en las mismas unidades que `boxW`.
 * @param boxW ancho del campo en puntos del PDF.
 * @param boxH alto del campo en puntos del PDF.
 */
export function fieldFontSize(text: string, boxW: number, boxH: number, widthAt: (text: string, size: number) => number): number {
  let size = Math.max(FIELD_FONT_MIN_PT, Math.min(FIELD_FONT_MAX_PT, boxH * 0.7));
  if (!text) return size;
  while (size > FIELD_FONT_MIN_PT && widthAt(text, size) > boxW - 2) size -= 0.5;
  return size;
}
