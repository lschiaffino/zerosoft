/**
 * Lines e Inbox: quién va a un evento de WhatsApp (Voy, Quizás, No voy). Lo que manda nuestro Evolution con el
 * parche 0019 (MESSAGES_UPSERT con encEventResponseMessage y zsResponse), cómo se guarda (una respuesta por persona,
 * la última gana, la propia aparte), los conteos y la máscara de teléfonos en Lines. Payloads escritos a mano;
 * teléfonos inventados (54900…), nada sale a WhatsApp.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import { connectNumber, createNumber, getNumberRowById, ingestEvents, listChats, listMessages, type NumberRow } from '@/lib/groups';
import { maskMessage, type GroupsViewer } from '@/lib/groups-access';
import type { InboundEvent } from '@/lib/groups-provider';
import { parseEvolutionWebhook } from '@/lib/groups-provider-bridge';
import { resetFakeProvider } from '@/lib/groups-provider-fake';
import { POLL_ME } from '@/lib/groups-polls';
import { eventResponseOf, eventRsvpsFrom, isEventMeta } from '@/lib/wa-event-rsvps';
import { listMessages as listInboxMessages, listThreads, type AccountRow } from '@/lib/inbox/core';
import { connectWhatsapp, ingestWhatsappEvents } from '@/lib/inbox/whatsapp';
import { makeUser } from './helpers';

beforeEach(() => {
  vi.stubEnv('GROUPS_FAKE', '1');
  vi.stubEnv('RATE_LIMIT_DISABLED', 'true');
  resetFakeProvider();
});
afterEach(() => {
  vi.unstubAllEnvs();
});

const LINE_PHONE = '5490000000200';
const ANA = '5490000000201';
const BEA = '5490000000202';
const GROUP = '120363000000000902@g.us';
const START = new Date(Date.now() + 3 * 86_400_000).toISOString();

type Rsvp = Extract<InboundEvent, { type: 'event_response' }>;

describe('respuestas que llegan por el webhook de Evolution', () => {
  const upsert = (key: Record<string, unknown>, zsResponse: Record<string, unknown> | undefined, pushName = 'Ana Prueba') => ({
    event: 'messages.upsert',
    instance: 'zs-test',
    data: {
      key: { remoteJid: GROUP, id: '3EB0RSVP', ...key },
      pushName,
      messageType: 'encEventResponseMessage',
      message: {
        encEventResponseMessage: { eventCreationMessageKey: { remoteJid: GROUP, fromMe: true, id: '3EB0EVENT' }, encPayload: 'xx', encIv: 'yy', ...(zsResponse ? { zsResponse } : {}) },
      },
      messageTimestamp: 1764380000,
    },
  });

  it('la respuesta descifrada (grupo por lid con el teléfono aparte), la propia y una sin descifrar', () => {
    const ev = parseEvolutionWebhook(upsert({ fromMe: false, participant: '900000000000002@lid', participantAlt: `${ANA}@s.whatsapp.net` }, { response: 'GOING', timestampMs: 1764380000000, extraGuestCount: 0 }));
    expect(ev).toEqual([{ type: 'event_response', chatId: GROUP, eventProviderMessageId: '3EB0EVENT', response: 'going', at: new Date(1764380000 * 1000).toISOString(), voterPhone: ANA, voterName: 'Ana Prueba', voterLid: '900000000000002' }]);
    const mine = parseEvolutionWebhook(upsert({ fromMe: true }, { response: 'MAYBE' }, ''));
    expect(mine).toEqual([{ type: 'event_response', chatId: GROUP, eventProviderMessageId: '3EB0EVENT', response: 'maybe', at: new Date(1764380000 * 1000).toISOString(), voterPhone: '', voterName: '', fromMe: true }]);
    // Sin el parche (o sin poder descifrar) no trae zsResponse: no es un mensaje del chat ni una respuesta.
    expect(parseEvolutionWebhook(upsert({ fromMe: false, participant: `${ANA}@s.whatsapp.net` }, undefined))).toEqual([]);
    expect(parseEvolutionWebhook(upsert({ fromMe: false, participant: `${ANA}@s.whatsapp.net` }, { response: 'UNKNOWN' }))).toEqual([]);
  });

  it('en un chat de a dos, quien responde es el chat', () => {
    const dm = `${BEA}@s.whatsapp.net`;
    const ev = parseEvolutionWebhook({
      event: 'messages.upsert',
      data: {
        key: { remoteJid: dm, id: '3EB0RSVP2', fromMe: false },
        pushName: 'Bea',
        message: { encEventResponseMessage: { eventCreationMessageKey: { remoteJid: dm, fromMe: true, id: '3EB0EV2' }, zsResponse: { response: 'NOT_GOING' } } },
      },
    });
    expect(ev).toEqual([{ type: 'event_response', chatId: dm, eventProviderMessageId: '3EB0EV2', response: 'not_going', voterPhone: BEA, voterName: 'Bea' }]);
  });
});

describe('conteos (puro)', () => {
  it('respuesta del servidor → la nuestra', () => {
    expect(['GOING', 'not_going', 'MAYBE', 1, 2, 3, 'UNKNOWN', 0, null].map(eventResponseOf)).toEqual(['going', 'not_going', 'maybe', 'going', 'not_going', 'maybe', null, null, null]);
  });

  it('cuenta por respuesta, ordena Voy, Quizás, No voy (lo más nuevo primero) y nombra con la libreta', () => {
    const rows = [
      { voter: ANA, voter_name: 'Ana Prueba', options: '["maybe"]', updated_at: '2026-12-12T10:00:00.000Z' },
      { voter: BEA, voter_name: '', options: '["going"]', updated_at: '2026-12-12T10:01:00.000Z' },
      { voter: POLL_ME, voter_name: '', options: '["going"]', updated_at: '2026-12-12T10:02:00.000Z' },
      { voter: '900000000000009@lid', voter_name: 'Sin teléfono', options: '["not_going"]', updated_at: '2026-12-12T10:03:00.000Z' },
      { voter: '5490000000299', voter_name: '', options: '["Lunes"]', updated_at: '2026-12-12T10:04:00.000Z' },
    ];
    const r = eventRsvpsFrom(rows, new Map([[BEA, 'Bea Libreta']]))!;
    expect(r).toMatchObject({ going: 2, maybe: 1, notGoing: 1 });
    expect(r.people.map((p) => [p.response, p.me ? 'me' : p.name, p.phone])).toEqual([
      ['going', 'me', ''],
      ['going', 'Bea Libreta', BEA],
      ['maybe', 'Ana Prueba', ANA],
      ['not_going', 'Sin teléfono', ''],
    ]);
    expect(eventRsvpsFrom([])).toBeNull();
    expect(isEventMeta(JSON.stringify({ waEvent: { name: 'x', start: START } }))).toBe(true);
    expect(isEventMeta(JSON.stringify({ poll: {} }))).toBe(false);
    expect(isEventMeta('{roto')).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Lines
// ---------------------------------------------------------------------------

const fakeState = (id: string) => (globalThis as unknown as { __groupsFake: Map<string, { connectedAt: number | null }> }).__groupsFake.get(id);
const rsvp = (pid: string, over: Partial<Rsvp>): InboundEvent => ({ type: 'event_response', chatId: GROUP, eventProviderMessageId: pid, voterPhone: ANA, voterName: 'Ana Prueba', response: 'going', ...over });

async function linesEvent(label: string): Promise<{ ws: string; row: NumberRow; chatId: string; messageId: string; pid: string }> {
  const user = await makeUser(label);
  const n = await createNumber(user.id, user.id, { provider: 'fake' });
  await connectNumber(user.id, n.id);
  const s = fakeState(n.id);
  if (s) s.connectedAt = Date.now() - 5000;
  await getDb().prepare("UPDATE groups_numbers SET status = 'connected', phone = ? WHERE id = ?").run(LINE_PHONE, n.id);
  const row = (await getNumberRowById(n.id))!;
  const pid = `ev-${label}`;
  await ingestEvents(row, [
    { type: 'message', chatId: GROUP, isGroup: true, chatName: `Grupo ${label}`, fromMe: false, senderPhone: BEA, senderName: 'Bea', providerMessageId: pid, body: '', waEvent: { name: `Cena ${label}`, start: START } },
    { type: 'message', chatId: GROUP, isGroup: true, fromMe: false, senderPhone: BEA, senderName: 'Bea', providerMessageId: `txt-${label}`, body: 'hola' },
  ]);
  const chat = (await listChats(user.id, user.id)).rows.find((c) => c.name === `Grupo ${label}`)!;
  const msg = (await listMessages(user.id, chat.id)).find((m) => m.meta?.waEvent)!;
  return { ws: user.id, row, chatId: chat.id, messageId: msg.id, pid };
}

describe('Lines: quién va', () => {
  it('una respuesta por persona (la última gana), la propia aparte, la repetida no cuenta y lo que no es un evento se ignora', async () => {
    const p = await linesEvent('lrsvp-store');
    expect((await listMessages(p.ws, p.chatId)).find((m) => m.id === p.messageId)!.eventRsvps).toBeUndefined();
    const r1 = await ingestEvents(p.row, [rsvp(p.pid, {}), rsvp(p.pid, { voterPhone: BEA, voterName: '', response: 'maybe' }), rsvp(p.pid, { fromMe: true, voterPhone: '', voterName: '', response: 'going' })]);
    expect(r1.ignored).toBe(0);
    const r2 = await ingestEvents(p.row, [rsvp(p.pid, { response: 'not_going' }), rsvp(p.pid, { response: 'not_going' })]);
    expect(r2.duplicates).toBe(1);
    const msgs = await listMessages(p.ws, p.chatId);
    const dto = msgs.find((m) => m.id === p.messageId)!.eventRsvps!;
    expect(dto).toMatchObject({ going: 1, maybe: 1, notGoing: 1 });
    expect(dto.people.find((x) => x.me)).toMatchObject({ response: 'going' });
    // Bea respondió sin nombre de perfil: el nombre del grupo (la libreta de la línea).
    expect(dto.people.find((x) => x.phone === BEA)?.response).toBe('maybe');
    // Un mensaje de texto, o un id que no es de esta línea: se ignora.
    expect((await ingestEvents(p.row, [rsvp(`txt-lrsvp-store`, {}), rsvp('otro-evento', {})])).ignored).toBe(2);
    expect(msgs.find((m) => m.body === 'hola')?.eventRsvps).toBeUndefined();
    // Para quien no ve teléfonos: enmascarados, también si el nombre es el número.
    const masked = maskMessage({ mask: true } as unknown as GroupsViewer, {
      ...msgs.find((m) => m.id === p.messageId)!,
      eventRsvps: { ...dto, people: [...dto.people, { name: `+${ANA}`, phone: ANA, response: 'going', at: '2026-12-12T10:00:00.000Z' }] },
    }).eventRsvps!;
    for (const x of masked.people) {
      expect(x.phone).not.toContain(ANA.slice(4, 10));
      expect(x.phone).not.toContain(BEA.slice(4, 10));
      expect(x.name).not.toContain(ANA.slice(4, 10));
    }
  });
});

// ---------------------------------------------------------------------------
// Inbox
// ---------------------------------------------------------------------------

async function inboxEvent(label: string): Promise<{ owner: string; account: AccountRow; threadId: string; messageId: string; pid: string }> {
  const u = await makeUser(label);
  let { account } = await connectWhatsapp(u.id);
  await getDb().prepare("UPDATE inbox_accounts SET status = 'connected', address = ? WHERE id = ?").run(LINE_PHONE, account.id);
  account = { ...account, status: 'connected', address: LINE_PHONE };
  const s = fakeState(`inbox-${account.id}`);
  if (s) s.connectedAt = Date.now() - 5000;
  const pid = `in-ev-${label}`;
  await ingestWhatsappEvents(account, [
    { type: 'message', chatId: GROUP, isGroup: true, chatName: `Grupo ${label}`, fromMe: false, senderPhone: BEA, senderName: 'Bea', providerMessageId: pid, body: '', waEvent: { name: `Cena ${label}`, start: START }, timestamp: new Date().toISOString() },
  ]);
  const th = (await listThreads(u.id, { view: 'whatsapp' })).find((t) => t.title === `Grupo ${label}`)!;
  const msg = (await listInboxMessages(u.id, th.id)).messages.find((m) => m.meta?.waEvent)!;
  return { owner: u.id, account, threadId: th.id, messageId: msg.id, pid };
}

describe('Inbox: quién va', () => {
  it('guarda las respuestas que llegan (antes se ignoraban) con conteos y quién respondió', async () => {
    const p = await inboxEvent('irsvp-store');
    await ingestWhatsappEvents(p.account, [rsvp(p.pid, {}), rsvp(p.pid, { voterPhone: BEA, voterName: '', response: 'not_going' }), rsvp(p.pid, { response: 'maybe' })]);
    const dto = (await listInboxMessages(p.owner, p.threadId)).messages.find((m) => m.id === p.messageId)!.eventRsvps!;
    expect(dto).toMatchObject({ going: 0, maybe: 1, notGoing: 1 });
    expect(dto.people.map((x) => x.phone).sort()).toEqual([ANA, BEA]);
    // El teléfono de la cuenta es la respuesta propia.
    await ingestWhatsappEvents(p.account, [rsvp(p.pid, { voterPhone: LINE_PHONE, voterName: '', response: 'going' })]);
    const again = (await listInboxMessages(p.owner, p.threadId)).messages.find((m) => m.id === p.messageId)!.eventRsvps!;
    expect(again.people.find((x) => x.me)).toMatchObject({ response: 'going' });
  });
});
