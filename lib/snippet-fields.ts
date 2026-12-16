/**
 * Campos para completar en un snippet o una respuesta rápida, como en
 * Superhuman: lo que queda entre llaves después de reemplazar las variables
 * conocidas ("{fecha}", "{precio}") se marca al insertarlo, se escribe encima
 * y Tab pasa al siguiente (Shift+Tab, al anterior).
 *
 * Sin dependencias del navegador: lo usan los composers de Inbox y Lines
 * (components/ui/useSlashMenu.tsx).
 */

export type FieldRange = { start: number; end: number };

/** Entre llaves, sin otras llaves ni saltos de línea y no más de 40 caracteres: "{fecha}", "{día de la reunión}". */
const FIELD = /\{[^{}\n]{1,40}\}/g;

/** Los campos del texto, en orden. */
export function fieldsIn(text: string): FieldRange[] {
  const out: FieldRange[] = [];
  for (const m of text.matchAll(FIELD)) {
    // "{ }" o "{   }" no es un campo: no hay nada que completar ahí.
    if (!m[0].slice(1, -1).trim()) continue;
    out.push({ start: m.index, end: m.index + m[0].length });
  }
  return out;
}

/** El primer campo que está entero dentro de [start, end): el que se marca al insertar un snippet. */
export function firstFieldIn(text: string, start: number, end: number): FieldRange | null {
  return fieldsIn(text).find((f) => f.start >= start && f.end <= end) ?? null;
}

/**
 * El campo al que lleva Tab desde la selección [selStart, selEnd]: el primero
 * que empieza en o después de selEnd; con `back`, el último que termina en o
 * antes de selStart. null si no hay más en esa dirección.
 */
export function nextField(text: string, selStart: number, selEnd: number, back = false): FieldRange | null {
  const all = fieldsIn(text);
  if (back) {
    for (let i = all.length - 1; i >= 0; i--) if (all[i].end <= selStart) return all[i];
    return null;
  }
  return all.find((f) => f.start >= selEnd) ?? null;
}
