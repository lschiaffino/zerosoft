/**
 * Inbox: votos de las encuestas de WhatsApp (lib/wa-poll-votes.ts guarda,
 * lib/groups-polls.ts cuenta). Lo que llega por el webhook de la cuenta, los
 * resultados en la conversación y el voto propio desde la app. Todo filtra
 * por la dueña: la cuenta es suya y nadie más ve sus chats. Server-only.
 */
import { getDb } from '../db';
import { PROVIDER_CAPS, ProviderError, type InboundEvent, type ProviderKind } from '../groups-provider';
import { pollVoterKey, pollWithVotes, voteOptions, type PollDto, type PollInput } from '../groups-polls';
import { namesByPhone } from '../wa-contacts';
import { eventOfMeta, eventRsvpsFrom, isEventMeta, type WaEventResponse, type WaEventRsvps } from '../wa-event-rsvps';
import { parkEventResponse, responseAt, takeWaitingResponses } from '../wa-event-waiting';
import { editedEvent, eventInMeta, sameEvent, type WaEventInfo } from '../wa-event';
import { applyInboxEventEdit } from '../wa-event-edit';
import { pokeLive } from '../wa-live';
import { castOwnVote, confirmOwnVote, joinLidTwin, lidVoterPhone, ownVote, readVotes, storeIncomingVote, undoOwnVote } from '../wa-poll-votes';
import { getAccount, getMessageRow, getThreadRow, type AccountRow } from './core';
import { InboxError, type MessageDto, type WaMessageMeta } from './types';
import { waProviderFor } from './whatsapp';

type PollVoteEvent = Extract<InboundEvent, { type: 'poll_vote' }>;
type EventResponseEvent = Extract<InboundEvent, { type: 'event_response' }>;

function pollOfMeta(raw: string | null | undefined): PollInput | null {
  if (!raw) return null;
  try {
    const p = (JSON.parse(raw) as WaMessageMeta | null)?.poll;
    if (!p || typeof p.question !== 'string' || !Array.isArray(p.options) || p.options.length < 2) return null;
    return { question: p.question, options: p.options.filter((o) => typeof o === 'string'), multi: !!p.multi };
  } catch {
    return null;
  }
}

/** ¿La cuenta vota desde acá? Por su proveedor: el falso y el Evolution administrado (con el parche 0017; sin él, el voto vuelve a la nota). */
export function inboxCanVote(provider: string): boolean {
  const kind: ProviderKind = provider === 'fake' ? 'fake' : 'managed';
  return provider !== '' && PROVIDER_CAPS[kind].pollVote;
}

/** ¿La cuenta responde a eventos desde acá? Como el voto, con el parche 0020 (sin él, la tarjeta vuelve a la nota). */
export function inboxCanRespond(provider: string): boolean {
  const kind: ProviderKind = provider === 'fake' ? 'fake' : 'managed';
  return provider !== '' && PROVIDER_CAPS[kind].eventRespond === true;
}

/** ¿La cuenta cambia o cancela sus eventos desde acá? Con el parche 0022 (sin él, la tarjeta avisa que se cambia desde el teléfono). */
export function inboxCanEditEvent(provider: string): boolean {
  const kind: ProviderKind = provider === 'fake' ? 'fake' : 'managed';
  return provider !== '' && PROVIDER_CAPS[kind].eventEdit === true;
}

/**
 * Un voto que llegó por el webhook de la cuenta. El propio (fromMe, o con el teléfono de la cuenta) va como el de la
 * cuenta: el eco de un voto mandado desde acá lo confirma y no cuenta dos veces. Devuelve si cambió algo.
 */
export async function ingestInboxVote(account: AccountRow, ev: PollVoteEvent): Promise<boolean> {
  const msg = (await getDb()
    .prepare('SELECT m.id, m.meta FROM inbox_messages m WHERE m.owner_id = ? AND m.external_id = ? AND m.thread_id IN (SELECT id FROM inbox_threads WHERE account_id = ?) LIMIT 1')
    .get(account.owner_id, ev.pollProviderMessageId, account.id)) as { id: string; meta: string } | undefined;
  const poll = pollOfMeta(msg?.meta);
  if (!msg || !poll) return false;
  const voter = pollVoterKey(ev, account.address, await lidVoterPhone('inbox', account.id, ev));
  if (!voter) return false;
  const change = await storeIncomingVote('inbox_poll_votes', msg.id, voter, ev.voterName ?? '', voteOptions(poll, ev.options));
  await joinLidTwin('inbox_poll_votes', { app: 'inbox', accountId: account.id, userId: account.owner_id }, msg.id, voter, ev.voterLid).catch(() => null);
  return change !== 'same';
}

/**
 * La respuesta a un evento de la cuenta (Voy, Quizás, No voy), que llegó por el webhook o el historial: una por
 * persona, guardada como un voto, la más nueva gana (lib/wa-event-rsvps.ts). Si el evento todavía no está (llega en
 * otra tanda del historial o después), espera en lib/wa-event-waiting.ts. Devuelve si cambió algo.
 */
export async function ingestInboxEventResponse(account: AccountRow, ev: EventResponseEvent): Promise<boolean> {
  const msg = (await getDb()
    .prepare('SELECT m.id, m.meta FROM inbox_messages m WHERE m.owner_id = ? AND m.external_id = ? AND m.thread_id IN (SELECT id FROM inbox_threads WHERE account_id = ?) LIMIT 1')
    .get(account.owner_id, ev.eventProviderMessageId, account.id)) as { id: string; meta: string } | undefined;
  if (!msg) {
    await parkEventResponse('inbox', account.id, ev);
    return false;
  }
  if (!isEventMeta(msg.meta)) return false;
  const voter = pollVoterKey(ev, account.address, await lidVoterPhone('inbox', account.id, ev));
  if (!voter) return false;
  const change = await storeIncomingVote('inbox_poll_votes', msg.id, voter, ev.voterName ?? '', [ev.response], responseAt(ev), { olderLoses: true });
  await joinLidTwin('inbox_poll_votes', { app: 'inbox', accountId: account.id, userId: account.owner_id }, msg.id, voter, ev.voterLid).catch(() => null);
  return change !== 'same';
}

/**
 * Las respuestas que esperaban a un evento que ya se guardó (lib/wa-event-waiting.ts) pasan a quién va. Lo llama cada
 * tanda que guarda mensajes. Devuelve cuántas cambiaron algo.
 */
export async function adoptWaitingInboxResponses(account: AccountRow): Promise<number> {
  const evs = await takeWaitingResponses(
    'inbox',
    account.id,
    'SELECT 1 FROM inbox_messages m WHERE m.owner_id = ? AND m.external_id = w.event_id AND m.thread_id IN (SELECT t.id FROM inbox_threads t WHERE t.account_id = w.account_id)',
    [account.owner_id],
  );
  let n = 0;
  for (const ev of evs) if (await ingestInboxEventResponse(account, ev).catch(() => false)) n++;
  return n;
}

/**
 * Quién va a cada evento de la página (meta.waEvent), con el nombre de la libreta para quien respondió sin nombre de
 * perfil. Solo consulta si hay eventos en la página.
 */
async function withInboxEventRsvps(owner: string, messages: MessageDto[], accountOf: (m: MessageDto) => string): Promise<void> {
  const events = messages.filter((m) => m.meta?.waEvent && !m.meta?.poll);
  if (!events.length) return;
  const provider = await providersOf(owner, events.map(accountOf));
  const rows = await readVotes(
    'inbox_poll_votes',
    events.map((m) => m.id),
  );
  const nameless = new Map<string, Set<string>>();
  for (const m of events) {
    for (const r of rows.get(m.id) ?? []) {
      if (r.voter_name || !/^\d{5,20}$/.test(r.voter)) continue;
      const acc = accountOf(m);
      nameless.set(acc, (nameless.get(acc) ?? new Set()).add(r.voter));
    }
  }
  const names = new Map<string, Map<string, string>>();
  for (const [acc, phones] of nameless) names.set(acc, await namesByPhone({ app: 'inbox', accountId: acc }, [...phones]).catch(() => new Map<string, string>()));
  for (const m of events) {
    const rsvps = eventRsvpsFrom(rows.get(m.id) ?? [], names.get(accountOf(m)));
    if (rsvps) m.eventRsvps = rsvps;
    m.eventCanRespond = !m.revoked && inboxCanRespond(provider.get(accountOf(m)) ?? '');
    if (m.fromMe) m.eventCanEdit = !m.revoked && inboxCanEditEvent(provider.get(accountOf(m)) ?? '');
  }
}

/** El proveedor de cada cuenta de la dueña (solo las pedidas). */
async function providersOf(owner: string, ids: string[]): Promise<Map<string, string>> {
  const accountIds = [...new Set(ids.filter(Boolean))];
  if (!accountIds.length) return new Map();
  const rows = (await getDb()
    .prepare(`SELECT id, provider FROM inbox_accounts WHERE owner_id = ? AND id IN (${accountIds.map(() => '?').join(',')})`)
    .all(owner, ...accountIds)) as Array<{ id: string; provider: string }>;
  return new Map(rows.map((a) => [a.id, a.provider]));
}

/**
 * Las encuestas de una página de la conversación, con sus votos, el nombre de la libreta para quien votó sin
 * nombre de perfil y si la cuenta vota desde acá. `accountOf`: la cuenta de cada mensaje (varias, si el mismo chat
 * está en más de una). Solo consulta si hay encuestas en la página.
 */
export async function withInboxPolls(owner: string, messages: MessageDto[], accountOf: (m: MessageDto) => string): Promise<void> {
  await withInboxEventRsvps(owner, messages, accountOf);
  const polls = messages.filter((m) => m.meta?.poll);
  if (!polls.length) return;
  const [votes, provider] = await Promise.all([
    readVotes(
      'inbox_poll_votes',
      polls.map((m) => m.id),
    ),
    providersOf(owner, polls.map(accountOf)),
  ]);
  // Quien votó sin nombre (el agregado de Evolution no lo trae): la libreta de cada cuenta, una consulta por cuenta.
  const nameless = new Map<string, Set<string>>();
  for (const m of polls) {
    for (const r of votes.get(m.id) ?? []) {
      if (r.voter_name || !/^\d{5,20}$/.test(r.voter)) continue;
      const acc = accountOf(m);
      nameless.set(acc, (nameless.get(acc) ?? new Set()).add(r.voter));
    }
  }
  const names = new Map<string, Map<string, string>>();
  for (const [acc, phones] of nameless) names.set(acc, await namesByPhone({ app: 'inbox', accountId: acc }, [...phones]).catch(() => new Map<string, string>()));
  for (const m of polls) {
    const p = m.meta!.poll!;
    const poll: PollInput = { question: p.question, options: p.options, multi: !!p.multi };
    const dto: PollDto = pollWithVotes(poll, votes.get(m.id) ?? [], names.get(accountOf(m)));
    dto.canVote = !m.revoked && inboxCanVote(provider.get(accountOf(m)) ?? '');
    m.poll = dto;
  }
}

/**
 * La cuenta vota en una encuesta del chat. Se guarda enseguida como pendiente (la pantalla ya lo muestra) y se manda;
 * si el proveedor falla, vuelve a lo que había. `options` vacío saca el voto.
 */
export async function voteOnInboxPoll(owner: string, messageId: string, raw: string[]): Promise<PollDto> {
  const msg = await getMessageRow(owner, messageId);
  const thread = await getThreadRow(owner, msg.thread_id);
  const poll = pollOfMeta(msg.meta);
  if (thread.channel !== 'whatsapp' || !poll) throw new InboxError('not_found', 404);
  if (msg.revoked_at || !msg.external_id) throw new InboxError('invalid_input', 400);
  const account = await getAccount(owner, thread.account_id);
  if (!inboxCanVote(account.provider)) throw new InboxError('poll_vote_unsupported', 400);
  if (account.status !== 'connected') throw new InboxError('not_connected', 409);
  const provider = waProviderFor(account);
  if (!provider.caps.pollVote || !provider.sendPollVote) throw new InboxError('poll_vote_unsupported', 400);
  const options = voteOptions(poll, raw.slice(0, 12));
  if (raw.length && !options.length) throw new InboxError('invalid_input', 400);
  // El mismo voto que ya tiene la cuenta: no sale otra vez (WhatsApp no avisaría nada y quedaría esperando el eco).
  const current = await ownVote('inbox_poll_votes', msg.id);
  const same = current.length === options.length && current.every((o, i) => o === options[i]);
  const undo = same ? null : await castOwnVote('inbox_poll_votes', msg.id, options, owner);
  try {
    const sent = undo ? await provider.sendPollVote(thread.external_id, msg.external_id, options) : undefined;
    if (undo && sent && sent.confirmed) await confirmOwnVote('inbox_poll_votes', msg.id, undo).catch(() => null);
  } catch (err) {
    if (undo) await undoOwnVote('inbox_poll_votes', msg.id, undo).catch(() => null);
    if (err instanceof ProviderError && err.code === 'unsupported') throw new InboxError('poll_vote_unsupported', 400);
    throw new InboxError(err instanceof ProviderError && err.code === 'not_connected' ? 'not_connected' : 'send_failed', 502);
  }
  pokeLive('inbox', owner);
  const rows = (await readVotes('inbox_poll_votes', [msg.id])).get(msg.id) ?? [];
  return { ...pollWithVotes(poll, rows), canVote: true };
}

/**
 * La cuenta responde a un evento del chat (Voy, Quizás, No voy). Como el voto: se guarda enseguida como pendiente y se
 * manda; si el proveedor falla, vuelve a lo que había. Devuelve quién va, actualizado.
 */
export async function respondToInboxEvent(owner: string, messageId: string, response: WaEventResponse): Promise<WaEventRsvps | null> {
  const msg = await getMessageRow(owner, messageId);
  const thread = await getThreadRow(owner, msg.thread_id);
  const event = eventOfMeta(msg.meta);
  if (thread.channel !== 'whatsapp' || !event) throw new InboxError('not_found', 404);
  if (msg.revoked_at || event.canceled || !msg.external_id) throw new InboxError('invalid_input', 400);
  const account = await getAccount(owner, thread.account_id);
  if (!inboxCanRespond(account.provider)) throw new InboxError('event_rsvp_unsupported', 400);
  if (account.status !== 'connected') throw new InboxError('not_connected', 409);
  const provider = waProviderFor(account);
  if (!provider.caps.eventRespond || !provider.sendEventResponse) throw new InboxError('event_rsvp_unsupported', 400);
  // La misma respuesta que ya tiene la cuenta: no sale otra vez.
  const current = await ownVote('inbox_poll_votes', msg.id);
  const undo = current.length === 1 && current[0] === response ? null : await castOwnVote('inbox_poll_votes', msg.id, [response], owner);
  try {
    const sent = undo ? await provider.sendEventResponse(thread.external_id, msg.external_id, response) : undefined;
    if (undo && sent && sent.confirmed) await confirmOwnVote('inbox_poll_votes', msg.id, undo).catch(() => null);
  } catch (err) {
    if (undo) await undoOwnVote('inbox_poll_votes', msg.id, undo).catch(() => null);
    if (err instanceof ProviderError && err.code === 'unsupported') throw new InboxError('event_rsvp_unsupported', 400);
    if (err instanceof ProviderError && err.code === 'not_found') throw new InboxError('event_unknown', 409);
    throw new InboxError(err instanceof ProviderError && err.code === 'not_connected' ? 'not_connected' : 'send_failed', 502);
  }
  pokeLive('inbox', owner);
  const rows = (await readVotes('inbox_poll_votes', [msg.id])).get(msg.id) ?? [];
  return eventRsvpsFrom(rows);
}

/**
 * La cuenta cambia o cancela un evento que mandó ella (desde acá o desde el teléfono). `raw`: `{ cancel: true }` o
 * `{ event: EventDraft }` (lib/wa-event.ts, editedEvent). Sale a WhatsApp y, si salió, la tarjeta pasa a ser el evento
 * nuevo (lib/wa-event-edit.ts, como un cambio del teléfono). Devuelve el evento como quedó.
 */
export async function editInboxEvent(owner: string, messageId: string, raw: unknown): Promise<WaEventInfo> {
  const msg = await getMessageRow(owner, messageId);
  const thread = await getThreadRow(owner, msg.thread_id);
  const current = eventInMeta(msg.meta);
  if (thread.channel !== 'whatsapp' || !current) throw new InboxError('not_found', 404);
  if (!msg.from_me) throw new InboxError('event_not_mine', 400);
  if (msg.revoked_at || current.canceled) throw new InboxError('event_canceled', 400);
  if (!msg.external_id) throw new InboxError('invalid_input', 400);
  let next: WaEventInfo;
  try {
    next = editedEvent(current, raw);
  } catch {
    throw new InboxError('invalid_event', 400);
  }
  if (sameEvent(current, next)) return current;
  const account = await getAccount(owner, thread.account_id);
  if (!inboxCanEditEvent(account.provider)) throw new InboxError('event_edit_unsupported', 400);
  if (account.status !== 'connected') throw new InboxError('not_connected', 409);
  const provider = waProviderFor(account);
  if (!provider.caps.eventEdit || !provider.editEvent) throw new InboxError('event_edit_unsupported', 400);
  try {
    await provider.editEvent(thread.external_id, msg.external_id, next);
  } catch (err) {
    if (err instanceof ProviderError && err.code === 'unsupported') throw new InboxError('event_edit_unsupported', 400);
    if (err instanceof ProviderError && err.code === 'not_found') throw new InboxError('event_edit_unknown', 409);
    throw new InboxError(err instanceof ProviderError && err.code === 'not_connected' ? 'not_connected' : 'send_failed', 502);
  }
  await applyInboxEventEdit(account, { type: 'event_edit', chatId: thread.external_id, eventProviderMessageId: msg.external_id, waEvent: next, at: new Date().toISOString() });
  pokeLive('inbox', owner);
  return next;
}
