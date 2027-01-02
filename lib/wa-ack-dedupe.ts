/**
 * Tildes (entregado, leído) ya aplicadas, en memoria de la instancia. Server-only.
 *
 * WhatsApp repite tildes: Evolution reintenta el webhook, la tanda que llega al
 * reconectar trae otra vez las de antes, y un "entregado" llega después del
 * "leído". Cada una era una o dos idas a la base (Lines: buscar el mensaje;
 * Inbox: dos UPDATE aunque no cambiaran nada). Con esto, una tilde igual o más
 * baja que otra ya aplicada al mismo mensaje no va a la base. Lo que no está
 * acá (otra instancia, se reinició) va a la base como siempre: nunca se pierde
 * una tilde, solo se evita repetirla.
 */

const RANK: Record<string, number> = { sent: 1, delivered: 2, read: 3 };
const MAX_KEYS = 20_000;
const TTL_MS = 30 * 60_000;

type Seen = { rank: number; at: number };
const seen = new Map<string, Seen>();

const keyOf = (scope: string, providerMessageId: string) => `${scope}\u0000${providerMessageId}`;

/** ¿Esta tilde ya está cubierta por una aplicada? 'failed' y "escuchado" van siempre a la base. */
export function ackAlreadyApplied(scope: string, providerMessageId: string, status: string, played = false, now = Date.now()): boolean {
  const rank = RANK[status];
  if (!rank || played || !providerMessageId) return false;
  const s = seen.get(keyOf(scope, providerMessageId));
  if (!s) return false;
  if (now - s.at > TTL_MS) {
    seen.delete(keyOf(scope, providerMessageId));
    return false;
  }
  return s.rank >= rank;
}

/** Anota una tilde ya aplicada (o que no cambió nada en la base). */
export function rememberAck(scope: string, providerMessageId: string, status: string, now = Date.now()): void {
  const rank = RANK[status];
  if (!rank || !providerMessageId) return;
  const key = keyOf(scope, providerMessageId);
  const prev = seen.get(key);
  if (prev && prev.rank >= rank && now - prev.at <= TTL_MS) return;
  seen.delete(key);
  seen.set(key, { rank, at: now });
  // El más viejo primero (orden de inserción del Map).
  while (seen.size > MAX_KEYS) {
    const oldest = seen.keys().next().value;
    if (oldest === undefined) break;
    seen.delete(oldest);
  }
}

/** Solo tests. */
export function resetAckDedupe(): void {
  seen.clear();
}

/** Solo tests. */
export function ackDedupeSize(): number {
  return seen.size;
}
