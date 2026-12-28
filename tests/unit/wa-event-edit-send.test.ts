/**
 * Lines e Inbox: cambiar o cancelar desde la app un evento de WhatsApp que mandó la línea o la cuenta. El evento nuevo
 * (lo que no se edita se queda), lo que se manda al servidor (parche 0022 de infra/evolution), cómo queda la tarjeta,
 * quién puede y qué pasa si falla. Teléfonos inventados (54900…), proveedor falso: nada sale a WhatsApp.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import { connectNumber, createNumber, getNumberRowById, ingestEvents, listChats, listMessages, type NumberRow } from '@/lib/groups';
import { listAudit } from '@/lib/groups-audit';
import { PROVIDER_CAPS, type FetchLike } from '@/lib/groups-provider';
import { evolutionProvider } from '@/lib/groups-provider-bridge';
import { fakeSent, resetFakeProvider } from '@/lib/groups-provider-fake';
import { editEvent, respondToEvent } from '@/lib/groups-poll-votes';
import { editedEvent, eventDraftOf, eventInMeta, sameEvent, type WaEventInfo } from '@/lib/wa-event';
import { listMessages as listInboxMessages, listThreads, type AccountRow } from '@/lib/inbox/core';
import { connectWhatsapp, ingestWhatsappEvents } from '@/lib/inbox/whatsapp';
import { editInboxEvent, inboxCanEditEvent } from '@/lib/inbox/wa-polls';
import { makeUser } from './helpers';

beforeEach(() => {
  vi.stubEnv('GROUPS_FAKE', '1');
  vi.stubEnv('RATE_LIMIT_DISABLED', 'true');
  resetFakeProvider();
});
afterEach(() => {
  vi.unstubAllEnvs();
});

const LINE_PHONE = '5490000000400';
const BEA = '5490000000402';
const GROUP = '120363000000000904@g.us';
const START = new Date(Date.UTC(2031, 2, 10, 18, 0)).toISOString();
const LATER = new Date(Date.UTC(2031, 2, 11, 19, 30)).toISOString();
const LATER_END = new Date(Date.UTC(2031, 2, 11, 21, 0)).toISOString();

describe('el evento nuevo (puro)', () => {
  const current: WaEventInfo = {
    name: 'Cena',
    description: 'Traer postre',
    start: START,
    location: { name: 'Club', address: 'Calle 1', lat: -34.6, lng: -58.4 },
    joinLink: 'https://call.whatsapp.com/video/abc',
  };

  it('el formulario arranca con lo que tiene; el lugar es un texto', () => {
    expect(eventDraftOf(current)).toEqual({ name: 'Cena', start: START, description: 'Traer postre', place: 'Club' });
    expect(eventDraftOf({ name: 'X', start: START, location: { address: 'Calle 2' } })).toEqual({ name: 'X', start: START, place: 'Calle 2' });
  });

  it('cambiar reemplaza lo editable y deja el link de la llamada; el lugar igual guarda su dirección y su punto', () => {
    const next = editedEvent(current, { event: { name: 'Cena de fin de año', start: LATER, end: LATER_END, place: 'Club' } });
    expect(next).toEqual({ name: 'Cena de fin de año', start: LATER, end: LATER_END, location: current.location, joinLink: current.joinLink });
    // Otro lugar: solo el nombre nuevo. Sin descripción: se va.
    const moved = editedEvent(current, { event: { name: 'Cena', start: START, place: 'Bar' } });
    expect(moved.location).toEqual({ name: 'Bar' });
    expect(moved.description).toBeUndefined();
    // Sin lugar.
    expect(editedEvent(current, { event: { name: 'Cena', start: START } }).location).toBeUndefined();
  });

  it('cancelar deja el evento tal cual, cancelado; lo roto es invalid_event', () => {
    expect(editedEvent(current, { cancel: true })).toEqual({ ...current, canceled: true });
    expect(() => editedEvent(current, { event: { name: '', start: START } })).toThrow('invalid_event');
    expect(() => editedEvent(current, { event: { name: 'X', start: LATER, end: START } })).toThrow('invalid_event');
    expect(() => editedEvent(current, {})).toThrow('invalid_event');
    expect(() => editedEvent(current, null)).toThrow('invalid_event');
  });

  it('sin cambios es el mismo evento; el meta guardado se lee entero', () => {
    expect(sameEvent(current, editedEvent(current, { event: eventDraftOf(current) }))).toBe(true);
    expect(sameEvent(current, { ...current, name: 'Otra' })).toBe(false);
    expect(eventInMeta(JSON.stringify({ waEvent: current }))).toEqual(current);
    expect(eventInMeta('{roto')).toBeNull();
    expect(eventInMeta(JSON.stringify({ poll: {} }))).toBeNull();
  });
});

describe('Evolution sendEventEdit (parche 0022)', () => {
  it('manda el evento nuevo en segundos o la cancelación; sin el parche (404) es "no se puede", 400 es "no está"', async () => {
    const calls: Array<{ url: string; body: unknown }> = [];
    let status = 201;
    const f: FetchLike = async (url, init = {}) => {
      calls.push({ url, body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined });
      return new Response(JSON.stringify(status < 300 ? { key: { id: 'E1' } } : { status, error: 'x' }), { status, headers: { 'content-type': 'application/json' } });
    };
    const p = evolutionProvider({ baseUrl: 'https://evo.example.com', apiKey: 'k', session: 'acme' }, { fetch: f });
    expect(p.caps.eventEdit).toBe(true);
    await p.editEvent!(GROUP, '3EB0EVENT', { name: 'Cena', start: LATER, end: LATER_END, description: 'Postre', location: { name: 'Club' } });
    expect(calls[0]).toEqual({
      url: 'https://evo.example.com/message/sendEventEdit/acme',
      body: { number: GROUP, eventMessageId: '3EB0EVENT', name: 'Cena', description: 'Postre', startTime: Date.parse(LATER) / 1000, endTime: Date.parse(LATER_END) / 1000, location: { name: 'Club' } },
    });
    await p.editEvent!(GROUP, '3EB0EVENT', { name: 'Cena', start: LATER, canceled: true });
    expect(calls[1].body).toEqual({ number: GROUP, eventMessageId: '3EB0EVENT', isCanceled: true });
    status = 404;
    await expect(p.editEvent!(GROUP, 'x', { name: 'Cena', start: LATER })).rejects.toMatchObject({ code: 'unsupported' });
    status = 400;
    await expect(p.editEvent!(GROUP, 'x', { name: 'Cena', start: LATER })).rejects.toMatchObject({ code: 'not_found' });
    status = 500;
    await expect(p.editEvent!(GROUP, 'x', { name: 'Cena', start: LATER })).rejects.toMatchObject({ code: 'provider_error' });
  });

  it('solo Evolution (y el administrado) y el falso', () => {
    expect(Object.fromEntries(Object.entries(PROVIDER_CAPS).map(([k, c]) => [k, c.eventEdit === true]))).toEqual({
      cloud: false,
      waha: false,
      evolution: true,
      managed: true,
      sample: false,
      fake: true,
    });
  });
});

// ---------------------------------------------------------------------------
// Lines
// ---------------------------------------------------------------------------

const fakeState = (id: string) => (globalThis as unknown as { __groupsFake: Map<string, { connectedAt: number | null }> }).__groupsFake.get(id);

async function linesEvent(label: string, fromMe = true): Promise<{ ws: string; row: NumberRow; chatId: string; messageId: string; pid: string }> {
  const user = await makeUser(label);
  const n = await createNumber(user.id, user.id, { provider: 'fake' });
  await connectNumber(user.id, n.id);
  const s = fakeState(n.id);
  if (s) s.connectedAt = Date.now() - 5000;
  await getDb().prepare("UPDATE groups_numbers SET status = 'connected', phone = ? WHERE id = ?").run(LINE_PHONE, n.id);
  const row = (await getNumberRowById(n.id))!;
  const pid = `ev-${label}`;
  await ingestEvents(row, [
    {
      type: 'message',
      chatId: GROUP,
      isGroup: true,
      chatName: `Grupo ${label}`,
      fromMe,
      senderPhone: fromMe ? LINE_PHONE : BEA,
      senderName: fromMe ? '' : 'Bea',
      providerMessageId: pid,
      body: '',
      waEvent: { name: `Cena ${label}`, start: START, location: { name: 'Club', address: 'Calle 1' } },
    },
  ]);
  const chat = (await listChats(user.id, user.id)).rows.find((c) => c.name === `Grupo ${label}`)!;
  const msg = (await listMessages(user.id, chat.id)).find((m) => m.meta?.waEvent)!;
  return { ws: user.id, row, chatId: chat.id, messageId: msg.id, pid };
}

describe('Lines: la línea cambia o cancela su evento', () => {
  it('el cambio sale, la tarjeta pasa a ser el evento nuevo y queda en el registro', async () => {
    const p = await linesEvent('ledit-ok');
    const dto = await editEvent(p.ws, p.ws, p.messageId, { event: { name: 'Cena nueva', start: LATER, place: 'Club' } });
    expect(dto.meta?.waEvent).toMatchObject({ name: 'Cena nueva', start: LATER, location: { name: 'Club', address: 'Calle 1' } });
    const sent = fakeSent(p.row.id).find((x) => x.kind === 'event_edit')!;
    expect(sent.eventEdit).toMatchObject({ eventId: p.pid, event: { name: 'Cena nueva', start: LATER } });
    const listed = (await listMessages(p.ws, p.chatId)).find((m) => m.id === p.messageId)!;
    expect(listed.meta?.waEvent).toMatchObject({ name: 'Cena nueva' });
    // Sin cambios: no sale otra vez.
    await editEvent(p.ws, p.ws, p.messageId, { event: { name: 'Cena nueva', start: LATER, place: 'Club' } });
    expect(fakeSent(p.row.id).filter((x) => x.kind === 'event_edit')).toHaveLength(1);
    // Cancelar: tachado, y ya no se cambia ni se responde.
    const canceled = await editEvent(p.ws, p.ws, p.messageId, { cancel: true });
    expect(canceled.meta?.waEvent).toMatchObject({ name: 'Cena nueva', canceled: true });
    await expect(editEvent(p.ws, p.ws, p.messageId, { event: { name: 'Otra', start: LATER } })).rejects.toMatchObject({ code: 'event_canceled' });
    await expect(respondToEvent(p.ws, p.ws, p.messageId, 'going')).rejects.toMatchObject({ code: 'event_canceled' });
    const edits = (await listAudit(p.ws, { chatId: p.chatId })).filter((e) => e.action === 'event_edited');
    expect(edits.map((e) => e.detail.canceled).sort()).toEqual([false, true]);
  });

  it('solo un evento de la línea; lo roto, sin el parche o sin el evento en el servidor no cambia nada', async () => {
    const theirs = await linesEvent('ledit-theirs', false);
    await expect(editEvent(theirs.ws, theirs.ws, theirs.messageId, { cancel: true })).rejects.toMatchObject({ code: 'event_not_mine' });
    const p = await linesEvent('ledit-fail');
    await expect(editEvent(p.ws, p.ws, p.messageId, { event: { name: '', start: LATER } })).rejects.toMatchObject({ code: 'invalid_event' });
    await getDb().prepare('UPDATE groups_messages SET provider_message_id = ? WHERE id = ?').run(`noedit-${p.pid}`, p.messageId);
    await expect(editEvent(p.ws, p.ws, p.messageId, { cancel: true })).rejects.toMatchObject({ code: 'event_edit_unsupported' });
    await getDb().prepare('UPDATE groups_messages SET provider_message_id = ? WHERE id = ?').run(`goneevent-${p.pid}`, p.messageId);
    await expect(editEvent(p.ws, p.ws, p.messageId, { cancel: true })).rejects.toMatchObject({ code: 'event_edit_unknown' });
    const listed = (await listMessages(p.ws, p.chatId)).find((m) => m.id === p.messageId)!;
    expect(listed.meta?.waEvent).toMatchObject({ name: 'Cena ledit-fail' });
    expect(listed.meta?.waEvent).not.toHaveProperty('canceled');
    // Otro workspace no lo encuentra.
    const other = await makeUser('ledit-other');
    await expect(editEvent(other.id, other.id, p.messageId, { cancel: true })).rejects.toMatchObject({ code: 'not_found' });
  });
});

// ---------------------------------------------------------------------------
// Inbox
// ---------------------------------------------------------------------------

async function inboxEvent(label: string, fromMe = true): Promise<{ owner: string; account: AccountRow; threadId: string; messageId: string; pid: string }> {
  const u = await makeUser(label);
  let { account } = await connectWhatsapp(u.id);
  await getDb().prepare("UPDATE inbox_accounts SET status = 'connected', address = ? WHERE id = ?").run(LINE_PHONE, account.id);
  account = { ...account, status: 'connected', address: LINE_PHONE };
  const s = fakeState(`inbox-${account.id}`);
  if (s) s.connectedAt = Date.now() - 5000;
  const pid = `in-ev-${label}`;
  await ingestWhatsappEvents(account, [
    {
      type: 'message',
      chatId: GROUP,
      isGroup: true,
      chatName: `Grupo ${label}`,
      fromMe,
      senderPhone: fromMe ? LINE_PHONE : BEA,
      senderName: fromMe ? '' : 'Bea',
      providerMessageId: pid,
      body: '',
      waEvent: { name: `Cena ${label}`, start: START },
      timestamp: new Date().toISOString(),
    },
  ]);
  const th = (await listThreads(u.id, { view: 'whatsapp' })).find((t) => t.title === `Grupo ${label}`)!;
  const msg = (await listInboxMessages(u.id, th.id)).messages.find((m) => m.meta?.waEvent)!;
  return { owner: u.id, account, threadId: th.id, messageId: msg.id, pid };
}

describe('Inbox: la cuenta cambia o cancela su evento', () => {
  it('la tarjeta sabe si se puede; el cambio y la cancelación salen y quedan en la tarjeta', async () => {
    expect([inboxCanEditEvent('fake'), inboxCanEditEvent('managed'), inboxCanEditEvent('')]).toEqual([true, true, false]);
    const p = await inboxEvent('iedit-ok');
    const before = (await listInboxMessages(p.owner, p.threadId)).messages.find((m) => m.id === p.messageId)!;
    expect(before.eventCanEdit).toBe(true);
    const ev = await editInboxEvent(p.owner, p.messageId, { event: { name: 'Cena nueva', start: LATER, end: LATER_END } });
    expect(ev).toMatchObject({ name: 'Cena nueva', start: LATER, end: LATER_END });
    expect(fakeSent(`inbox-${p.account.id}`).find((x) => x.kind === 'event_edit')?.eventEdit).toMatchObject({ eventId: p.pid });
    let after = (await listInboxMessages(p.owner, p.threadId)).messages.find((m) => m.id === p.messageId)!;
    expect(after.meta?.waEvent).toMatchObject({ name: 'Cena nueva', end: LATER_END });
    await editInboxEvent(p.owner, p.messageId, { cancel: true });
    after = (await listInboxMessages(p.owner, p.threadId)).messages.find((m) => m.id === p.messageId)!;
    expect(after.meta?.waEvent?.canceled).toBe(true);
    await expect(editInboxEvent(p.owner, p.messageId, { cancel: true })).rejects.toMatchObject({ code: 'event_canceled' });
  });

  it('solo los propios y solo la dueña; sin el parche o sin el evento en el servidor, avisa', async () => {
    const theirs = await inboxEvent('iedit-theirs', false);
    const card = (await listInboxMessages(theirs.owner, theirs.threadId)).messages.find((m) => m.id === theirs.messageId)!;
    expect(card.eventCanEdit).toBeUndefined();
    await expect(editInboxEvent(theirs.owner, theirs.messageId, { cancel: true })).rejects.toMatchObject({ code: 'event_not_mine' });
    const p = await inboxEvent('iedit-fail');
    await getDb().prepare('UPDATE inbox_messages SET external_id = ? WHERE id = ?').run(`noedit-${p.pid}`, p.messageId);
    await expect(editInboxEvent(p.owner, p.messageId, { cancel: true })).rejects.toMatchObject({ code: 'event_edit_unsupported' });
    await getDb().prepare('UPDATE inbox_messages SET external_id = ? WHERE id = ?').run(`goneevent-${p.pid}`, p.messageId);
    await expect(editInboxEvent(p.owner, p.messageId, { cancel: true })).rejects.toMatchObject({ code: 'event_edit_unknown' });
    const other = await makeUser('iedit-other');
    await expect(editInboxEvent(other.id, p.messageId, { cancel: true })).rejects.toBeTruthy();
  });
});
