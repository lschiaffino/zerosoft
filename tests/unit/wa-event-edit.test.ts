/**
 * Lines e Inbox: un evento de WhatsApp cambiado o cancelado después de mandarlo (lib/wa-event-edit.ts). Lo que manda
 * el parche 0021 de infra/evolution (secretEncryptedMessage con zsEventEdit), cómo se aplica (en vivo y en el
 * historial, el más nuevo gana) y que un evento cancelado así ya no se responde. Teléfonos inventados (54900…),
 * proveedor falso: nada sale a WhatsApp.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import { connectNumber, createNumber, getNumberRowById, ingestEvents, listChats, listMessages, type NumberRow } from '@/lib/groups';
import { ingestHistory } from '@/lib/groups-import';
import type { InboundEvent } from '@/lib/groups-provider';
import { parseEvolutionWebhook } from '@/lib/groups-provider-bridge';
import { resetFakeProvider } from '@/lib/groups-provider-fake';
import { respondToEvent } from '@/lib/groups-poll-votes';
import type { WaEventInfo } from '@/lib/wa-event';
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

const LINE_PHONE = '5490000000500';
const BEA = '5490000000502';
const GROUP = '120363000000000905@g.us';
const START = new Date(Date.now() + 3 * 86_400_000);
START.setUTCMinutes(0, 0, 0);
const LATER = new Date(START.getTime() + 86_400_000);
const T1 = '2026-12-10T10:00:00.000Z';
const T2 = '2026-12-10T11:00:00.000Z';

type Edit = Extract<InboundEvent, { type: 'event_edit' }>;
const edit = (eventId: string, waEvent: WaEventInfo, at?: string): Edit => ({ type: 'event_edit', chatId: GROUP, eventProviderMessageId: eventId, waEvent, ...(at ? { at } : {}) });
const eventMsg = (pid: string, name: string): InboundEvent => ({
  type: 'message',
  chatId: GROUP,
  isGroup: true,
  chatName: 'Grupo cambios',
  fromMe: false,
  senderPhone: BEA,
  senderName: 'Bea',
  providerMessageId: pid,
  body: '',
  waEvent: { name, start: START.toISOString(), location: { name: 'Club' } },
  timestamp: new Date().toISOString(),
});

describe('lo que manda Evolution (parche 0021)', () => {
  const upsert = (enc: Record<string, unknown>) => ({
    event: 'messages.upsert',
    instance: 'zs-test',
    data: {
      key: { remoteJid: GROUP, id: '3EB0EDIT', fromMe: false, participant: `${BEA}@s.whatsapp.net` },
      pushName: 'Bea',
      messageType: 'secretEncryptedMessage',
      message: { secretEncryptedMessage: { targetMessageKey: { remoteJid: GROUP, fromMe: false, id: '3EB0EVENT' }, encPayload: 'xx', encIv: 'yy', secretEncType: 1, ...enc } },
      messageTimestamp: 1765360800,
    },
  });

  it('el evento nuevo, con la hora del cambio; sin descifrar no es nada', () => {
    const startS = Math.floor(LATER.getTime() / 1000);
    const ev = parseEvolutionWebhook(
      upsert({
        zsEventEdit: {
          eventMessage: { name: 'Asado (nuevo día)', description: '', startTime: startS, endTime: 0, isCanceled: true, joinLink: '', location: { name: 'Parque', address: '', degreesLatitude: 0, degreesLongitude: 0 } },
        },
      }),
    );
    expect(ev).toEqual([
      {
        type: 'event_edit',
        chatId: GROUP,
        eventProviderMessageId: '3EB0EVENT',
        waEvent: { name: 'Asado (nuevo día)', start: new Date(startS * 1000).toISOString(), location: { name: 'Parque' }, canceled: true },
        at: new Date(1765360800 * 1000).toISOString(),
      },
    ]);
    // Sin el parche (o sin poder descifrarlo): ni un mensaje del chat ni un cambio.
    expect(parseEvolutionWebhook(upsert({}))).toEqual([]);
    expect(parseEvolutionWebhook(upsert({ zsEventEdit: { eventMessage: { name: '' } } }))).toEqual([]);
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

/** El evento del chat (uno por chat en estas pruebas). */
async function linesEvent(ws: string) {
  const chat = (await listChats(ws, ws)).rows.find((c) => c.name === 'Grupo cambios')!;
  return (await listMessages(ws, chat.id)).find((m) => m.meta?.waEvent)!;
}

describe('Lines', () => {
  it('en vivo: la tarjeta pasa a ser el evento nuevo; uno más viejo no lo pisa; cancelado ya no se responde', async () => {
    const p = await line('edit-l-live');
    const pid = 'eve-l-live';
    await ingestEvents(p.row, [eventMsg(pid, 'Asado')]);
    const r1 = await ingestEvents(p.row, [edit(pid, { name: 'Asado del sábado', start: LATER.toISOString(), description: 'Traer bebida' }, T2)]);
    expect(r1.ignored).toBe(0);
    let msg = await linesEvent(p.ws);
    expect(msg.meta?.waEvent).toEqual({ name: 'Asado del sábado', start: LATER.toISOString(), description: 'Traer bebida' });
    expect(msg.body).toBe('Asado del sábado');
    // Un cambio más viejo (un reintento que llega tarde, el historial al re-vincular) no lo pisa.
    const r2 = await ingestEvents(p.row, [edit(pid, { name: 'Asado del sábado (viejo)', start: START.toISOString() }, T1)]);
    expect(r2.ignored).toBe(1);
    msg = await linesEvent(p.ws);
    expect((msg.meta?.waEvent as WaEventInfo).name).toBe('Asado del sábado');
    // Cancelado en el teléfono: tachado y sin responder.
    await ingestEvents(p.row, [edit(pid, { name: 'Asado del sábado', start: LATER.toISOString(), canceled: true }, '2026-12-10T12:00:00.000Z')]);
    msg = await linesEvent(p.ws);
    expect((msg.meta?.waEvent as WaEventInfo).canceled).toBe(true);
    await expect(respondToEvent(p.ws, p.ws, msg.id, 'going')).rejects.toMatchObject({ code: 'event_canceled' });
  });

  it('lo que no es un evento, o un evento que no está, no cambia nada', async () => {
    const p = await line('edit-l-none');
    await ingestEvents(p.row, [{ type: 'message', chatId: GROUP, isGroup: true, chatName: 'Grupo cambios', fromMe: false, senderPhone: BEA, senderName: 'Bea', providerMessageId: 'eve-plain', body: 'hola' }]);
    const r = await ingestEvents(p.row, [edit('eve-plain', { name: 'No', start: START.toISOString() }), edit('eve-missing', { name: 'No', start: START.toISOString() })]);
    expect(r.ignored).toBe(2);
    const chat = (await listChats(p.ws, p.ws)).rows.find((c) => c.name === 'Grupo cambios')!;
    const plain = (await listMessages(p.ws, chat.id)).find((m) => m.body === 'hola');
    expect(plain?.meta?.waEvent).toBeUndefined();
    // Un evento roto (sin nombre) tampoco.
    await ingestEvents(p.row, [eventMsg('eve-ok', 'Bien')]);
    const bad = await ingestEvents(p.row, [edit('eve-ok', { name: '', start: START.toISOString() })]);
    expect(bad.ignored).toBe(1);
  });

  it('historial: el cambio que llega antes que el evento en la tanda se aplica igual', async () => {
    const p = await line('edit-l-hist');
    const pid = 'eve-l-hist';
    await ingestHistory(p.row, [edit(pid, { name: 'Torneo (cancelado)', start: START.toISOString(), canceled: true }, T1), eventMsg(pid, 'Torneo')]);
    const msg = await linesEvent(p.ws);
    expect(msg.meta?.waEvent).toMatchObject({ name: 'Torneo (cancelado)', canceled: true });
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

async function inboxEvent(owner: string) {
  const th = (await listThreads(owner, { view: 'whatsapp' })).find((t) => t.title === 'Grupo cambios')!;
  return (await listInboxMessages(owner, th.id)).messages.find((m) => m.meta?.waEvent)!;
}

describe('Inbox', () => {
  it('en vivo y en el historial; el más nuevo gana', async () => {
    const p = await inboxAccount('edit-i');
    const pid = 'eve-i';
    await ingestWhatsappEvents(p.account, [eventMsg(pid, 'Cena')]);
    await ingestWhatsappEvents(p.account, [edit(pid, { name: 'Cena (cancelada)', start: START.toISOString(), canceled: true }, T2)]);
    let msg = await inboxEvent(p.owner);
    expect(msg.meta?.waEvent).toMatchObject({ name: 'Cena (cancelada)', canceled: true });
    // El historial trae el cambio viejo otra vez: no lo pisa.
    await ingestWhatsappEvents(p.account, [edit(pid, { name: 'Cena', start: START.toISOString() }, T1)], { history: true });
    msg = await inboxEvent(p.owner);
    expect(msg.meta?.waEvent).toMatchObject({ name: 'Cena (cancelada)', canceled: true });
    // En la misma tanda del historial, el cambio antes que su evento.
    const pid2 = 'eve-i-hist';
    await ingestWhatsappEvents(p.account, [edit(pid2, { name: 'Visita movida', start: LATER.toISOString() }, T1), eventMsg(pid2, 'Visita')], { history: true });
    const th = (await listThreads(p.owner, { view: 'whatsapp' })).find((t) => t.title === 'Grupo cambios')!;
    const moved = (await listInboxMessages(p.owner, th.id)).messages.find((m) => m.meta?.waEvent?.name === 'Visita movida');
    expect(moved?.meta?.waEvent?.start).toBe(LATER.toISOString());
  });
});
