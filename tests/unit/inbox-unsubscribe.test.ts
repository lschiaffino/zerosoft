/**
 * Inbox, darse de baja de una lista (lib/inbox/unsubscribe.ts y lib/inbox/unsubscribe-header.ts): lee List-Unsubscribe
 * y List-Unsubscribe-Post al sincronizar Gmail y Outlook, y la baja usa un clic (RFC 8058), un correo o el link. Solo
 * la dueña: otra persona del workspace recibe 404. Gmail de prueba (INBOX_FAKE=1), Graph simulado (MS_GRAPH_FAKE=1) y
 * un fetch simulado para el POST. Datos inventados.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import { addMessage, createAccount, getAccount, listMessages, setAccountState, upsertThread } from '@/lib/inbox/core';
import { connectFakeGmail, fakeGmailSent, syncGmail } from '@/lib/inbox/gmail';
import { completeOutlookConnect, syncOutlook } from '@/lib/inbox/outlook';
import { parseGmailMessage } from '@/lib/gmail';
import { messageActionSchema } from '@/lib/inbox/schemas';
import { parseListUnsubscribe, publicUnsub, unsubMethod, unsubOfMeta } from '@/lib/inbox/unsubscribe-header';
import { fakeUnsubscribes, unsubscribeFromList } from '@/lib/inbox/unsubscribe';
import { fakeOutlookSent, resetFakeOutlook } from '@/lib/microsoft-fake';
import { asMember, workspaceWithMember, type AccessWorkspace } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as unknown }));
vi.mock('@/lib/session', async (original) => ({
  ...(await original<typeof import('@/lib/session')>()),
  getCurrentUser: async () => session.user,
}));

describe('el encabezado', () => {
  it('un clic solo con List-Unsubscribe-Post y un link https', () => {
    expect(parseListUnsubscribe('<https://news.example.test/u?id=1>, <mailto:baja@news.example.test?subject=Baja%20ya>', 'List-Unsubscribe=One-Click')).toEqual({
      url: 'https://news.example.test/u?id=1',
      mailto: { to: 'baja@news.example.test', subject: 'Baja ya' },
      oneClick: true,
    });
    expect(parseListUnsubscribe('<https://news.example.test/u>')).toEqual({ url: 'https://news.example.test/u' });
    expect(parseListUnsubscribe('<http://news.example.test/u>', 'List-Unsubscribe=One-Click')).toEqual({ url: 'http://news.example.test/u' });
  });

  it('se queda con el https antes que el http, y descarta lo que no sirve', () => {
    expect(parseListUnsubscribe('<http://a.example.test/u>, <https://b.example.test/u>')?.url).toBe('https://b.example.test/u');
    expect(parseListUnsubscribe('<javascript:alert(1)>, <ftp://x.example.test>')).toBeNull();
    expect(parseListUnsubscribe('<https://user:pass@x.example.test/u>')).toBeNull();
    expect(parseListUnsubscribe('<mailto:no-es-correo>')).toBeNull();
    expect(parseListUnsubscribe('')).toBeNull();
    expect(parseListUnsubscribe(null)).toBeNull();
    // Un link partido en varias líneas (encabezado plegado) se junta.
    expect(parseListUnsubscribe('<https://x.example.test/\r\n u?id=2>')?.url).toBe('https://x.example.test/u?id=2');
  });

  it('la forma: un clic, si no correo, si no el link; al navegador solo lo que necesita', () => {
    const all = parseListUnsubscribe('<https://x.example.test/u>, <mailto:b@x.example.test>', 'List-Unsubscribe=One-Click');
    expect(unsubMethod(all)).toBe('oneclick');
    expect(publicUnsub(all)).toEqual({ method: 'oneclick' });
    const mail = parseListUnsubscribe('<https://x.example.test/u>, <mailto:b@x.example.test>');
    expect(unsubMethod(mail)).toBe('mailto');
    expect(publicUnsub(mail)).toEqual({ method: 'mailto', to: 'b@x.example.test' });
    expect(publicUnsub(parseListUnsubscribe('<https://x.example.test/u>'))).toEqual({ method: 'link', url: 'https://x.example.test/u' });
    expect(publicUnsub(null)).toBeNull();
  });

  it('el meta guardado se vuelve a validar', () => {
    expect(unsubOfMeta(JSON.stringify({ unsub: { url: 'javascript:x', oneClick: true } }))).toBeNull();
    expect(unsubOfMeta(JSON.stringify({ unsub: { url: 'http://x.example.test/u', oneClick: true } }))).toEqual({ url: 'http://x.example.test/u' });
    expect(unsubOfMeta('no json')).toBeNull();
    expect(unsubOfMeta(JSON.stringify({ attachments: [] }))).toBeNull();
  });

  it('Gmail lo lee de los encabezados del mensaje', () => {
    const m = parseGmailMessage({
      id: 'm1',
      payload: {
        mimeType: 'text/plain',
        headers: [
          { name: 'List-Unsubscribe', value: '<https://x.example.test/u>' },
          { name: 'List-Unsubscribe-Post', value: 'List-Unsubscribe=One-Click' },
        ],
        body: { data: Buffer.from('hola').toString('base64') },
      },
    });
    expect(m.unsub).toEqual({ url: 'https://x.example.test/u', oneClick: true });
  });

  it('el esquema de la acción', () => {
    expect(messageActionSchema.parse({ action: 'unsubscribe' })).toEqual({ action: 'unsubscribe' });
  });
});

const messageOf = async (owner: string, accountId: string, externalThread: string) =>
  (
    (await getDb()
      .prepare('SELECT m.id, m.meta, m.thread_id FROM inbox_messages m JOIN inbox_threads t ON t.id = m.thread_id WHERE t.owner_id = ? AND t.account_id = ? AND t.external_id = ? AND m.from_me = 0 ORDER BY m.sent_at LIMIT 1')
      .get(owner, accountId, externalThread)) as { id: string; meta: string | null; thread_id: string }
  );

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
    w = await workspaceWithMember('ib-unsub');
    accountId = (await connectFakeGmail(w.member.id)).id;
    await syncGmail(await getAccount(w.member.id, accountId));
    vi.unstubAllEnvs();
  });

  it('el correo del banco guarda la baja y el navegador ve un clic', async () => {
    const bank = await messageOf(w.member.id, accountId, 'fake-t2');
    expect(JSON.parse(bank.meta!).unsub).toMatchObject({ oneClick: true, url: 'https://banco.example.test/baja?u=demo' });
    const detail = await listMessages(w.member.id, bank.thread_id);
    expect(detail.messages.find((m) => m.id === bank.id)?.meta?.unsub).toEqual({ method: 'oneclick' });
    // Un correo sin lista: nada.
    const plain = await messageOf(w.member.id, accountId, 'fake-t3');
    expect(plain.meta || null).toBeNull();
    await expect(unsubscribeFromList(w.member.id, plain.id)).rejects.toMatchObject({ code: 'invalid_input' });
  });

  it('otra persona del workspace: 404 por la ruta; la dueña se da de baja y queda anotado', async () => {
    const bank = await messageOf(w.member.id, accountId, 'fake-t2');
    const { PATCH } = await import('@/lib/routes/inbox/messages/[id]/route');
    const call = () =>
      PATCH(new Request(`http://localhost/api/inbox/messages/${bank.id}`, { method: 'PATCH', body: JSON.stringify({ action: 'unsubscribe' }), headers: { 'content-type': 'application/json' } }), {
        params: Promise.resolve({ id: bank.id }),
      });
    const before = fakeUnsubscribes().length;
    session.user = w.owner;
    expect((await call()).status).toBe(404);
    expect(fakeUnsubscribes().length).toBe(before);
    session.user = asMember(w.owner, w.member);
    const ok = await call();
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ ok: true, method: 'oneclick' });
    expect(fakeUnsubscribes().at(-1)).toEqual({ method: 'oneclick', target: 'https://banco.example.test/baja?u=demo' });
    const detail = await listMessages(w.member.id, bank.thread_id);
    expect(detail.messages.find((m) => m.id === bank.id)?.meta?.unsub).toMatchObject({ method: 'oneclick', at: expect.any(String) });
    // Lo demás del meta (los adjuntos) sigue igual.
    expect(JSON.parse((await messageOf(w.member.id, accountId, 'fake-t2')).meta!).attachments).toHaveLength(1);
  });
});

describe('una cuenta de Gmail real (sin red)', () => {
  let w: AccessWorkspace;
  let messageId = '';

  beforeAll(async () => {
    w = await workspaceWithMember('ib-unsub-g');
    const account = await createAccount(w.member.id, { kind: 'gmail', provider: 'google', label: 'yo@example.test', address: 'yo@example.test' });
    await setAccountState(account.id, { status: 'connected' });
    const thread = await upsertThread(account, { externalId: 'g-news-1', kind: 'email', title: 'Novedades', handle: 'news@example.test' });
    await addMessage(thread, {
      externalId: 'g-news-1-m1',
      fromMe: false,
      senderName: 'Novedades',
      senderHandle: 'news@example.test',
      subject: 'Ofertas',
      body: 'Ofertas del mes',
      meta: JSON.stringify({ unsub: { url: 'https://news.example.test/u?id=9', oneClick: true } }),
    });
    messageId = ((await getDb().prepare('SELECT id FROM inbox_messages WHERE thread_id = ?').get(thread.id)) as { id: string }).id;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('el POST de RFC 8058: sin cookies, con el cuerpo de la norma', async () => {
    vi.stubEnv('ALLOW_PRIVATE_WEBHOOKS', 'true');
    const fetchMock = vi.fn(async () => new Response('', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(unsubscribeFromList(w.member.id, messageId)).resolves.toMatchObject({ method: 'oneclick' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [URL, RequestInit];
    expect(String(url)).toBe('https://news.example.test/u?id=9');
    expect(init.method).toBe('POST');
    expect(init.body).toBe('List-Unsubscribe=One-Click');
    expect(new Headers(init.headers).get('cookie')).toBeNull();
    expect(init.redirect).toBe('manual');
  });

  it('si el remitente falla y no hay correo: unsubscribe_failed', async () => {
    vi.stubEnv('ALLOW_PRIVATE_WEBHOOKS', 'true');
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 500 })));
    await expect(unsubscribeFromList(w.member.id, messageId)).rejects.toMatchObject({ code: 'unsubscribe_failed', status: 502 });
  });

  it('un host interno no se toca', async () => {
    await getDb().prepare('UPDATE inbox_messages SET meta = ? WHERE id = ?').run(JSON.stringify({ unsub: { url: 'https://127.0.0.1/u', oneClick: true } }), messageId);
    const fetchMock = vi.fn(async () => new Response('', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(unsubscribeFromList(w.member.id, messageId)).rejects.toMatchObject({ code: 'unsubscribe_failed' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('solo el link: no sale nada, queda anotado', async () => {
    await getDb().prepare('UPDATE inbox_messages SET meta = ? WHERE id = ?').run(JSON.stringify({ unsub: { url: 'https://news.example.test/page' } }), messageId);
    const fetchMock = vi.fn(async () => new Response('', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    await expect(unsubscribeFromList(w.member.id, messageId)).resolves.toMatchObject({ method: 'link' });
    expect(fetchMock).not.toHaveBeenCalled();
    const meta = JSON.parse(((await getDb().prepare('SELECT meta FROM inbox_messages WHERE id = ?').get(messageId)) as { meta: string }).meta);
    expect(meta.unsub.at).toEqual(expect.any(String));
  });
});

describe('por correo, con la cuenta de prueba y con Outlook', () => {
  let w: AccessWorkspace;

  beforeEach(() => {
    vi.stubEnv('INBOX_FAKE', '1');
    vi.stubEnv('MS_GRAPH_FAKE', '1');
  });
  afterEach(() => vi.unstubAllEnvs());

  beforeAll(async () => {
    vi.stubEnv('MS_GRAPH_FAKE', '1');
    resetFakeOutlook();
    w = await workspaceWithMember('ib-unsub-ol');
    vi.unstubAllEnvs();
  });

  it('Gmail de prueba: sin un clic, sale un correo a la dirección de la baja y su hilo queda en Hecho', async () => {
    const account = await connectFakeGmail(w.member.id);
    await syncGmail(await getAccount(w.member.id, account.id));
    const bank = await messageOf(w.member.id, account.id, 'fake-t2');
    await getDb().prepare("UPDATE inbox_messages SET meta = json_set(meta, '$.unsub.oneClick', json('false')) WHERE id = ?").run(bank.id);
    await expect(unsubscribeFromList(w.member.id, bank.id)).resolves.toMatchObject({ method: 'mailto' });
    const sent = fakeGmailSent().at(-1)!;
    expect(sent).toMatchObject({ to: 'baja@banco.example.test', subject: 'unsubscribe' });
    const own = (await getDb().prepare("SELECT t.done_at FROM inbox_threads t JOIN inbox_messages m ON m.thread_id = t.id WHERE t.owner_id = ? AND m.from_me = 1 AND m.email_to = 'baja@banco.example.test' ORDER BY m.sent_at DESC LIMIT 1").get(w.member.id)) as { done_at: string | null };
    expect(own.done_at).toBeTruthy();
  });

  it('Outlook: lee List-Unsubscribe de internetMessageHeaders y manda el correo de la baja', async () => {
    const account = await completeOutlookConnect(w.member.id, 'fake-code');
    await syncOutlook(await getAccount(w.member.id, account.id));
    const news = await messageOf(w.member.id, account.id, 'fake-ol-conv-3');
    expect(JSON.parse(news.meta!).unsub).toEqual({ mailto: { to: 'baja@club.fake-outlook.test', subject: 'Baja' } });
    await expect(unsubscribeFromList(w.member.id, news.id)).resolves.toMatchObject({ method: 'mailto' });
    const sent = fakeOutlookSent().at(-1)!;
    expect(sent.toRecipients.map((r) => r.emailAddress.address)).toEqual(['baja@club.fake-outlook.test']);
    expect(sent.subject).toBe('Baja');
  });
});
