/**
 * Inbox, responder a todos, Cc y Bcc (lib/inbox/reply-recipients.ts): la respuesta va a quien escribió, el resto de
 * Para y los de Cc, sin la propia dirección; "Responder" (replyAll: false) va solo a quien escribió. Un correo nuevo
 * lleva Cc y Bcc. Con el Gmail de prueba (INBOX_FAKE=1) y el Graph simulado (MS_GRAPH_FAKE=1). Datos inventados.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import { getAccount, getThreadRow } from '@/lib/inbox/core';
import { applyGmailThread, composeGmail, composeRecipients, connectFakeGmail, fakeGmailSent, sendGmailReply, syncGmail } from '@/lib/inbox/gmail';
import { completeOutlookConnect, syncOutlook } from '@/lib/inbox/outlook';
import { composeOutlook, sendOutlookReply } from '@/lib/inbox/outlook-send';
import { addressList, replyAllAddsPeople, replyRecipients } from '@/lib/inbox/reply-recipients';
import { composeSchema, sendSchema } from '@/lib/inbox/schemas';
import { FAKE_OUTLOOK_EMAIL, fakeOutlookReceive, fakeOutlookSent, resetFakeOutlook } from '@/lib/microsoft-fake';
import { asMember, workspaceWithMember, type AccessWorkspace } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as unknown }));
vi.mock('@/lib/session', async (original) => ({
  ...(await original<typeof import('@/lib/session')>()),
  getCurrentUser: async () => session.user,
}));

const ME = 'yo@example.test';

describe('a quién va la respuesta', () => {
  const received = { fromMe: false, senderHandle: 'ana@example.test', emailTo: `Yo <${ME}>, Bruno <bruno@example.test>`, emailCc: 'carla@example.test, YO@example.test' };

  it('a todos: quien escribió, el resto de Para y Cc, sin mí y sin repetir', () => {
    expect(replyRecipients(received, ME, true)).toEqual({ to: ['ana@example.test', 'bruno@example.test'], cc: ['carla@example.test'] });
  });

  it('responder: solo a quien escribió', () => {
    expect(replyRecipients(received, ME, false)).toEqual({ to: ['ana@example.test'], cc: [] });
    expect(replyAllAddsPeople(received, ME)).toBe(true);
  });

  it('el último es mío: a los mismos Para, y Cc solo si es a todos', () => {
    const mine = { fromMe: true, senderHandle: ME, emailTo: 'ana@example.test', emailCc: 'carla@example.test' };
    expect(replyRecipients(mine, ME, true)).toEqual({ to: ['ana@example.test'], cc: ['carla@example.test'] });
    expect(replyRecipients(mine, ME, false)).toEqual({ to: ['ana@example.test'], cc: [] });
  });

  it('un correo de una persona sola no ofrece elegir; sin correos, a la dirección del hilo', () => {
    const one = { fromMe: false, senderHandle: 'ana@example.test', emailTo: ME, emailCc: '' };
    expect(replyAllAddsPeople(one, ME)).toBe(false);
    expect(replyRecipients(null, ME, true, 'Ana <ana@example.test>')).toEqual({ to: ['ana@example.test'], cc: [] });
  });

  it('un correo mío que solo tenía copia: la copia pasa a Para', () => {
    expect(replyRecipients({ fromMe: true, senderHandle: ME, emailTo: '', emailCc: 'carla@example.test' }, ME, true)).toEqual({ to: ['carla@example.test'], cc: [] });
  });

  it('direcciones de un encabezado, en minúsculas y una vez', () => {
    expect(addressList('"Pérez, Ana" <Ana@Example.test>, ana@example.test, nada')).toEqual(['ana@example.test']);
  });

  it('Para gana a Cc y Cc a Bcc; sin Para, invalid_email; más de 100, too_many_recipients', () => {
    expect(composeRecipients({ to: 'a@example.test', cc: 'a@example.test, b@example.test', bcc: 'b@example.test, c@example.test' })).toEqual({ to: ['a@example.test'], cc: ['b@example.test'], bcc: ['c@example.test'] });
    expect(() => composeRecipients({ to: '', cc: 'b@example.test' })).toThrow('invalid_email');
    const many = Array.from({ length: 101 }, (_, i) => `p${i}@example.test`).join(', ');
    expect(() => composeRecipients({ to: 'a@example.test', bcc: many })).toThrow('too_many_recipients');
  });

  it('los esquemas aceptan replyAll, cc y bcc', () => {
    expect(sendSchema.parse({ body: 'hola', replyAll: false }).replyAll).toBe(false);
    expect(composeSchema.parse({ channel: 'gmail', to: 'a@example.test', cc: 'b@example.test', bcc: 'c@example.test', body: 'x' })).toMatchObject({ cc: 'b@example.test', bcc: 'c@example.test' });
  });
});

describe('Gmail de prueba', () => {
  let w: AccessWorkspace;
  let accountId = '';
  let threadId = '';
  let own = '';

  beforeEach(() => vi.stubEnv('INBOX_FAKE', '1'));
  afterEach(() => {
    vi.unstubAllEnvs();
    session.user = null;
  });

  beforeAll(async () => {
    vi.stubEnv('INBOX_FAKE', '1');
    w = await workspaceWithMember('ib-reply-all');
    const created = await connectFakeGmail(w.member.id);
    accountId = created.id;
    own = created.address;
    await syncGmail(await getAccount(w.member.id, accountId));
    threadId = ((await getDb().prepare("SELECT id FROM inbox_threads WHERE owner_id = ? AND account_id = ? AND external_id = 'fake-t1'").get(w.member.id, accountId)) as { id: string }).id;
    // El último correo del hilo llegó a mí y a Bruno, con copia a Carla.
    await getDb()
      .prepare('UPDATE inbox_messages SET email_to = ?, email_cc = ? WHERE id = (SELECT id FROM inbox_messages WHERE thread_id = ? ORDER BY sent_at DESC LIMIT 1)')
      .run(`${own}, Bruno <bruno@example.test>`, 'carla@example.test', threadId);
    vi.unstubAllEnvs();
  });

  it('responde a todos por defecto, con Cc; el mensaje guardado lleva la copia', async () => {
    const sender = ((await getDb().prepare('SELECT sender_handle FROM inbox_messages WHERE thread_id = ? ORDER BY sent_at DESC LIMIT 1').get(threadId)) as { sender_handle: string }).sender_handle.toLowerCase();
    await sendGmailReply(await getAccount(w.member.id, accountId), await getThreadRow(w.member.id, threadId), 'Respuesta para todos');
    const sent = fakeGmailSent().at(-1)!;
    expect(sent.to).toBe(`${sender}, bruno@example.test`);
    expect(sent.cc).toBe('carla@example.test');
    const mine = (await getDb().prepare('SELECT email_to, email_cc FROM inbox_messages WHERE thread_id = ? AND from_me = 1 ORDER BY sent_at DESC LIMIT 1').get(threadId)) as { email_to: string; email_cc: string };
    expect(mine).toEqual({ email_to: `${sender}, bruno@example.test`, email_cc: 'carla@example.test' });
  });

  it('por la ruta, replyAll: false responde solo a los Para del último (mío) y sin copia', async () => {
    const { POST } = await import('@/lib/routes/inbox/threads/[id]/messages/route');
    session.user = asMember(w.owner, w.member);
    const res = await POST(new Request(`http://localhost/api/inbox/threads/${threadId}/messages`, { method: 'POST', body: JSON.stringify({ body: 'Solo a vos', replyAll: false }), headers: { 'content-type': 'application/json' } }), {
      params: Promise.resolve({ id: threadId }),
    });
    expect(res.status).toBe(201);
    const sent = fakeGmailSent().at(-1)!;
    expect(sent.text).toContain('Solo a vos');
    expect(sent.cc).toBeUndefined();
  });

  it('un correo nuevo con Cc y Bcc; el mensaje guardado recuerda el Bcc', async () => {
    const t = await composeGmail(await getAccount(w.member.id, accountId), { to: 'dana@example.test', cc: 'eli@example.test', bcc: 'fede@example.test', subject: 'Hola', text: 'Con copia' });
    expect(fakeGmailSent().at(-1)).toMatchObject({ to: 'dana@example.test', cc: 'eli@example.test', bcc: 'fede@example.test' });
    const own = (await getDb().prepare('SELECT meta FROM inbox_messages WHERE thread_id = ? AND from_me = 1').get(t.id)) as { meta: string };
    expect(JSON.parse(own.meta)).toMatchObject({ bcc: 'fede@example.test' });
    // Lo ve quien lo mandó, en el mensaje del hilo.
    const { listMessages } = await import('@/lib/inbox/core');
    const page = await listMessages(w.member.id, t.id);
    expect(page.messages.find((m) => m.fromMe)?.meta?.bcc).toBe('fede@example.test');
  });

  it('sin Bcc no se guarda nada de más', async () => {
    const t = await composeGmail(await getAccount(w.member.id, accountId), { to: 'dana@example.test', subject: 'Sin copia', text: 'Hola' });
    const own = (await getDb().prepare('SELECT meta FROM inbox_messages WHERE thread_id = ? AND from_me = 1').get(t.id)) as { meta: string | null };
    expect(own.meta ? JSON.parse(own.meta).bcc : undefined).toBeUndefined();
  });

  it('al sincronizar Enviados: el Bcc de un correo mío se guarda; el de uno recibido, no', async () => {
    const account = await getAccount(w.member.id, accountId);
    const base = { threadId: 'bcc-sync-1', subject: 'Presupuesto', cc: '', inReplyTo: '', references: '', snippet: '', text: 'Hola', html: '' };
    const t = await applyGmailThread(account, 'bcc-sync-1', [
      { ...base, id: 'bcc-sync-in', labelIds: ['INBOX'], from: 'Mara <mara@example.test>', to: account.address, bcc: 'oculto@example.test', messageId: '<a@example.test>', internalDate: '2026-12-01T10:00:00.000Z' },
      { ...base, id: 'bcc-sync-out', labelIds: ['SENT'], from: account.address, to: 'mara@example.test', bcc: 'nico@example.test', messageId: '<b@example.test>', internalDate: '2026-12-01T11:00:00.000Z' },
    ]);
    const rows = (await getDb().prepare('SELECT external_id, meta FROM inbox_messages WHERE thread_id = ? ORDER BY sent_at').all(t!.id)) as Array<{ external_id: string; meta: string | null }>;
    expect(rows.map((r) => (r.meta ? JSON.parse(r.meta).bcc : undefined))).toEqual([undefined, 'nico@example.test']);
  });
});

describe('respuesta programada: recuerda a quién', () => {
  let w: AccessWorkspace;
  let accountId = '';
  let threadId = '';
  let sender = '';
  const later = () => new Date(Date.now() + 3_600_000).toISOString();

  beforeEach(() => vi.stubEnv('INBOX_FAKE', '1'));
  afterEach(async () => {
    vi.unstubAllEnvs();
    session.user = null;
    // Cada caso parte del mismo último correo (de la otra persona, a mí y a Bruno, con copia a Carla).
    await getDb().prepare('DELETE FROM inbox_messages WHERE thread_id = ? AND from_me = 1').run(threadId);
  });

  beforeAll(async () => {
    vi.stubEnv('INBOX_FAKE', '1');
    w = await workspaceWithMember('ib-sched-reply');
    const created = await connectFakeGmail(w.member.id);
    accountId = created.id;
    await syncGmail(await getAccount(w.member.id, accountId));
    threadId = ((await getDb().prepare("SELECT id FROM inbox_threads WHERE owner_id = ? AND account_id = ? AND external_id = 'fake-t1'").get(w.member.id, accountId)) as { id: string }).id;
    await getDb()
      .prepare('UPDATE inbox_messages SET email_to = ?, email_cc = ? WHERE id = (SELECT id FROM inbox_messages WHERE thread_id = ? ORDER BY sent_at DESC LIMIT 1)')
      .run(`${created.address}, Bruno <bruno@example.test>`, 'carla@example.test', threadId);
    sender = ((await getDb().prepare('SELECT sender_handle FROM inbox_messages WHERE thread_id = ? ORDER BY sent_at DESC LIMIT 1').get(threadId)) as { sender_handle: string }).sender_handle.toLowerCase();
    vi.unstubAllEnvs();
  });

  it('sin elegir, sale a todos como siempre', async () => {
    const { createBatch } = await import('@/lib/inbox/schedule');
    const { sendScheduled } = await import('@/lib/inbox/send');
    const [s] = await createBatch(w.member.id, { threadId, sendAt: later(), parts: [{ body: 'Programada a todos' }] });
    expect(s.replyAll).toBe(true);
    expect(await sendScheduled(s.id, new Date(), true)).toBe('sent');
    const sent = fakeGmailSent().at(-1)!;
    expect(sent.text).toContain('Programada a todos');
    expect(sent.to).toBe(`${sender}, bruno@example.test`);
    expect(sent.cc).toBe('carla@example.test');
  });

  it('programada solo a quien escribió: sale solo a esa persona, sin copia', async () => {
    const { createBatch } = await import('@/lib/inbox/schedule');
    const { sendScheduled } = await import('@/lib/inbox/send');
    const [s] = await createBatch(w.member.id, { threadId, sendAt: later(), parts: [{ body: 'Programada solo a vos' }], replyAll: false });
    expect(s.replyAll).toBe(false);
    expect(await sendScheduled(s.id, new Date(), true)).toBe('sent');
    const sent = fakeGmailSent().at(-1)!;
    expect(sent.text).toContain('Programada solo a vos');
    expect(sent.to).toBe(sender);
    expect(sent.cc).toBeUndefined();
  });

  it('editar el texto de lo programado no cambia la elección', async () => {
    const { createBatch, replaceBatch, cancelBatch } = await import('@/lib/inbox/schedule');
    const [s] = await createBatch(w.member.id, { threadId, sendAt: later(), parts: [{ body: 'Uno' }], replyAll: false });
    const after = await replaceBatch(w.member.id, s.id, { sendAt: later(), parts: [{ body: 'Uno, corregido' }] });
    const open = after.filter((x) => x.status === 'pending');
    expect(open.map((x) => [x.body, x.replyAll])).toEqual([['Uno, corregido', false]]);
    await cancelBatch(w.member.id, open[0].id);
  });

  it('por las rutas: replyAll false se guarda (uno solo y una secuencia)', async () => {
    session.user = asMember(w.owner, w.member);
    const { POST: sendPost } = await import('@/lib/routes/inbox/threads/[id]/messages/route');
    const one = await sendPost(new Request(`http://localhost/api/inbox/threads/${threadId}/messages`, { method: 'POST', body: JSON.stringify({ body: 'Más tarde', sendAt: later(), replyAll: false }), headers: { 'content-type': 'application/json' } }), {
      params: Promise.resolve({ id: threadId }),
    });
    expect(one.status).toBe(201);
    expect(((await one.json()) as { scheduled: { replyAll: boolean } }).scheduled.replyAll).toBe(false);
    const { POST: schedPost } = await import('@/app/api/inbox/scheduled/route');
    const batch = await schedPost(new Request('http://localhost/api/inbox/scheduled', { method: 'POST', body: JSON.stringify({ threadId, sendAt: later(), parts: [{ body: 'Secuencia' }], replyAll: false }), headers: { 'content-type': 'application/json' } }));
    expect(batch.status).toBe(201);
    expect(((await batch.json()) as { scheduled: Array<{ replyAll: boolean }> }).scheduled.map((x) => x.replyAll)).toEqual([false]);
    await getDb().prepare("UPDATE inbox_scheduled SET status = 'cancelled' WHERE thread_id = ?").run(threadId);
  });
});

describe('Outlook (Graph simulado)', () => {
  let w: AccessWorkspace;
  let accountId = '';

  beforeEach(() => vi.stubEnv('MS_GRAPH_FAKE', '1'));
  afterEach(() => vi.unstubAllEnvs());

  beforeAll(async () => {
    vi.stubEnv('MS_GRAPH_FAKE', '1');
    resetFakeOutlook();
    w = await workspaceWithMember('ib-reply-all-ol');
    accountId = (await completeOutlookConnect(w.member.id, 'fake-code')).id;
    await syncOutlook(await getAccount(w.member.id, accountId));
    fakeOutlookReceive({ id: 'ra-in-1', conversationId: 'ra-conv-1', from: 'gina@example.test', subject: 'Reunión', text: 'Vamos todos', to: [FAKE_OUTLOOK_EMAIL, 'hugo@example.test'], cc: ['ines@example.test'] });
    await syncOutlook(await getAccount(w.member.id, accountId));
    vi.unstubAllEnvs();
  });

  const thread = async () => {
    const row = (await getDb().prepare("SELECT id FROM inbox_threads WHERE owner_id = ? AND account_id = ? AND external_id = 'ra-conv-1'").get(w.member.id, accountId)) as { id: string };
    return getThreadRow(w.member.id, row.id);
  };
  const addrs = (list?: Array<{ emailAddress: { address: string } }>) => (list ?? []).map((r) => r.emailAddress.address);

  it('responder a todos: Para y Cc explícitos en el borrador de Graph', async () => {
    await sendOutlookReply(await getAccount(w.member.id, accountId), await thread(), 'Ahí estaremos');
    const sent = fakeOutlookSent().at(-1)!;
    expect(addrs(sent.toRecipients)).toEqual(['gina@example.test', 'hugo@example.test']);
    expect(addrs(sent.ccRecipients)).toEqual(['ines@example.test']);
  });

  it('un correo nuevo con Cc y Bcc', async () => {
    await composeOutlook(await getAccount(w.member.id, accountId), { to: 'jose@example.test', cc: 'kati@example.test', bcc: 'lu@example.test', subject: 'Hola', text: 'Con copia' });
    const sent = fakeOutlookSent().at(-1)!;
    expect(addrs(sent.toRecipients)).toEqual(['jose@example.test']);
    expect(addrs(sent.ccRecipients)).toEqual(['kati@example.test']);
    expect(addrs(sent.bccRecipients)).toEqual(['lu@example.test']);
    const own = (await getDb().prepare("SELECT meta FROM inbox_messages WHERE owner_id = ? AND from_me = 1 AND subject = 'Hola' ORDER BY created_at DESC LIMIT 1").get(w.member.id)) as { meta: string };
    expect(JSON.parse(own.meta)).toMatchObject({ bcc: 'lu@example.test' });
  });

  it('responder solo a quien escribió (el último correo ahora es mío: a sus mismos Para, sin Cc)', async () => {
    await sendOutlookReply(await getAccount(w.member.id, accountId), await thread(), 'Solo a Gina', [], { replyAll: false });
    const sent = fakeOutlookSent().at(-1)!;
    expect(addrs(sent.toRecipients)).toEqual(['gina@example.test', 'hugo@example.test']);
    expect(addrs(sent.ccRecipients)).toEqual([]);
  });
});
