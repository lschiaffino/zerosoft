/**
 * Inbox, correos de Gmail: los adjuntos se leen del mensaje (sin los inline de una firma), se guardan como referencia
 * y se bajan por /api/inbox/media/<id>?att=<n> solo por la dueña del Inbox. Uno más grande que lo que devuelve una
 * función se abre en Gmail. Cuenta de prueba (INBOX_FAKE=1) y datos inventados.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import { parseGmailMessage } from '@/lib/gmail';
import { connectFakeGmail, emailAttachmentOf, syncGmail } from '@/lib/inbox/gmail';
import { asMember, asOwner, workspaceWithMember, type AccessWorkspace } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as unknown }));
vi.mock('@/lib/session', async (original) => ({
  ...(await original<typeof import('@/lib/session')>()),
  getCurrentUser: async () => session.user,
}));

const b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64url');

describe('adjuntos al leer un correo de Gmail', () => {
  it('toma los adjuntos con su parte (también las imágenes puestas en el texto) y sigue leyendo el texto', () => {
    const m = parseGmailMessage({
      id: 'm1',
      threadId: 't1',
      payload: {
        mimeType: 'multipart/mixed',
        headers: [{ name: 'Subject', value: 'Presupuesto' }],
        parts: [
          {
            partId: '0',
            mimeType: 'multipart/related',
            parts: [
              { partId: '0.0', mimeType: 'text/plain', body: { data: b64('Te paso el presupuesto.') } },
              { partId: '0.1', mimeType: 'image/png', filename: 'firma.png', headers: [{ name: 'Content-Disposition', value: 'inline; filename="firma.png"' }, { name: 'Content-ID', value: '<firma>' }], body: { attachmentId: 'a0', size: 900 } },
            ],
          },
          { partId: '1', mimeType: 'application/pdf', filename: 'presupuesto.pdf', headers: [{ name: 'Content-Disposition', value: 'attachment; filename="presupuesto.pdf"' }], body: { attachmentId: 'a1', size: 52_000 } },
          // Inline sin Content-ID (algunos clientes mandan así una foto adjunta): cuenta como adjunto.
          { partId: '2', mimeType: 'image/jpeg', filename: 'foto.jpg', headers: [{ name: 'Content-Disposition', value: 'inline' }], body: { attachmentId: 'a2', size: 120_000 } },
        ],
      },
    });
    expect(m.text).toBe('Te paso el presupuesto.');
    expect(m.attachments).toEqual([
      // La imagen del texto guarda su Content-ID: el documento del correo la pone en su lugar (lib/inbox/email-html.ts).
      { part: '0.1', name: 'firma.png', type: 'image/png', size: 900, cid: 'firma' },
      { part: '1', name: 'presupuesto.pdf', type: 'application/pdf', size: 52_000 },
      { part: '2', name: 'foto.jpg', type: 'image/jpeg', size: 120_000 },
    ]);
    // Un nombre largo con emoji se corta por caracteres (nunca a la mitad de uno).
    const long = parseGmailMessage({ id: 'm3', payload: { partId: '', mimeType: 'application/pdf', filename: `${'a'.repeat(199)}😀😀`, body: { attachmentId: 'x', size: 1 } } });
    expect(long.attachments?.[0]).toMatchObject({ part: '' });
    expect(Array.from(long.attachments![0].name)).toHaveLength(200);
    expect(() => encodeURIComponent(long.attachments![0].name)).not.toThrow();
    // Sin adjuntos, el campo no está (los demás usos del parser no cambian).
    expect(parseGmailMessage({ id: 'm2', payload: { mimeType: 'text/plain', body: { data: b64('hola') } } }).attachments).toBeUndefined();
  });

  it('emailAttachmentOf solo devuelve un adjunto guardado bien formado', () => {
    const meta = JSON.stringify({ attachments: [{ part: '1', name: 'a.pdf', type: 'application/pdf', size: 10 }, { name: 'sin-parte.pdf' }] });
    expect(emailAttachmentOf(meta, 0)).toEqual({ part: '1', name: 'a.pdf', type: 'application/pdf', size: 10 });
    expect(emailAttachmentOf(meta, 1)).toBeNull();
    expect(emailAttachmentOf(meta, 5)).toBeNull();
    expect(emailAttachmentOf('no json', 0)).toBeNull();
    expect(emailAttachmentOf(meta, -1)).toBeNull();
  });
});

describe('bajar un adjunto: solo la dueña del Inbox', () => {
  let w: AccessWorkspace;
  let messageId = '';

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
    w = await workspaceWithMember('ib-att');
    // El Inbox es de la persona (member), aunque esté dentro del workspace de otro.
    const { getAccount } = await import('@/lib/inbox/core');
    const created = await connectFakeGmail(w.member.id);
    await syncGmail(await getAccount(w.member.id, created.id));
    const row = (await getDb()
      .prepare("SELECT m.id, m.meta FROM inbox_messages m JOIN inbox_threads t ON t.id = m.thread_id WHERE t.owner_id = ? AND t.external_id = 'fake-t1'")
      .get(w.member.id)) as { id: string; meta: string };
    messageId = row.id;
    expect(JSON.parse(row.meta).attachments).toHaveLength(2);
    vi.unstubAllEnvs();
  });

  async function get(att: string) {
    const { GET } = await import('@/lib/routes/inbox/media/[id]/route');
    return GET(new Request(`http://localhost/api/inbox/media/${messageId}?att=${att}`), { params: Promise.resolve({ id: messageId }) });
  }

  it('anónimo 401; otro workspace, otra persona del equipo y el owner del workspace 404', async () => {
    expect((await get('0')).status).toBe(401);
    session.user = asOwner(w.stranger);
    expect((await get('0')).status).toBe(404);
    session.user = asMember(w.owner, w.friend);
    expect((await get('0')).status).toBe(404);
    session.user = asOwner(w.owner);
    expect((await get('0')).status).toBe(404);
  });

  it('la dueña lo baja como archivo; uno grande abre el hilo en Gmail; un índice que no está, 404', async () => {
    session.user = asMember(w.owner, w.member);
    const res = await get('0');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-disposition')).toMatch(/^attachment; filename="contrato-alquiler\.pdf"/);
    expect(res.headers.get('content-type')).toBe('application/octet-stream');
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('content-security-policy')).toBe("default-src 'none'; sandbox");
    expect(res.headers.get('content-disposition')).toContain("filename*=UTF-8''contrato-alquiler.pdf");
    expect(Buffer.from(await res.arrayBuffer()).toString('utf8')).toContain('contrato-alquiler.pdf');
    const big = await get('1');
    expect(big.status).toBe(302);
    expect(new URL(big.headers.get('location')!).host).toBe('mail.google.com');
    expect((await get('2')).status).toBe(404);
    expect((await get('x')).status).toBe(404);
  });

  it('los adjuntos llegan a la pantalla sin la parte del mensaje de Gmail', async () => {
    const { listMessages, getThreadRow } = await import('@/lib/inbox/core');
    const row = (await getDb().prepare('SELECT thread_id FROM inbox_messages WHERE id = ?').get(messageId)) as { thread_id: string };
    await getThreadRow(w.member.id, row.thread_id);
    const msg = (await listMessages(w.member.id, row.thread_id)).messages.find((m) => m.id === messageId)!;
    expect(msg.meta?.attachments).toEqual([
      { name: 'contrato-alquiler.pdf', type: 'application/pdf', size: 48_213 },
      { name: 'planos-del-departamento.zip', type: 'application/zip', size: 12_400_000 },
    ]);
  });

  it('un correo guardado sin adjuntos los completa cuando el hilo vuelve a pasar', async () => {
    const { applyGmailThread } = await import('@/lib/inbox/gmail');
    const { getAccount } = await import('@/lib/inbox/core');
    vi.stubEnv('INBOX_FAKE', '1');
    const acc = (await getDb().prepare("SELECT id FROM inbox_accounts WHERE owner_id = ? AND kind = 'gmail'").get(w.member.id)) as { id: string };
    const account = await getAccount(w.member.id, acc.id);
    const base = { threadId: 'old-t', labelIds: ['INBOX'], subject: 'Viejo', from: 'Bea <bea@example.test>', to: account.address, cc: '', messageId: '<old@example.test>', inReplyTo: '', references: '', snippet: 'hola', text: 'hola', html: '', internalDate: new Date(Date.now() - 86_400_000).toISOString() };
    await applyGmailThread(account, 'old-t', [{ ...base, id: 'old-m1' }]);
    await applyGmailThread(account, 'old-t', [{ ...base, id: 'old-m1', attachments: [{ part: '1', name: 'factura.pdf', type: 'application/pdf', size: 900 }] }]);
    const row = (await getDb().prepare("SELECT meta FROM inbox_messages WHERE owner_id = ? AND external_id = 'old-m1'").get(w.member.id)) as { meta: string };
    expect(JSON.parse(row.meta).attachments[0].name).toBe('factura.pdf');
  });
});
