/**
 * Lines: un chat deja de esperar respuesta (y de estar vencido) solo, sin
 * "Marcar como atendido", cuando responde el equipo: desde Lines, desde el
 * teléfono de una línea conectada, o alguien del equipo (contactos internos)
 * en un grupo. Un cliente que vuelve a escribir lo hace esperar otra vez.
 * Números inventados.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import { connectNumber, createNumber, getChat, getNumberRowById, ingestEvents, listChats, sendMessage, updateSettings } from '@/lib/groups';
import { resetFakeProvider } from '@/lib/groups-provider-fake';
import type { InboundEvent } from '@/lib/groups-provider';
import { setInternalContact } from '@/lib/internal-contacts';
import { waitingStart, type WaitingMessage } from '@/lib/groups-waiting';
import { flagInbound } from '@/lib/groups-flag';
import { makeUser } from './helpers';

const TEAMMATE = '5490000000301';
const CUSTOMER = '5490000000302';
const LINE = '5490000000303';
const OTHER_LINE = '5490000000304';

beforeEach(() => {
  vi.stubEnv('GROUPS_FAKE', '1');
  vi.stubEnv('RATE_LIMIT_DISABLED', 'true');
  resetFakeProvider();
});
afterEach(() => vi.unstubAllEnvs());

const fakeState = (id: string) => (globalThis as unknown as { __groupsFake: Map<string, { connectedAt: number | null }> }).__groupsFake.get(id);

async function line(ws: string, phone: string) {
  const n = await createNumber(ws, ws, { provider: 'fake' });
  await connectNumber(ws, n.id);
  const s = fakeState(n.id);
  if (s) s.connectedAt = Date.now() - 5000;
  await getDb().prepare("UPDATE groups_numbers SET status = 'connected', phone = ? WHERE id = ?").run(phone, n.id);
  return (await getNumberRowById(n.id))!;
}

let seq = 0;
const BASE = Date.now() - 60 * 60_000;
const at = (minute: number) => new Date(BASE + minute * 60_000).toISOString();
const msg = (chatId: string, sender: string, minute: number, over: Partial<InboundEvent> = {}): InboundEvent =>
  ({
    type: 'message',
    chatId,
    isGroup: chatId.endsWith('@g.us'),
    ...(chatId.endsWith('@g.us') ? { chatName: 'Grupo de prueba' } : {}),
    fromMe: false,
    senderPhone: sender,
    senderName: 'Persona',
    providerMessageId: `att-${++seq}-${Math.random().toString(36).slice(2)}`,
    body: `mensaje ${seq}`,
    timestamp: at(minute),
    ...over,
  }) as InboundEvent;
const mine = (chatId: string, minute: number, over: Partial<InboundEvent> = {}) => msg(chatId, '', minute, { fromMe: true, senderPhone: undefined, ...over });

async function chatOf(ws: string, kind: 'dm' | 'group') {
  return (await listChats(ws, ws)).rows.find((c) => c.kind === kind)!;
}
async function waiting(ws: string, chatId: string) {
  const c = (await getChat(ws, chatId))!;
  return { awaitingSince: c.awaitingSince, flagged: c.flagged };
}
const flag = (chatId: string) => getDb().prepare('UPDATE groups_chats SET flagged_at = ? WHERE id = ?').run(new Date().toISOString(), chatId);

describe('waitingStart (lo puro)', () => {
  const m = (direction: string, minute: number, over: Partial<WaitingMessage> = {}): WaitingMessage => ({
    direction,
    author_kind: direction === 'out' ? 'person' : 'person',
    status: direction === 'out' ? 'sent' : 'received',
    sender_phone: direction === 'in' ? CUSTOMER : '',
    created_at: at(minute),
    ...over,
  });
  const team = (p: string) => p === TEAMMATE;

  it('el primer mensaje del cliente después de la última respuesta del equipo', () => {
    expect(waitingStart([m('in', 1), m('out', 2)], team)).toBeNull();
    expect(waitingStart([m('in', 1), m('out', 2), m('in', 3), m('in', 4)], team)).toBe(at(3));
    expect(waitingStart([m('in', 1), m('in', 2, { sender_phone: TEAMMATE })], team)).toBeNull();
    // Lo del equipo nunca hace esperar.
    expect(waitingStart([m('in', 1, { sender_phone: TEAMMATE })], team)).toBeNull();
  });

  it('un envío masivo o uno que falló no es respuesta; lo que la AI dijo que no pide respuesta no hace esperar', () => {
    expect(waitingStart([m('in', 1), m('out', 2, { author_kind: 'broadcast' })], team)).toBe(at(1));
    expect(waitingStart([m('in', 1), m('out', 2, { status: 'failed' })], team)).toBe(at(1));
    expect(waitingStart([m('in', 1, { needs_reply: 0 })], team)).toBeNull();
  });
});

describe('Lines: el equipo responde y el chat queda atendido solo', () => {
  it('responder desde Lines saca la espera y el vencido; el cliente que vuelve a escribir lo hace esperar otra vez', async () => {
    const u = await makeUser('att-send');
    const n = await line(u.id, LINE);
    const jid = `${CUSTOMER}@s.whatsapp.net`;
    await ingestEvents(n, [msg(jid, CUSTOMER, 1)]);
    const dm = await chatOf(u.id, 'dm');
    await flag(dm.id);
    expect(await waiting(u.id, dm.id)).toMatchObject({ flagged: true });

    // Una nota interna no es una respuesta.
    await sendMessage(u.id, u.id, dm.id, { body: 'lo veo yo', note: true });
    expect((await waiting(u.id, dm.id)).awaitingSince).not.toBeNull();

    await sendMessage(u.id, u.id, dm.id, { body: 'hola, te ayudo' });
    expect(await waiting(u.id, dm.id)).toEqual({ awaitingSince: null, flagged: false });
    // Lo que muestran la lista y los contadores es lo mismo.
    expect((await listChats(u.id, u.id, { filter: 'unanswered' })).rows.some((c) => c.id === dm.id)).toBe(false);
    expect((await listChats(u.id, u.id, { filter: 'flagged' })).rows.some((c) => c.id === dm.id)).toBe(false);

    await ingestEvents(n, [msg(jid, CUSTOMER, 59)]);
    expect((await waiting(u.id, dm.id)).awaitingSince).toBe(at(59));
  });

  it('lo que sale desde el teléfono de la línea conectada (fromMe) saca la espera; un eco viejo que llega tarde no', async () => {
    const u = await makeUser('att-phone');
    const n = await line(u.id, LINE);
    const jid = `${CUSTOMER}@s.whatsapp.net`;
    await ingestEvents(n, [msg(jid, CUSTOMER, 1)]);
    const dm = await chatOf(u.id, 'dm');
    await flag(dm.id);
    await ingestEvents(n, [mine(jid, 2)]);
    expect(await waiting(u.id, dm.id)).toEqual({ awaitingSince: null, flagged: false });

    // El cliente escribe de nuevo y después llega el eco de algo mandado antes de eso: sigue esperando.
    await ingestEvents(n, [msg(jid, CUSTOMER, 10)]);
    await ingestEvents(n, [mine(jid, 5)]);
    expect((await waiting(u.id, dm.id)).awaitingSince).toBe(at(10));
  });

  it('una respuesta del teléfono que entra como historial también lo saca', async () => {
    const u = await makeUser('att-history');
    const n = await line(u.id, LINE);
    const jid = `${CUSTOMER}@s.whatsapp.net`;
    await ingestEvents(n, [msg(jid, CUSTOMER, 1)]);
    const dm = await chatOf(u.id, 'dm');
    await flag(dm.id);
    await ingestEvents(n, [mine(jid, 3, { history: true } as Partial<InboundEvent>)], { history: true });
    expect(await waiting(u.id, dm.id)).toEqual({ awaitingSince: null, flagged: false });
  });

  it('en un grupo, un número del equipo responde: atendido; lo suyo no hace esperar; un cliente después sí', async () => {
    const u = await makeUser('att-team');
    const n = await line(u.id, LINE);
    await setInternalContact(u.id, u.id, '+54 9 00 0000-0301', true, 'Persona Equipo');
    const gid = '120363000000000501@g.us';

    // Lo primero que entra es del equipo: el grupo no empieza a esperar.
    await ingestEvents(n, [msg(gid, TEAMMATE, 1)]);
    const group = await chatOf(u.id, 'group');
    expect((await waiting(u.id, group.id)).awaitingSince).toBeNull();

    await ingestEvents(n, [msg(gid, CUSTOMER, 2)]);
    expect((await waiting(u.id, group.id)).awaitingSince).toBe(at(2));
    await flag(group.id);
    await ingestEvents(n, [msg(gid, TEAMMATE, 3)]);
    expect(await waiting(u.id, group.id)).toEqual({ awaitingSince: null, flagged: false });

    await ingestEvents(n, [msg(gid, CUSTOMER, 4)]);
    expect((await waiting(u.id, group.id)).awaitingSince).toBe(at(4));
  });

  it('sumar a alguien del equipo que ya había respondido en grupos que esperaban los deja atendidos', async () => {
    const u = await makeUser('att-late-mark');
    const n = await line(u.id, LINE);
    const answered = '120363000000000502@g.us';
    const pending = '120363000000000503@g.us';
    await ingestEvents(n, [msg(answered, CUSTOMER, 1), msg(answered, TEAMMATE, 2)]);
    // En este, el cliente volvió a escribir después de la respuesta: sigue esperando, desde ese mensaje.
    await ingestEvents(n, [msg(pending, CUSTOMER, 1), msg(pending, TEAMMATE, 2), msg(pending, CUSTOMER, 3)]);
    const idOf = async (jid: string) => ((await getDb().prepare('SELECT id FROM groups_chats WHERE user_id = ? AND provider_chat_id = ?').get(u.id, jid)) as { id: string }).id;
    const a = { id: await idOf(answered) };
    const p = { id: await idOf(pending) };
    expect((await waiting(u.id, a.id)).awaitingSince).toBe(at(1));
    await flag(a.id);

    await setInternalContact(u.id, u.id, TEAMMATE, true);
    expect(await waiting(u.id, a.id)).toEqual({ awaitingSince: null, flagged: false });
    expect((await waiting(u.id, p.id)).awaitingSince).toBe(at(3));
  });

  it('modo preguntas: si el equipo respondió mientras la AI leía, el chat no vuelve a esperar', async () => {
    const u = await makeUser('att-questions');
    const n = await line(u.id, LINE);
    await setInternalContact(u.id, u.id, TEAMMATE, true);
    await updateSettings(u.id, { flagMode: 'questions' });
    const gid = '120363000000000504@g.us';
    await ingestEvents(n, [msg(gid, CUSTOMER, 1), msg(gid, TEAMMATE, 2)]);
    const group = await chatOf(u.id, 'group');
    const customer = (await getDb().prepare("SELECT id, body, created_at FROM groups_messages WHERE chat_id = ? AND sender_phone = ?").get(group.id, CUSTOMER)) as {
      id: string;
      body: string;
      created_at: string;
    };
    await getDb().prepare('UPDATE groups_chats SET awaiting_since = NULL WHERE id = ?').run(group.id);
    await flagInbound(u.id, group.id, customer);
    expect((await waiting(u.id, group.id)).awaitingSince).toBeNull();
  });

  it('las líneas y el equipo de otro workspace no cuentan', async () => {
    const u = await makeUser('att-ws');
    const other = await makeUser('att-ws-other');
    const n = await line(u.id, LINE);
    await line(other.id, OTHER_LINE);
    await setInternalContact(other.id, other.id, TEAMMATE, true);
    const gid = '120363000000000505@g.us';
    await ingestEvents(n, [msg(gid, CUSTOMER, 1), msg(gid, TEAMMATE, 2), msg(gid, OTHER_LINE, 3)]);
    const group = await chatOf(u.id, 'group');
    expect((await waiting(u.id, group.id)).awaitingSince).toBe(at(1));
    // Recalcular (lo que hace marcar a alguien) tampoco los toma como del equipo.
    await setInternalContact(u.id, u.id, '5490000000399', true);
    expect((await waiting(u.id, group.id)).awaitingSince).toBe(at(1));
  });
});
