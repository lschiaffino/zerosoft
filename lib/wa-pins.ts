/**
 * La franja de fijados del chat abierto, al día con lo que se volvió a leer: un pin hecho en el teléfono (o por otra
 * persona del chat) llega con la relectura de los mensajes, sin volver a abrir el chat. Lo que no vino en la relectura
 * queda como estaba. Los más nuevos primero, hasta `max` (3, como WhatsApp). Sin cambios devuelve la misma lista.
 */
export function syncPinned<T extends { id: string; pinnedAt?: string | null }>(list: T[], incoming: T[], max = 3): T[] {
  const byId = new Map(incoming.map((m) => [m.id, m]));
  let changed = false;
  const kept: T[] = [];
  for (const p of list) {
    const fresh = byId.get(p.id);
    if (!fresh) kept.push(p);
    else if (fresh.pinnedAt) {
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
