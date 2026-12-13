/**
 * Inbox, boletines y bloqueo (lib/inbox/subscriptions.ts): la vista Boletines junta los correos de listas y "Por
 * responder" los deja afuera; la lista de suscripciones agrupa por remitente con la baja pedida y lo que llegó después;
 * bloquear manda sus hilos a Hecho y lo nuevo llega directo a Hecho y leído. Solo la dueña: la ruta no deja ver ni
 * bloquear nada de otra persona. Gmail de prueba (INBOX_FAKE=1), que después de la baja del banco manda otro aviso y,
 * si se lo bloqueó, uno más. Datos inventados.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import { getAccount, getThread, inboxCounts, listThreads } from '@/lib/inbox/core';
import { connectFakeGmail, syncGmail } from '@/lib/inbox/gmail';
import { subscriptionOpSchema } from '@/lib/inbox/schemas';
import { blockSender, isSenderBlocked, listSubscriptions, normalizeSender, unblockSender } from '@/lib/inbox/subscriptions';
import { unsubscribeFromList } from '@/lib/inbox/unsubscribe';
import { asMember, asOwner, workspaceWithMember, type AccessWorkspace } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as unknown }));
vi.mock('@/lib/session', async (original) => ({
  ...(await original<typeof import('@/lib/session')>()),
  getCurrentUser: async () => session.user,
}));

const BANK = 'avisos@banco.example.test';

async function threadOf(owner: string, accountId: string, externalId: string): Promise<{ id: string; done_at: string | null; unread: number }> {
  return (await getDb().prepare('SELECT id, done_at, unread FROM inbox_threads WHERE owner_id = ? AND account_id = ? AND external_id = ?').get(owner, accountId, externalId)) as { id: string; done_at: string | null; unread: number };
}

async function firstMessage(threadId: string): Promise<string> {
  return ((await getDb().prepare('SELECT id FROM inbox_messages WHERE thread_id = ? AND from_me = 0 ORDER BY sent_at LIMIT 1').get(threadId)) as { id: string }).id;
}

describe('remitentes', () => {
  it('una dirección en minúsculas, o nada', () => {
    expect(normalizeSender('  Avisos@Banco.Example.Test ')).toBe(BANK);
    expect(normalizeSender('no-es-correo')).toBe('');
    expect(normalizeSender('a@b')).toBe('');
    expect(normalizeSender(42)).toBe('');
    expect(normalizeSender(`${'x'.repeat(250)}@a.test`)).toBe('');
  });

  it('el esquema de la ruta', () => {
    expect(subscriptionOpSchema.safeParse({ op: 'block', handle: BANK }).success).toBe(true);
    expect(subscriptionOpSchema.safeParse({ op: 'delete', handle: BANK }).success).toBe(false);
    expect(subscriptionOpSchema.safeParse({ op: 'block' }).success).toBe(false);
  });
});

describe('Gmail de prueba', () => {
  let w: AccessWorkspace;
  let accountId = '';
  let bankId = '';
  const sync = async () => syncGmail(await getAccount(w.member.id, accountId));

  beforeEach(() => vi.stubEnv('INBOX_FAKE', '1'));
  afterEach(() => {
    vi.unstubAllEnvs();
    session.user = null;
  });

  beforeAll(async () => {
    vi.stubEnv('INBOX_FAKE', '1');
    w = await workspaceWithMember('ib-subs');
    accountId = (await connectFakeGmail(w.member.id)).id;
    await syncGmail(await getAccount(w.member.id, accountId));
    bankId = (await threadOf(w.member.id, accountId, 'fake-t2')).id;
    vi.unstubAllEnvs();
  });

  it('Boletines tiene al banco y Por responder no; un correo de una persona, al revés', async () => {
    const news = (await listThreads(w.member.id, { view: 'newsletters' })).map((t) => t.id);
    const reply = (await listThreads(w.member.id, { view: 'reply' })).map((t) => t.id);
    const martin = (await threadOf(w.member.id, accountId, 'fake-t3')).id;
    expect(news).toEqual([bankId]);
    expect(reply).not.toContain(bankId);
    expect(reply).toContain(martin);
    // El contador de Por responder cuenta lo mismo que la vista.
    expect((await inboxCounts(w.member.id)).reply).toBe(reply.length);
  });

  it('la lista: el banco con su forma de baja, sin pedir todavía', async () => {
    const list = await listSubscriptions(w.member.id);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ handle: BANK, name: 'Banco', count: 1, threadId: bankId, method: 'oneclick', after: 0, blocked: false });
    expect(list[0].unsubAt).toBeUndefined();
    // Otra persona del workspace no ve nada de esto.
    expect(await listSubscriptions(w.owner.id)).toEqual([]);
  });

  it('la ruta: sin sesión 401; otra persona no puede bloquear a quien no le escribió', async () => {
    const { GET, POST } = await import('@/app/api/inbox/subscriptions/route');
    const post = (body: unknown) => POST(new Request('http://localhost/api/inbox/subscriptions', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }));
    session.user = null;
    expect((await GET()).status).toBe(401);
    expect((await post({ op: 'block', handle: BANK })).status).toBe(401);
    for (const user of [asOwner(w.owner), asOwner(w.stranger), asMember(w.owner, w.friend)]) {
      session.user = user;
      expect(await (await GET()).json()).toEqual({ subscriptions: [] });
      expect((await post({ op: 'block', handle: BANK })).status).toBe(404);
    }
    expect(await isSenderBlocked(w.member.id, BANK)).toBe(false);
    session.user = asMember(w.owner, w.member);
    expect((await post({ op: 'block', handle: 'no-es-correo' })).status).toBe(400);
    const mine = await (await GET()).json();
    expect(mine.subscriptions.map((s: { handle: string }) => s.handle)).toEqual([BANK]);
  });

  it('sigue escribiendo después de la baja; bloquear lo manda a Hecho y lo nuevo llega a Hecho y leído', async () => {
    await unsubscribeFromList(w.member.id, await firstMessage(bankId));
    // El banco manda otro aviso: vuelve a la bandeja y la lista dice que llegó uno después de la baja.
    await sync();
    let bank = await threadOf(w.member.id, accountId, 'fake-t2');
    expect(bank.done_at).toBeNull();
    let [s] = await listSubscriptions(w.member.id);
    expect(s).toMatchObject({ handle: BANK, count: 2, after: 1, blocked: false, unsubAt: expect.any(String) });
    expect((await getThread(w.member.id, bankId)).blocked).toBeUndefined();

    const r = await blockSender(w.member.id, 'Avisos@Banco.Example.Test');
    expect(r).toEqual({ handle: BANK, threadIds: [bankId] });
    bank = await threadOf(w.member.id, accountId, 'fake-t2');
    expect(bank.done_at).not.toBeNull();
    expect(bank.unread).toBe(0);
    expect((await getThread(w.member.id, bankId)).blocked).toBe(true);
    [s] = await listSubscriptions(w.member.id);
    expect(s.blocked).toBe(true);
    // Bloquear otra vez no rompe nada (ya no queda nada en la bandeja).
    expect((await blockSender(w.member.id, BANK)).threadIds).toEqual([]);

    // Un aviso más del banco bloqueado: se guarda, pero el hilo sigue en Hecho y leído.
    await sync();
    const count = (await getDb().prepare('SELECT COUNT(*) AS n FROM inbox_messages WHERE thread_id = ?').get(bankId)) as { n: number };
    expect(Number(count.n)).toBe(3);
    bank = await threadOf(w.member.id, accountId, 'fake-t2');
    expect(bank.done_at).not.toBeNull();
    expect(bank.unread).toBe(0);
    expect((await listThreads(w.member.id, { view: 'inbox' })).map((t) => t.id)).not.toContain(bankId);

    // Desbloquear: deja de estar bloqueado; lo que está en Hecho queda ahí.
    await unblockSender(w.member.id, BANK);
    expect(await isSenderBlocked(w.member.id, BANK)).toBe(false);
    expect((await threadOf(w.member.id, accountId, 'fake-t2')).done_at).not.toBeNull();
    [s] = await listSubscriptions(w.member.id);
    expect(s).toMatchObject({ blocked: false, after: 2 });
  });
});
