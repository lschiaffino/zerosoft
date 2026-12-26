import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createContact, createCompany } from '@/lib/crm';
import { getDb, type CrmEmailRow } from '@/lib/db';
import { upsertIntegration } from '@/lib/integrations';
import { GMAIL_READ_SCOPE, GMAIL_SEND_SCOPE } from '@/lib/gmail';
import { listEmailThreads, sendCrmEmail } from '@/lib/crm-email';
import { EMAIL_ATTACHMENTS_MAX, checkEmailAttachments, parseStoredAttachments, resolveEmailAttachments } from '@/lib/crm-email-attachments';
import { processScheduledEmails, scheduleCrmEmail, scheduledAttachmentIds, sendScheduledNow, listScheduledEmails } from '@/lib/crm-email-scheduled';
import { createRecordFile } from '@/lib/crm-files';
import { sendCrmEmailAndSave } from '@/lib/crm-workflows';
import { saveUpload } from '@/lib/uploads';
import { makeUser } from './helpers';

/** Un archivo guardado de verdad en los Archivos de un registro. */
async function recordFile(ws: string, entity: 'contact' | 'company' | 'deal', recordId: string, name: string, text: string) {
  const data = Buffer.from(text, 'utf8');
  const url = await saveUpload('tasks', name, 'text/plain', data, { workspaceId: ws, userId: ws });
  return createRecordFile(ws, entity, recordId, { filename: name, contentType: 'text/plain', size: data.length, url });
}

describe('adjuntos de un email del CRM: qué archivos valen', () => {
  it('los del mismo registro, en el orden pedido', async () => {
    const u = await makeUser('att-ok');
    const c = await createContact(u.id, { email: 'a@client.test' });
    const one = await recordFile(u.id, 'contact', c.id, 'propuesta.txt', 'Propuesta');
    const two = await recordFile(u.id, 'contact', c.id, 'precios.txt', 'Precios 2027');
    const res = await resolveEmailAttachments(u.id, { type: 'contact', id: c.id }, [two.id, one.id, two.id]);
    if (!res.ok) throw new Error(res.error);
    expect(res.files.map((f) => [f.filename, f.data.toString('utf8')])).toEqual([
      ['precios.txt', 'Precios 2027'],
      ['propuesta.txt', 'Propuesta'],
    ]);
    expect(res.stored.map((f) => f.id)).toEqual([two.id, one.id]);
    expect(await resolveEmailAttachments(u.id, { type: 'contact', id: c.id }, [])).toEqual({ ok: true, files: [], stored: [] });
  });

  it('uno de otro registro o de otro workspace corta todo', async () => {
    const u = await makeUser('att-mine');
    const other = await makeUser('att-other');
    const c = await createContact(u.id, { email: 'a@client.test' });
    const company = await createCompany(u.id, { name: 'Acme' });
    const theirs = await createContact(other.id, { email: 'b@client.test' });
    const mine = await recordFile(u.id, 'contact', c.id, 'mio.txt', 'x');
    const onCompany = await recordFile(u.id, 'company', company.id, 'empresa.txt', 'x');
    const foreign = await recordFile(other.id, 'contact', theirs.id, 'ajeno.txt', 'secreto');
    const at = { type: 'contact' as const, id: c.id };
    expect(await resolveEmailAttachments(u.id, at, [mine.id, onCompany.id])).toEqual({ ok: false, error: 'attachment_not_found' });
    expect(await resolveEmailAttachments(u.id, at, [mine.id, foreign.id])).toEqual({ ok: false, error: 'attachment_not_found' });
    // Tampoco pidiéndolo desde el registro ajeno con el workspace propio.
    expect(await resolveEmailAttachments(u.id, { type: 'contact', id: theirs.id }, [foreign.id])).toEqual({ ok: false, error: 'attachment_not_found' });
    expect(await resolveEmailAttachments(u.id, at, ['no-existe'])).toEqual({ ok: false, error: 'attachment_not_found' });
  });

  it('demasiados archivos, o demasiado peso, no salen', async () => {
    const u = await makeUser('att-limits');
    const c = await createContact(u.id, { email: 'a@client.test' });
    const many = Array.from({ length: EMAIL_ATTACHMENTS_MAX + 1 }, (_, i) => `id-${i}`);
    expect(await resolveEmailAttachments(u.id, { type: 'contact', id: c.id }, many)).toEqual({ ok: false, error: 'too_many_attachments' });
    // El tamaño que dice la fila alcanza para cortar antes de leer nada.
    const big = await createRecordFile(u.id, 'contact', c.id, { filename: 'grande.pdf', contentType: 'application/pdf', size: 16 * 1024 * 1024, url: '/api/files/no-importa/grande.pdf' });
    expect(await resolveEmailAttachments(u.id, { type: 'contact', id: c.id }, [big.id])).toEqual({ ok: false, error: 'attachments_too_large' });
    // Un archivo cuyo contenido ya no está: no se manda el email sin él.
    const gone = await createRecordFile(u.id, 'contact', c.id, { filename: 'perdido.pdf', contentType: 'application/pdf', size: 10, url: '/api/files/no-existe/perdido.pdf' });
    expect(await resolveEmailAttachments(u.id, { type: 'contact', id: c.id }, [gone.id])).toEqual({ ok: false, error: 'attachment_unavailable' });
  });

  it('lo guardado con el email se lee aunque venga roto', () => {
    expect(parseStoredAttachments('')).toEqual([]);
    expect(parseStoredAttachments('no es json')).toEqual([]);
    expect(parseStoredAttachments('{"a":1}')).toEqual([]);
    expect(parseStoredAttachments(JSON.stringify([{ id: 'f1', filename: 'a.pdf', content_type: 'application/pdf', size: '12', url: '/api/files/x/a.pdf' }, { nada: true }]))).toEqual([
      { id: 'f1', filename: 'a.pdf', content_type: 'application/pdf', size: 12, url: '/api/files/x/a.pdf' },
    ]);
  });
});

describe('mandar un email con adjuntos', () => {
  beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('desde la ficha: el adjunto queda con el email y se ve en el hilo', async () => {
    const u = await makeUser('att-send');
    const c = await createContact(u.id, { email: 'a@client.test' });
    const file = await recordFile(u.id, 'contact', c.id, 'propuesta.txt', 'Propuesta 2027');
    const res = await sendCrmEmailAndSave(u.id, {
      recordType: 'contact',
      recordId: c.id,
      to: 'a@client.test',
      subject: 'Propuesta',
      body: 'Va adjunta.',
      fromEmail: u.email,
      senderId: u.id,
      attachments: [file.id],
    });
    expect(res.ok).toBe(true);
    const row = (await getDb().prepare('SELECT * FROM crm_emails WHERE id = ?').get(res.email!.id)) as CrmEmailRow;
    expect(parseStoredAttachments(row.attachments)).toEqual([{ id: file.id, filename: 'propuesta.txt', content_type: 'text/plain', size: 14, url: file.url }]);
    const thread = (await listEmailThreads(u.id, { contactId: c.id })).threads[0];
    expect(thread.messages[0].files).toEqual([{ id: file.id, filename: 'propuesta.txt', content_type: 'text/plain', size: 14, url: file.url }]);
  });

  it('un archivo que no es de ese registro no manda nada', async () => {
    const u = await makeUser('att-refuse');
    const c = await createContact(u.id, { email: 'a@client.test' });
    const other = await createContact(u.id, { email: 'b@client.test' });
    const file = await recordFile(u.id, 'contact', other.id, 'otro.txt', 'x');
    const res = await sendCrmEmailAndSave(u.id, {
      recordType: 'contact',
      recordId: c.id,
      to: 'a@client.test',
      subject: 's',
      body: 'b',
      fromEmail: u.email,
      senderId: u.id,
      attachments: [file.id],
    });
    expect(res).toEqual({ ok: false, error: 'attachment_not_found' });
    const n = (await getDb().prepare('SELECT COUNT(*) AS n FROM crm_emails WHERE user_id = ?').get(u.id)) as { n: number };
    expect(Number(n.n)).toBe(0);
  });

  it('por Gmail el archivo va dentro del mensaje', async () => {
    const u = await makeUser('att-gmail');
    const c = await createContact(u.id, { email: 'a@client.test' });
    await upsertIntegration({
      userId: u.id,
      provider: 'gmail',
      email: 'me@acme.test',
      accessToken: 'tok',
      refreshToken: 'refresh',
      expiresAt: Date.now() + 3_600_000,
      scope: `openid email ${GMAIL_READ_SCOPE} ${GMAIL_SEND_SCOPE}`,
    });
    const raws: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(String(input));
        const json = (data: unknown) => new Response(JSON.stringify(data), { status: 200, headers: { 'content-type': 'application/json' } });
        if (url.pathname.endsWith('/messages/send')) {
          raws.push(Buffer.from((JSON.parse(String(init?.body ?? '{}')) as { raw: string }).raw, 'base64url').toString('utf8'));
          return json({ id: 'sent-1', threadId: 'thr-1' });
        }
        return json({ id: 'sent-1', threadId: 'thr-1', payload: { headers: [{ name: 'Message-ID', value: '<sent-1@mail.gmail.com>' }] } });
      }),
    );
    const data = Buffer.from('Propuesta 2027', 'utf8');
    const res = await sendCrmEmail(u.id, {
      senderId: u.id,
      senderEmail: u.email,
      contactId: c.id,
      to: 'a@client.test',
      subject: 'Propuesta',
      body: 'Va adjunta.',
      tracking: false,
      attachments: {
        files: [{ filename: 'propuesta.txt', mimetype: 'text/plain', data }],
        stored: [{ id: 'f1', filename: 'propuesta.txt', content_type: 'text/plain', size: data.length, url: '/api/files/x/propuesta.txt' }],
      },
    });
    expect(res.ok && res.via).toBe('gmail');
    expect(raws[0]).toContain('multipart/mixed');
    expect(raws[0]).toContain('propuesta.txt');
    expect(raws[0]).toContain(data.toString('base64'));
  });

  it('programado: los adjuntos se revisan al programar y salen con el email a su hora', async () => {
    const u = await makeUser('att-sched');
    const c = await createContact(u.id, { email: 'a@client.test' });
    const other = await createContact(u.id, { email: 'b@client.test' });
    const file = await recordFile(u.id, 'contact', c.id, 'propuesta.txt', 'Propuesta 2027');
    const elsewhere = await recordFile(u.id, 'contact', other.id, 'otro.txt', 'x');
    const at = { type: 'contact' as const, id: c.id };
    // Al programar no se leen los bytes, pero un archivo de otra ficha se rechaza ya.
    expect(await checkEmailAttachments(u.id, at, [file.id, file.id])).toEqual({ ok: true, ids: [file.id] });
    expect(await checkEmailAttachments(u.id, at, [file.id, elsewhere.id])).toEqual({ ok: false, error: 'attachment_not_found' });
    expect(await checkEmailAttachments(u.id, at, [])).toEqual({ ok: true, ids: [] });

    const now = new Date();
    const res = await scheduleCrmEmail(
      u.id,
      { senderId: u.id, fromEmail: u.email, recordType: 'contact', recordId: c.id, to: 'a@client.test', subject: 'Propuesta', body: 'Va adjunta.', tracking: false, attachments: [file.id], sendAt: new Date(now.getTime() + 2 * 60_000) },
      now,
    );
    if (!res.ok) throw new Error(res.error);
    expect(res.scheduled.attachments).toBe(1);
    expect((await listScheduledEmails(u.id, u.id, 'contact', c.id))[0].attachments).toBe(1);
    await processScheduledEmails({ now: new Date(now.getTime() + 3 * 60_000) });
    const row = (await getDb().prepare('SELECT * FROM crm_emails WHERE user_id = ? AND subject = ?').get(u.id, 'Propuesta')) as CrmEmailRow;
    expect(parseStoredAttachments(row.attachments).map((f) => f.filename)).toEqual(['propuesta.txt']);
  });

  it('programado: si el archivo se borró antes de la hora, el email no sale sin él', async () => {
    const u = await makeUser('att-sched-gone');
    const c = await createContact(u.id, { email: 'a@client.test' });
    const file = await recordFile(u.id, 'contact', c.id, 'propuesta.txt', 'Propuesta 2027');
    const now = new Date();
    const res = await scheduleCrmEmail(
      u.id,
      { senderId: u.id, fromEmail: u.email, recordType: 'contact', recordId: c.id, to: 'a@client.test', subject: 'Sin archivo', body: 'Va adjunta.', tracking: false, attachments: [file.id], sendAt: new Date(now.getTime() + 2 * 60_000) },
      now,
    );
    if (!res.ok) throw new Error(res.error);
    await getDb().prepare('DELETE FROM crm_record_files WHERE id = ?').run(file.id);
    expect(await sendScheduledNow(u.id, u.id, res.scheduled.id)).toMatchObject({ ok: false, error: 'attachment_not_found' });
    const n = (await getDb().prepare('SELECT COUNT(*) AS n FROM crm_emails WHERE user_id = ?').get(u.id)) as { n: number };
    expect(Number(n.n)).toBe(0);
    const failed = (await listScheduledEmails(u.id, u.id, 'contact', c.id))[0];
    expect(failed).toMatchObject({ status: 'failed', error: 'attachment_not_found', attachments: 1 });
  });

  it('los ids guardados con un programado se leen aunque vengan rotos', () => {
    expect(scheduledAttachmentIds('')).toEqual([]);
    expect(scheduledAttachmentIds(null)).toEqual([]);
    expect(scheduledAttachmentIds('no es json')).toEqual([]);
    expect(scheduledAttachmentIds('{"a":1}')).toEqual([]);
    expect(scheduledAttachmentIds('["f1", 2, "", "f2"]')).toEqual(['f1', 'f2']);
  });
});
