/**
 * Estados de entrega de lo que sale por WhatsApp (Lines e Inbox).
 *
 * Las tildes nunca vuelven atrás (un "entregado" que llega después de "leído" no cambia nada). Y un "error" que manda
 * WhatsApp después de que su servidor ya aceptó el mensaje (enviado, entregado o leído) no lo vuelve "no se pudo
 * enviar": en un grupo llega cuando falla la entrega a un solo participante, y el mensaje salió para el resto. Mostrar
 * el aviso rojo ahí hace creer que no salió y obliga a ir a comprobarlo al teléfono.
 */
const ACCEPTED = new Set(['sent', 'delivered', 'read']);

export function ackApplies(current: string | null | undefined, next: string, rank: Record<string, number>): boolean {
  if (next === 'failed') return !ACCEPTED.has(current ?? '') && current !== 'failed';
  return (rank[next] ?? 0) > (rank[current ?? ''] ?? 0);
}
