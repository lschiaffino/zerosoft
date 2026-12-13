/**
 * Lines e Inbox: respuestas a eventos de WhatsApp que llegan antes que su evento (lib/wa-event-waiting.ts). El
 * historial llega en varias tandas y la respuesta puede venir antes que el evento; en vivo, también. Esperan y entran
 * cuando el evento se guarda; la más nueva gana (también contra lo que vuelve a llegar al re-vincular la línea).
 * Teléfonos inventados (54900…), proveedor falso: nada sale a WhatsApp.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import { connectNumber, createNumber, deleteNumber, getNumberRowById, ingestEvents, listChats, listMessages, type NumberRow } from '@/lib/groups';
import { ingestHistory } from '@/lib/groups-import';
import type { InboundEvent } from '@/lib/groups-provider';
import { parseEvolutionWebhook } from '@/lib/groups-provider-bridge';
import { resetFakeProvider } from '@/lib/groups-provider-fake';
import { myEventResponse } from '@/lib/wa-event-rsvps';
import { MAX_WAITING, WAITING_DAYS, parkEventResponse, responseAt, waitingVoter } from '@/lib/wa-event-waiting';
import { deleteAccountRow, listMessages as listInboxMessages, listThreads, type AccountRow } from '@/lib/inbox/core';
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

const LINE_PHONE = '5490000000400';
const ANA = '5490000000401';
const BEA = '5490000000402';
const GROUP = '120363000000000904@g.us';
const START = new Date(Date.now() + 3 * 86_400_000).toISOString();
const T1 = '2026-12-10T10:00:00.000Z';
const T2 = '2026-12-10T11:00:00.000Z';
const T3 = '2026-12-10T12:00:00.000Z';

type Rsvp = Extract<InboundEvent, { type: 'event_response' }>;
const rsvp = (eventId: string, extra: Partial<Rsvp>): Rsvp => ({ type: 'event_response', chatId: GROUP, eventProviderMessageId: eventId, voterPhone: ANA, voterName: 'Ana', response: 'going', ...extra });
const eventMsg = (pid: string, name: string, history = false): InboundEvent => ({
  type: 'message',
  chatId: GROUP,
  isGroup: true,
  chatName: 'Grupo espera',
  fromMe: false,
  senderPhone: BEA,
  senderName: 'Bea',
  providerMessageId: pid,
  body: '',
  waEvent: { name, start: START },
  timestamp: T1,
  ...(history ? { history: true } : {}),
});
const waitingRows = (app: string, accountId: string) =>
  getDb().prepare('SELECT event_id, voter, at FROM wa_event_waiting WHERE app = ? AND account_id = ? ORDER BY voter').all(app, accountId) as Promise<Array<{ event_id: string; voter: string; at: string }>>;

describe('puro', () => {
  it('la clave de quién respondió y la hora', () => {
    expect(waitingVoter({ fromMe: true, voterPhone: ANA })).toBe('me');
    expect(waitingVoter({ voterPhone: `+${ANA}` })).toBe(ANA);
    expect(waitingVoter({ voterPhone: '', voterLid: '900000000000004' })).toBe('lid:900000000000004');
    expect(waitingVoter({ voterPhone: '' })).toBe('');
    const now = new Date('2026-12-12T00:00:00.000Z');
    expect(responseAt({ at: T1 }, now)).toBe(T1);
    expect(responseAt({}, now)).toBe(now.toISOString());
    expect(responseAt({ at: 'roto' }, now)).toBe(now.toISOString());
  });

  it('Evolution: la respuesta trae la hora de WhatsApp (también la del historial)', () => {
    const ev = parseEvolutionWebhook({
      event: 'messages.upsert',
      data: {
        key: { remoteJid: `${BEA}@s.whatsapp.net`, id: '3EB0W1', fromMe: false },
        pushName: 'Bea',
        message: { encEventResponseMessage: { eventCreationMessageKey: { id: '3EB0EVW' }, zsResponse: { response: 'MAYBE' } } },
        messageTimestamp: 1765360800,
      },
    });
    expect(ev).toMatchObject([{ type: 'event_response', eventProviderMessageId: '3EB0EVW', response: 'maybe', at: new Date(1765360800 * 1000).toISOString() }]);
  });
});

// ---------------------------------------------------------------------------
// Lines
// ---------------------------------------------------------------------------

const fakeState = (id: string) => (globalThis as unknown as { __groupsFake: Map<string, { connectedAt: number | null }> }).__groupsFake.get(id);

async function line(label: string): Promise<{ ws: string; row: NumberRow }> {
  const user = await makeUser(label);
  const n = await createNumber(user.id, user.id, { provider: 'fake' });
  await connectNumber(user.id, n.id);
  const s = fakeState(n.id);
  if (s) s.connectedAt = Date.now() - 5000;
  await getDb().prepare("UPDATE groups_numbers SET status = 'connected', phone = ? WHERE id = ?").run(LINE_PHONE, n.id);
  return { ws: user.id, row: (await getNumberRowById(n.id))! };
}

async function linesEventMessage(ws: string, name: string) {
  const chat = (await listChats(ws, ws)).rows.find((c) => c.name === 'Grupo espera')!;
  return (await listMessages(ws, chat.id)).find((m) => (m.meta?.waEvent as { name?: string } | undefined)?.name === name)!;
}

describe('Lines', () => {
  it('historial en dos tandas: las respuestas de la primera entran cuando la segunda trae el evento, la más nueva gana', async () => {
    const p = await line('wait-l-hist');
    const pid = 'evw-l-hist';
    // Primera tanda: Ana cambió de "voy" a "no voy" (llegan al revés), la propia, y alguien solo con su lid.
    const first = await ingestHistory(p.row, [
      rsvp(pid, { response: 'not_going', at: T2 }),
      rsvp(pid, { response: 'going', at: T1 }),
      rsvp(pid, { voterPhone: '', voterName: '', fromMe: true, response: 'maybe', at: T1 }),
      rsvp(pid, { voterPhone: '', voterLid: '900000000000004', voterName: 'Sin tel', response: 'going', at: T1 }),
    ]);
    expect(first.ignored).toBe(4);
    expect((await waitingRows('lines', p.row.id)).map((r) => [r.voter, r.at])).toEqual([
      [ANA, T2],
      ['lid:900000000000004', T1],
      ['me', T1],
    ]);
    // Segunda tanda: el evento.
    await ingestHistory(p.row, [eventMsg(pid, 'Asado', true)]);
    const msg = await linesEventMessage(p.ws, 'Asado');
    expect(msg.eventRsvps).toMatchObject({ going: 1, maybe: 1, notGoing: 1 });
    expect(myEventResponse(msg.eventRsvps)).toBe('maybe');
    expect(msg.eventRsvps?.people.find((x) => x.phone === ANA)?.response).toBe('not_going');
    expect(await waitingRows('lines', p.row.id)).toEqual([]);
  });

  it('en vivo, la respuesta que llega antes que el evento entra con él', async () => {
    const p = await line('wait-l-live');
    const pid = 'evw-l-live';
    const r = await ingestEvents(p.row, [rsvp(pid, { voterPhone: BEA, voterName: 'Bea', response: 'maybe', at: T1 })]);
    expect(r).toMatchObject({ messages: 0, ignored: 1 });
    expect(await waitingRows('lines', p.row.id)).toHaveLength(1);
    await ingestEvents(p.row, [eventMsg(pid, 'Cena')]);
    const msg = await linesEventMessage(p.ws, 'Cena');
    expect(msg.eventRsvps).toMatchObject({ going: 0, maybe: 1, notGoing: 0 });
    expect(await waitingRows('lines', p.row.id)).toEqual([]);
  });

  it('al re-vincular, la respuesta vieja que vuelve con el historial no pisa la más nueva', async () => {
    const p = await line('wait-l-relink');
    const pid = 'evw-l-relink';
    await ingestEvents(p.row, [eventMsg(pid, 'Torneo')]);
    await ingestEvents(p.row, [rsvp(pid, { response: 'not_going', at: T2 })]);
    await ingestHistory(p.row, [rsvp(pid, { response: 'going', at: T1 })]);
    let msg = await linesEventMessage(p.ws, 'Torneo');
    expect(msg.eventRsvps).toMatchObject({ going: 0, notGoing: 1 });
    // Una más nueva sí cambia.
    await ingestEvents(p.row, [rsvp(pid, { response: 'going', at: T3 })]);
    msg = await linesEventMessage(p.ws, 'Torneo');
    expect(msg.eventRsvps).toMatchObject({ going: 1, notGoing: 0 });
  });

  it('lo que no es un evento no espera; lo viejo se borra, hay tope por línea y se va con la línea', async () => {
    const p = await line('wait-l-clean');
    // Un mensaje común con ese id: no es un evento, no espera.
    await ingestEvents(p.row, [{ type: 'message', chatId: GROUP, isGroup: true, chatName: 'Grupo espera', fromMe: false, senderPhone: BEA, senderName: 'Bea', providerMessageId: 'evw-plain', body: 'hola' }]);
    await ingestEvents(p.row, [rsvp('evw-plain', {})]);
    expect(await waitingRows('lines', p.row.id)).toEqual([]);
    // Sin saber de quién es: no espera.
    expect(await parkEventResponse('lines', p.row.id, rsvp('evw-x', { voterPhone: '' }))).toBe(false);
    // Lo de hace más de WAITING_DAYS días se borra al guardar otra.
    const old = new Date(Date.now() - (WAITING_DAYS + 1) * 86_400_000);
    expect(await parkEventResponse('lines', p.row.id, rsvp('evw-old', {}), old)).toBe(true);
    expect(await parkEventResponse('lines', p.row.id, rsvp('evw-new', {}))).toBe(true);
    expect((await waitingRows('lines', p.row.id)).map((r) => r.event_id)).toEqual(['evw-new']);
    // Tope por línea.
    const db = getDb();
    await db
      .prepare(
        `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ?)
         INSERT INTO wa_event_waiting (app, account_id, event_id, voter, ev, at, created_at) SELECT 'lines', ?, 'evw-cap-' || i, ?, '{}', ?, ? FROM n`,
      )
      .run(MAX_WAITING, p.row.id, BEA, T1, new Date().toISOString());
    expect(await parkEventResponse('lines', p.row.id, rsvp('evw-over', {}))).toBe(false);
    // Borrar la línea se lleva lo que esperaba.
    await deleteNumber(p.ws, p.row.id);
    expect(await waitingRows('lines', p.row.id)).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Inbox
// ---------------------------------------------------------------------------

async function inboxAccount(label: string): Promise<{ owner: string; account: AccountRow }> {
  const u = await makeUser(label);
  let { account } = await connectWhatsapp(u.id);
  await getDb().prepare("UPDATE inbox_accounts SET status = 'connected', address = ? WHERE id = ?").run(LINE_PHONE, account.id);
  account = { ...account, status: 'connected', address: LINE_PHONE };
  const s = fakeState(`inbox-${account.id}`);
  if (s) s.connectedAt = Date.now() - 5000;
  return { owner: u.id, account };
}

async function inboxEventMessage(owner: string, name: string) {
  const th = (await listThreads(owner, { view: 'whatsapp' })).find((t) => t.title === 'Grupo espera')!;
  return (await listInboxMessages(owner, th.id)).messages.find((m) => m.meta?.waEvent?.name === name)!;
}

describe('Inbox', () => {
  it('historial en dos tandas: las respuestas de la primera entran con el evento, la más nueva gana', async () => {
    const p = await inboxAccount('wait-i-hist');
    const pid = 'evw-i-hist';
    await ingestWhatsappEvents(
      p.account,
      [rsvp(pid, { response: 'not_going', at: T2 }), rsvp(pid, { response: 'going', at: T1 }), rsvp(pid, { voterPhone: '', voterName: '', fromMe: true, response: 'going', at: T1 })],
      { history: true },
    );
    expect((await waitingRows('inbox', p.account.id)).map((r) => r.voter)).toEqual([ANA, 'me']);
    await ingestWhatsappEvents(p.account, [eventMsg(pid, 'Asado')], { history: true });
    const msg = await inboxEventMessage(p.owner, 'Asado');
    expect(msg.eventRsvps).toMatchObject({ going: 1, maybe: 0, notGoing: 1 });
    expect(myEventResponse(msg.eventRsvps)).toBe('going');
    expect(await waitingRows('inbox', p.account.id)).toEqual([]);
  });

  it('en vivo entra con el evento; lo viejo no pisa lo nuevo; se va con la cuenta', async () => {
    const p = await inboxAccount('wait-i-live');
    const pid = 'evw-i-live';
    await ingestWhatsappEvents(p.account, [rsvp(pid, { voterPhone: BEA, voterName: 'Bea', response: 'not_going', at: T2 })]);
    await ingestWhatsappEvents(p.account, [eventMsg(pid, 'Cena')]);
    let msg = await inboxEventMessage(p.owner, 'Cena');
    expect(msg.eventRsvps).toMatchObject({ going: 0, notGoing: 1 });
    await ingestWhatsappEvents(p.account, [rsvp(pid, { voterPhone: BEA, voterName: 'Bea', response: 'going', at: T1 })], { history: true });
    msg = await inboxEventMessage(p.owner, 'Cena');
    expect(msg.eventRsvps).toMatchObject({ going: 0, notGoing: 1 });
    // Otra que espera, y la cuenta se borra.
    await ingestWhatsappEvents(p.account, [rsvp('evw-i-never', { at: T1 })]);
    expect(await waitingRows('inbox', p.account.id)).toHaveLength(1);
    await deleteAccountRow(p.owner, p.account.id);
    expect(await waitingRows('inbox', p.account.id)).toEqual([]);
  });
});
