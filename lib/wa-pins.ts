/** Cuánto dura un pin, como en WhatsApp: 24 horas, 7 días (lo que propone) o 30 días. En segundos. */
export const PIN_DURATIONS = [86400, 604800, 2592000] as const;
export type PinDuration = (typeof PIN_DURATIONS)[number];
export const DEFAULT_PIN_SECONDS: PinDuration = 604800;

/** Una duración que llegó de afuera (API, MCP): una de las tres, o la de WhatsApp por defecto (7 días). */
export function pinDuration(v: unknown): PinDuration {
  return PIN_DURATIONS.includes(v as PinDuration) ? (v as PinDuration) : DEFAULT_PIN_SECONDS;
}

/** Hasta cuándo dura un pin hecho en `now`. */
export function pinUntil(seconds: number, now = Date.now()): string {
  return new Date(now + seconds * 1000).toISOString();
}

/** ¿Sigue fijado? Sin vencimiento (los fijados de antes, o uno del teléfono sin duración) no vence. */
export function pinActive(pinnedAt: string | null | undefined, pinnedUntil: string | null | undefined, now = Date.now()): boolean {
  if (!pinnedAt) return false;
  if (!pinnedUntil) return true;
  const until = Date.parse(pinnedUntil);
  return !Number.isFinite(until) || until > now;
}

/** La condición SQL de "sigue fijado", con un parámetro: ahora (ISO). `p`: prefijo de la tabla ("m." o nada). */
export function pinActiveSql(p = ''): string {
  return `${p}pinned_at IS NOT NULL AND (${p}pinned_until IS NULL OR ${p}pinned_until > ?)`;
}

/**
 * La franja de fijados del chat abierto, al día con lo que se volvió a leer: un pin hecho en el teléfono (o por otra
 * persona del chat) llega con la relectura de los mensajes, sin volver a abrir el chat. Lo que no vino en la relectura
 * queda como estaba, salvo que ya haya vencido. Los más nuevos primero, hasta `max` (3, como WhatsApp). Sin cambios
 * devuelve la misma lista.
 */
export function syncPinned<T extends { id: string; pinnedAt?: string | null; pinnedUntil?: string | null }>(list: T[], incoming: T[], max = 3, now = Date.now()): T[] {
  const byId = new Map(incoming.map((m) => [m.id, m]));
  let changed = false;
  const kept: T[] = [];
  for (const p of list) {
    const fresh = byId.get(p.id);
    if (!fresh) {
      if (pinActive(p.pinnedAt, p.pinnedUntil, now)) kept.push(p);
      else changed = true;
    } else if (fresh.pinnedAt) {
      kept.push(fresh);
      if (fresh.pinnedAt !== p.pinnedAt) changed = true;
    } else changed = true;
  }
  const known = new Set(kept.map((p) => p.id));
  for (const m of incoming) {
    if (m.pinnedAt && !known.has(m.id)) {
      kept.push(m);
      changed = true;
    }
  }
  if (!changed) return list;
  return kept.sort((a, b) => String(b.pinnedAt ?? '').localeCompare(String(a.pinnedAt ?? ''))).slice(0, max);
}
