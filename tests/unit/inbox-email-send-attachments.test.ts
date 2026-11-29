/**
 * Inbox, correos con adjuntos al mandar: el MIME (multipart/mixed, nombres con acentos, un asunto raro), la subida
 * de Gmail para lo grande, y la ruta: solo archivos propios de Inbox, solo en correos, sin programar. Cuenta de prueba
 * (INBOX_FAKE=1) y datos inventados.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import { buildMime, gmailSend } from '@/lib/gmail';
import { connectFakeGmail, fakeGmailSent, syncGmail } from '@/lib/inbox/gmail';
import { getAccount, upsertThread } from '@/lib/inbox/core';
import { fileRowForUrl } from '@/lib/files/store';
import { saveUpload } from '@/lib/uploads';
import { asMember, workspaceWithMember, type AccessWorkspace } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as unknown }));
vi.mock('@/lib/session', async (original) => ({
  ...(await original<typeof import('@/lib/session')>()),
  getCurrentUser: async () => session.user,
}));

describe('el MIME con adjuntos', () => {
  it('multipart/mixed: el texto primero y cada archivo con su nombre (también con acentos)', () => {
    const mime = buildMime({
      from: 'me@example.test',
      to: 'ana@example.test',
      subject: 'Content-Type: no es un encabezado',
      text: 'Va el presupuesto.',
      attachments: [
        { filename: 'presupuesto.pdf', mimetype: 'application/pdf', data: Buffer.from('pdf') },
        { filename: 'año "final".txt', mimetype: 'text/plain', data: Buffer.from('hola') },
      ],
    });
    const head = mime.slice(0, mime.indexOf('\r\n\r\n'));
    expect(head).toContain('Subject: Content-Type: no es un encabezado');
    expect(head).toMatch(/Content-Type: multipart\/mixed; boundary="zs_[a-f0-9]+"/);
    const boundary = /boundary="([^"]+)"/.exec(head)![1];
    const parts = mime.split(`--${boundary}`).slice(1, -1);
    expect(parts).toHaveLength(3);
    expect(parts[0]).toContain('Content-Type: text/plain; charset="UTF-8"');
    expect(Buffer.from(parts[0].split('\r\n\r\n')[1].replace(/\r\n/g, ''), 'base64').toString()).toBe('Va el presupuesto.');
    expect(parts[1]).toContain('Content-Disposition: attachment; filename="presupuesto.pdf"');
    // Las comillas no pueden cerrar el nombre: pasan a espacio; la versión UTF-8 lleva la ñ.
    expect(parts[2]).toContain(`filename="a_o  final .txt"; filename*=UTF-8''${encodeURIComponent('año  final .txt')}`);
    expect(parts[2]).not.toMatch(/filename="[^"]*"[^;\r\n]*"/);
    expect(mime.endsWith(`--${boundary}--`)).toBe(true);
    // Sin adjuntos, igual que antes.
    expect(buildMime({ from: 'a@x.test', to: 'b@x.test', subject: 's', text: 't' })).toContain('Content-Type: text/plain; charset="UTF-8"');
  });

  it('lo grande sale por la subida de Gmail, con el hilo', async () => {
    const calls: Array<{ url: string; type: string; body: string }> = [];
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      calls.push({ url, type: String((init.headers as Record<string, string>)['content-type']), body: String(init.body) });
      return new Response(JSON.stringify({ id: 'sent-1', threadId: 'th-1' }), { status: 200 });
    });
    try {
      const big = buildMime({ from: 'a@x.test', to: 'b@x.test', subject: 's', text: 't', attachments: [{ filename: 'x.bin', mimetype: 'application/octet-stream', data: Buffer.alloc(3_000_000, 1) }] });
      expect(await gmailSend('tok', big, 'th-1')).toEqual({ id: 'sent-1', threadId: 'th-1' });
      expect(calls[0].url).toBe('https://gmail.googleapis.com/upload/gmail/v1/users/me/messages/send?uploadType=multipart');
      expect(calls[0].type).toMatch(/^multipart\/related; boundary=/);
      expect(calls[0].body).toContain('{"threadId":"th-1"}');
      expect(calls[0].body).toContain('Content-Type: message/rfc822');
      // Lo chico sigue por el envío de siempre.
      await gmailSend('tok', buildMime({ from: 'a@x.test', to: 'b@x.test', subject: 's', text: 't' }), null);
      expect(calls[1].url).toBe('https://gmail.googleapis.com/gmail/v1/users/me/messages/send');
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('mandar un correo con adjuntos desde Inbox', () => {
  let w: AccessWorkspace;
  let threadId = '';
  let waThreadId = '';

  beforeEach(() => {
    vi.stubEnv('INBOX_FAKE', '1');
    session.user = null;
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    session.user = null;
  });

  beforeAll(async () => {
    vi.stubEnv('INBOX_FAKE', '1');
    w = await workspaceWithMember('ib-send-att');
    const created = await connectFakeGmail(w.member.id);
    const account = await getAccount(w.member.id, created.id);
    await syncGmail(account);
    threadId = String(((await getDb().prepare("SELECT id FROM inbox_threads WHERE owner_id = ? AND external_id = 'fake-t3'").get(w.member.id)) as { id: string }).id);
    const { createAccount } = await import('@/lib/inbox/core');
    const wa = await createAccount(w.member.id, { kind: 'whatsapp', provider: 'fake', label: 'WhatsApp' });
    waThreadId = (await upsertThread(wa, { externalId: '15550009001@s.whatsapp.net', kind: 'dm', handle: '15550009001' })).id;
    vi.unstubAllEnvs();
  });

  const upload = (name: string, userId = w.member.id) => saveUpload('inbox', name, 'application/pdf', Buffer.from(`contenido de ${name}`), { workspaceId: w.owner.id, userId });

  async function post(id: string, json: unknown) {
    const { POST } = await import('@/lib/routes/inbox/threads/[id]/messages/route');
    return POST(new Request(`http://localhost/api/inbox/threads/${id}/messages`, { method: 'POST', body: JSON.stringify(json), headers: { 'content-type': 'application/json' } }), { params: Promise.resolve({ id }) });
  }

  it('sale con los archivos, el mensaje los muestra como un correo recibido y la copia subida se borra', async () => {
    session.user = asMember(w.owner, w.member);
    const url = await upload('presupuesto.pdf');
    const res = await post(threadId, { body: '', attachments: [{ url, name: 'presupuesto.pdf', type: 'application/pdf' }] });
    expect(res.status).toBe(201);
    const sent = fakeGmailSent().at(-1)!;
    expect(sent.attachments).toEqual([{ filename: 'presupuesto.pdf', mimetype: 'application/pdf', size: 'contenido de presupuesto.pdf'.length }]);
    const data = (await res.json()) as { messages: Array<{ fromMe: boolean; meta?: { attachments?: unknown } }> };
    expect(data.messages.at(-1)).toMatchObject({ fromMe: true, meta: { attachments: [{ name: 'presupuesto.pdf', type: 'application/pdf', size: 28 }] } });
    expect(await fileRowForUrl(url)).toBeFalsy();
  });

  it('un archivo de otra persona no sale (y sigue ahí); en WhatsApp, programado o sin nada, 400', async () => {
    session.user = asMember(w.owner, w.member);
    const other = await upload('ajeno.pdf', w.friend.id);
    const before = fakeGmailSent().length;
    const gone = await post(threadId, { body: 'hola', attachments: [{ url: other, name: 'ajeno.pdf', type: 'application/pdf' }] });
    expect(gone.status).toBe(410);
    expect(await gone.json()).toMatchObject({ error: 'attachment_gone' });
    // Una URL vieja (sin dueño en la base: /uploads o Blob público) no se acepta para adjuntar.
    for (const url of ['/uploads/inbox/a.pdf', 'https://abc.public.blob.vercel-storage.com/inbox/a.pdf']) {
      expect((await post(threadId, { body: 'hola', attachments: [{ url, name: 'a.pdf', type: 'application/pdf' }] })).status).toBe(400);
    }
    expect(fakeGmailSent().length).toBe(before);
    expect(await fileRowForUrl(other)).toBeTruthy();
    const mine = await upload('mio.pdf');
    expect((await post(waThreadId, { body: 'hola', attachments: [{ url: mine, name: 'mio.pdf', type: 'application/pdf' }] })).status).toBe(400);
    expect((await post(threadId, { body: 'hola', sendAt: new Date(Date.now() + 3_600_000).toISOString(), attachments: [{ url: mine, name: 'mio.pdf', type: 'application/pdf' }] })).status).toBe(400);
    expect((await post(threadId, { body: '   ' })).status).toBe(400);
    expect((await post(threadId, { body: 'hola', linkPreview: false, attachments: [{ url: mine, name: 'mio.pdf', type: 'application/pdf' }] })).status).toBe(400);
    expect(await fileRowForUrl(mine)).toBeTruthy();
  });

  it('anónimo 401; otra persona del equipo no manda por este hilo (404)', async () => {
    const url = await upload('x.pdf');
    expect((await post(threadId, { body: 'hola', attachments: [{ url, name: 'x.pdf', type: 'application/pdf' }] })).status).toBe(401);
    session.user = asMember(w.owner, w.friend);
    expect((await post(threadId, { body: 'hola', attachments: [{ url, name: 'x.pdf', type: 'application/pdf' }] })).status).toBe(404);
  });

  it('un correo nuevo también lleva adjuntos', async () => {
    session.user = asMember(w.owner, w.member);
    const url = await upload('plano.pdf');
    const { POST } = await import('@/app/api/inbox/compose/route');
    const res = await POST(new Request('http://localhost/api/inbox/compose', { method: 'POST', body: JSON.stringify({ channel: 'gmail', to: 'bea@example.test', subject: 'Plano', body: 'Te lo paso', attachments: [{ url, name: 'plano.pdf', type: 'application/pdf' }] }), headers: { 'content-type': 'application/json' } }));
    expect(res.status).toBe(201);
    expect(fakeGmailSent().at(-1)).toMatchObject({ to: 'bea@example.test', attachments: [{ filename: 'plano.pdf' }] });
  });
});
