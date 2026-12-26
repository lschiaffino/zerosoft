/**
 * Inbox, papelera y spam de correo (lib/inbox/email-bin.ts): # y ! sacan el hilo de Inbox (a Sacados de Inbox, con a
 * dónde fue) y lo mueven en Gmail u Outlook; recuperarlo lo saca de ahí en el proveedor; una respuesta que el
 * proveedor vuelve a poner en la bandeja lo trae solo. Los chats de WhatsApp y los hilos de otra persona no cambian.
 * Gmail de prueba (INBOX_FAKE=1), la API de Gmail simulada con fetch y el Graph simulado (MS_GRAPH_FAKE=1). Datos
 * inventados.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import { addMessage, createAccount, getAccount, listThreads, setAccountState, upsertThread, writeAccountConfig, type AccountRow } from '@/lib/inbox/core';
import { binEmailThreads, inInboxNow, unbinRestored } from '@/lib/inbox/email-bin';
import { applyGmailThread, connectFakeGmail, fakeGmailBins, syncGmail } from '@/lib/inbox/gmail';
import { completeOutlookConnect, syncOutlook } from '@/lib/inbox/outlook';
import { listRemoved, restoreThreads } from '@/lib/inbox/removed';
import { emailBinSchema } from '@/lib/inbox/schemas';
import { FAKE_FOLDERS, fakeOutlookMessage, fakeOutlookReceive, resetFakeOutlook } from '@/lib/microsoft-fake';
import { asMember, asOwner, workspaceWithMember, type AccessWorkspace } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as unknown }));
vi.mock('@/lib/session', async (original) => ({
  ...(await original<typeof import('@/lib/session')>()),
  getCurrentUser: async () => session.user,
}));

const threadRow = async (id: string) =>
  (await getDb().prepare('SELECT removed_at, email_bin, done_at FROM inbox_threads WHERE id = ?').get(id)) as { removed_at: string | null; email_bin: string | null; done_at: string | null };
const idOf = async (accountId: string, externalId: string) =>
  ((await getDb().prepare('SELECT id FROM inbox_threads WHERE account_id = ? AND external_id = ?').get(accountId, externalId)) as { id: string }).id;
const inboxIds = async (owner: string) => (await listThreads(owner, { view: 'inbox' })).map((t) => t.id);

describe('reglas', () => {
  it('el esquema acepta papelera y spam, nada más', () => {
    expect(emailBinSchema.safeParse({ ids: ['a'], action: 'trash' }).success).toBe(true);
    expect(emailBinSchema.safeParse({ ids: ['a'], action: 'spam' }).success).toBe(true);
    expect(emailBinSchema.safeParse({ ids: ['a'], action: 'delete' }).success).toBe(false);
    expect(emailBinSchema.safeParse({ ids: [], action: 'trash' }).success).toBe(false);
  });

  it('en la bandeja es tener INBOX sin TRASH ni SPAM en algún mensaje', () => {
    expect(inInboxNow([['INBOX', 'UNREAD']])).toBe(true);
    expect(inInboxNow([['INBOX', 'TRASH']])).toBe(false);
    expect(inInboxNow([['SPAM'], ['SENT']])).toBe(false);
    expect(inInboxNow([['TRASH'], ['INBOX']])).toBe(true);
    expect(inInboxNow([])).toBe(false);
  });
});

describe('Gmail de prueba', () => {
  let w: AccessWorkspace;
  let accountId = '';

  beforeEach(() => vi.stubEnv('INBOX_FAKE', '1'));
  afterEach(() => {
    vi.unstubAllEnvs();
    session.user = null;
  });

  beforeAll(async () => {
    vi.stubEnv('INBOX_FAKE', '1');
    w = await workspaceWithMember('ib-bin');
    accountId = (await connectFakeGmail(w.member.id)).id;
    await syncGmail(await getAccount(w.member.id, accountId));
    vi.unstubAllEnvs();
  });

  it('papelera: sale de la bandeja a Sacados (con "papelera") y se pide a Gmail; recuperar lo saca de la papelera', async () => {
    const asado = await idOf(accountId, 'fake-t3');
    const before = fakeGmailBins().length;
    expect(await binEmailThreads(w.member.id, [asado], 'trash')).toEqual([asado]);
    expect(await threadRow(asado)).toMatchObject({ email_bin: 'trash', removed_at: expect.any(String) });
    expect(await inboxIds(w.member.id)).not.toContain(asado);
    expect((await listRemoved(w.member.id)).find((t) => t.id === asado)).toMatchObject({ bin: 'trash' });
    expect(fakeGmailBins().slice(before)).toEqual([{ threadId: 'fake-t3', bin: 'trash', back: false, toInbox: false }]);
    // Otra vez no hace nada (ya estaba afuera).
    expect(await binEmailThreads(w.member.id, [asado], 'trash')).toEqual([]);

    const restored = await restoreThreads(w.member.id, [asado]);
    expect(await unbinRestored(w.member.id, restored)).toEqual([asado]);
    expect(await threadRow(asado)).toMatchObject({ email_bin: null, removed_at: null });
    expect(await inboxIds(w.member.id)).toContain(asado);
    expect(fakeGmailBins().slice(before + 1)).toEqual([{ threadId: 'fake-t3', bin: 'trash', back: true, toInbox: true }]);
    // Uno que no había ido a la papelera no le pide nada a Gmail.
    expect(await unbinRestored(w.member.id, [asado])).toEqual([]);
  });

  it('spam de uno en Hecho: al recuperarlo no vuelve a la bandeja de Gmail', async () => {
    const bank = await idOf(accountId, 'fake-t2');
    await getDb().prepare('UPDATE inbox_threads SET done_at = ? WHERE id = ?').run(new Date().toISOString(), bank);
    const before = fakeGmailBins().length;
    expect(await binEmailThreads(w.member.id, [bank], 'spam')).toEqual([bank]);
    expect((await listRemoved(w.member.id)).find((t) => t.id === bank)).toMatchObject({ bin: 'spam' });
    await unbinRestored(w.member.id, await restoreThreads(w.member.id, [bank]));
    expect(fakeGmailBins().slice(before)).toEqual([
      { threadId: 'fake-t2', bin: 'spam', back: false, toInbox: false },
      { threadId: 'fake-t2', bin: 'spam', back: true, toInbox: false },
    ]);
  });

  it('una respuesta que Gmail pone en la bandeja lo trae de vuelta; en la papelera o en spam, no', async () => {
    const lucia = await idOf(accountId, 'fake-t5');
    await binEmailThreads(w.member.id, [lucia], 'trash');
    const account = await getAccount(w.member.id, accountId);
    const msg = (id: string, labelIds: string[]) => ({
      id,
      threadId: 'fake-t5',
      labelIds,
      subject: 'Re: Presupuesto',
      from: 'Lucía Gómez <lucia@example.test>',
      to: account.address,
      cc: '',
      messageId: `<${id}@example.test>`,
      inReplyTo: '',
      references: '',
      snippet: 'Hola',
      text: 'Hola',
      html: '',
      internalDate: new Date().toISOString(),
    });
    // El mismo hilo en la papelera (Gmail deja INBOX con TRASH): sigue afuera.
    await applyGmailThread(account, 'fake-t5', [msg('fake-t5-m1', ['INBOX', 'TRASH'])]);
    expect(await threadRow(lucia)).toMatchObject({ email_bin: 'trash', removed_at: expect.any(String) });
    // Una respuesta nueva en la bandeja: vuelve, como en Gmail.
    await applyGmailThread(account, 'fake-t5', [msg('fake-t5-m1', ['TRASH']), msg('fake-t5-m2', ['INBOX', 'UNREAD'])]);
    expect(await threadRow(lucia)).toMatchObject({ email_bin: null, removed_at: null });
    expect(await inboxIds(w.member.id)).toContain(lucia);
  });

  it('la ruta: sin sesión 401; otra persona no mueve hilos ajenos; la dueña sí, y recuperar por la ruta lo devuelve', async () => {
    const { POST } = await import('@/app/api/inbox/threads/route');
    const post = (body: unknown) => POST(new Request('http://localhost/api/inbox/threads', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }));
    const invite = await idOf(accountId, 'fake-t4');
    session.user = null;
    expect((await post({ ids: [invite], action: 'spam' })).status).toBe(401);
    for (const user of [asOwner(w.owner), asOwner(w.stranger), asMember(w.owner, w.friend)]) {
      session.user = user;
      const r = await post({ ids: [invite], action: 'spam' });
      if (r.status === 200) expect(await r.json()).toEqual({ changed: [] });
      else expect(r.status).toBe(404);
    }
    expect(await threadRow(invite)).toMatchObject({ email_bin: null, removed_at: null });
    session.user = asMember(w.owner, w.member);
    expect((await post({ ids: [invite], action: 'nope' })).status).toBe(400);
    expect(await (await post({ ids: [invite], action: 'spam' })).json()).toEqual({ changed: [invite] });
    expect(await threadRow(invite)).toMatchObject({ email_bin: 'spam' });
    expect(await (await post({ ids: [invite], action: 'restore' })).json()).toEqual({ changed: [invite] });
    expect(await threadRow(invite)).toMatchObject({ email_bin: null, removed_at: null });
  });

  it('un chat de WhatsApp no tiene papelera', async () => {
    const wa = await createAccount(w.member.id, { kind: 'whatsapp', provider: 'fake', label: 'WA' });
    const chat = await upsertThread(wa, { externalId: '5491100000000@s.whatsapp.net', kind: 'dm', title: 'Chat', handle: '5491100000000' });
    expect(await binEmailThreads(w.member.id, [chat.id], 'trash')).toEqual([]);
    expect(await threadRow(chat.id)).toMatchObject({ email_bin: null, removed_at: null });
  });
});

describe('una cuenta de Gmail real (API simulada)', () => {
  let w: AccessWorkspace;
  let account: AccountRow;
  let threadId = '';

  beforeAll(async () => {
    w = await workspaceWithMember('ib-bin-g');
    const a = await createAccount(w.member.id, { kind: 'gmail', provider: 'google', label: 'yo@example.test', address: 'yo@example.test' });
    await setAccountState(a.id, { status: 'connected' });
    await writeAccountConfig(a.id, { accessToken: 'tok-test', refreshToken: 'r', expiresAt: Date.now() + 3_600_000 });
    account = await getAccount(w.member.id, a.id);
    const thread = await upsertThread(account, { externalId: 'g-thread-1', kind: 'email', title: 'Ofertas', handle: 'ofertas@example.test' });
    await addMessage(thread, { externalId: 'g-thread-1-m1', fromMe: false, senderName: 'Ofertas', senderHandle: 'ofertas@example.test', subject: 'Ofertas', body: 'Ofertas del mes' });
    threadId = thread.id;
  });

  afterEach(() => vi.unstubAllGlobals());

  const calls = () => {
    const fetchMock = vi.fn(async () => new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } }));
    vi.stubGlobal('fetch', fetchMock);
    return () =>
      (fetchMock.mock.calls as unknown as Array<[string | URL, RequestInit]>).map(([url, init]) => ({
        path: String(url).replace('https://gmail.googleapis.com/gmail/v1/users/me', ''),
        method: init?.method,
        body: init?.body ? JSON.parse(String(init.body)) : undefined,
      }));
  };

  it('papelera: trash del hilo; recuperar: untrash y de nuevo a la bandeja', async () => {
    let got = calls();
    await binEmailThreads(w.member.id, [threadId], 'trash');
    expect(got()).toEqual([{ path: '/threads/g-thread-1/trash', method: 'POST', body: undefined }]);
    got = calls();
    await unbinRestored(w.member.id, await restoreThreads(w.member.id, [threadId]));
    expect(got()).toEqual([
      { path: '/threads/g-thread-1/untrash', method: 'POST', body: undefined },
      { path: '/threads/g-thread-1/modify', method: 'POST', body: { addLabelIds: ['INBOX'], removeLabelIds: [] } },
    ]);
  });

  it('spam: la etiqueta SPAM sin la bandeja; recuperar la saca y vuelve a la bandeja', async () => {
    let got = calls();
    await binEmailThreads(w.member.id, [threadId], 'spam');
    expect(got()).toEqual([{ path: '/threads/g-thread-1/modify', method: 'POST', body: { addLabelIds: ['SPAM'], removeLabelIds: ['INBOX'] } }]);
    got = calls();
    await unbinRestored(w.member.id, await restoreThreads(w.member.id, [threadId]));
    expect(got()).toEqual([{ path: '/threads/g-thread-1/modify', method: 'POST', body: { addLabelIds: ['INBOX'], removeLabelIds: ['SPAM'] } }]);
  });

  it('si Gmail falla, el hilo sale de Inbox igual', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 500 })));
    expect(await binEmailThreads(w.member.id, [threadId], 'trash')).toEqual([threadId]);
    expect(await threadRow(threadId)).toMatchObject({ email_bin: 'trash' });
  });
});

describe('Outlook (Graph simulado)', () => {
  let w: AccessWorkspace;
  let accountId = '';
  const account = async () => getAccount(w.member.id, accountId);

  beforeEach(() => vi.stubEnv('MS_GRAPH_FAKE', '1'));
  afterEach(() => vi.unstubAllEnvs());

  beforeAll(async () => {
    vi.stubEnv('MS_GRAPH_FAKE', '1');
    resetFakeOutlook();
    w = await workspaceWithMember('ib-bin-ol');
    accountId = (await completeOutlookConnect(w.member.id, 'fake-code')).id;
    await syncOutlook(await account());
    vi.unstubAllEnvs();
  });

  it('spam mueve la conversación a Correo no deseado; recuperar la devuelve a la Bandeja', async () => {
    fakeOutlookReceive({ id: 'fake-ol-in-bin1', conversationId: 'fake-ol-conv-bin1', from: 'promo@fake-outlook.test', subject: 'Promo', text: 'Comprá ya.' });
    await syncOutlook(await account());
    const id = await idOf(accountId, 'fake-ol-conv-bin1');
    expect(await binEmailThreads(w.member.id, [id], 'spam')).toEqual([id]);
    expect(fakeOutlookMessage('fake-ol-in-bin1')?.parentFolderId).toBe(FAKE_FOLDERS.junkemail);
    // El delta no lo vuelve a meter.
    await syncOutlook(await account());
    expect(await threadRow(id)).toMatchObject({ email_bin: 'spam', removed_at: expect.any(String) });
    await unbinRestored(w.member.id, await restoreThreads(w.member.id, [id]));
    expect(fakeOutlookMessage('fake-ol-in-bin1')?.parentFolderId).toBe(FAKE_FOLDERS.inbox);
    expect(await threadRow(id)).toMatchObject({ email_bin: null, removed_at: null });
  });

  it('papelera mueve a Elementos eliminados; una respuesta nueva en la Bandeja la trae de vuelta', async () => {
    fakeOutlookReceive({ id: 'fake-ol-in-bin2', conversationId: 'fake-ol-conv-bin2', from: 'carla@fake-outlook.test', subject: 'Hola', text: 'Hola.' });
    await syncOutlook(await account());
    const id = await idOf(accountId, 'fake-ol-conv-bin2');
    await binEmailThreads(w.member.id, [id], 'trash');
    expect(fakeOutlookMessage('fake-ol-in-bin2')?.parentFolderId).toBe(FAKE_FOLDERS.deleteditems);
    await syncOutlook(await account());
    expect(await threadRow(id)).toMatchObject({ email_bin: 'trash' });
    fakeOutlookReceive({ id: 'fake-ol-in-bin2b', conversationId: 'fake-ol-conv-bin2', from: 'carla@fake-outlook.test', subject: 'Re: Hola', text: '¿Me contestás?' });
    await syncOutlook(await account());
    expect(await threadRow(id)).toMatchObject({ email_bin: null, removed_at: null });
  });
});
