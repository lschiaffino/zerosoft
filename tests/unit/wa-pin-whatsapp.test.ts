/**
 * Fijar mensajes en el chat de WhatsApp en líneas de Evolution (parche 0016 de infra/evolution), en Lines y en Inbox:
 * lo que recibe el servidor, un servidor sin el parche (queda fijado solo acá) y los pins hechos en el teléfono, que
 * llegan por el webhook. Números, nombres e ids inventados.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import { PROVIDER_CAPS, type FetchLike } from '@/lib/groups-provider';
import { evolutionPinBody, evolutionProvider, parseEvolutionWebhook, pinInChatOf, WA_PIN_SECONDS } from '@/lib/groups-provider-bridge';
import { fakeProvider, fakeSent, resetFakeProvider } from '@/lib/groups-provider-fake';
import { connectNumber, createNumber, getNumberRowById, ingestEvents, listChats, listMessages } from '@/lib/groups';
import { listPinned, pinMessage } from '@/lib/groups-inbox';
import { listMessages as listInboxMessages, listPinnedMessages, listThreads, type AccountRow } from '@/lib/inbox/core';
import { connectWhatsapp, ingestWhatsappEvents } from '@/lib/inbox/whatsapp';
import { pinMessage as pinInboxMessage } from '@/lib/inbox/wa-actions';
import { pinActive, pinDuration, syncPinned } from '@/lib/wa-pins';
import { makeUser } from './helpers';

beforeEach(() => {
  vi.stubEnv('GROUPS_FAKE', '1');
  vi.stubEnv('INBOX_FAKE', '1');
  vi.stubEnv('RATE_LIMIT_DISABLED', 'true');
  resetFakeProvider();
});
afterEach(() => {
  vi.unstubAllEnvs();
});

const GROUP = '120363100000000077@g.us';
const ANA = '5491100007001';

const evolutionPin = (id: string, type: number | string, fromMe = false, ts = 1_760_000_000) => ({
  event: 'messages.upsert',
  data: {
    key: { remoteJid: `${ANA}@s.whatsapp.net`, fromMe, id: `PIN-${id}` },
    messageTimestamp: ts,
    message: { pinInChatMessage: { key: { remoteJid: `${ANA}@s.whatsapp.net`, fromMe: true, id }, type, senderTimestampMs: ts * 1000 }, messageContextInfo: { messageAddOnDurationInSecs: 604800 } },
  },
});

describe('Evolution: fijar en WhatsApp', () => {
  it('las líneas de Evolution fijan en WhatsApp', () => {
    expect(PROVIDER_CAPS.evolution.pin).toBe(true);
    expect(PROVIDER_CAPS.managed.pin).toBe(true);
  });

  it('el pedido lleva la key del mensaje y, en un grupo, quién lo mandó', () => {
    expect(evolutionPinBody(`${ANA}@s.whatsapp.net`, 'M1', true, { fromMe: true })).toEqual({
      number: `${ANA}@s.whatsapp.net`,
      key: { id: 'M1', fromMe: true },
      pin: true,
      duration: WA_PIN_SECONDS,
    });
    expect(evolutionPinBody(GROUP, 'M2', true, { fromMe: false, sender: ANA }).key).toEqual({ id: 'M2', fromMe: false, participant: `${ANA}@s.whatsapp.net` });
    expect(evolutionPinBody(GROUP, 'M3', false, { fromMe: false, sender: '100000000000077@lid' })).toEqual({
      number: GROUP,
      key: { id: 'M3', fromMe: false, participant: '100000000000077@lid' },
      pin: false,
    });
    // En un 1:1 no va participant; algo que no es un teléfono ni un lid, tampoco.
    expect(evolutionPinBody(`${ANA}@s.whatsapp.net`, 'M4', true, { fromMe: false, sender: ANA }).key).toEqual({ id: 'M4', fromMe: false });
    expect(evolutionPinBody(GROUP, 'M5', true, { fromMe: false, sender: 'Ana' }).key).toEqual({ id: 'M5', fromMe: false });
  });

  it('sale por /message/sendPin y un servidor sin el parche (404) responde unsupported', async () => {
    const calls: Array<{ url: string; body: unknown }> = [];
    let status = 201;
    const f: FetchLike = async (url, init = {}) => {
      calls.push({ url, body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined });
      return new Response(JSON.stringify(status === 201 ? { key: { id: 'PIN1' } } : { status: 404, error: 'Not Found' }), { status, headers: { 'content-type': 'application/json' } });
    };
    const p = evolutionProvider({ baseUrl: 'https://evo.example.com', apiKey: 'k', session: 'pin-test' }, { fetch: f });
    await p.pinMessage(GROUP, 'M9', true, { fromMe: false, sender: ANA });
    expect(calls.at(-1)).toEqual({ url: 'https://evo.example.com/message/sendPin/pin-test', body: evolutionPinBody(GROUP, 'M9', true, { fromMe: false, sender: ANA }) });
    status = 404;
    await expect(p.pinMessage(GROUP, 'M9', false)).rejects.toMatchObject({ code: 'unsupported' });
    status = 500;
    await expect(p.pinMessage(GROUP, 'M9', false)).rejects.not.toMatchObject({ code: 'unsupported' });
  });

  it('un pin del teléfono llega como evento; el del historial y los que no son pin, no', () => {
    expect(pinInChatOf({ pinInChatMessage: { key: { id: 'X' }, type: 1 } })).toEqual({ target: 'X', pinned: true });
    expect(pinInChatOf({ pinInChatMessage: { key: { id: 'X' }, type: 'UNPIN_FOR_ALL' } })).toEqual({ target: 'X', pinned: false });
    expect(pinInChatOf({ pinInChatMessage: { key: { id: 'X' }, type: 0 } })).toBeNull();
    // La duración que eligió el teléfono (24 horas, 7 o 30 días); al desfijar no va.
    expect(pinInChatOf({ pinInChatMessage: { key: { id: 'X' }, type: 1 }, messageContextInfo: { messageAddOnDurationInSecs: 86400 } })).toEqual({ target: 'X', pinned: true, durationSec: 86400 });
    expect(pinInChatOf({ pinInChatMessage: { key: { id: 'X' }, type: 2 }, messageContextInfo: { messageAddOnDurationInSecs: 86400 } })).toEqual({ target: 'X', pinned: false });
    expect(pinInChatOf({ conversation: 'hola' })).toBeNull();
    expect(parseEvolutionWebhook(evolutionPin('M1', 1))).toEqual([
      { type: 'pin', chatId: `${ANA}@s.whatsapp.net`, providerMessageId: 'M1', pinned: true, durationSec: 604800, at: new Date(1_760_000_000_000).toISOString(), by: ANA },
    ]);
    expect(parseEvolutionWebhook(evolutionPin('M1', 2))).toMatchObject([{ type: 'pin', pinned: false }]);
    expect(parseEvolutionWebhook({ ...evolutionPin('M1', 1), event: 'messages.set' })).toEqual([]);
  });
});

describe('WhatsApp falso', () => {
  it('deja pasar los pins del webhook, como Evolution', () => {
    const ev = { type: 'pin', chatId: '5490000000001@c.us', providerMessageId: 'fp-1', pinned: true };
    expect(fakeProvider('pin-fake').parseWebhook({ events: [ev] })).toEqual([ev]);
  });
});

describe('syncPinned: la franja del chat abierto', () => {
  const m = (id: string, pinnedAt?: string) => ({ id, pinnedAt });
  it('suma lo fijado afuera, saca lo desfijado y deja igual lo que no volvió a llegar', () => {
    const list = [m('a', '2026-12-01T10:00:00Z'), m('b', '2026-12-01T09:00:00Z')];
    expect(syncPinned(list, [m('a', '2026-12-01T10:00:00Z'), m('x')])).toBe(list);
    expect(syncPinned(list, [m('c', '2026-12-02T10:00:00Z')]).map((p) => p.id)).toEqual(['c', 'a', 'b']);
    expect(syncPinned(list, [m('a')]).map((p) => p.id)).toEqual(['b']);
    // Hasta 3, los más nuevos primero.
    expect(syncPinned([...list, m('c', '2026-12-01T08:00:00Z')], [m('d', '2026-12-03T00:00:00Z')]).map((p) => p.id)).toEqual(['d', 'a', 'b']);
  });

  it('un pin que venció se va de la franja aunque no vuelva a llegar', () => {
    const now = Date.parse('2026-12-10T00:00:00Z');
    const list = [
      { id: 'a', pinnedAt: '2026-12-08T00:00:00Z', pinnedUntil: '2026-12-09T00:00:00Z' },
      { id: 'b', pinnedAt: '2026-12-07T00:00:00Z', pinnedUntil: '2026-12-14T00:00:00Z' },
      { id: 'c', pinnedAt: '2026-12-01T00:00:00Z', pinnedUntil: null },
    ];
    expect(syncPinned(list, [], 3, now).map((p) => p.id)).toEqual(['b', 'c']);
  });
});

describe('cuánto dura un pin', () => {
  it('24 horas, 7 o 30 días; cualquier otra cosa es 7 días, como WhatsApp', () => {
    expect([86400, 604800, 2592000].map(pinDuration)).toEqual([86400, 604800, 2592000]);
    expect([undefined, 0, 3600, '86400', 99999999].map(pinDuration)).toEqual([604800, 604800, 604800, 604800, 604800]);
  });
  it('vence a su hora; sin vencimiento no vence', () => {
    const now = Date.parse('2026-12-10T00:00:00Z');
    expect(pinActive(null, null, now)).toBe(false);
    expect(pinActive('2026-12-01T00:00:00Z', null, now)).toBe(true);
    expect(pinActive('2026-12-01T00:00:00Z', '2026-12-09T23:59:59Z', now)).toBe(false);
    expect(pinActive('2026-12-01T00:00:00Z', '2026-12-10T00:00:01Z', now)).toBe(true);
  });
  it('el pedido a Evolution lleva la duración elegida', () => {
    expect(evolutionPinBody(`${ANA}@s.whatsapp.net`, 'M1', true, { fromMe: true, durationSec: 86400 })).toMatchObject({ duration: 86400 });
    expect(evolutionPinBody(`${ANA}@s.whatsapp.net`, 'M1', true, { fromMe: true })).toMatchObject({ duration: WA_PIN_SECONDS });
    expect(evolutionPinBody(`${ANA}@s.whatsapp.net`, 'M1', false, { fromMe: true, durationSec: 86400 })).not.toHaveProperty('duration');
  });
});

const inbound = (chatId: string, id: string, body: string, ts: string) => ({
  type: 'message' as const,
  chatId,
  isGroup: false,
  fromMe: false,
  senderPhone: chatId.replace(/@.*/, ''),
  senderName: 'Ana Prueba',
  providerMessageId: id,
  body,
  timestamp: ts,
});

describe('Lines', () => {
  async function linesChat(label: string, phone: string, ids: string[]) {
    const user = await makeUser(label);
    const n = await createNumber(user.id, user.id, { provider: 'fake' });
    await connectNumber(user.id, n.id);
    const s = (globalThis as unknown as { __groupsFake: Map<string, { connectedAt: number | null }> }).__groupsFake.get(n.id);
    if (s) s.connectedAt = Date.now() - 5000;
    const row = (await getNumberRowById(n.id))!;
    await ingestEvents(
      row,
      ids.map((id, i) => inbound(`${phone}@c.us`, id, `mensaje ${i}`, new Date(Date.now() - (ids.length - i) * 60_000).toISOString())),
    );
    const chat = (await listChats(user.id, user.id)).rows.find((c) => c.phone === phone)!;
    const msgs = await listMessages(user.id, chat.id);
    return { ws: user.id, row, chat, byId: (id: string) => msgs.find((m) => m.body === `mensaje ${ids.indexOf(id)}`)! };
  }

  it('un servidor sin el parche deja el mensaje fijado solo en Lines', async () => {
    const c = await linesChat('pinwa-lines-old', '5491100007011', ['nopin-1']);
    const before = fakeSent(c.row.id).length;
    const out = await pinMessage(c.ws, c.ws, c.byId('nopin-1').id, true);
    expect(out.inWhatsApp).toBe(false);
    expect(out.message.pinnedAt).toBeTruthy();
    expect(fakeSent(c.row.id)).toHaveLength(before);
  });

  it('el pin del teléfono fija y desfija; con 3 fijados, el nuevo saca al más viejo', async () => {
    const ids = ['lp-a', 'lp-b', 'lp-c', 'lp-d'];
    const c = await linesChat('pinwa-lines-in', '5491100007012', ids);
    const chatId = '5491100007012@c.us';
    const at = (min: number) => new Date(Date.now() - min * 1000).toISOString();
    for (const [i, id] of ids.slice(0, 3).entries()) {
      await ingestEvents(c.row, [{ type: 'pin', chatId, providerMessageId: id, pinned: true, at: at(30 - i) }]);
    }
    expect((await listPinned(c.ws, c.chat.id)).map((m) => m.body)).toEqual(['mensaje 2', 'mensaje 1', 'mensaje 0']);
    await ingestEvents(c.row, [{ type: 'pin', chatId, providerMessageId: 'lp-d', pinned: true, at: at(1) }]);
    expect((await listPinned(c.ws, c.chat.id)).map((m) => m.body)).toEqual(['mensaje 3', 'mensaje 2', 'mensaje 1']);
    // El eco del mismo pin no cambia nada; desfijar lo saca; un id que no está en Lines se ignora.
    const res = await ingestEvents(c.row, [
      { type: 'pin', chatId, providerMessageId: 'lp-d', pinned: true },
      { type: 'pin', chatId, providerMessageId: 'lp-b', pinned: false },
      { type: 'pin', chatId, providerMessageId: 'no-esta', pinned: true },
    ]);
    expect(res.ignored).toBeGreaterThanOrEqual(2);
    expect((await listPinned(c.ws, c.chat.id)).map((m) => m.body)).toEqual(['mensaje 3', 'mensaje 2']);
    const row = (await getDb().prepare('SELECT pinned_by FROM groups_messages WHERE id = ?').get(c.byId('lp-d').id)) as { pinned_by: string | null };
    expect(row.pinned_by).toBeNull();
  });

  it('fijar por 24 horas: vence, deja de contar entre los 3 y se puede volver a fijar', async () => {
    const ids = ['ld-a', 'ld-b', 'ld-c', 'ld-d'];
    const c = await linesChat('pinwa-lines-dur', '5491100007013', ids);
    const before = Date.now();
    const out = await pinMessage(c.ws, c.ws, c.byId('ld-a').id, true, 86400);
    const until = Date.parse(out.message.pinnedUntil ?? '');
    expect(until - before).toBeGreaterThanOrEqual(86400_000 - 5000);
    expect(until - before).toBeLessThanOrEqual(86400_000 + 5000);
    // Sin duración: 7 días, como WhatsApp.
    const week = await pinMessage(c.ws, c.ws, c.byId('ld-b').id, true);
    expect(Date.parse(week.message.pinnedUntil ?? '') - before).toBeGreaterThan(6 * 86400_000);
    await pinMessage(c.ws, c.ws, c.byId('ld-c').id, true, 2592000);
    await expect(pinMessage(c.ws, c.ws, c.byId('ld-d').id, true)).rejects.toMatchObject({ code: 'too_many_pins' });
    // Pasan las 24 horas del primero.
    await getDb().prepare('UPDATE groups_messages SET pinned_until = ? WHERE id = ?').run(new Date(Date.now() - 1000).toISOString(), c.byId('ld-a').id);
    expect((await listPinned(c.ws, c.chat.id)).map((m) => m.body).sort()).toEqual(['mensaje 1', 'mensaje 2']);
    expect((await listMessages(c.ws, c.chat.id)).find((m) => m.body === 'mensaje 0')!.pinnedAt).toBeNull();
    await expect(pinMessage(c.ws, c.ws, c.byId('ld-d').id, true)).resolves.toBeTruthy();
    // El teléfono fija con su duración: vence igual acá.
    await ingestEvents(c.row, [{ type: 'pin', chatId: '5491100007013@c.us', providerMessageId: 'ld-a', pinned: false }]);
    await pinMessage(c.ws, c.ws, c.byId('ld-d').id, false);
    await ingestEvents(c.row, [{ type: 'pin', chatId: '5491100007013@c.us', providerMessageId: 'ld-a', pinned: true, durationSec: 86400, at: new Date(Date.now() - 2 * 86400_000).toISOString() }]);
    expect((await listPinned(c.ws, c.chat.id)).map((m) => m.body)).not.toContain('mensaje 0');
  });
});

describe('Inbox', () => {
  async function inboxChat(label: string, phone: string, ids: string[]) {
    const u = await makeUser(label);
    const { account: acc } = await connectWhatsapp(u.id);
    await getDb().prepare("UPDATE inbox_accounts SET status = 'connected' WHERE id = ?").run(acc.id);
    const s = (globalThis as unknown as { __groupsFake: Map<string, { connectedAt: number | null }> }).__groupsFake.get(`inbox-${acc.id}`);
    if (s) s.connectedAt = Date.now() - 5000;
    const account: AccountRow = { ...acc, status: 'connected' };
    await ingestWhatsappEvents(
      account,
      ids.map((id, i) => inbound(`${phone}@s.whatsapp.net`, id, `mensaje ${i}`, new Date(Date.now() - (ids.length - i) * 60_000).toISOString())),
    );
    const th = (await listThreads(u.id, { view: 'whatsapp' })).find((t) => t.handle === phone)!;
    const msgs = (await listInboxMessages(u.id, th.id)).messages;
    return { owner: u.id, account, th, byId: (id: string) => msgs.find((m) => m.body === `mensaje ${ids.indexOf(id)}`)! };
  }

  it('un servidor sin el parche deja el mensaje fijado solo en Inbox', async () => {
    const c = await inboxChat('pinwa-inbox-old', '5491100007021', ['nopin-2']);
    const before = fakeSent(`inbox-${c.account.id}`).length;
    const out = await pinInboxMessage(c.owner, c.byId('nopin-2').id, true);
    expect(out.inWhatsApp).toBe(false);
    expect((await listPinnedMessages(c.owner, c.th.id)).map((m) => m.body)).toEqual(['mensaje 0']);
    expect(fakeSent(`inbox-${c.account.id}`)).toHaveLength(before);
  });

  it('el pin del teléfono fija y desfija; con 3 fijados, el nuevo saca al más viejo', async () => {
    const ids = ['ip-a', 'ip-b', 'ip-c', 'ip-d'];
    const c = await inboxChat('pinwa-inbox-in', '5491100007022', ids);
    const chatId = '5491100007022@s.whatsapp.net';
    const at = (s: number) => new Date(Date.now() - s * 1000).toISOString();
    for (const [i, id] of ids.entries()) {
      await ingestWhatsappEvents(c.account, [{ type: 'pin', chatId, providerMessageId: id, pinned: true, at: at(30 - i) }]);
    }
    expect((await listPinnedMessages(c.owner, c.th.id)).map((m) => m.body).sort()).toEqual(['mensaje 1', 'mensaje 2', 'mensaje 3']);
    await ingestWhatsappEvents(c.account, [{ type: 'pin', chatId, providerMessageId: 'ip-c', pinned: false }]);
    expect((await listPinnedMessages(c.owner, c.th.id)).map((m) => m.body).sort()).toEqual(['mensaje 1', 'mensaje 3']);
  });

  it('fijar por 24 horas: vence, deja de contar entre los 3 y se puede volver a fijar', async () => {
    const ids = ['id-a', 'id-b', 'id-c', 'id-d'];
    const c = await inboxChat('pinwa-inbox-dur', '5491100007023', ids);
    const now = new Date();
    await pinInboxMessage(c.owner, c.byId('id-a').id, true, now, 86400);
    await pinInboxMessage(c.owner, c.byId('id-b').id, true);
    await pinInboxMessage(c.owner, c.byId('id-c').id, true, now, 2592000);
    const pinned = await listPinnedMessages(c.owner, c.th.id);
    expect(Date.parse(pinned.find((m) => m.body === 'mensaje 0')!.pinnedUntil!) - now.getTime()).toBe(86400_000);
    expect(Date.parse(pinned.find((m) => m.body === 'mensaje 1')!.pinnedUntil!) - now.getTime()).toBeGreaterThan(6 * 86400_000);
    await expect(pinInboxMessage(c.owner, c.byId('id-d').id, true)).rejects.toMatchObject({ code: 'too_many_pins' });
    await getDb().prepare('UPDATE inbox_messages SET pinned_until = ? WHERE id = ?').run(new Date(Date.now() - 1000).toISOString(), c.byId('id-a').id);
    expect((await listPinnedMessages(c.owner, c.th.id)).map((m) => m.body).sort()).toEqual(['mensaje 1', 'mensaje 2']);
    expect((await listInboxMessages(c.owner, c.th.id)).messages.find((m) => m.body === 'mensaje 0')!.pinnedAt).toBeUndefined();
    await expect(pinInboxMessage(c.owner, c.byId('id-d').id, true)).resolves.toBeTruthy();
  });
});
