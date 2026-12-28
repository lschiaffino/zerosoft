/**
 * Lines: lo que un cambio de chat (PATCH /api/groups/chats/<id>) va a dejar en el chat, para mostrarlo al
 * instante en el hilo y en la fila de la lista mientras el servidor responde. La respuesta (o la relectura de la
 * lista) lo confirma o lo deshace. Solo los cambios cuyo resultado se sabe de antemano; el resto (etiquetas,
 * posponer, propiedades) espera al servidor como siempre.
 */
import type { ChatDto } from './groups';

export type OptimisticChat = Partial<
  Pick<ChatDto, 'pinned' | 'status' | 'assignedTo' | 'assignedTeamId' | 'archived' | 'keepArchived' | 'muted' | 'favorite' | 'vip' | 'flagged' | 'awaitingSince' | 'unread' | 'markedUnread'>
>;

/** Los campos del chat que deja el cambio pedido, o null si nada se puede adelantar. */
export function optimisticChatPatch(body: Record<string, unknown>): OptimisticChat | null {
  const out: OptimisticChat = {};
  if (typeof body.pinned === 'boolean') out.pinned = body.pinned;
  if (body.status === 'open' || body.status === 'closed') out.status = body.status;
  if (body.assignedTo === null || typeof body.assignedTo === 'string') out.assignedTo = body.assignedTo || null;
  if (body.assignedTeamId === null || typeof body.assignedTeamId === 'string') out.assignedTeamId = body.assignedTeamId || null;
  if (typeof body.archived === 'boolean') out.archived = body.archived;
  if (typeof body.keepArchived === 'boolean') out.keepArchived = body.keepArchived;
  if (typeof body.muted === 'boolean') out.muted = body.muted;
  if (typeof body.favorite === 'boolean') out.favorite = body.favorite;
  if (typeof body.vip === 'boolean') out.vip = body.vip;
  // "Marcar como atendido": deja de esperar y de estar vencido (lib/groups.ts updateChat).
  if (body.flagged === false) {
    out.flagged = false;
    out.awaitingSince = null;
  }
  if (body.read === true) {
    out.unread = 0;
    out.markedUnread = false;
  } else if (body.read === false) out.markedUnread = true;
  return Object.keys(out).length ? out : null;
}

/** Los mismos campos con los valores que tenía el chat: para volver atrás si el servidor no lo hizo. */
export function revertOf(chat: ChatDto, patch: OptimisticChat): OptimisticChat {
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(patch)) out[k] = (chat as unknown as Record<string, unknown>)[k];
  return out as OptimisticChat;
}
