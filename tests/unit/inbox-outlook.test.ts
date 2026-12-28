/**
 * Inbox con Outlook / Microsoft 365 (lib/inbox/outlook.ts y lib/inbox/outlook-send.ts) contra el Graph simulado
 * (lib/microsoft-fake.ts, MS_GRAPH_FAKE=1): conectar, la carga inicial por conversación, el delta (nuevo, leído,
 * movido en Outlook), Hecho y leído reflejados en Outlook, adjuntos recibidos, responder y escribir con firma y
 * adjuntos (chicos en el pedido, grandes por sesión de subida), varias cuentas junto a Gmail y quitar la cuenta.
 * Datos inventados.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import { accountDto, getAccount, getThreadRow, listAccounts, type AccountRow } from '@/lib/inbox/core';
import { emailProvider } from '@/lib/inbox/email-provider';
import { emailAttachmentOf, emailCidRefsOf } from '@/lib/inbox/gmail';
import { completeOutlookConnect, isOutlookAccount, syncOutlook } from '@/lib/inbox/outlook';
import { composeOutlook, OUTLOOK_UPLOAD_CHUNK, sendOutlookReply } from '@/lib/inbox/outlook-send';
import { threadAction } from '@/lib/inbox/send';
import { FAKE_FOLDERS, FAKE_OUTLOOK_EMAIL, fakeGraphFetch, fakeOutlookMessage, fakeOutlookReceive, fakeOutlookSent, fakeOutlookUploadsOpen, resetFakeOutlook } from '@/lib/microsoft-fake';
import { saveUpload } from '@/lib/uploads';
import { fileRowForUrl } from '@/lib/files/store';
import { asMember, workspaceWithMember, type AccessWorkspace } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as unknown }));
vi.mock('@/lib/session', async (original) => ({
  ...(await original<typeof import('@/lib/session')>()),
  getCurrentUser: async () => session.user,
}));

let w: AccessWorkspace;
let accountId = '';

const account = async (): Promise<AccountRow> => getAccount(w.member.id, accountId);
const threadOf = async (conv: string) =>
  (await getDb().prepare('SELECT * FROM inbox_threads WHERE owner_id = ? AND account_id = ? AND external_id = ?').get(w.member.id, accountId, conv)) as
    | { id: string; done_at: string | null; unread: number; title: string; handle: string; channel: string }
    | undefined;
const messagesOf = async (threadId: string) =>
  (await getDb().prepare('SELECT external_id, from_me, body, subject, meta, email_to FROM inbox_messages WHERE thread_id = ? ORDER BY sent_at').all(threadId)) as Array<{
    external_id: string;
    from_me: number;
    body: string;
    subject: string;
    meta: string | null;
    email_to: string;
  }>;

/** Algo que pasa en Outlook (no desde Inbox), con el token del Graph simulado. */
const inOutlook = (path: string, init: RequestInit = {}) =>
  fakeGraphFetch(`https://graph.microsoft.com/v1.0${path}`, { ...init, headers: { authorization: 'Bearer fake-ms-access-test', 'content-type': 'application/json', ...(init.headers ?? {}) } });

beforeEach(() => {
  vi.stubEnv('MS_GRAPH_FAKE', '1');
});
afterEach(() => {
  vi.unstubAllEnvs();
  session.user = null;
});

beforeAll(async () => {
  vi.stubEnv('MS_GRAPH_FAKE', '1');
  resetFakeOutlook();
  w = await workspaceWithMember('ib-outlook');
  const created = await completeOutlookConnect(w.member.id, 'fake-code');
  accountId = created.id;
  vi.unstubAllEnvs();
});

describe('conectar', () => {
  it('queda una cuenta de correo de Microsoft con la dirección del buzón; otro code no conecta', async () => {
    const a = await account();
    expect(a).toMatchObject({ kind: 'gmail', provider: 'microsoft', address: FAKE_OUTLOOK_EMAIL, status: 'connected' });
    expect(isOutlookAccount(a)).toBe(true);
    expect(accountDto(a)).toMatchObject({ mail: 'outlook', signature: '', readReceipts: false });
    // Los tokens van cifrados: nada legible en la fila.
    expect(a.config).not.toContain('fake-ms-access');
    await expect(completeOutlookConnect(w.member.id, 'otro-code')).rejects.toMatchObject({ code: 'outlook_denied' });
    // Volver a conectar la misma dirección reusa la cuenta.
    await completeOutlookConnect(w.member.id, 'fake-code');
    expect((await listAccounts(w.member.id)).filter((x) => isOutlookAccount(x))).toHaveLength(1);
  });
});

describe('sincronizar', () => {
  it('la primera vez trae cada conversación de la Bandeja entera, con lo leído, lo enviado, adjuntos y el HTML', async () => {
    const n = await syncOutlook(await account());
    expect(n).toBe(4);
    const loop = (await threadOf('fake-ol-conv-4'))!;
    expect(loop).toMatchObject({ channel: 'gmail', handle: 'bruno@fake-outlook.test', done_at: null, unread: 1 });
    const msgs = await messagesOf(loop.id);
    expect(msgs.map((m) => [m.external_id, m.from_me])).toEqual([
      ['fake-ol-in-4a', 0],
      ['fake-ol-out-4', 1],
      ['fake-ol-in-4b', 0],
    ]);
    // Un correo con adjuntos: la referencia es el id del adjunto en Graph.
    const invoice = (await threadOf('fake-ol-conv-2'))!;
    const [m] = await messagesOf(invoice.id);
    expect(emailAttachmentOf(m.meta, 0)).toMatchObject({ part: 'fake-att-pdf', name: 'factura-noviembre.pdf', type: 'application/pdf' });
    expect(emailAttachmentOf(m.meta, 1)).toMatchObject({ part: 'fake-att-big', size: 6_300_000 });
    // La imagen inline (sin hasAttachments) queda como cid, no como adjunto para bajar.
    const news = (await threadOf('fake-ol-conv-3'))!;
    const [nm] = await messagesOf(news.id);
    expect(emailAttachmentOf(nm.meta, 0)).toBeNull();
    expect(emailCidRefsOf(nm.meta)).toEqual([expect.objectContaining({ part: 'fake-att-logo', cid: 'logo@club.fake-outlook.test' })]);
    // Una segunda pasada sin cambios no toca nada.
    expect(await syncOutlook(await account())).toBe(0);
  });

  it('después trae solo lo nuevo, y lo que se archiva o se lee en Outlook llega acá', async () => {
    fakeOutlookReceive({ id: 'fake-ol-in-9', conversationId: 'fake-ol-conv-9', from: 'carla@fake-outlook.test', subject: 'Presupuesto', text: 'Te paso el presupuesto.' });
    expect(await syncOutlook(await account())).toBe(1);
    expect(await threadOf('fake-ol-conv-9')).toMatchObject({ done_at: null, unread: 1 });
    // En Outlook: se lee y se archiva.
    expect((await inOutlook('/me/messages/fake-ol-in-9', { method: 'PATCH', body: JSON.stringify({ isRead: true }) })).ok).toBe(true);
    expect((await inOutlook('/me/messages/fake-ol-in-9/move', { method: 'POST', body: JSON.stringify({ destinationId: 'archive' }) })).ok).toBe(true);
    await syncOutlook(await account());
    const t = (await threadOf('fake-ol-conv-9'))!;
    expect(t.unread).toBe(0);
    expect(t.done_at).not.toBeNull();
  });

  it('volver a pasar por todo el delta no duplica mensajes', async () => {
    await getDb().prepare('UPDATE inbox_accounts SET sync_cursor = ? WHERE id = ?').run(JSON.stringify({ inbox: 'https://graph.microsoft.com/v1.0/fake-delta/inbox?cursor=0' }), accountId);
    await syncOutlook(await account());
    const loop = (await threadOf('fake-ol-conv-4'))!;
    expect(await messagesOf(loop.id)).toHaveLength(3);
  });
});

describe('Hecho y leído se reflejan en Outlook', () => {
  it('Hecho archiva en Outlook y volver a la bandeja lo trae; leído y no leído cambian isRead', async () => {
    const t = (await threadOf('fake-ol-conv-2'))!;
    await threadAction(w.member.id, [t.id], { action: 'read' });
    expect(fakeOutlookMessage('fake-ol-in-2')?.isRead).toBe(true);
    await threadAction(w.member.id, [t.id], { action: 'unread' });
    expect(fakeOutlookMessage('fake-ol-in-2')?.isRead).toBe(false);
    await threadAction(w.member.id, [t.id], { action: 'done' });
    expect(fakeOutlookMessage('fake-ol-in-2')?.parentFolderId).toBe(FAKE_FOLDERS.archive);
    // La próxima sincronización lo ve fuera de la Bandeja: sigue en Hecho.
    await syncOutlook(await account());
    expect((await threadOf('fake-ol-conv-2'))!.done_at).not.toBeNull();
    await threadAction(w.member.id, [t.id], { action: 'undone' });
    expect(fakeOutlookMessage('fake-ol-in-2')?.parentFolderId).toBe(FAKE_FOLDERS.inbox);
    await syncOutlook(await account());
    expect((await threadOf('fake-ol-conv-2'))!.done_at).toBeNull();
  });
});

describe('adjuntos recibidos', () => {
  it('se bajan de Graph con la cuenta del correo; uno grande se abre en Outlook en la web', async () => {
    const a = await account();
    const p = emailProvider(a);
    expect(p.id).toBe('outlook');
    const bytes = await p.attachmentBytes(a, 'fake-ol-in-2', { part: 'fake-att-pdf', name: 'factura-noviembre.pdf', type: 'application/pdf', size: 1 });
    expect(bytes.toString()).toContain('%PDF');
    await expect(p.attachmentBytes(a, 'fake-ol-in-2', { part: 'no-existe', name: 'x', type: '', size: 1 })).rejects.toMatchObject({ status: 404 });
    const imgs = await p.inlineImages(a, 'fake-ol-in-3', [{ part: 'fake-att-logo', name: 'logo.png', type: 'image/png', size: 70, cid: 'logo@club.fake-outlook.test' }]);
    expect(imgs.get('fake-att-logo')?.subarray(1, 4).toString()).toBe('PNG');
    expect(await p.webUrl(a, 'fake-ol-conv-2', 'fake-ol-in-2')).toMatch(/^https:\/\/outlook\.office365\.com\/owa\//);
  });

  it('el HTML del correo sale como documento aislado, con la imagen inline (cid) adentro', async () => {
    vi.stubEnv('MS_GRAPH_FAKE', '1');
    const { GET } = await import('@/lib/routes/inbox/media/[id]/route');
    const news = (await threadOf('fake-ol-conv-3'))!;
    const { id } = (await getDb().prepare('SELECT id FROM inbox_messages WHERE thread_id = ? AND external_id = ?').get(news.id, 'fake-ol-in-3')) as { id: string };
    session.user = asMember(w.owner, w.member);
    const res = await GET(new Request(`http://localhost/api/inbox/media/${id}?html=1`), { params: Promise.resolve({ id }) });
    expect(res.status).toBe(200);
    const doc = await res.text();
    expect(doc).toContain('<b>torneo</b>');
    expect(doc).toContain('data:image/png;base64,');
    expect(doc).not.toContain('cid:logo');
  });
});

describe('responder y escribir', () => {
  const upload = (name: string, data: Buffer, type = 'application/pdf') => saveUpload('inbox', name, type, data, { workspaceId: w.owner.id, userId: w.member.id });

  it('la respuesta sale en la conversación, a quien escribió último, con la firma; el sync no la duplica', async () => {
    await getDb().prepare('UPDATE inbox_accounts SET signature = ? WHERE id = ?').run('Demo\n**Equipo**', accountId);
    const t = (await threadOf('fake-ol-conv-4'))!;
    await sendOutlookReply(await account(), await getThreadRow(w.member.id, t.id), 'Perfecto, nos vemos el sábado.');
    const sent = fakeOutlookSent().at(-1)!;
    expect(sent.conversationId).toBe('fake-ol-conv-4');
    expect(sent.toRecipients.map((r) => r.emailAddress.address)).toEqual(['bruno@fake-outlook.test']);
    // Con firma con formato: sale en HTML.
    expect(sent.body.contentType).toBe('HTML');
    expect(sent.body.content).toContain('<strong>Equipo</strong>');
    const before = (await messagesOf(t.id)).length;
    await syncOutlook(await account());
    const after = await messagesOf(t.id);
    expect(after).toHaveLength(before);
    expect(after.at(-1)).toMatchObject({ from_me: 1, email_to: 'bruno@fake-outlook.test' });
    await getDb().prepare("UPDATE inbox_accounts SET signature = '' WHERE id = ?").run(accountId);
  });

  it('con adjuntos: el chico va en el pedido, el grande por sesión de subida en pedazos; se bajan después y la copia subida se borra', async () => {
    const small = await upload('presupuesto.pdf', Buffer.from('contenido chico'));
    const bigData = Buffer.alloc(OUTLOOK_UPLOAD_CHUNK * 2 + 1234, 7);
    const big = await upload('planos.pdf', bigData);
    const t = (await threadOf('fake-ol-conv-9'))!;
    await sendOutlookReply(await account(), await getThreadRow(w.member.id, t.id), 'Van los archivos.', [
      { url: small, name: 'presupuesto.pdf', type: 'application/pdf' },
      { url: big, name: 'planos.pdf', type: 'application/pdf' },
    ]);
    const sent = fakeOutlookSent().at(-1)!;
    expect(sent.attachments.map((a) => [a.name, a.size])).toEqual([
      ['presupuesto.pdf', 'contenido chico'.length],
      ['planos.pdf', bigData.length],
    ]);
    expect(Buffer.compare(sent.attachments[1].bytes, bigData)).toBe(0);
    expect(fakeOutlookUploadsOpen()).toBe(0);
    // El mensaje guardado lleva los ids de Graph: el adjunto enviado se baja igual que uno recibido.
    const mine = (await messagesOf(t.id)).at(-1)!;
    const ref = emailAttachmentOf(mine.meta, 1)!;
    expect(ref.part).toBe(sent.attachments[1].id);
    const a = await account();
    expect((await emailProvider(a).attachmentBytes(a, mine.external_id, ref)).length).toBe(bigData.length);
    expect(await fileRowForUrl(small)).toBeFalsy();
    expect(await fileRowForUrl(big)).toBeFalsy();
  });

  it('un correo nuevo crea la conversación; sin destinatario válido, 400', async () => {
    const t = await composeOutlook(await account(), { to: 'Dana <dana@fake-outlook.test>', subject: 'Hola', text: 'Primer correo' });
    expect(t.external_id).toMatch(/^fake-conv-new-/);
    expect(fakeOutlookSent().at(-1)).toMatchObject({ subject: 'Hola', body: { contentType: 'Text', content: 'Primer correo' } });
    await expect(composeOutlook(await account(), { to: 'nadie', subject: 'x', text: 'y' })).rejects.toMatchObject({ code: 'invalid_email' });
  });

  it('por la ruta de mensajes del hilo: la dueña responde; otra persona del equipo, 404', async () => {
    const { POST } = await import('@/lib/routes/inbox/threads/[id]/messages/route');
    const t = (await threadOf('fake-ol-conv-4'))!;
    const post = () => POST(new Request(`http://localhost/api/inbox/threads/${t.id}/messages`, { method: 'POST', body: JSON.stringify({ body: 'Por la ruta' }), headers: { 'content-type': 'application/json' } }), { params: Promise.resolve({ id: t.id }) });
    session.user = asMember(w.owner, w.friend);
    expect((await post()).status).toBe(404);
    session.user = asMember(w.owner, w.member);
    expect((await post()).status).toBe(201);
    expect(fakeOutlookSent().at(-1)?.body.content).toBe('Por la ruta');
  });
});

describe('varias cuentas y quitar', () => {
  it('Outlook convive con un Gmail; quitar Outlook borra sus hilos y deja el Gmail', async () => {
    vi.stubEnv('INBOX_FAKE', '1');
    const { connectFakeGmail, syncGmail } = await import('@/lib/inbox/gmail');
    const g = await connectFakeGmail(w.member.id);
    await syncGmail(await getAccount(w.member.id, g.id));
    const dtos = (await listAccounts(w.member.id)).map(accountDto);
    expect(dtos.filter((d) => d.kind === 'gmail').map((d) => d.mail).sort()).toEqual(['gmail', 'outlook']);
    session.user = asMember(w.owner, w.member);
    const { DELETE } = await import('@/app/api/inbox/accounts/route');
    expect((await DELETE(new Request(`http://localhost/api/inbox/accounts?id=${accountId}`, { method: 'DELETE' }))).status).toBe(200);
    expect(await threadOf('fake-ol-conv-4')).toBeUndefined();
    const left = (await getDb().prepare('SELECT COUNT(*) AS n FROM inbox_threads WHERE owner_id = ? AND account_id = ?').get(w.member.id, g.id)) as { n: number };
    expect(left.n).toBeGreaterThan(0);
  });
});
