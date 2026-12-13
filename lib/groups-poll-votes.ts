/**
 * Lines: votos de las encuestas de WhatsApp (lib/wa-poll-votes.ts guarda,
 * lib/groups-polls.ts cuenta). Lo que llega por el webhook de la línea y el
 * voto de la línea mandado desde la app, por quien ve el chat (la ruta lo
 * revisa con canSeeChat antes de llamar). Server-only.
 */
import { getDb } from './db';
import { emitEventSoon } from './events';
import { recordAudit } from './groups-audit';
import { PROVIDER_CAPS, type InboundEvent } from './groups-provider';
import { parsePoll, pollVoterKey, pollWithVotes, voteOptions, type PollDto } from './groups-polls';
import { castOwnVote, confirmOwnVote, joinLidTwin, lidVoterPhone, ownVote, readVotes, storeIncomingVote, undoOwnVote } from './wa-poll-votes';
import { namesByPhone } from './wa-contacts';
import { eventOfMeta, eventRsvpsFrom, isEventMeta, isEventResponse, type WaEventRsvps } from './wa-event-rsvps';
import { parkEventResponse, responseAt, takeWaitingResponses } from './wa-event-waiting';
import { editedEvent, eventInMeta, sameEvent, type WaEventInfo } from './wa-event';
import { applyLinesEventEdit } from './wa-event-edit';
import {
  GroupsError,
  refreshChatPreview,
  chatEventInfo,
  getChatRow,
  getMessageRow,
  getNumberRow,
  providerErrorCode,
  providerFor,
  sendGate,
  toMessageDto,
  type MessageDto,
  type MessageRow,
  type NumberRow,
} from './groups';

type PollVoteEvent = Extract<InboundEvent, { type: 'poll_vote' }>;

/** La encuesta de un mensaje con sus votos y los nombres de la libreta de la línea para quien votó sin nombre. */
export async function linesPollOf(msg: Pick<MessageRow, 'id' | 'poll' | 'number_id'>): Promise<PollDto | null> {
  const poll = parsePoll(msg.poll);
  if (!poll) return null;
  const rows = (await readVotes('groups_poll_votes', [msg.id])).get(msg.id) ?? [];
  const nameless = rows.filter((r) => !r.voter_name && /^\d{5,20}$/.test(r.voter)).map((r) => r.voter);
  const names = nameless.length ? await namesByPhone({ app: 'lines', accountId: msg.number_id }, nameless).catch(() => new Map<string, string>()) : new Map<string, string>();
  return pollWithVotes(poll, rows, names);
}

/** Quién va a un evento (lib/wa-event-rsvps.ts), con los nombres de la libreta de la línea para quien respondió sin nombre. */
async function linesEventRsvpsOf(msg: Pick<MessageRow, 'id' | 'number_id'>): Promise<WaEventRsvps | null> {
  const rows = (await readVotes('groups_poll_votes', [msg.id])).get(msg.id) ?? [];
  const nameless = rows.filter((r) => !r.voter_name && /^\d{5,20}$/.test(r.voter)).map((r) => r.voter);
  const names = nameless.length ? await namesByPhone({ app: 'lines', accountId: msg.number_id }, nameless).catch(() => new Map<string, string>()) : new Map<string, string>();
  return eventRsvpsFrom(rows, names);
}

/**
 * Los nombres de quienes votaron sin nombre de perfil (Evolution manda el agregado sin pushName), de la libreta
 * de cada línea. Una consulta por línea, solo si hay alguno.
 */
export async function withLinesVoterNames(rows: Array<Pick<MessageRow, 'number_id'>>, messages: MessageDto[]): Promise<void> {
  const byNumber = new Map<string, Set<string>>();
  // Los votos de las encuestas y quién respondió a un evento (lib/wa-event-rsvps.ts).
  const people = (m: MessageDto) => [...(m.poll?.votes ?? []), ...(m.eventRsvps?.people ?? [])];
  messages.forEach((m, i) => {
    for (const v of people(m)) {
      if (v.name || !v.phone || v.me) continue;
      const n = rows[i]?.number_id;
      if (n) byNumber.set(n, (byNumber.get(n) ?? new Set()).add(v.phone));
    }
  });
  for (const [numberId, phones] of byNumber) {
    const names = await namesByPhone({ app: 'lines', accountId: numberId }, [...phones]).catch(() => new Map<string, string>());
    if (!names.size) continue;
    messages.forEach((m, i) => {
      if (rows[i]?.number_id !== numberId) return;
      for (const v of people(m)) if (!v.name && v.phone && names.has(v.phone)) v.name = names.get(v.phone)!;
    });
  }
}

/**
 * Un voto que llegó por el webhook de la línea. 'ignored': no es de una encuesta de esta línea o no se sabe de quién
 * es; 'duplicate': el mismo voto otra vez (o la confirmación del propio). Un voto nuevo o cambiado avisa con el
 * evento groups.poll.voted.
 */
export async function ingestLinesVote(number: NumberRow, ev: PollVoteEvent): Promise<'stored' | 'duplicate' | 'ignored'> {
  const msg = (await getDb().prepare('SELECT * FROM groups_messages WHERE number_id = ? AND provider_message_id = ?').get(number.id, ev.pollProviderMessageId)) as MessageRow | undefined;
  const poll = parsePoll(msg?.poll);
  if (!msg || !poll) return 'ignored';
  const voter = pollVoterKey(ev, number.phone, await lidVoterPhone('lines', number.id, ev));
  if (!voter) return 'ignored';
  const options = voteOptions(poll, ev.options);
  const change = await storeIncomingVote('groups_poll_votes', msg.id, voter, ev.voterName ?? '', options);
  await joinLidTwin('groups_poll_votes', { app: 'lines', accountId: number.id, userId: number.user_id }, msg.id, voter, ev.voterLid).catch(() => null);
  if (change === 'same' || change === 'confirmed') return 'duplicate';
  const chat = await getChatRow(number.user_id, msg.chat_id);
  const dto = await linesPollOf(msg);
  if (chat && dto) {
    await emitEventSoon(number.user_id, 'groups.poll.voted', {
      poll: { messageId: msg.id, question: poll.question, options: poll.options },
      vote: { voter: voter === 'me' ? number.phone : voter.endsWith('@lid') ? '' : voter, voterName: ev.voterName ?? '', options, ...(voter === 'me' ? { fromMe: true } : {}) },
      results: dto.results,
      chat: chatEventInfo(chat),
    });
  }
  return 'stored';
}

/**
 * La línea vota en una encuesta del chat (desde la app, por una persona que ve el chat). Se guarda enseguida como
 * pendiente y se manda; si el proveedor falla, vuelve a lo que había. `options` vacío saca el voto. Devuelve el
 * mensaje con la encuesta actualizada.
 */
export async function voteOnPoll(ws: string, actor: string | null, messageId: string, raw: unknown[]): Promise<MessageDto> {
  const msg = await getMessageRow(ws, messageId);
  const poll = parsePoll(msg?.poll);
  if (!msg || !poll) throw new GroupsError('not_found', 404);
  if (msg.deleted_at) throw new GroupsError('invalid_poll');
  if (!msg.provider_message_id || msg.direction === 'note' || msg.direction === 'system') throw new GroupsError('not_sent');
  const chat = await getChatRow(ws, msg.chat_id);
  const number = chat ? await getNumberRow(ws, chat.number_id) : null;
  if (!chat || !number) throw new GroupsError('not_found', 404);
  if (!PROVIDER_CAPS[number.provider]?.pollVote) throw new GroupsError('poll_vote_unsupported');
  const provider = providerFor(number);
  if (!provider.caps.pollVote || !provider.sendPollVote) throw new GroupsError('poll_vote_unsupported');
  if (chat.left_at) throw new GroupsError('group_left');
  // Solo opciones de la encuesta, y una sola si no deja varias (voteOptions); las que no son se ignoran.
  const options = voteOptions(poll, raw.filter((x) => typeof x === 'string').slice(0, 12));
  if (raw.length && !options.length) throw new GroupsError('invalid_poll');
  // El mismo voto que ya tiene la línea: no sale otra vez (WhatsApp no avisaría nada y quedaría esperando el eco).
  const current = await ownVote('groups_poll_votes', msg.id);
  if (current.length === options.length && current.every((o, i) => o === options[i])) return { ...toMessageDto(msg), poll: await linesPollOf(msg) };
  // Un voto sale a WhatsApp como un mensaje: cuenta en el tope de envíos de la línea (cambiar el voto una y otra vez
  // también es una ráfaga para WhatsApp).
  await sendGate(number.id);
  const undo = await castOwnVote('groups_poll_votes', msg.id, options, actor);
  try {
    const sent = await provider.sendPollVote(chat.provider_chat_id, msg.provider_message_id, options);
    if (sent && sent.confirmed) await confirmOwnVote('groups_poll_votes', msg.id, undo).catch(() => null);
  } catch (err) {
    await undoOwnVote('groups_poll_votes', msg.id, undo).catch(() => null);
    const code = providerErrorCode(err);
    throw new GroupsError(code === 'unsupported' ? 'poll_vote_unsupported' : code, 502);
  }
  // Quién votó por la línea, en el registro del chat (sin las opciones: alcanza con cuántas).
  await recordAudit(ws, { chatId: chat.id, chatName: chat.name, actorId: actor, action: 'poll_voted', detail: { messageId: msg.id, count: options.length } });
  const fresh = await linesPollOf(msg);
  await emitEventSoon(ws, 'groups.poll.voted', {
    poll: { messageId: msg.id, question: poll.question, options: poll.options },
    vote: { voter: number.phone, voterName: '', options, fromMe: true },
    results: fresh?.results ?? [],
    chat: chatEventInfo(chat),
  }).catch(() => null);
  return { ...toMessageDto(msg), poll: fresh };
}

type EventResponseEvent = Extract<InboundEvent, { type: 'event_response' }>;

/**
 * La respuesta a un evento de la línea (Voy, Quizás, No voy), que llegó por el webhook o el historial: una por persona,
 * la más nueva gana (lib/wa-event-rsvps.ts). 'waiting': el evento todavía no está (llega en otra tanda del historial o
 * después); espera en lib/wa-event-waiting.ts hasta que se guarde. 'ignored': no es de un evento o no se sabe de quién.
 */
export async function ingestLinesEventResponse(number: NumberRow, ev: EventResponseEvent): Promise<'stored' | 'duplicate' | 'waiting' | 'ignored'> {
  const msg = (await getDb().prepare('SELECT id, meta FROM groups_messages WHERE number_id = ? AND provider_message_id = ?').get(number.id, ev.eventProviderMessageId)) as
    | { id: string; meta: string | null }
    | undefined;
  if (!msg) return (await parkEventResponse('lines', number.id, ev)) ? 'waiting' : 'ignored';
  if (!isEventMeta(msg.meta)) return 'ignored';
  const voter = pollVoterKey(ev, number.phone, await lidVoterPhone('lines', number.id, ev));
  if (!voter) return 'ignored';
  const change = await storeIncomingVote('groups_poll_votes', msg.id, voter, ev.voterName ?? '', [ev.response], responseAt(ev), { olderLoses: true });
  await joinLidTwin('groups_poll_votes', { app: 'lines', accountId: number.id, userId: number.user_id }, msg.id, voter, ev.voterLid).catch(() => null);
  return change === 'same' || change === 'confirmed' ? 'duplicate' : 'stored';
}

/**
 * Las respuestas que esperaban a un evento que ya se guardó (lib/wa-event-waiting.ts) pasan a quién va. Lo llaman las
 * tandas que guardan mensajes (webhook e historial). Devuelve cuántas cambiaron algo.
 */
export async function adoptWaitingLinesResponses(number: NumberRow): Promise<number> {
  const evs = await takeWaitingResponses('lines', number.id, 'SELECT 1 FROM groups_messages m WHERE m.number_id = w.account_id AND m.provider_message_id = w.event_id');
  let n = 0;
  for (const ev of evs) if ((await ingestLinesEventResponse(number, ev).catch(() => 'ignored')) === 'stored') n++;
  return n;
}

/**
 * La línea responde a un evento del chat (Voy, Quizás, No voy), desde la app, por una persona que ve el chat (la ruta
 * lo revisa). Como el voto: se guarda enseguida como pendiente bajo POLL_ME y se manda; si el proveedor falla, vuelve
 * a lo que había. Devuelve el mensaje con quién va actualizado.
 */
export async function respondToEvent(ws: string, actor: string | null, messageId: string, raw: unknown): Promise<MessageDto> {
  if (!isEventResponse(raw)) throw new GroupsError('invalid_event_response');
  const msg = await getMessageRow(ws, messageId);
  const event = msg ? eventOfMeta(msg.meta) : null;
  if (!msg || !event) throw new GroupsError('not_found', 404);
  if (msg.deleted_at || event.canceled) throw new GroupsError('event_canceled');
  if (!msg.provider_message_id || msg.direction === 'note' || msg.direction === 'system') throw new GroupsError('not_sent');
  const chat = await getChatRow(ws, msg.chat_id);
  const number = chat ? await getNumberRow(ws, chat.number_id) : null;
  if (!chat || !number) throw new GroupsError('not_found', 404);
  if (!PROVIDER_CAPS[number.provider]?.eventRespond) throw new GroupsError('event_rsvp_unsupported');
  const provider = providerFor(number);
  if (!provider.caps.eventRespond || !provider.sendEventResponse) throw new GroupsError('event_rsvp_unsupported');
  if (chat.left_at) throw new GroupsError('group_left');
  const fresh = async (): Promise<MessageDto> => {
    const dto = toMessageDto(msg);
    const rsvps = await linesEventRsvpsOf(msg);
    if (rsvps) dto.eventRsvps = rsvps;
    else delete dto.eventRsvps;
    return dto;
  };
  // La misma respuesta que ya tiene la línea: no sale otra vez.
  const current = await ownVote('groups_poll_votes', msg.id);
  if (current.length === 1 && current[0] === raw) return fresh();
  // Sale a WhatsApp como un mensaje: cuenta en el tope de envíos de la línea.
  await sendGate(number.id);
  const undo = await castOwnVote('groups_poll_votes', msg.id, [raw], actor);
  try {
    const sent = await provider.sendEventResponse(chat.provider_chat_id, msg.provider_message_id, raw);
    if (sent && sent.confirmed) await confirmOwnVote('groups_poll_votes', msg.id, undo).catch(() => null);
  } catch (err) {
    await undoOwnVote('groups_poll_votes', msg.id, undo).catch(() => null);
    const code = providerErrorCode(err);
    throw new GroupsError(code === 'unsupported' ? 'event_rsvp_unsupported' : code === 'not_found' ? 'event_unknown' : code, 502);
  }
  // Quién respondió por la línea, en el registro del chat (sin la respuesta).
  await recordAudit(ws, { chatId: chat.id, chatName: chat.name, actorId: actor, action: 'event_responded', detail: { messageId: msg.id } });
  return fresh();
}

/**
 * La línea cambia o cancela un evento que mandó ella (desde la app o desde el teléfono), por una persona que ve el
 * chat (la ruta lo revisa). `raw`: `{ cancel: true }` o `{ event: EventDraft }` (lib/wa-event.ts, editedEvent). Sale a
 * WhatsApp y, si salió, la tarjeta pasa a ser el evento nuevo (lib/wa-event-edit.ts, como un cambio del teléfono).
 * Un evento cancelado ya no se cambia, como en WhatsApp. Devuelve el mensaje actualizado.
 */
export async function editEvent(ws: string, actor: string | null, messageId: string, raw: unknown): Promise<MessageDto> {
  const msg = await getMessageRow(ws, messageId);
  const current = msg ? eventInMeta(msg.meta) : null;
  if (!msg || !current) throw new GroupsError('not_found', 404);
  if (msg.direction !== 'out') throw new GroupsError('event_not_mine');
  if (msg.deleted_at || current.canceled) throw new GroupsError('event_canceled');
  if (!msg.provider_message_id) throw new GroupsError('not_sent');
  let next: WaEventInfo;
  try {
    next = editedEvent(current, raw);
  } catch {
    throw new GroupsError('invalid_event');
  }
  const chat = await getChatRow(ws, msg.chat_id);
  const number = chat ? await getNumberRow(ws, chat.number_id) : null;
  if (!chat || !number) throw new GroupsError('not_found', 404);
  const fresh = async (): Promise<MessageDto> => {
    const row = (await getMessageRow(ws, msg.id)) ?? msg;
    const dto = toMessageDto(row);
    const rsvps = await linesEventRsvpsOf(row);
    if (rsvps) dto.eventRsvps = rsvps;
    else delete dto.eventRsvps;
    return dto;
  };
  // Sin cambios: no sale nada.
  if (sameEvent(current, next)) return fresh();
  if (!PROVIDER_CAPS[number.provider]?.eventEdit) throw new GroupsError('event_edit_unsupported');
  const provider = providerFor(number);
  if (!provider.caps.eventEdit || !provider.editEvent) throw new GroupsError('event_edit_unsupported');
  if (chat.left_at) throw new GroupsError('group_left');
  // Sale a WhatsApp como un mensaje: cuenta en el tope de envíos de la línea.
  await sendGate(number.id);
  try {
    await provider.editEvent(chat.provider_chat_id, msg.provider_message_id, next);
  } catch (err) {
    const code = providerErrorCode(err);
    throw new GroupsError(code === 'unsupported' ? 'event_edit_unsupported' : code === 'not_found' ? 'event_edit_unknown' : code, 502);
  }
  const changed = await applyLinesEventEdit(number, {
    type: 'event_edit',
    chatId: chat.provider_chat_id,
    eventProviderMessageId: msg.provider_message_id,
    waEvent: next,
    at: new Date().toISOString(),
  });
  if (changed) await refreshChatPreview(changed).catch(() => null);
  // Quién cambió o canceló el evento por la línea, en el registro del chat.
  await recordAudit(ws, { chatId: chat.id, chatName: chat.name, actorId: actor, action: 'event_edited', detail: { messageId: msg.id, canceled: next.canceled === true } });
  return fresh();
}
