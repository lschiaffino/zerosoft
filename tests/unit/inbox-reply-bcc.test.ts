/**
 * Inbox, pasar a alguien a Cco en una respuesta (como el Instant Intro de Superhuman; lib/inbox/reply-recipients.ts ›
 * moveToBcc): quien presentó a dos personas sale de Para y Cc y recibe la respuesta en copia oculta. Con el Gmail de
 * prueba (INBOX_FAKE=1) y el Graph simulado (MS_GRAPH_FAKE=1). Datos inventados.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import { getAccount, getThreadRow } from '@/lib/inbox/core';
import { connectFakeGmail, fakeGmailSent, sendGmailReply, syncGmail } from '@/lib/inbox/gmail';
import { completeOutlookConnect, syncOutlook } from '@/lib/inbox/outlook';
import { sendOutlookReply } from '@/lib/inbox/outlook-send';
import { moveToBcc, swapIntroLine } from '@/lib/inbox/reply-recipients';
import { sendSchema } from '@/lib/inbox/schemas';
import { FAKE_OUTLOOK_EMAIL, fakeOutlookReceive, fakeOutlookSent, resetFakeOutlook } from '@/lib/microsoft-fake';
import { asMember, workspaceWithMember, type AccessWorkspace } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as unknown }));
vi.mock('@/lib/session', async (original) => ({
  ...(await original<typeof import('@/lib/session')>()),
  getCurrentUser: async () => session.user,
}));

describe('moveToBcc', () => {
  const rcpt = { to: ['ana@example.test', 'bruno@example.test'], cc: ['carla@example.test'] };

  it('sin nadie elegido, queda igual y sin Cco', () => {
    expect(moveToBcc(rcpt, [])).toEqual({ ...rcpt, bcc: [] });
    expect(moveToBcc(rcpt, undefined)).toEqual({ ...rcpt, bcc: [] });
  });

  it('saca a la persona de Para o de Cc y la pone en Cco (sin importar mayúsculas)', () => {
    expect(moveToBcc(rcpt, ['ANA@example.test'])).toEqual({ to: ['bruno@example.test'], cc: ['carla@example.test'], bcc: ['ana@example.test'] });
    expect(moveToBcc(rcpt, ['carla@example.test'])).toEqual({ to: ['ana@example.test', 'bruno@example.test'], cc: [], bcc: ['carla@example.test'] });
  });

  it('solo mueve a quien ya estaba en la respuesta', () => {
    expect(moveToBcc(rcpt, ['otro@example.test'])).toEqual({ ...rcpt, bcc: [] });
  });

  it('si Para queda vacío la copia pasa a Para; sin nadie visible, null', () => {
    expect(moveToBcc({ to: ['ana@example.test'], cc: ['carla@example.test'] }, ['ana@example.test'])).toEqual({ to: ['carla@example.test'], cc: [], bcc: ['ana@example.test'] });
    expect(moveToBcc({ to: ['ana@example.test'], cc: [] }, ['ana@example.test'])).toBeNull();
  });

  it('el esquema de envío acepta bcc como lista de direcciones', () => {
    expect(sendSchema.parse({ body: 'hola', bcc: ['ana@example.test'] }).bcc).toEqual(['ana@example.test']);
    expect(() => sendSchema.parse({ body: 'hola', bcc: ['no es una dirección'] })).toThrow();
  });
});

describe('swapIntroLine', () => {
  const line = '(Moving Ana to Bcc)';

  it('va arriba de todo, con un renglón en blanco', () => {
    expect(swapIntroLine('Great to meet you', '', line)).toBe(`${line}\n\nGreat to meet you`);
    expect(swapIntroLine('', '', line)).toBe(`${line}\n\n`);
  });

  it('cambiar de persona reemplaza el renglón; volver a nadie lo saca', () => {
    const other = '(Moving Bruno to Bcc)';
    expect(swapIntroLine(`${line}\n\nHi`, line, other)).toBe(`${other}\n\nHi`);
    expect(swapIntroLine(`${line}\n\nHi`, line, '')).toBe('Hi');
  });

  it('si la persona editó el renglón, no se toca; no se repite', () => {
    expect(swapIntroLine('Thanks Ana (moved to Bcc)\n\nHi', line, '')).toBe('Thanks Ana (moved to Bcc)\n\nHi');
    expect(swapIntroLine(`${line}\n\nHi`, '', line)).toBe(`${line}\n\nHi`);
  });
});

describe('Gmail de prueba', () => {
  let w: AccessWorkspace;
  let accountId = '';
  let threadId = '';
  let sender = '';

  beforeEach(() => vi.stubEnv('INBOX_FAKE', '1'));
  afterEach(async () => {
    vi.unstubAllEnvs();
    session.user = null;
    // Cada caso parte del mismo último correo (de la otra persona, a mí y a Bruno, con copia a Carla).
    await getDb().prepare('DELETE FROM inbox_messages WHERE thread_id = ? AND from_me = 1').run(threadId);
  });

  beforeAll(async () => {
    vi.stubEnv('INBOX_FAKE', '1');
    w = await workspaceWithMember('ib-reply-bcc');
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

  it('quien escribió pasa a Cco: sale de Para, el mensaje guardado lo recuerda', async () => {
    await sendGmailReply(await getAccount(w.member.id, accountId), await getThreadRow(w.member.id, threadId), 'Los presento', [], { toBcc: [sender] });
    const sent = fakeGmailSent().at(-1)!;
    expect(sent.to).toBe('bruno@example.test');
    expect(sent.cc).toBe('carla@example.test');
    expect(sent.bcc).toBe(sender);
    const mine = (await getDb().prepare('SELECT email_to, meta FROM inbox_messages WHERE thread_id = ? AND from_me = 1 ORDER BY sent_at DESC LIMIT 1').get(threadId)) as { email_to: string; meta: string };
    expect(mine.email_to).toBe('bruno@example.test');
    expect(JSON.parse(mine.meta)).toMatchObject({ bcc: sender });
  });

  it('por la ruta: bcc mueve a la persona; programada, lo recuerda y sale igual', async () => {
    const { POST } = await import('@/lib/routes/inbox/threads/[id]/messages/route');
    session.user = asMember(w.owner, w.member);
    const post = (json: unknown) =>
      POST(new Request(`http://localhost/api/inbox/threads/${threadId}/messages`, { method: 'POST', body: JSON.stringify(json), headers: { 'content-type': 'application/json' } }), {
        params: Promise.resolve({ id: threadId }),
      });
    expect((await post({ body: 'Carla en copia oculta', bcc: ['carla@example.test'] })).status).toBe(201);
    const sent = fakeGmailSent().at(-1)!;
    expect(sent.to).toBe(`${sender}, bruno@example.test`);
    expect(sent.cc).toBeUndefined();
    expect(sent.bcc).toBe('carla@example.test');
    // De nuevo el último correo es el de la otra persona (con Carla en copia).
    await getDb().prepare('DELETE FROM inbox_messages WHERE thread_id = ? AND from_me = 1').run(threadId);
    const later = await post({ body: 'Más tarde', bcc: ['carla@example.test'], sendAt: new Date(Date.now() + 3_600_000).toISOString() });
    expect(later.status).toBe(201);
    const plan = ((await later.json()) as { scheduled: { id: string; bcc: string[] } }).scheduled;
    expect(plan.bcc).toEqual(['carla@example.test']);
    const { sendScheduled } = await import('@/lib/inbox/send');
    expect(await sendScheduled(plan.id, new Date(), true)).toBe('sent');
    const out = fakeGmailSent().at(-1)!;
    expect(out.text).toContain('Más tarde');
    expect(out.bcc).toBe('carla@example.test');
    expect(out.cc).toBeUndefined();
  });

  it('una secuencia programada con Cco: cada parte sale así, y editarla la conserva', async () => {
    const { createBatch, replaceBatch, cancelBatch } = await import('@/lib/inbox/schedule');
    const { sendScheduled } = await import('@/lib/inbox/send');
    const later = () => new Date(Date.now() + 3_600_000).toISOString();
    const [s] = await createBatch(w.member.id, { threadId, sendAt: later(), parts: [{ body: 'Uno' }], bcc: [sender.toUpperCase()] });
    expect(s.bcc).toEqual([sender]);
    const after = (await replaceBatch(w.member.id, s.id, { sendAt: later(), parts: [{ body: 'Uno, corregido' }] })).filter((x) => x.status === 'pending');
    expect(after.map((x) => x.bcc)).toEqual([[sender]]);
    expect(await sendScheduled(after[0].id, new Date(), true)).toBe('sent');
    const out = fakeGmailSent().at(-1)!;
    expect(out.text).toContain('Uno, corregido');
    expect(out.bcc).toBe(sender);
    expect(out.to).toBe('bruno@example.test');
    // Sin Cco, nada de más.
    const [plain] = await createBatch(w.member.id, { threadId, sendAt: later(), parts: [{ body: 'Dos' }] });
    expect(plain.bcc).toEqual([]);
    await cancelBatch(w.member.id, plain.id);
  });

  it('alguien que no estaba en la respuesta no se suma', async () => {
    await sendGmailReply(await getAccount(w.member.id, accountId), await getThreadRow(w.member.id, threadId), 'Sin cambios', [], { toBcc: ['otro@example.test'] });
    const sent = fakeGmailSent().at(-1)!;
    expect(sent.bcc).toBeUndefined();
    expect(sent.to).toBe(`${sender}, bruno@example.test`);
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
    w = await workspaceWithMember('ib-reply-bcc-ol');
    accountId = (await completeOutlookConnect(w.member.id, 'fake-code')).id;
    await syncOutlook(await getAccount(w.member.id, accountId));
    fakeOutlookReceive({ id: 'bcc-in-1', conversationId: 'bcc-conv-1', from: 'gina@example.test', subject: 'Presentación', text: 'Les presento', to: [FAKE_OUTLOOK_EMAIL, 'hugo@example.test'], cc: [] });
    await syncOutlook(await getAccount(w.member.id, accountId));
    vi.unstubAllEnvs();
  });

  it('quien presentó va en bccRecipients y sale de Para', async () => {
    const row = (await getDb().prepare("SELECT id FROM inbox_threads WHERE owner_id = ? AND account_id = ? AND external_id = 'bcc-conv-1'").get(w.member.id, accountId)) as { id: string };
    await sendOutlookReply(await getAccount(w.member.id, accountId), await getThreadRow(w.member.id, row.id), 'Gracias', [], { toBcc: ['gina@example.test'] });
    const sent = fakeOutlookSent().at(-1)!;
    const addrs = (list?: Array<{ emailAddress: { address: string } }>) => (list ?? []).map((r) => r.emailAddress.address);
    expect(addrs(sent.toRecipients)).toEqual(['hugo@example.test']);
    expect(addrs(sent.bccRecipients)).toEqual(['gina@example.test']);
  });
});
