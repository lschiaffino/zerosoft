/**
 * Lines e Inbox: responder a un evento de WhatsApp desde la app (Voy, Quizás, No voy). Lo que se ve mientras sale
 * (optimista), lo que se manda al servidor (parche 0020 de infra/evolution), cómo se guarda la respuesta propia y
 * cómo vuelve atrás si falla, quién puede, y las respuestas que llegan con el historial. Teléfonos inventados
 * (54900…), proveedor falso: nada sale a WhatsApp.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import { connectNumber, createNumber, getNumberRowById, ingestEvents, listChats, listMessages, type NumberRow } from '@/lib/groups';
import { ingestHistory } from '@/lib/groups-import';
import { listAudit } from '@/lib/groups-audit';
import { PROVIDER_CAPS, type FetchLike } from '@/lib/groups-provider';
import { evolutionProvider } from '@/lib/groups-provider-bridge';
import { fakeSent, resetFakeProvider } from '@/lib/groups-provider-fake';
import { respondToEvent } from '@/lib/groups-poll-votes';
import { eventOfMeta, evolutionEventResponse, isEventResponse, myEventResponse, withMyEventResponse, type WaEventRsvps } from '@/lib/wa-event-rsvps';
import { listMessages as listInboxMessages, listThreads, type AccountRow } from '@/lib/inbox/core';
import { connectWhatsapp, ingestWhatsappEvents } from '@/lib/inbox/whatsapp';
import { inboxCanRespond, respondToInboxEvent } from '@/lib/inbox/wa-polls';
import { makeUser } from './helpers';

beforeEach(() => {
  vi.stubEnv('GROUPS_FAKE', '1');
  vi.stubEnv('RATE_LIMIT_DISABLED', 'true');
  resetFakeProvider();
});
afterEach(() => {
  vi.unstubAllEnvs();
});

const LINE_PHONE = '5490000000300';
const ANA = '5490000000301';
const BEA = '5490000000302';
const GROUP = '120363000000000903@g.us';
const START = new Date(Date.now() + 3 * 86_400_000).toISOString();

describe('lo que se ve mientras sale (puro)', () => {
  const base: WaEventRsvps = {
    going: 1,
    maybe: 1,
    notGoing: 0,
    people: [
      { name: 'Ana', phone: ANA, response: 'going', at: '2026-12-12T10:00:00.000Z' },
      { name: '', phone: '', response: 'maybe', me: true, at: '2026-12-12T10:01:00.000Z' },
    ],
  };

  it('la propia cambia y los conteos se rehacen; las demás no se tocan', () => {
    expect(myEventResponse(base)).toBe('maybe');
    const next = withMyEventResponse(base, 'not_going', '2026-12-12T11:00:00.000Z');
    expect(next).toMatchObject({ going: 1, maybe: 0, notGoing: 1 });
    expect(myEventResponse(next)).toBe('not_going');
    expect(next.people.find((p) => p.me)).toMatchObject({ pending: true });
    expect(next.people.find((p) => !p.me)).toEqual(base.people[0]);
    // Lo de antes queda igual (la tarjeta vuelve a eso si no salió).
    expect(base).toMatchObject({ going: 1, maybe: 1, notGoing: 0 });
    // Sin nadie que haya respondido: solo la propia.
    expect(withMyEventResponse(null, 'going')).toMatchObject({ going: 1, maybe: 0, notGoing: 0 });
    expect(myEventResponse(null)).toBeNull();
  });

  it('lo que espera el servidor, lo que llega del navegador y el meta del evento', () => {
    expect((['going', 'maybe', 'not_going'] as const).map(evolutionEventResponse)).toEqual(['GOING', 'MAYBE', 'NOT_GOING']);
    expect(['going', 'maybe', 'not_going', 'GOING', '', null, 1].map(isEventResponse)).toEqual([true, true, true, false, false, false, false]);
    expect(eventOfMeta(JSON.stringify({ waEvent: { name: 'Cena', start: START, canceled: true } }))).toEqual({ name: 'Cena', canceled: true });
    expect(eventOfMeta(JSON.stringify({ waEvent: { name: 'Cena', start: START } }))).toEqual({ name: 'Cena', canceled: false });
    expect(eventOfMeta('{roto')).toBeNull();
    expect(eventOfMeta(null)).toBeNull();
  });
});

describe('Evolution sendEventResponse (parche 0020)', () => {
  it('manda el id del evento y la respuesta; sin el parche (404) es "no se puede", sin el evento (400) "no está"', async () => {
    const calls: Array<{ url: string; body: unknown }> = [];
    let status = 201;
    const f: FetchLike = async (url, init = {}) => {
      calls.push({ url, body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined });
      return new Response(JSON.stringify(status < 300 ? { key: { id: 'R1' } } : { status, error: 'x' }), { status, headers: { 'content-type': 'application/json' } });
    };
    const p = evolutionProvider({ baseUrl: 'https://evo.example.com', apiKey: 'k', session: 'acme' }, { fetch: f });
    expect(p.caps.eventRespond).toBe(true);
    await expect(p.sendEventResponse!(GROUP, '3EB0EVENT', 'not_going')).resolves.toEqual({ confirmed: true });
    expect(calls[0]).toEqual({ url: 'https://evo.example.com/message/sendEventResponse/acme', body: { number: GROUP, eventMessageId: '3EB0EVENT', response: 'NOT_GOING' } });
    status = 404;
    await expect(p.sendEventResponse!(GROUP, 'x', 'going')).rejects.toMatchObject({ code: 'unsupported' });
    status = 400;
    await expect(p.sendEventResponse!(GROUP, 'x', 'going')).rejects.toMatchObject({ code: 'not_found' });
    status = 500;
    await expect(p.sendEventResponse!(GROUP, 'x', 'going')).rejects.toMatchObject({ code: 'provider_error' });
  });

  it('solo Evolution (y el administrado) y el falso: WAHA, la Cloud API y los datos de ejemplo no', () => {
    expect(Object.fromEntries(Object.entries(PROVIDER_CAPS).map(([k, c]) => [k, c.eventRespond === true]))).toEqual({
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

async function linesEvent(label: string, extra: { canceled?: boolean } = {}): Promise<{ ws: string; row: NumberRow; chatId: string; messageId: string; pid: string }> {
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
      fromMe: false,
      senderPhone: BEA,
      senderName: 'Bea',
      providerMessageId: pid,
      body: '',
      waEvent: { name: `Cena ${label}`, start: START, ...(extra.canceled ? { canceled: true } : {}) },
    },
  ]);
  const chat = (await listChats(user.id, user.id)).rows.find((c) => c.name === `Grupo ${label}`)!;
  const msg = (await listMessages(user.id, chat.id)).find((m) => m.meta?.waEvent)!;
  return { ws: user.id, row, chatId: chat.id, messageId: msg.id, pid };
}

const ownRow = (messageId: string, table = 'groups_poll_votes') =>
  getDb().prepare(`SELECT options, pending FROM ${table} WHERE message_id = ? AND voter = 'me'`).get(messageId) as Promise<{ options: string; pending: number } | undefined>;

describe('Lines: la línea responde', () => {
  it('manda la respuesta, la guarda confirmada, la cambia, no repite la misma y queda en el registro', async () => {
    const p = await linesEvent('lresp-ok');
    const dto = await respondToEvent(p.ws, p.ws, p.messageId, 'going');
    expect(dto.eventRsvps).toMatchObject({ going: 1, maybe: 0, notGoing: 0 });
    expect(myEventResponse(dto.eventRsvps)).toBe('going');
    expect(fakeSent(p.row.id).at(-1)).toMatchObject({ kind: 'rsvp', chatId: GROUP, rsvp: { eventId: p.pid, response: 'going' } });
    // El falso confirma como Evolution con el parche: no queda "mandándose".
    expect(await ownRow(p.messageId)).toEqual({ options: '["going"]', pending: 0 });
    await respondToEvent(p.ws, p.ws, p.messageId, 'going');
    expect(fakeSent(p.row.id).filter((x) => x.kind === 'rsvp')).toHaveLength(1);
    const changed = await respondToEvent(p.ws, p.ws, p.messageId, 'maybe');
    expect(changed.eventRsvps).toMatchObject({ going: 0, maybe: 1 });
    // El hilo también lo ve.
    expect(myEventResponse((await listMessages(p.ws, p.chatId)).find((m) => m.id === p.messageId)!.eventRsvps)).toBe('maybe');
    const audit = await listAudit(p.ws, { chatId: p.chatId });
    expect(audit.filter((e) => e.action === 'event_responded')).toHaveLength(2);
  });

  it('si el proveedor no la manda, vuelve a lo que había, con el motivo', async () => {
    const p = await linesEvent('lresp-fail');
    await respondToEvent(p.ws, p.ws, p.messageId, 'going');
    // Un servidor sin el parche 0020 (404 en el falso con "norsvp").
    await getDb().prepare('UPDATE groups_messages SET provider_message_id = ? WHERE id = ?').run(`norsvp-${p.pid}`, p.messageId);
    await expect(respondToEvent(p.ws, p.ws, p.messageId, 'not_going')).rejects.toMatchObject({ code: 'event_rsvp_unsupported' });
    expect(await ownRow(p.messageId)).toEqual({ options: '["going"]', pending: 0 });
    // Un evento que el servidor no tiene (llegó antes de vincular la línea): sin respuesta previa, no queda nada.
    const q = await linesEvent('lresp-gone');
    await getDb().prepare('UPDATE groups_messages SET provider_message_id = ? WHERE id = ?').run(`goneevent-${q.pid}`, q.messageId);
    await expect(respondToEvent(q.ws, q.ws, q.messageId, 'maybe')).rejects.toMatchObject({ code: 'event_unknown' });
    expect(await ownRow(q.messageId)).toBeUndefined();
  });

  it('no responde: respuesta inválida, evento cancelado, lo que no es un evento, una línea que no puede', async () => {
    const p = await linesEvent('lresp-no');
    await expect(respondToEvent(p.ws, p.ws, p.messageId, 'yes')).rejects.toMatchObject({ code: 'invalid_event_response' });
    const c = await linesEvent('lresp-canceled', { canceled: true });
    await expect(respondToEvent(c.ws, c.ws, c.messageId, 'going')).rejects.toMatchObject({ code: 'event_canceled' });
    // Otro workspace no lo encuentra.
    const other = await makeUser('lresp-other');
    await expect(respondToEvent(other.id, other.id, p.messageId, 'going')).rejects.toMatchObject({ status: 404 });
    for (const provider of ['waha', 'cloud', 'sample']) {
      await getDb().prepare('UPDATE groups_numbers SET provider = ? WHERE id = ?').run(provider, p.row.id);
      await expect(respondToEvent(p.ws, p.ws, p.messageId, 'going')).rejects.toMatchObject({ code: 'event_rsvp_unsupported' });
    }
    expect(fakeSent(p.row.id).some((s) => s.kind === 'rsvp')).toBe(false);
    expect(await ownRow(p.messageId)).toBeUndefined();
  });

  it('el historial también registra quién va, aunque la respuesta llegue antes que el evento en la tanda', async () => {
    const p = await linesEvent('lresp-hist');
    const pid = 'ev-hist-new';
    const res = await ingestHistory(p.row, [
      { type: 'event_response', chatId: GROUP, eventProviderMessageId: pid, voterPhone: ANA, voterName: 'Ana', response: 'not_going' },
      { type: 'event_response', chatId: GROUP, eventProviderMessageId: pid, voterPhone: '', voterName: '', fromMe: true, response: 'going' },
      { type: 'message', chatId: GROUP, isGroup: true, fromMe: false, senderPhone: BEA, senderName: 'Bea', providerMessageId: pid, body: '', waEvent: { name: 'Viejo', start: START } },
      { type: 'event_response', chatId: GROUP, eventProviderMessageId: 'no-existe', voterPhone: ANA, voterName: 'Ana', response: 'going' },
    ]);
    expect(res.ignored).toBe(1);
    const msg = (await listMessages(p.ws, p.chatId)).find((m) => (m.meta?.waEvent as { name?: string } | undefined)?.name === 'Viejo')!;
    expect(msg.eventRsvps).toMatchObject({ going: 1, notGoing: 1 });
    expect(myEventResponse(msg.eventRsvps)).toBe('going');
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

describe('Inbox: la cuenta responde', () => {
  it('la tarjeta sabe si se puede responder; la respuesta sale, se guarda y vuelve atrás si falla', async () => {
    expect([inboxCanRespond('fake'), inboxCanRespond('managed'), inboxCanRespond('')]).toEqual([true, true, false]);
    const p = await inboxEvent('iresp-ok');
    const before = (await listInboxMessages(p.owner, p.threadId)).messages.find((m) => m.id === p.messageId)!;
    expect(before.eventCanRespond).toBe(true);
    expect(before.eventRsvps).toBeUndefined();
    const r = await respondToInboxEvent(p.owner, p.messageId, 'maybe');
    expect(r).toMatchObject({ going: 0, maybe: 1, notGoing: 0 });
    expect(myEventResponse(r)).toBe('maybe');
    expect(await ownRow(p.messageId, 'inbox_poll_votes')).toEqual({ options: '["maybe"]', pending: 0 });
    const after = (await listInboxMessages(p.owner, p.threadId)).messages.find((m) => m.id === p.messageId)!;
    expect(myEventResponse(after.eventRsvps)).toBe('maybe');
    // Sin el parche: vuelve a "quizás" y avisa.
    await getDb().prepare('UPDATE inbox_messages SET external_id = ? WHERE id = ?').run(`norsvp-${p.pid}`, p.messageId);
    await expect(respondToInboxEvent(p.owner, p.messageId, 'going')).rejects.toMatchObject({ code: 'event_rsvp_unsupported' });
    expect(await ownRow(p.messageId, 'inbox_poll_votes')).toEqual({ options: '["maybe"]', pending: 0 });
    await getDb().prepare('UPDATE inbox_messages SET external_id = ? WHERE id = ?').run(`goneevent-${p.pid}`, p.messageId);
    await expect(respondToInboxEvent(p.owner, p.messageId, 'going')).rejects.toMatchObject({ code: 'event_unknown' });
    // Solo la dueña.
    const other = await makeUser('iresp-other');
    await expect(respondToInboxEvent(other.id, p.messageId, 'going')).rejects.toBeTruthy();
  });

  it('el historial ordena las respuestas después de los mensajes de la tanda', async () => {
    const p = await inboxEvent('iresp-hist');
    const pid = 'in-ev-hist-new';
    await ingestWhatsappEvents(
      p.account,
      [
        { type: 'event_response', chatId: GROUP, eventProviderMessageId: pid, voterPhone: ANA, voterName: 'Ana', response: 'going' },
        { type: 'message', chatId: GROUP, isGroup: true, fromMe: false, senderPhone: BEA, senderName: 'Bea', providerMessageId: pid, body: '', waEvent: { name: 'Viejo', start: START }, timestamp: new Date().toISOString() },
      ],
      { history: true },
    );
    const msg = (await listInboxMessages(p.owner, p.threadId)).messages.find((m) => m.meta?.waEvent?.name === 'Viejo')!;
    expect(msg.eventRsvps).toMatchObject({ going: 1 });
  });
});
