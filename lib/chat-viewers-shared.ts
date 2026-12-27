/**
 * Lo de la detección de colisiones (lib/chat-viewers.ts) que también usa el navegador (components/groups/wa/ChatViewers.tsx):
 * los tiempos, el tipo y funciones puras. Sin base de datos.
 */

/** Cada cuánto late una pantalla con el chat abierto (y en el acto cuando empieza o deja de escribir). */
export const VIEWER_BEAT_MS = 8_000;
/** Cuánto dura la marca sin otro latido: tres latidos, para que una demora de la red no la borre. */
export const VIEWER_TTL_MS = 25_000;
/** "Escribiendo" vale mientras se tocó el campo hace menos de esto (un borrador quieto no es una respuesta en curso). */
export const TYPING_FRESH_MS = 10_000;

export interface ChatViewer {
  id: string;
  name: string;
  typing: boolean;
}

/** Primero quienes escriben y después por nombre. Pura. */
export function sortViewers(list: ChatViewer[]): ChatViewer[] {
  return [...list].sort((a, b) => Number(b.typing) - Number(a.typing) || a.name.localeCompare(b.name));
}

/** Lo que trae el cuerpo de un latido: solo `typing: true` cuenta como escribiendo. Pura. */
export function parseBeat(body: unknown): { typing: boolean } {
  return { typing: !!body && typeof body === 'object' && (body as { typing?: unknown }).typing === true };
}

/** Los nombres en una lista legible ("Ana y Bruno", "Ana, Bruno y Carla"), a lo sumo tres y "N más". Pura. */
export function viewerNames(names: string[], locale: string, more: (n: number) => string): string {
  const shown = names.slice(0, 3);
  const rest = names.length - shown.length;
  const list = rest > 0 ? [...shown, more(rest)] : shown;
  try {
    return new Intl.ListFormat(locale, { style: 'long', type: 'conjunction' }).format(list);
  } catch {
    return list.join(', ');
  }
}
