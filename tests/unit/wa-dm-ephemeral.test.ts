/**
 * Mensajes temporales en chats 1:1 de WhatsApp, en Lines y en Inbox: prenderlos y apagarlos sale a WhatsApp (el
 * pedido a Evolution, parche 0030) y deja el aviso; lo que llega con contextInfo.expiration y lo que sale desde acá
 * con el temporizador prendido se guarda con su vencimiento, y el cron lo borra (los destacados se quedan). Con el
 * WhatsApp falso y datos inventados.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import { ProviderError, type FetchLike } from '@/lib/groups-provider';
import { evolutionMessageEvents, evolutionProvider } from '@/lib/groups-provider-bridge';
import { fakeChatEphemeral, resetFakeProvider } from '@/lib/groups-provider-fake';
import { connectNumber, createNumber, getNumberRowById, ingestEvents, insertMessage, sendMessage, upsertChat } from '@/lib/groups';
import { updateGroupSettings } from '@/lib/groups-org';
import { listThreads } from '@/lib/inbox/core';
import { connectWhatsapp, ingestWhatsappEvents } from '@/lib/inbox/whatsapp';
import { sendWaMessage } from '@/lib/inbox/wa-actions';
import { parseThreadInfo } from '@/lib/inbox/wa-meta';
import { cleanExpiration, expiryAt, nearestEphemeral, purgeExpiredMessages } from '@/lib/wa-ephemeral';
import { makeUser } from './helpers';

const session = vi.hoisted(() => ({ user: null as null | Record<string, unknown> }));
vi.mock('@/lib/session', async (orig) => ({ ...((await orig()) as object), getCurrentUser: async () => session.user }));

const inboxRoute = await import('@/lib/routes/inbox/threads/[id]/wa/route');

beforeEach(() => {
  vi.stubEnv('GROUPS_FAKE', '1');
  vi.stubEnv('INBOX_FAKE', '1');
  vi.stubEnv('RATE_LIMIT_DISABLED', 'true');
  resetFakeProvider();
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
});
afterEach(() => {
  session.user = null;
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

type FakeState = { connectedAt: number | null };
const fake = (id: string) => (globalThis as unknown as { __groupsFake: Map<string, FakeState> }).__groupsFake.get(id);
const post = (body: unknown) => new Request('http://x/api', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const DAY = 86_400;
const WEEK = 604_800;

describe('cuentas', () => {
  it('la duración más cercana de WhatsApp, una duración válida y el vencimiento desde que se mandó', () => {
    expect(nearestEphemeral(0)).toBe(0);
    expect(nearestEphemeral(90_000)).toBe(DAY);
    expect(nearestEphemeral(5_000_000)).toBe(7_776_000);
    expect(nearestEphemeral(Number.NaN)).toBe(0);
    expect(cleanExpiration('604800')).toBe(WEEK);
    expect(cleanExpiration(-5)).toBe(0);
    expect(cleanExpiration(10 ** 9)).toBe(0);
    expect(expiryAt('2027-01-01T00:00:00.000Z', DAY)).toBe('2027-01-02T00:00:00.000Z');
    expect(expiryAt('2027-01-01T00:00:00.000Z', 0)).toBeUndefined();
  });
});

describe('Evolution', () => {
  function mockFetch(status = 201) {
    const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
    const f: FetchLike = async (url, init = {}) => {
      calls.push({ url, body: typeof init.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : {} });
      return new Response(JSON.stringify(status < 300 ? { success: true } : { error: 'Not Found' }), { status, headers: { 'content-type': 'application/json' } });
    };
    return { f, calls };
  }

  it('el temporizador de un 1:1 va a /chat/toggleEphemeral; sin el parche (404) es unsupported', async () => {
    const { f, calls } = mockFetch();
    const p = evolutionProvider({ baseUrl: 'https://evo.example.com', apiKey: 'k', session: 'inst' }, { fetch: f });
    await p.setChatEphemeral!('5491100000002@s.whatsapp.net', WEEK);
    expect(calls[0].url).toContain('/chat/toggleEphemeral/inst');
    expect(calls[0].body).toEqual({ number: '5491100000002@s.whatsapp.net', expiration: WEEK });
    const old = evolutionProvider({ baseUrl: 'https://evo.example.com', apiKey: 'k', session: 'inst' }, { fetch: mockFetch(404).f });
    await expect(old.setChatEphemeral!('5491100000002@s.whatsapp.net', DAY)).rejects.toMatchObject({ code: 'unsupported' } satisfies Partial<ProviderError>);
  });

  it('lo que llega con contextInfo.expiration trae en cuánto desaparece', () => {
    const [ev] = evolutionMessageEvents({
      key: { id: 'EPH-1', remoteJid: '5491100000000@s.whatsapp.net', fromMe: false },
      messageTimestamp: 1_700_000_000,
      message: { conversation: 'se va' },
      contextInfo: { expiration: DAY },
    });
    expect(ev).toMatchObject({ type: 'message', expiresIn: DAY });
    const [plain] = evolutionMessageEvents({
      key: { id: 'EPH-2', remoteJid: '5491100000000@s.whatsapp.net', fromMe: false },
      messageTimestamp: 1_700_000_000,
      message: { extendedTextMessage: { text: 'se queda', contextInfo: {} } },
    });
    expect(plain).not.toHaveProperty('expiresIn');
  });
});

describe('Lines', () => {
  async function setup(label: string) {
    const user = await makeUser(label);
    const n = await createNumber(user.id, user.id, { provider: 'fake' });
    await connectNumber(user.id, n.id);
    const s = fake(n.id);
    if (s) s.connectedAt = Date.now() - 5000;
    const row = (await getNumberRowById(n.id))!;
    const stamp = `${Date.now()}${Math.floor(Math.random() * 1000)}`.slice(-9);
    const chat = await upsertChat({ id: row.id, user_id: user.id }, { providerChatId: `54911${stamp}@s.whatsapp.net`, kind: 'dm', name: 'Ana Test' }, { silent: true });
    return { user, row, chat };
  }

  it('prenderlos sale a WhatsApp, queda en el chat con su aviso y lo que se manda después vence', async () => {
    const { user, row, chat } = await setup('lines-dm-eph');
    const dto = await updateGroupSettings(user.id, chat.id, { ephemeral: WEEK });
    expect(dto.ephemeral).toBe(WEEK);
    expect(fakeChatEphemeral(row.id, chat.provider_chat_id)).toBe(WEEK);
    const notice = (await getDb().prepare("SELECT meta FROM groups_messages WHERE chat_id = ? AND direction = 'system'").all(chat.id)) as Array<{ meta: string }>;
    expect(notice.map((n) => JSON.parse(n.meta).sys)).toEqual([{ t: 'ephemeral', by: { p: 'me' }, v: WEEK }]);
    // Lo mismo otra vez no sale ni repite el aviso.
    await updateGroupSettings(user.id, chat.id, { ephemeral: WEEK });
    expect(((await getDb().prepare("SELECT COUNT(*) AS n FROM groups_messages WHERE chat_id = ? AND direction = 'system'").get(chat.id)) as { n: number }).n).toBe(1);

    const before = Date.now();
    const sent = await sendMessage(user.id, user.id, chat.id, { body: 'hasta la semana' });
    const stored = (await getDb().prepare('SELECT expires_at FROM groups_messages WHERE id = ?').get(sent.id)) as { expires_at: string | null };
    const left = Date.parse(stored.expires_at!) - before;
    expect(left).toBeGreaterThan(WEEK * 1000 - 60_000);
    expect(left).toBeLessThanOrEqual(WEEK * 1000 + 60_000);

    // Apagarlos: lo nuevo ya no vence.
    await updateGroupSettings(user.id, chat.id, { ephemeral: 0 });
    const kept = await sendMessage(user.id, user.id, chat.id, { body: 'este se queda' });
    expect(((await getDb().prepare('SELECT expires_at FROM groups_messages WHERE id = ?').get(kept.id)) as { expires_at: string | null }).expires_at).toBeNull();
  });

  it('una duración que WhatsApp no tiene, o ajustes de grupo en un 1:1, no pasan', async () => {
    const { user, chat } = await setup('lines-dm-eph-bad');
    await expect(updateGroupSettings(user.id, chat.id, { ephemeral: 3600 })).rejects.toMatchObject({ code: 'invalid_ephemeral' });
    await expect(updateGroupSettings(user.id, chat.id, { announce: true })).rejects.toMatchObject({ code: 'invalid_input' });
  });

  it('lo que llega con vencimiento se borra al vencer; lo destacado y lo que no vence se quedan', async () => {
    const { user, row, chat } = await setup('lines-dm-eph-purge');
    const old = new Date(Date.now() - 2 * DAY * 1000).toISOString();
    await ingestEvents(row, [
      { type: 'message', chatId: chat.provider_chat_id, isGroup: false, fromMe: false, senderPhone: '5491100000000', senderName: 'Ana', providerMessageId: `LX-1-${chat.id}`, body: 'vencido', timestamp: old, expiresIn: DAY },
      { type: 'message', chatId: chat.provider_chat_id, isGroup: false, fromMe: false, senderPhone: '5491100000000', senderName: 'Ana', providerMessageId: `LX-2-${chat.id}`, body: 'todavía no', expiresIn: WEEK },
      { type: 'message', chatId: chat.provider_chat_id, isGroup: false, fromMe: false, senderPhone: '5491100000000', senderName: 'Ana', providerMessageId: `LX-3-${chat.id}`, body: 'normal', timestamp: old },
    ]);
    await insertMessage({ ws: user.id, chatId: chat.id, numberId: row.id, providerMessageId: `LX-4-${chat.id}`, direction: 'in', body: 'destacado', status: 'received', createdAt: old, meta: { starred: true }, expiresAt: old });
    await purgeExpiredMessages();
    const bodies = ((await getDb().prepare("SELECT body FROM groups_messages WHERE chat_id = ? AND direction = 'in' ORDER BY body").all(chat.id)) as Array<{ body: string }>).map((r) => r.body);
    expect(bodies).toEqual(['destacado', 'normal', 'todavía no']);
  });
});

describe('Inbox', () => {
  async function setup(label: string) {
    const u = await makeUser(label);
    const { account } = await connectWhatsapp(u.id);
    await getDb().prepare("UPDATE inbox_accounts SET status = 'connected' WHERE id = ?").run(account.id);
    const s = fake(`inbox-${account.id}`);
    if (s) s.connectedAt = Date.now() - 5000;
    const phone = `1555${Math.floor(Math.random() * 1e7)}`.padEnd(11, '0');
    await ingestWhatsappEvents({ ...account, status: 'connected' }, [
      { type: 'message', chatId: `${phone}@s.whatsapp.net`, isGroup: false, fromMe: false, senderPhone: phone, senderName: 'Ana Prueba', providerMessageId: `IB-0-${phone}`, body: 'hola', timestamp: new Date().toISOString() },
    ]);
    const thread = (await listThreads(u.id, { view: 'whatsapp' })).find((t) => t.handle === phone)!;
    session.user = { ...u, role: 'owner', apps: '*' };
    return { u, account: { ...account, status: 'connected' as const }, thread, phone };
  }

  it('desde la info del chat: sale a WhatsApp, queda guardado con su aviso y lo que sale después vence', async () => {
    const { u, account, thread, phone } = await setup('ib-dm-eph');
    const res = await inboxRoute.POST(post({ action: 'ephemeral', ephemeral: DAY }), ctx(thread.id));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ephemeral: DAY });
    expect(fakeChatEphemeral(`inbox-${account.id}`, `${phone}@s.whatsapp.net`)).toBe(DAY);
    const row = (await getDb().prepare('SELECT info FROM inbox_threads WHERE id = ?').get(thread.id)) as { info: string };
    expect(parseThreadInfo(row.info).ephemeral).toBe(DAY);
    const sys = (await getDb().prepare("SELECT meta FROM inbox_messages WHERE thread_id = ? AND media_type = 'system'").all(thread.id)) as Array<{ meta: string }>;
    expect(sys.map((m) => JSON.parse(m.meta).sys)).toEqual([{ t: 'ephemeral', by: { p: 'me' }, v: DAY }]);

    await sendWaMessage(u.id, thread.id, 'mañana no está');
    const out = (await getDb().prepare("SELECT expires_at FROM inbox_messages WHERE thread_id = ? AND from_me = 1 AND body = 'mañana no está'").get(thread.id)) as { expires_at: string | null };
    expect(Date.parse(out.expires_at!) - Date.now()).toBeGreaterThan(DAY * 1000 - 60_000);

    expect((await inboxRoute.POST(post({ action: 'ephemeral', ephemeral: 3600 }), ctx(thread.id))).status).toBe(400);
    const other = await makeUser('ib-dm-eph-other');
    session.user = { ...other, role: 'owner', apps: '*' };
    expect((await inboxRoute.POST(post({ action: 'ephemeral', ephemeral: 0 }), ctx(thread.id))).status).toBe(404);
  });

  it('lo que llega con vencimiento se borra al vencer', async () => {
    const { u, account, thread, phone } = await setup('ib-dm-eph-purge');
    const old = new Date(Date.now() - 2 * DAY * 1000).toISOString();
    await ingestWhatsappEvents(account, [
      { type: 'message', chatId: `${phone}@s.whatsapp.net`, isGroup: false, fromMe: false, senderPhone: phone, senderName: 'Ana Prueba', providerMessageId: `IB-1-${phone}`, body: 'vencido', timestamp: old, expiresIn: DAY },
      { type: 'message', chatId: `${phone}@s.whatsapp.net`, isGroup: false, fromMe: false, senderPhone: phone, senderName: 'Ana Prueba', providerMessageId: `IB-2-${phone}`, body: 'todavía no', timestamp: new Date().toISOString(), expiresIn: WEEK },
    ]);
    await purgeExpiredMessages();
    const bodies = ((await getDb().prepare('SELECT body FROM inbox_messages WHERE thread_id = ? ORDER BY body').all(thread.id)) as Array<{ body: string }>).map((r) => r.body);
    expect(bodies).toEqual(['hola', 'todavía no']);
    expect(u.id).toBeTruthy();
  });
});
