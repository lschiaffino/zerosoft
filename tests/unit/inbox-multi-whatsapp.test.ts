/**
 * Inbox con varios números de WhatsApp: agregar uno más (hasta el tope), vincular, desvincular y abrir un chat
 * desde un número en particular, sin tocar los otros ni los de otra persona. Datos inventados.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import { listAccounts, listThreads } from '@/lib/inbox/core';
import { MAX_WHATSAPP_ACCOUNTS } from '@/lib/inbox/types';
import { addWhatsappAccount, connectWhatsapp, disconnectWhatsapp, startWhatsappChat, whatsappAccountFor, whatsappState } from '@/lib/inbox/whatsapp';
import { inboxNewChatDirectory } from '@/lib/inbox/new-chat';
import { resetFakeProvider } from '@/lib/groups-provider-fake';
import { makeUser } from './helpers';

beforeEach(() => {
  vi.stubEnv('GROUPS_FAKE', '1');
  vi.stubEnv('INBOX_FAKE', '1');
  resetFakeProvider();
});
afterEach(() => vi.unstubAllEnvs());

async function linked(owner: string, opts: { accountId?: string; add?: boolean } = {}) {
  const { account } = await connectWhatsapp(owner, opts);
  // El falso queda conectado a los 1,5 s; acá se marca ya, como lo deja el estado.
  await getDb().prepare("UPDATE inbox_accounts SET status = 'connected', address = ? WHERE id = ?").run(`1555000${Math.floor(1000 + Math.random() * 8999)}`, account.id);
  return (await whatsappAccountFor(owner, account.id))!;
}

const was = async (owner: string) => (await listAccounts(owner)).filter((a) => a.kind === 'whatsapp');

describe('Inbox: varios números de WhatsApp', () => {
  it('agregar crea otra cuenta; sin add, sigue siendo la primera', async () => {
    const u = await makeUser('mwa-add');
    const first = await linked(u.id);
    const again = await connectWhatsapp(u.id);
    expect(again.account.id).toBe(first.id);
    const second = await linked(u.id, { add: true });
    expect(second.id).not.toBe(first.id);
    expect((await was(u.id)).map((a) => a.id)).toEqual([first.id, second.id]);
    // Cada una tiene su propio estado.
    expect((await whatsappState(second)).status).toBeTruthy();
  });

  it('una cuenta agregada y nunca vinculada se reusa; el tope corta', async () => {
    const u = await makeUser('mwa-cap');
    await linked(u.id);
    const empty = await addWhatsappAccount(u.id);
    expect(await addWhatsappAccount(u.id)).toMatchObject({ id: empty.id });
    // Vincular "otro número" usa esa cuenta vacía; después sí se crean más, hasta el tope.
    expect((await linked(u.id, { add: true })).id).toBe(empty.id);
    while ((await was(u.id)).length < MAX_WHATSAPP_ACCOUNTS) await linked(u.id, { add: true });
    expect((await was(u.id)).length).toBe(MAX_WHATSAPP_ACCOUNTS);
    await expect(addWhatsappAccount(u.id)).rejects.toMatchObject({ code: 'whatsapp_limit' });
  });

  it('desvincular un número deja conectados los otros', async () => {
    const u = await makeUser('mwa-unlink');
    const a = await linked(u.id);
    const b = await linked(u.id, { add: true });
    await disconnectWhatsapp(b);
    const after = await was(u.id);
    expect(after.find((x) => x.id === a.id)?.status).toBe('connected');
    expect(after.find((x) => x.id === b.id)?.status).toBe('disconnected');
  });

  it('un chat nuevo sale del número elegido, y el directorio es el de ese número', async () => {
    const u = await makeUser('mwa-chat');
    const a = await linked(u.id);
    const b = await linked(u.id, { add: true });
    const t = await startWhatsappChat(u.id, '+54 9 11 5555 0101', b.id);
    expect(t.account_id).toBe(b.id);
    expect((await startWhatsappChat(u.id, '+54 9 11 5555 0102')).account_id).toBe(a.id);
    const dir = await inboxNewChatDirectory(u.id, { accountId: b.id });
    expect(dir.connected).toBe(true);
    expect([...dir.frequent, ...dir.contacts].some((e) => e.chatId === t.id)).toBe(true);
    expect([...(await inboxNewChatDirectory(u.id, { accountId: a.id })).contacts].some((e) => e.chatId === t.id)).toBe(false);
  });

  it('la lista de un número trae solo sus chats; la de un número ajeno, nada', async () => {
    const u = await makeUser('mwa-list');
    const other = await makeUser('mwa-list-other');
    const a = await linked(u.id);
    const b = await linked(u.id, { add: true });
    const theirs = await linked(other.id);
    const ta = await startWhatsappChat(u.id, '+54 9 11 5555 0201', a.id);
    const tb = await startWhatsappChat(u.id, '+54 9 11 5555 0202', b.id);
    await startWhatsappChat(other.id, '+54 9 11 5555 0203', theirs.id);
    const ids = async (accountId?: string) => (await listThreads(u.id, { accountId })).map((t) => t.id);
    expect(await ids()).toEqual(expect.arrayContaining([ta.id, tb.id]));
    expect(await ids(b.id)).toEqual([tb.id]);
    expect(await ids(a.id)).toEqual([ta.id]);
    expect(await ids(theirs.id)).toEqual([]);
    // Con búsqueda también.
    expect((await listThreads(u.id, { accountId: b.id, q: '0202' })).map((t) => t.id)).toEqual([tb.id]);
    expect(await listThreads(u.id, { accountId: a.id, q: '0202' })).toEqual([]);
  });

  it('un número de otra persona es 404', async () => {
    const u = await makeUser('mwa-own');
    const other = await makeUser('mwa-other');
    const theirs = await linked(other.id);
    await linked(u.id);
    await expect(whatsappAccountFor(u.id, theirs.id)).rejects.toMatchObject({ status: 404 });
    await expect(startWhatsappChat(u.id, '+54 9 11 5555 0103', theirs.id)).rejects.toMatchObject({ status: 404 });
    await expect(connectWhatsapp(u.id, { accountId: theirs.id })).rejects.toMatchObject({ status: 404 });
  });
});
