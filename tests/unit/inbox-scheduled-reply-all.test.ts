/**
 * Inbox, respuesta de correo programada: recuerda si va a todos o solo a quien escribió (inbox_scheduled.reply_all),
 * lo respeta al salir, lo conserva al editarla y lo muestra en la lista. En WhatsApp no aplica. Gmail de prueba;
 * datos inventados.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import { createAccount, getAccount, listScheduled, upsertThread } from '@/lib/inbox/core';
import { connectFakeGmail, fakeGmailSent, syncGmail } from '@/lib/inbox/gmail';
import { createBatch, replaceBatch } from '@/lib/inbox/schedule';
import { scheduledCreateSchema, scheduledReplaceSchema } from '@/lib/inbox/schemas';
import { sendScheduled } from '@/lib/inbox/send';
import { asMember, workspaceWithMember, type AccessWorkspace } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as unknown }));
vi.mock('@/lib/session', async (original) => ({
  ...(await original<typeof import('@/lib/session')>()),
  getCurrentUser: async () => session.user,
}));

const inAnHour = () => new Date(Date.now() + 3_600_000).toISOString();

describe('respuesta programada: a todos o solo a quien escribió', () => {
  let w: AccessWorkspace;
  let threadId = '';
  let waThreadId = '';
  let sender = '';

  beforeEach(() => vi.stubEnv('INBOX_FAKE', '1'));
  afterEach(() => {
    vi.unstubAllEnvs();
    session.user = null;
  });

  beforeAll(async () => {
    vi.stubEnv('INBOX_FAKE', '1');
    w = await workspaceWithMember('ib-sched-reply-all');
    const created = await connectFakeGmail(w.member.id);
    await syncGmail(await getAccount(w.member.id, created.id));
    threadId = ((await getDb().prepare("SELECT id FROM inbox_threads WHERE owner_id = ? AND account_id = ? AND external_id = 'fake-t1'").get(w.member.id, created.id)) as { id: string }).id;
    // El último correo llegó a mí y a Bruno, con copia a Carla.
    await getDb()
      .prepare('UPDATE inbox_messages SET email_to = ?, email_cc = ? WHERE id = (SELECT id FROM inbox_messages WHERE thread_id = ? ORDER BY sent_at DESC LIMIT 1)')
      .run(`${created.address}, Bruno <bruno@example.test>`, 'carla@example.test', threadId);
    sender = ((await getDb().prepare('SELECT sender_handle FROM inbox_messages WHERE thread_id = ? ORDER BY sent_at DESC LIMIT 1').get(threadId)) as { sender_handle: string }).sender_handle.toLowerCase();
    const wa = await createAccount(w.member.id, { kind: 'whatsapp', provider: 'fake', label: 'WhatsApp' });
    waThreadId = (await upsertThread(wa, { externalId: '15550009002@s.whatsapp.net', kind: 'dm', handle: '15550009002' })).id;
    vi.unstubAllEnvs();
  });

  /** Lo que salió de mí en el hilo se borra: el último correo vuelve a ser el que llegó (a todos, con copia). */
  const resetThread = () => getDb().prepare('DELETE FROM inbox_messages WHERE thread_id = ? AND from_me = 1').run(threadId);

  it('los esquemas aceptan replyAll al programar y al editar', () => {
    expect(scheduledCreateSchema.parse({ threadId: 'x', sendAt: inAnHour(), parts: [{ body: 'a' }], replyAll: false })).toMatchObject({ replyAll: false });
    expect(scheduledReplaceSchema.parse({ sendAt: inAnHour(), parts: [{ body: 'a' }], replyAll: false }).replyAll).toBe(false);
  });

  it('solo a quien escribió: se guarda, se ve en la lista, se conserva al editar y sale sin los demás', async () => {
    await resetThread();
    const [s] = await createBatch(w.member.id, { threadId, sendAt: inAnHour(), parts: [{ body: 'Solo a vos, más tarde' }], replyAll: false });
    expect(s.replyAll).toBe(false);
    // Editar el texto no cambia a quién va.
    const [edited] = await replaceBatch(w.member.id, s.id, { sendAt: inAnHour(), parts: [{ body: 'Solo a vos, editado' }] });
    expect(edited.replyAll).toBe(false);
    expect((await listScheduled(w.member.id, threadId)).find((x) => x.id === edited.id)?.replyAll).toBe(false);
    expect(await sendScheduled(edited.id, new Date(), true)).toBe('sent');
    const sent = fakeGmailSent().at(-1)!;
    expect(sent.text).toContain('Solo a vos, editado');
    expect(sent.to).toBe(sender);
    expect(sent.cc).toBeUndefined();
  });

  it('por defecto, a todos (como antes); editar puede pasarla a solo quien escribió', async () => {
    await resetThread();
    const [s] = await createBatch(w.member.id, { threadId, sendAt: inAnHour(), parts: [{ body: 'Para todos, más tarde' }] });
    expect(s.replyAll).toBe(true);
    expect(await sendScheduled(s.id, new Date(), true)).toBe('sent');
    expect(fakeGmailSent().at(-1)).toMatchObject({ to: `${sender}, bruno@example.test`, cc: 'carla@example.test' });

    await resetThread();
    const [t] = await createBatch(w.member.id, { threadId, sendAt: inAnHour(), parts: [{ body: 'Cambia' }] });
    const [u] = await replaceBatch(w.member.id, t.id, { sendAt: inAnHour(), parts: [{ body: 'Cambia' }], replyAll: false });
    expect(u.replyAll).toBe(false);
  });

  it('por la ruta: la dueña programa solo al remitente; en WhatsApp no aplica', async () => {
    const { POST } = await import('@/app/api/inbox/scheduled/route');
    session.user = asMember(w.owner, w.member);
    const call = (json: unknown) => POST(new Request('http://localhost/api/inbox/scheduled', { method: 'POST', body: JSON.stringify(json), headers: { 'content-type': 'application/json' } }));
    const res = await call({ threadId, sendAt: inAnHour(), parts: [{ body: 'Por la ruta' }], replyAll: false });
    expect(res.status).toBe(201);
    expect(((await res.json()) as { scheduled: Array<{ replyAll?: boolean }> }).scheduled[0].replyAll).toBe(false);
    const wa = await call({ threadId: waThreadId, sendAt: inAnHour(), parts: [{ body: 'Hola' }], replyAll: false });
    expect(wa.status).toBe(201);
    const row = (await getDb().prepare('SELECT reply_all FROM inbox_scheduled WHERE thread_id = ? ORDER BY created_at DESC LIMIT 1').get(waThreadId)) as { reply_all: number };
    expect(Number(row.reply_all)).toBe(1);
    // Otra persona del equipo no programa en este hilo.
    session.user = asMember(w.owner, w.friend);
    expect((await call({ threadId, sendAt: inAnHour(), parts: [{ body: 'x' }], replyAll: false })).status).toBe(404);
  });
});
