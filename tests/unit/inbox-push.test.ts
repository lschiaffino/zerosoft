/**
 * Avisos push de Inbox (lib/inbox/push.ts): un mensaje nuevo de WhatsApp avisa a la persona dueña del chat si prendió
 * los avisos; ni el historial, ni lo que manda ella, ni un chat silenciado o un mensaje viejo. Datos inventados.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import { saveSubscription } from '@/lib/groups-push';
import { connectWhatsapp, ingestWhatsappEvents, whatsappAccountFor } from '@/lib/inbox/whatsapp';
import { inboxPushOn, notifyInboxMessage, PUSH_FRESH_MS, setInboxPush } from '@/lib/inbox/push';
import { resetFakeProvider } from '@/lib/groups-provider-fake';
import { makeUser } from './helpers';

beforeEach(() => {
  vi.stubEnv('GROUPS_FAKE', '1');
  vi.stubEnv('INBOX_FAKE', '1');
  vi.stubEnv('GROUPS_PUSH_FAKE', '1');
  resetFakeProvider();
});
afterEach(() => vi.unstubAllEnvs());

async function setup(label: string) {
  const u = await makeUser(label);
  const { account } = await connectWhatsapp(u.id);
  await getDb().prepare("UPDATE inbox_accounts SET status = 'connected', address = '15550009999' WHERE id = ?").run(account.id);
  await saveSubscription(u.id, u.id, { endpoint: `http://push.test/${label}-${Math.random().toString(36).slice(2)}` });
  return { owner: u.id, account: (await whatsappAccountFor(u.id, account.id))! };
}

const pushes = async (owner: string) =>
  (await getDb().prepare("SELECT title, body, url FROM groups_notifications WHERE person_id = ? AND url LIKE '/app/inbox%'").all(owner)) as Array<{ title: string; body: string; url: string }>;

function message(over: Record<string, unknown> = {}) {
  const p = `1555${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;
  return { type: 'message', chatId: `${p}@s.whatsapp.net`, isGroup: false, fromMe: false, senderPhone: p, senderName: 'Cliente Prueba', providerMessageId: `push-${Math.random()}`, body: 'hola, una consulta', timestamp: new Date().toISOString(), ...over } as never;
}

describe('Inbox: avisos push de mensajes nuevos', () => {
  it('apagados por defecto: no avisa', async () => {
    const { owner, account } = await setup('ipush-off');
    expect(await inboxPushOn(owner)).toBe(false);
    await ingestWhatsappEvents(account, [message()]);
    expect(await pushes(owner)).toEqual([]);
  });

  it('prendidos: un mensaje nuevo avisa con el nombre del chat y el texto, y abre ese chat', async () => {
    const { owner, account } = await setup('ipush-on');
    await setInboxPush(owner, true);
    await ingestWhatsappEvents(account, [message()]);
    const list = await pushes(owner);
    expect(list).toHaveLength(1);
    expect(list[0].title).toBe('Cliente Prueba');
    expect(list[0].body).toBe('hola, una consulta');
    const t = (await getDb().prepare('SELECT id FROM inbox_threads WHERE account_id = ?').get(account.id)) as { id: string };
    expect(list[0].url).toBe(`/app/inbox?t=${t.id}`);
  });

  it('no avisan: lo que mando yo, el historial y un mensaje viejo', async () => {
    const { owner, account } = await setup('ipush-skip');
    await setInboxPush(owner, true);
    await ingestWhatsappEvents(account, [message({ fromMe: true, senderPhone: '', senderName: '' })]);
    await ingestWhatsappEvents(account, [message()], { history: true });
    await ingestWhatsappEvents(account, [message({ timestamp: new Date(Date.now() - PUSH_FRESH_MS - 60_000).toISOString() })]);
    expect(await pushes(owner)).toEqual([]);
  });

  it('un chat silenciado no avisa; uno ajeno tampoco', async () => {
    const { owner, account } = await setup('ipush-muted');
    const other = await setup('ipush-other');
    await setInboxPush(owner, true);
    await ingestWhatsappEvents(account, [message()]);
    const t = (await getDb().prepare('SELECT id FROM inbox_threads WHERE account_id = ?').get(account.id)) as { id: string };
    await getDb().prepare('UPDATE inbox_threads SET muted_until = ? WHERE id = ?').run(new Date(Date.now() + 3_600_000).toISOString(), t.id);
    await getDb().prepare('DELETE FROM groups_notifications WHERE person_id = ?').run(owner);
    expect(await notifyInboxMessage(owner, { threadId: t.id, sentAt: new Date().toISOString(), body: 'otra' })).toBe(0);
    // El chat de otra persona no le avisa a esta.
    await ingestWhatsappEvents(other.account, [message()]);
    const theirChat = (await getDb().prepare('SELECT id FROM inbox_threads WHERE account_id = ?').get(other.account.id)) as { id: string };
    expect(await notifyInboxMessage(owner, { threadId: theirChat.id, sentAt: new Date().toISOString(), body: 'x' })).toBe(0);
    expect(await pushes(owner)).toEqual([]);
  });

  it('una foto sin texto lleva su ícono; en un grupo, quién la mandó', async () => {
    const { owner, account } = await setup('ipush-kind');
    await setInboxPush(owner, true);
    await ingestWhatsappEvents(account, [message()]);
    const t = (await getDb().prepare('SELECT id FROM inbox_threads WHERE account_id = ?').get(account.id)) as { id: string };
    await getDb().prepare('DELETE FROM groups_notifications WHERE person_id = ?').run(owner);
    await notifyInboxMessage(owner, { threadId: t.id, sentAt: new Date().toISOString(), body: '', kind: 'image' });
    expect((await pushes(owner))[0].body).toBe('📷');
    await getDb().prepare("UPDATE inbox_threads SET kind = 'group' WHERE id = ?").run(t.id);
    await getDb().prepare('DELETE FROM groups_notifications WHERE person_id = ?').run(owner);
    await notifyInboxMessage(owner, { threadId: t.id, sentAt: new Date().toISOString(), body: 'buenas', sender: 'Ana' });
    expect((await pushes(owner))[0].body).toBe('Ana: buenas');
  });

  it('un grupo silenciado avisa solo si te mencionan o te responden, como WhatsApp', async () => {
    const { owner, account } = await setup('ipush-ping');
    await setInboxPush(owner, true);
    const group = `120363${Math.floor(1e8 + Math.random() * 9e8)}@g.us`;
    const ana = `1555${Math.floor(1_000_000 + Math.random() * 8_999_999)}`;
    const inGroup = (over: Record<string, unknown> = {}) => message({ chatId: group, isGroup: true, chatName: 'Equipo de prueba', senderName: 'Ana', senderPhone: ana, ...over });
    // Un mensaje mío en el grupo (para responderle) y el grupo silenciado.
    await ingestWhatsappEvents(account, [inGroup({ fromMe: true, senderPhone: '', senderName: '', providerMessageId: 'ping-mine', body: 'les paso el link' })]);
    const t = (await getDb().prepare("SELECT id FROM inbox_threads WHERE account_id = ? AND kind = 'group'").get(account.id)) as { id: string };
    await getDb().prepare('UPDATE inbox_threads SET muted_until = ? WHERE id = ?').run(new Date(Date.now() + 3_600_000).toISOString(), t.id);
    await getDb().prepare('DELETE FROM groups_notifications WHERE person_id = ?').run(owner);

    // Sin mención ni respuesta, o mencionando a otro: nada.
    await ingestWhatsappEvents(account, [inGroup({ body: 'buen día a todos' })]);
    await ingestWhatsappEvents(account, [inGroup({ body: '@15550001111 fijate', mentions: ['15550001111'] })]);
    // Responder a un mensaje que no es mío tampoco.
    await ingestWhatsappEvents(account, [inGroup({ body: 'sí', replyToProviderId: 'nadie' })]);
    expect(await pushes(owner)).toEqual([]);

    // Una mención a la cuenta avisa aunque esté silenciado.
    await ingestWhatsappEvents(account, [inGroup({ body: '@15550009999 lo ves?', mentions: ['15550009999'] })]);
    expect((await pushes(owner)).map((p) => p.body)).toEqual(['Ana: @15550009999 lo ves?']);
    // Una respuesta a un mensaje mío también.
    await ingestWhatsappEvents(account, [inGroup({ body: 'gracias', replyToProviderId: 'ping-mine' })]);
    expect(await pushes(owner)).toHaveLength(2);

    // Si también silenciaste el chat uno a uno con quien te menciona, no avisa (como WhatsApp).
    await ingestWhatsappEvents(account, [message({ chatId: `${ana}@s.whatsapp.net`, senderPhone: ana, senderName: 'Ana' })]);
    await getDb().prepare("UPDATE inbox_threads SET muted_until = ? WHERE account_id = ? AND kind = 'dm' AND handle = ?").run(new Date(Date.now() + 3_600_000).toISOString(), account.id, ana);
    await getDb().prepare('DELETE FROM groups_notifications WHERE person_id = ?').run(owner);
    await ingestWhatsappEvents(account, [inGroup({ body: '@15550009999 otra', mentions: ['15550009999'] })]);
    expect(await pushes(owner)).toEqual([]);
  });

  it('un 1:1 silenciado no avisa aunque te responda', async () => {
    const { owner, account } = await setup('ipush-dm-reply');
    await setInboxPush(owner, true);
    const dm = message();
    const chatId = (dm as unknown as { chatId: string }).chatId;
    await ingestWhatsappEvents(account, [message({ chatId, fromMe: true, senderPhone: '', senderName: '', providerMessageId: 'dm-mine' })]);
    const t = (await getDb().prepare('SELECT id FROM inbox_threads WHERE account_id = ?').get(account.id)) as { id: string };
    await getDb().prepare('UPDATE inbox_threads SET muted_until = ? WHERE id = ?').run(new Date(Date.now() + 3_600_000).toISOString(), t.id);
    await ingestWhatsappEvents(account, [message({ chatId, replyToProviderId: 'dm-mine', mentions: ['15550009999'] })]);
    expect(await pushes(owner)).toEqual([]);
  });
});
