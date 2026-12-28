/**
 * Inbox y Lines: cuándo vale la pena escribir un aviso de presencia de
 * WhatsApp (escribiendo, grabando, en línea, se fue). WhatsApp repite el mismo
 * estado cada pocos segundos mientras dura; cada escritura del chat dispara
 * triggers (versiones, wa_live_events) y en Turso cuesta varias filas. El mismo
 * estado de la misma persona se vuelve a escribir solo cuando su hora quedó
 * vieja:
 *
 * - escribiendo / grabando: cada 10 s (el trigger de "sigue escribiendo" avisa
 *   a las pantallas cuando la hora avanzó más de 10 s, y la pantalla lo muestra
 *   25 s);
 * - el resto (en línea, se fue): cada 60 s (en línea vale 5 o 10 minutos).
 *
 * Un estado distinto (o de otra persona en un grupo) se escribe siempre.
 */

const TYPING_REFRESH_MS = 10_000;
const OTHER_REFRESH_MS = 60_000;

/** Hora a partir de la cual el mismo estado ya no se reescribe (ISO, comparable con presence_at). */
export function presenceRefreshCutoff(state: string | null, now: Date): string {
  const ms = state === 'composing' || state === 'recording' ? TYPING_REFRESH_MS : OTHER_REFRESH_MS;
  return new Date(now.getTime() - ms).toISOString();
}

/** Condición SQL (3 parámetros: estado, quien, corte): algo cambió o la hora quedó vieja. */
export const PRESENCE_CHANGED_SQL = '(presence IS NOT ? OR presence_who IS NOT ? OR presence_at IS NULL OR presence_at < ?)';
