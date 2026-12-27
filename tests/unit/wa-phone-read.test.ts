/**
 * Lo que se lee en el teléfono queda leído en Lines y en Inbox (lib/wa-phone-read.ts), con las formas que manda
 * Evolution (ids, números y nombres inventados):
 * - abrir un 1:1 en el teléfono: MESSAGES_UPDATE con READ sobre un mensaje recibido (el recibo "read-self");
 * - marcar como leído o no leído: el CHATS_UPDATE del parche 0001 con `unreadCount` 0 o -1;
 * - la cuenta positiva que WhatsApp manda con cada mensaje no cambia nada, y un recibo viejo no sube la cuenta.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import { listThreads, type AccountRow } from '@/lib/inbox/core';
import { connectWhatsapp, ingestWhatsappEvents } from '@/lib/inbox/whatsapp';
import { parseEvolutionWebhook } from '@/lib/groups-provider-bridge';
import { resetFakeProvider } from '@/lib/groups-provider-fake';
import { connectNumber, createNumber, getNumberRowById, ingestEvents, listChats, updateChat, type NumberRow } from '@/lib/groups';
import { makeUser } from './helpers';

beforeEach(() => {
  vi.stubEnv('GROUPS_FAKE', '1');
  vi.stubEnv('INBOX_FAKE', '1');
  vi.stubEnv('RATE_LIMIT_DISABLED', 'true');
  vi.stubEnv('ALLOW_PRIVATE_WEBHOOKS', 'true');
  resetFakeProvider();
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const fakeState = (id: string) => (globalThis as unknown as { __groupsFake: Map<string, { connectedAt: number | null }> }).__groupsFake.get(id);
const INSTANCE = '00000000-0000-4000-8000-000000000000';

const chatsUpdate = (rows: Array<Record<string, unknown>>) => ({ event: 'chats.update', instance: 'zs-test', data: rows.map((r) => ({ instanceId: INSTANCE, ...r })) });
/** El recibo de lectura de un mensaje recibido, como lo reenvía Evolution cuando se lee en el teléfono. */
const readOnPhone = (jid: string, id: string) => ({ event: 'messages.update', instance: 'zs-test', data: { keyId: id, remoteJid: jid, fromMe: false, status: 'READ', instanceId: INSTANCE } });

let seq = 0;
function inbound(chatId: string, id: string, minutesAgo: number) {
  seq += 1;
  return {
    type: 'message' as const,
    chatId,
    isGroup: chatId.endsWith('@g.us'),
    fromMe: false,
    senderPhone: chatId.endsWith('@g.us') ? '5491177770001' : chatId.replace(/@.*/, ''),
    senderName: 'Lucía Prueba',
    providerMessageId: id,
    body: `hola ${seq}`,
    timestamp: new Date(Date.now() - minutesAgo * 60_000).toISOString(),
  };
}

async function inboxSetup(label: string): Promise<{ owner: string; account: AccountRow }> {
  const u = await makeUser(label);
  const { account } = await connectWhatsapp(u.id);
  await getDb().prepare("UPDATE inbox_accounts SET status = 'connected' WHERE id = ?").run(account.id);
  const s = fakeState(`inbox-${account.id}`);
  if (s) s.connectedAt = Date.now() - 5000;
  return { owner: u.id, account: { ...account, status: 'connected' } };
}

async function linesSetup(label: string): Promise<{ ws: string; number: NumberRow }> {
  const u = await makeUser(label);
  const n = await createNumber(u.id, u.id, { provider: 'fake' });
  await connectNumber(u.id, n.id);
  const s = fakeState(n.id);
  if (s) s.connectedAt = Date.now() - 5000;
  await getDb().prepare("UPDATE groups_numbers SET status = 'connected' WHERE id = ?").run(n.id);
  return { ws: u.id, number: (await getNumberRowById(n.id))! };
}

const linesUnread = async (ws: string) => (await listChats(ws, ws)).rows.map((c) => [c.unread, c.markedUnread]);
const inboxUnread = async (owner: string) => (await listThreads(owner)).map((t) => t.unread);

describe('el webhook: las formas que manda Evolution', () => {
  it('unreadCount 0 es "leído", negativo es "no leído", positivo no es nada', () => {
    const events = parseEvolutionWebhook(
      chatsUpdate([
        { remoteJid: '5491100006101@s.whatsapp.net', unreadCount: 0 },
        { remoteJid: '120363000000006102@g.us', unreadCount: -1 },
        { remoteJid: '5491100006103@s.whatsapp.net', unreadCount: 3 },
        { remoteJid: '5491100006104@s.whatsapp.net', archived: true, unreadCount: 0 },
        { remoteJid: 'status@broadcast', unreadCount: 0 },
        { remoteJid: '5491100006105@s.whatsapp.net', unreadCount: '0' },
      ]),
    );
    expect(events).toEqual([
      { type: 'read', chatId: '5491100006101@s.whatsapp.net', read: true },
      { type: 'read', chatId: '120363000000006102@g.us', read: false },
      { type: 'archive', chatId: '5491100006104@s.whatsapp.net', archived: true },
      { type: 'read', chatId: '5491100006104@s.whatsapp.net', read: true },
    ]);
  });
});

describe('Lines', () => {
  it('leer el 1:1 en el teléfono lo deja leído; lo que llegó después sigue sin leer', async () => {
    const { ws, number } = await linesSetup('wa-pr-a');
    const jid = '5491100006201@s.whatsapp.net';
    await ingestEvents(number, [inbound(jid, 'pr-a1', 30), inbound(jid, 'pr-a2', 20), inbound(jid, 'pr-a3', 10)]);
    expect(await linesUnread(ws)).toEqual([[3, false]]);
    // El teléfono leyó hasta el segundo: queda uno.
    await ingestEvents(number, parseEvolutionWebhook(readOnPhone(jid, 'pr-a1')));
    await ingestEvents(number, parseEvolutionWebhook(readOnPhone(jid, 'pr-a2')));
    expect(await linesUnread(ws)).toEqual([[1, false]]);
    // Un recibo viejo que llega tarde no sube la cuenta.
    await ingestEvents(number, parseEvolutionWebhook(readOnPhone(jid, 'pr-a1')));
    expect(await linesUnread(ws)).toEqual([[1, false]]);
    await ingestEvents(number, parseEvolutionWebhook(readOnPhone(jid, 'pr-a3')));
    expect(await linesUnread(ws)).toEqual([[0, false]]);
  });

  it('el mismo recibo repetido no vuelve a escribir el chat', async () => {
    const { number } = await linesSetup('wa-pr-b');
    const jid = '5491100006202@s.whatsapp.net';
    await ingestEvents(number, [inbound(jid, 'pr-b1', 5)]);
    await ingestEvents(number, parseEvolutionWebhook(readOnPhone(jid, 'pr-b1')));
    const before = (await getDb().prepare('SELECT updated_at FROM groups_chats WHERE number_id = ?').get(number.id)) as { updated_at: string };
    await new Promise((r) => setTimeout(r, 5));
    const again = await ingestEvents(number, parseEvolutionWebhook(readOnPhone(jid, 'pr-b1')));
    const after = (await getDb().prepare('SELECT updated_at FROM groups_chats WHERE number_id = ?').get(number.id)) as { updated_at: string };
    expect(after.updated_at).toBe(before.updated_at);
    expect(again.ignored).toBe(1);
  });

  it('las tildes de un mensaje propio siguen andando y no tocan los no leídos', async () => {
    const { ws, number } = await linesSetup('wa-pr-c');
    const jid = '5491100006203@s.whatsapp.net';
    await ingestEvents(number, [{ ...inbound(jid, 'pr-c-out', 20), fromMe: true }, inbound(jid, 'pr-c1', 10)]);
    expect(await linesUnread(ws)).toEqual([[1, false]]);
    await ingestEvents(number, parseEvolutionWebhook({ event: 'messages.update', instance: 'zs-test', data: { keyId: 'pr-c-out', remoteJid: jid, fromMe: true, status: 'READ', instanceId: INSTANCE } }));
    expect(await linesUnread(ws)).toEqual([[1, false]]);
    const out = (await getDb().prepare("SELECT status FROM groups_messages WHERE number_id = ? AND provider_message_id = 'pr-c-out'").get(number.id)) as { status: string };
    expect(out.status).toBe('read');
  });

  it('marcar como leído o no leído en el teléfono (1:1 y grupo)', async () => {
    const { ws, number } = await linesSetup('wa-pr-d');
    const group = '120363000000006204@g.us';
    await ingestEvents(number, [inbound(group, 'pr-d1', 10), inbound(group, 'pr-d2', 5)]);
    expect(await linesUnread(ws)).toEqual([[2, false]]);
    // La cuenta que WhatsApp manda con cada mensaje no es un "leído".
    await ingestEvents(number, parseEvolutionWebhook(chatsUpdate([{ remoteJid: group, unreadCount: 2 }])));
    expect(await linesUnread(ws)).toEqual([[2, false]]);
    await ingestEvents(number, parseEvolutionWebhook(chatsUpdate([{ remoteJid: group, unreadCount: 0 }])));
    expect(await linesUnread(ws)).toEqual([[0, false]]);
    await ingestEvents(number, parseEvolutionWebhook(chatsUpdate([{ remoteJid: group, unreadCount: -1 }])));
    expect(await linesUnread(ws)).toEqual([[1, true]]);
    // Marcado a mano acá y leído en el teléfono: se va la marca.
    await ingestEvents(number, parseEvolutionWebhook(chatsUpdate([{ remoteJid: group, unreadCount: 0 }])));
    expect(await linesUnread(ws)).toEqual([[0, false]]);
    const [c] = (await listChats(ws, ws)).rows;
    await updateChat(ws, c.id, { read: false });
    expect(await linesUnread(ws)).toEqual([[1, true]]);
    await ingestEvents(number, parseEvolutionWebhook(chatsUpdate([{ remoteJid: group, unreadCount: 0 }])));
    expect(await linesUnread(ws)).toEqual([[0, false]]);
  });

  it('un aviso de un chat que no existe no crea nada', async () => {
    const { ws, number } = await linesSetup('wa-pr-e');
    const res = await ingestEvents(number, parseEvolutionWebhook(chatsUpdate([{ remoteJid: '5491100006205@s.whatsapp.net', unreadCount: 0 }])));
    expect((await listChats(ws, ws)).rows).toEqual([]);
    expect(res.ignored).toBe(1);
  });

  it('el aviso de otra línea no toca este chat', async () => {
    const a = await linesSetup('wa-pr-f1');
    const b = await linesSetup('wa-pr-f2');
    const jid = '5491100006206@s.whatsapp.net';
    await ingestEvents(a.number, [inbound(jid, 'pr-f1', 5)]);
    await ingestEvents(b.number, parseEvolutionWebhook(readOnPhone(jid, 'pr-f1')));
    await ingestEvents(b.number, parseEvolutionWebhook(chatsUpdate([{ remoteJid: jid, unreadCount: 0 }])));
    expect(await linesUnread(a.ws)).toEqual([[1, false]]);
  });
});

describe('Inbox', () => {
  it('leer el 1:1 en el teléfono lo deja leído; lo que llegó después sigue sin leer', async () => {
    const { owner, account } = await inboxSetup('wa-pr-g');
    const jid = '5491100006301@s.whatsapp.net';
    await ingestWhatsappEvents(account, [inbound(jid, 'pr-g1', 30), inbound(jid, 'pr-g2', 20), inbound(jid, 'pr-g3', 10)]);
    expect(await inboxUnread(owner)).toEqual([3]);
    await ingestWhatsappEvents(account, parseEvolutionWebhook(readOnPhone(jid, 'pr-g2')));
    expect(await inboxUnread(owner)).toEqual([1]);
    await ingestWhatsappEvents(account, parseEvolutionWebhook(readOnPhone(jid, 'pr-g1')));
    expect(await inboxUnread(owner)).toEqual([1]);
    await ingestWhatsappEvents(account, parseEvolutionWebhook(readOnPhone(jid, 'pr-g3')));
    expect(await inboxUnread(owner)).toEqual([0]);
  });

  it('las tildes de un mensaje propio no tocan los no leídos', async () => {
    const { owner, account } = await inboxSetup('wa-pr-h');
    const jid = '5491100006302@s.whatsapp.net';
    await ingestWhatsappEvents(account, [{ ...inbound(jid, 'pr-h-out', 20), fromMe: true }, inbound(jid, 'pr-h1', 10)]);
    expect(await inboxUnread(owner)).toEqual([1]);
    const read = { event: 'messages.update', instance: 'zs-test', data: { keyId: 'pr-h-out', remoteJid: jid, fromMe: true, status: 'READ', instanceId: INSTANCE } };
    await ingestWhatsappEvents(account, parseEvolutionWebhook(read));
    // Repetido (ya estaba en "leído"): tampoco.
    await ingestWhatsappEvents(account, parseEvolutionWebhook(read));
    expect(await inboxUnread(owner)).toEqual([1]);
    const out = (await getDb().prepare("SELECT status FROM inbox_messages WHERE owner_id = ? AND external_id = 'pr-h-out'").get(owner)) as { status: string };
    expect(out.status).toBe('read');
  });

  it('marcar como leído o no leído en el teléfono (grupo)', async () => {
    const { owner, account } = await inboxSetup('wa-pr-i');
    const group = '120363000000006303@g.us';
    await ingestWhatsappEvents(account, [inbound(group, 'pr-i1', 10), inbound(group, 'pr-i2', 5)]);
    expect(await inboxUnread(owner)).toEqual([2]);
    await ingestWhatsappEvents(account, parseEvolutionWebhook(chatsUpdate([{ remoteJid: group, unreadCount: 2 }])));
    expect(await inboxUnread(owner)).toEqual([2]);
    await ingestWhatsappEvents(account, parseEvolutionWebhook(chatsUpdate([{ remoteJid: group, unreadCount: 0 }])));
    expect(await inboxUnread(owner)).toEqual([0]);
    await ingestWhatsappEvents(account, parseEvolutionWebhook(chatsUpdate([{ remoteJid: group, unreadCount: -1 }])));
    expect(await inboxUnread(owner)).toEqual([1]);
  });

  it('el recibo de la cuenta de otra persona no toca esta conversación', async () => {
    const a = await inboxSetup('wa-pr-j1');
    const b = await inboxSetup('wa-pr-j2');
    const jid = '5491100006304@s.whatsapp.net';
    await ingestWhatsappEvents(a.account, [inbound(jid, 'pr-j1', 5)]);
    await ingestWhatsappEvents(b.account, parseEvolutionWebhook(readOnPhone(jid, 'pr-j1')));
    await ingestWhatsappEvents(b.account, parseEvolutionWebhook(chatsUpdate([{ remoteJid: jid, unreadCount: 0 }])));
    expect(await inboxUnread(a.owner)).toEqual([1]);
  });
});
