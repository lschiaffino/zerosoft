/**
 * Lines: acciones sobre un mensaje, las mismas para la pantalla (/api/groups/messages/:id) y la API v1
 * (/api/v1/groups/messages/:id/actions). Quien llama ya comprobó que la persona ve el chat del mensaje (canSeeChat);
 * lo que vuelve pasa por la máscara de teléfonos de quien pide. Server-only.
 */
import { getMessageRow, reactToMessage, GroupsError, type MessageDto } from '@/lib/groups';
import { deleteMessage, editMessage, forwardMessage, pinMessage, reportMessage } from '@/lib/groups-inbox';
import { createTicket } from '@/lib/groups-tickets';
import { pinDuration } from '@/lib/wa-pins';
import type { TicketPriority } from '@/lib/groups-rules';
import { str, strArr } from '@/lib/groups-http';
import { canSeeChat, maskChatName, maskMessage, maskTicket, unmaskEdit, type GroupsViewer } from '@/lib/groups-access';

export interface MessageActor {
  ws: string;
  me: string;
  isAdmin: boolean;
}

export interface ActionResult {
  status: number;
  body: unknown;
}

const ok = (body: unknown): ActionResult => ({ status: 200, body });

/**
 * { action: 'react', emoji } (emoji vacío quita la reacción), { action: 'ticket', title?, priority?, assigneeId? },
 * { action: 'edit', body } (nota o mensaje propio), { action: 'pin', duration? } (segundos: 86400, 604800 o 2592000) |
 * 'unpin', { action: 'forward', chatIds }, { action: 'report', block?, leave? }, { action: 'vote', options },
 * { action: 'rsvp', response }, { action: 'event_edit', event } o { action: 'event_edit', cancel: true },
 * 'star' | 'unstar', 'retry' y 'hide' | 'unhide' ("Borrar para mí"). Acción desconocida: GroupsError invalid_action.
 */
export async function runMessageAction(ctx: MessageActor, viewer: GroupsViewer, id: string, b: Record<string, unknown>): Promise<ActionResult> {
  const mask = <T extends { message: MessageDto | null }>(res: T): T => ({ ...res, message: res.message ? maskMessage(viewer, res.message) : null });
  if (b.action === 'react') return ok(maskMessage(viewer, await reactToMessage(ctx.ws, ctx.me, id, str(b.emoji, 16) ?? '')));
  if (b.action === 'vote') {
    // La línea vota como una cuenta de WhatsApp: quien ve el chat (chatGuard, arriba) vota por ella.
    if (!Array.isArray(b.options)) throw new GroupsError('invalid_poll', 400);
    const { voteOnPoll } = await import('@/lib/groups-poll-votes');
    return ok(maskMessage(viewer, await voteOnPoll(ctx.ws, ctx.me, id, strArr(b.options, 12))));
  }
  if (b.action === 'rsvp') {
    // Como el voto: quien ve el chat responde por la línea.
    const { respondToEvent } = await import('@/lib/groups-poll-votes');
    return ok(maskMessage(viewer, await respondToEvent(ctx.ws, ctx.me, id, b.response)));
  }
  if (b.action === 'event_edit') {
    // Como responder: quien ve el chat cambia o cancela un evento que mandó la línea.
    const { editEvent } = await import('@/lib/groups-poll-votes');
    return ok(maskMessage(viewer, await editEvent(ctx.ws, ctx.me, id, b.cancel === true ? { cancel: true } : { event: b.event })));
  }
  if (b.action === 'ticket') {
    const msg = await getMessageRow(ctx.ws, id);
    if (!msg) throw new GroupsError('not_found', 404);
    const res = await createTicket(ctx.ws, ctx.me, {
      chatId: msg.chat_id,
      messageId: msg.id,
      title: str(b.title, 200),
      priority: str(b.priority, 10) as TicketPriority | undefined,
      assigneeId: str(b.assigneeId, 100) || null,
      source: 'manual',
    });
    return { status: res.created ? 201 : 200, body: { ...res, ticket: maskTicket(viewer, res.ticket) } };
  }
  if (b.action === 'retry') {
    const { retryMessage } = await import('@/lib/groups');
    return ok(maskMessage(viewer, await retryMessage(ctx.ws, ctx.me, id, ctx.isAdmin)));
  }
  if (b.action === 'star' || b.action === 'unstar') {
    const { starMessage } = await import('@/lib/groups-inbox');
    return ok(maskMessage(viewer, await starMessage(ctx.ws, id, b.action === 'star')));
  }
  if (b.action === 'hide') {
    const { hideMessageForMember } = await import('@/lib/groups-inbox');
    await hideMessageForMember(ctx.ws, ctx.me, id);
    return ok({ ok: true });
  }
  if (b.action === 'unhide') {
    const { unhideMessageForMember } = await import('@/lib/groups-inbox');
    return ok(maskMessage(viewer, await unhideMessageForMember(ctx.ws, ctx.me, id)));
  }
  if (b.action === 'edit') {
    // Una nota que llegó con los teléfonos ocultos: cada uno enmascarado vuelve a su número guardado.
    let text = str(b.body) ?? '';
    if (viewer.mask) {
      const raw = await getMessageRow(ctx.ws, id);
      if (raw?.direction === 'note') text = unmaskEdit(raw.body, text);
    }
    return ok(maskMessage(viewer, await editMessage(ctx.ws, { me: ctx.me, isAdmin: ctx.isAdmin }, id, text)));
  }
  // Fijar por 24 horas, 7 días (sin duration) o 30 días, como en WhatsApp.
  if (b.action === 'pin' || b.action === 'unpin') return ok(mask(await pinMessage(ctx.ws, ctx.me, id, b.action === 'pin', pinDuration(b.duration))));
  if (b.action === 'report') return ok(mask(await reportMessage(ctx.ws, ctx.me, id, { block: b.block === true, leave: b.leave === true })));
  if (b.action === 'forward') {
    // Solo a chats que esta persona puede ver (acceso por etiqueta).
    const targets: string[] = [];
    for (const c of strArr(b.chatIds, 20)) if (await canSeeChat(viewer, c)) targets.push(c);
    const results = await forwardMessage(ctx.ws, ctx.me, id, targets);
    return ok({ results: results.map((r) => ({ ...r, name: maskChatName(viewer, r.name) })) });
  }
  throw new GroupsError('invalid_action', 400);
}

/** Borra una nota, o un mensaje propio para todos en WhatsApp (queda marcado como borrado). */
export async function runMessageDelete(ctx: MessageActor, viewer: GroupsViewer, id: string): Promise<unknown> {
  const res = await deleteMessage(ctx.ws, { me: ctx.me, isAdmin: ctx.isAdmin }, id);
  return { ...res, message: res.message ? maskMessage(viewer, res.message) : null };
}
