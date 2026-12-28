/**
 * Mandar un evento de WhatsApp desde el menú + en Lines y en Inbox, con el WhatsApp falso: sale por sendEvent, queda
 * guardado con su tarjeta (meta.waEvent) y su nombre de texto, y un servidor sin el parche 0015 avisa sin dejar un
 * mensaje fallido. Nombres y números inventados.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import { getThreadRow, listMessages as listInboxMessages, listThreads, type AccountRow } from '@/lib/inbox/core';
import { connectWhatsapp, ingestWhatsappEvents } from '@/lib/inbox/whatsapp';
import { sendWaCard } from '@/lib/inbox/wa-actions';
import { fakeSent, resetFakeProvider } from '@/lib/groups-provider-fake';
import { PROVIDER_CAPS } from '@/lib/groups-provider';
import { connectNumber, createNumber, getNumberRowById, ingestEvents, listChats, listMessages, sendMessage, type NumberRow } from '@/lib/groups';
import { normalizeEventDraft } from '@/lib/wa-event';
import { makeUser } from './helpers';

beforeEach(() => {
  vi.stubEnv('GROUPS_FAKE', '1');
  vi.stubEnv('INBOX_FAKE', '1');
  vi.stubEnv('RATE_LIMIT_DISABLED', 'true');
  resetFakeProvider();
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const fakeState = (id: string) => (globalThis as unknown as { __groupsFake: Map<string, { connectedAt: number | null }> }).__groupsFake.get(id);

const inbound = (chatId: string) => ({
  type: 'message' as const,
  chatId,
  isGroup: false,
  fromMe: false,
  senderPhone: chatId.replace(/@.*/, ''),
  senderName: 'Persona Prueba',
  providerMessageId: `m-${Math.random().toString(36).slice(2)}`,
  body: 'hola',
  timestamp: new Date(Date.now() - 60_000).toISOString(),
});

const START = '2027-03-15T13:00:00.000Z';
const END = '2027-03-15T14:30:00.000Z';

describe('normalizeEventDraft', () => {
  it('deja el evento como lo guarda el mensaje', () => {
    expect(normalizeEventDraft({ name: ' Reunión ', start: START, end: END, place: ' Oficina ', description: 'Notas\r\nY más' })).toEqual({
      name: 'Reunión',
      description: 'Notas\nY más',
      start: START,
      end: END,
      location: { name: 'Oficina' },
    });
    expect(normalizeEventDraft({ name: 'x', start: START, end: '' })).toEqual({ name: 'x', start: START });
  });

  it('rechaza sin nombre, sin inicio, con el fin antes del inicio o con textos de más', () => {
    for (const bad of [
      null,
      { name: '', start: START },
      { name: 'x' },
      { name: 'x', start: 'mañana' },
      { name: 'x', start: END, end: START },
      { name: 'x', start: START, end: START },
      { name: 'x'.repeat(301), start: START },
      { name: 'x', start: START, place: 'p'.repeat(301) },
      { name: 'x', start: START, description: 'd'.repeat(2049) },
    ]) {
      expect(() => normalizeEventDraft(bad)).toThrow('invalid_event');
    }
  });

  it('solo las líneas por QR mandan eventos', () => {
    expect(PROVIDER_CAPS.evolution.events).toBe(true);
    expect(PROVIDER_CAPS.managed.events).toBe(true);
    expect(PROVIDER_CAPS.cloud.events).toBeFalsy();
    expect(PROVIDER_CAPS.waha.events).toBeFalsy();
  });
});

describe('Lines: mandar un evento', () => {
  async function linesChat(label: string, phone: string) {
    const u = await makeUser(label);
    const n = await createNumber(u.id, u.id, { provider: 'fake' });
    await connectNumber(u.id, n.id);
    const s = fakeState(n.id);
    if (s) s.connectedAt = Date.now() - 5000;
    await getDb().prepare("UPDATE groups_numbers SET status = 'connected' WHERE id = ?").run(n.id);
    const number = (await getNumberRowById(n.id)) as NumberRow;
    await ingestEvents(number, [inbound(`${phone}@s.whatsapp.net`)]);
    const [c] = (await listChats(u.id, u.id)).rows;
    return { ws: u.id, number, id: c.id };
  }

  it('sale por WhatsApp y queda con su tarjeta', async () => {
    const c = await linesChat('wev-lines', '5491100008001');
    const event = normalizeEventDraft({ name: 'Visita', start: START, end: END, place: 'Oficina' });
    const msg = await sendMessage(c.ws, c.ws, c.id, { body: '', event });
    expect(msg).toMatchObject({ body: 'Visita', status: 'sent', direction: 'out' });
    expect(msg.meta.waEvent).toEqual(event);
    expect(fakeSent(c.number.id).at(-1)).toMatchObject({ kind: 'event', text: `Visita | ${START} | ${END} | Oficina` });
    const listed = await listMessages(c.ws, c.id);
    expect(listed.at(-1)?.meta.waEvent).toEqual(event);
  });

  it('un servidor sin el parche avisa y no deja un mensaje fallido', async () => {
    const c = await linesChat('wev-lines-old', '5491100008002');
    const before = (await listMessages(c.ws, c.id)).length;
    await expect(sendMessage(c.ws, c.ws, c.id, { body: '', event: normalizeEventDraft({ name: 'noevent prueba', start: START }) })).rejects.toMatchObject({ code: 'events_unsupported' });
    expect(await listMessages(c.ws, c.id)).toHaveLength(before);
  });

  it('un evento no puede ser una nota interna', async () => {
    const c = await linesChat('wev-lines-note', '5491100008003');
    await expect(sendMessage(c.ws, c.ws, c.id, { body: '', note: true, event: normalizeEventDraft({ name: 'x', start: START }) })).rejects.toMatchObject({ code: 'invalid_poll' });
  });
});

describe('Inbox: mandar un evento', () => {
  async function inboxChat(label: string, phone: string) {
    const u = await makeUser(label);
    const { account: acc } = await connectWhatsapp(u.id);
    await getDb().prepare("UPDATE inbox_accounts SET status = 'connected' WHERE id = ?").run(acc.id);
    const s = fakeState(`inbox-${acc.id}`);
    if (s) s.connectedAt = Date.now() - 5000;
    const account: AccountRow = { ...acc, status: 'connected' };
    await ingestWhatsappEvents(account, [inbound(`${phone}@s.whatsapp.net`)]);
    const [t] = await listThreads(u.id);
    return { owner: u.id, account, id: t.id };
  }

  it('sale por WhatsApp, queda con su tarjeta y la lista muestra el evento', async () => {
    const c = await inboxChat('wev-inbox', '5491100008011');
    await sendWaCard(c.owner, c.id, { event: { name: 'Visita', start: START, place: 'Oficina' } });
    expect(fakeSent(`inbox-${c.account.id}`).at(-1)).toMatchObject({ kind: 'event' });
    const page = await listInboxMessages(c.owner, c.id);
    const last = page.messages.at(-1)!;
    expect(last.body).toBe('Visita');
    expect(last.meta?.waEvent).toEqual({ name: 'Visita', start: START, location: { name: 'Oficina' } });
    expect((await getThreadRow(c.owner, c.id)).last_kind).toBe('event');
  });

  it('rechaza un evento roto y avisa si el servidor no lo manda', async () => {
    const c = await inboxChat('wev-inbox-bad', '5491100008012');
    await expect(sendWaCard(c.owner, c.id, { event: { name: 'x', start: END, end: START } })).rejects.toMatchObject({ code: 'invalid_input' });
    await expect(sendWaCard(c.owner, c.id, { event: { name: 'noevent prueba', start: START } })).rejects.toMatchObject({ code: 'events_unsupported' });
  });
});
