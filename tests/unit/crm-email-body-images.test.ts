import { afterEach, describe, expect, it, vi } from 'vitest';
import { createContact } from '@/lib/crm';
import { getDb, type CrmEmailRow } from '@/lib/db';
import { bodyInlineImages, canSeeEmailImageRecord, EMAIL_BODY_IMAGES_MAX, emailImageScopeAllows, keepMarkdownImages, saveEmailBodyImage } from '@/lib/crm-email-body-images';
import { saveSignatureImage, SIGNATURE_IMAGE_MAX_BYTES } from '@/lib/crm-email-signature-image';
import { setEmailSignature } from '@/lib/crm-email-signature';
import { processScheduledEmails, scheduleCrmEmail } from '@/lib/crm-email-scheduled';
import { addTicketContact } from '@/lib/crm-ticket-contacts';
import { createTicket } from '@/lib/crm-tickets';
import { createLead } from '@/lib/crm-leads';
import { createObject, createRecord } from '@/lib/crm-objects';
import { makeScope } from '@/lib/crm-visibility';
import { sendCrmEmailAndSave } from '@/lib/crm-workflows';
import { fileRowForUrl } from '@/lib/files/store';
import { GMAIL_READ_SCOPE, GMAIL_SEND_SCOPE } from '@/lib/gmail';
import { upsertIntegration } from '@/lib/integrations';
import type { SessionUser } from '@/lib/session';
import { makeUser } from './helpers';

/** PNG de 1×1 (datos inventados). */
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

/** PNG válido solo en su cabecera, del ancho y alto pedidos. */
function pngOf(width: number, height: number): Buffer {
  const b = Buffer.from(PNG);
  b.writeUInt32BE(width, 16);
  b.writeUInt32BE(height, 20);
  return b;
}

afterEach(() => vi.unstubAllGlobals());

/** Lo que Gmail recibe al mandar (el MIME), con un Gmail simulado. */
function fakeGmail(): { raws: string[] } {
  const raws: string[] = [];
  const json = (data: unknown) => new Response(JSON.stringify(data), { status: 200, headers: { 'content-type': 'application/json' } });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/messages/send')) {
        const body = JSON.parse(String(init?.body ?? '{}')) as { raw: string };
        raws.push(Buffer.from(body.raw, 'base64url').toString('utf8'));
        return json({ id: `sent-${raws.length}`, threadId: 'thr-1' });
      }
      return json({ payload: { headers: [{ name: 'Message-ID', value: '<sent@mail.test>' }] } });
    }),
  );
  return { raws };
}

async function connectGmail(personId: string) {
  await upsertIntegration({
    userId: personId,
    provider: 'gmail',
    email: 'me@team.test',
    accessToken: 'tok',
    refreshToken: 'refresh',
    expiresAt: Date.now() + 3_600_000,
    scope: `openid email ${GMAIL_READ_SCOPE} ${GMAIL_SEND_SCOPE}`,
  });
}

describe('imágenes en el cuerpo de un email del CRM', () => {
  it('se sube una imagen chica para un registro, con las reglas de la imagen de la firma', async () => {
    const u = await makeUser('bodyimg-up');
    const c = await createContact(u.id, { firstName: 'Ana', email: 'ana-bi1@client.test' });
    const record = { type: 'contact' as const, id: c.id };
    const saved = await saveEmailBodyImage(u.id, u.id, record, { name: 'capture.png', type: 'image/png', data: PNG });
    expect(saved.url).toMatch(/^\/api\/files\/[\w-]+\/capture\.png$/);
    expect(await fileRowForUrl(saved.url)).toMatchObject({ workspace_id: u.id, user_id: u.id, access: 'workspace', app: 'crm', mime: 'image/png', scope: `crm-email-contact:${c.id}` });
    await expect(saveEmailBodyImage(u.id, u.id, record, { name: 'big.png', type: 'image/png', data: Buffer.alloc(SIGNATURE_IMAGE_MAX_BYTES + 1) })).rejects.toMatchObject({ code: 'email_image_too_large', status: 413 });
    await expect(saveEmailBodyImage(u.id, u.id, record, { name: 'doc.pdf', type: 'application/pdf', data: PNG })).rejects.toMatchObject({ code: 'email_image_type' });
    await expect(saveEmailBodyImage(u.id, u.id, record, { name: 'draw.svg', type: 'image/svg+xml', data: PNG })).rejects.toMatchObject({ code: 'email_image_type' });
    await expect(saveEmailBodyImage(u.id, u.id, record, { name: 'notes.txt', type: 'image/png', data: PNG })).rejects.toMatchObject({ code: 'email_image_type' });
    await expect(saveEmailBodyImage(u.id, u.id, record, { name: 'empty.png', type: 'image/png', data: Buffer.alloc(0) })).rejects.toMatchObject({ code: 'invalid_input' });
  });

  it('la imagen la abre solo quien ve el registro', async () => {
    const u = await makeUser('bodyimg-see');
    const other = await makeUser('bodyimg-see2');
    const c = await createContact(u.id, { firstName: 'Ana', email: 'ana-bi2@client.test', ownerId: u.id });
    const ticket = await createTicket(u.id, { name: 'Printer', ownerId: u.id });
    expect(await canSeeEmailImageRecord(u.id, { type: 'contact', id: c.id }, undefined)).toBe(true);
    expect(await canSeeEmailImageRecord(u.id, { type: 'contact', id: c.id }, makeScope([u.id]))).toBe(true);
    // Un compañero que solo ve lo suyo, otro workspace y un registro que no existe: no.
    expect(await canSeeEmailImageRecord(u.id, { type: 'contact', id: c.id }, makeScope(['someone-else']))).toBe(false);
    expect(await canSeeEmailImageRecord(other.id, { type: 'contact', id: c.id }, undefined)).toBe(false);
    expect(await canSeeEmailImageRecord(u.id, { type: 'deal', id: c.id }, undefined)).toBe(false);
    expect(await canSeeEmailImageRecord(u.id, { type: 'ticket', id: ticket.id }, makeScope([u.id]))).toBe(true);
    expect(await canSeeEmailImageRecord(u.id, { type: 'ticket', id: ticket.id }, makeScope(['someone-else']))).toBe(false);
    expect(await canSeeEmailImageRecord(u.id, { type: 'lead' as 'contact', id: c.id }, undefined)).toBe(false);
    // El permiso de /api/files: el dueño del workspace ve el registro; otro workspace, no; un scope mal armado, tampoco.
    const owner = { id: u.id, role: 'owner' } as SessionUser;
    const stranger = { id: other.id, role: 'owner' } as SessionUser;
    expect(await emailImageScopeAllows(owner, 'contact', c.id)).toBe(true);
    expect(await emailImageScopeAllows(stranger, 'contact', c.id)).toBe(false);
    expect(await emailImageScopeAllows(owner, 'deal', c.id)).toBe(false);
    const { scopeAllows } = await import('@/lib/files/scopes');
    expect(await scopeAllows(`crm-email-contact:${c.id}`, owner)).toBe(true);
    expect(await scopeAllows(`crm-email-ticket:${ticket.id}`, owner)).toBe(true);
    expect(await scopeAllows(`crm-email-contact:${c.id}`, stranger)).toBe(false);
    expect(await scopeAllows(`crm-email-lead:${c.id}`, owner)).toBe(false);
  });

  it('leads y registros de objetos propios guardan las imágenes de sus notas, que abre solo quien ve el registro', async () => {
    const u = await makeUser('bodyimg-lead');
    const other = await makeUser('bodyimg-lead2');
    const lead = await createLead(u.id, { name: 'Prospect', ownerId: u.id });
    const made = await createObject(u.id, { singular: 'Vehicle', plural: 'Vehicles' });
    if (!made.ok) throw new Error('object');
    const rec = await createRecord(u.id, made.object.id, { name: 'AB-123', ownerId: u.id });
    for (const [record, prefix] of [
      [{ type: 'lead' as const, id: lead.id }, 'crm-email-lead'],
      [{ type: 'objectRecord' as const, id: rec.id }, 'crm-email-object'],
    ] as const) {
      const saved = await saveEmailBodyImage(u.id, u.id, record, { name: 'shot.png', type: 'image/png', data: PNG });
      expect(await fileRowForUrl(saved.url)).toMatchObject({ workspace_id: u.id, access: 'workspace', scope: `${prefix}:${record.id}` });
      expect(await canSeeEmailImageRecord(u.id, record, undefined)).toBe(true);
      expect(await canSeeEmailImageRecord(u.id, record, makeScope([u.id]))).toBe(true);
      // Un compañero que solo ve lo suyo, otro workspace y el id de otro tipo: no.
      expect(await canSeeEmailImageRecord(u.id, record, makeScope(['someone-else']))).toBe(false);
      expect(await canSeeEmailImageRecord(other.id, record, undefined)).toBe(false);
      expect(await canSeeEmailImageRecord(u.id, { type: record.type === 'lead' ? 'objectRecord' : 'lead', id: record.id }, undefined)).toBe(false);
      const { scopeAllows } = await import('@/lib/files/scopes');
      expect(await scopeAllows(`${prefix}:${record.id}`, { id: u.id, role: 'owner' } as SessionUser)).toBe(true);
      expect(await scopeAllows(`${prefix}:${record.id}`, { id: other.id, role: 'owner' } as SessionUser)).toBe(false);
    }
  });

  it('en un email solo viajan las imágenes subidas para ese registro, hasta el tope', async () => {
    const u = await makeUser('bodyimg-own');
    const mate = await makeUser('bodyimg-mate');
    const c = await createContact(u.id, { firstName: 'Ana', email: 'ana-bi3@client.test' });
    const d = await createContact(u.id, { firstName: 'Beto', email: 'beto-bi3@client.test' });
    const record = { type: 'contact' as const, id: c.id };
    const mine = await saveEmailBodyImage(u.id, u.id, record, { name: 'wide.png', type: 'image/png', data: pngOf(1120, 400) });
    const elsewhere = await saveEmailBodyImage(u.id, u.id, { type: 'contact', id: d.id }, { name: 'other.png', type: 'image/png', data: PNG });
    const foreign = await saveEmailBodyImage(mate.id, mate.id, { type: 'contact', id: c.id }, { name: 'foreign.png', type: 'image/png', data: PNG });
    const sig = await saveSignatureImage(u.id, u.id, { name: 'logo.png', type: 'image/png', data: PNG });
    const md = `Look:\n\n![wide](${mine.url})\n\n![b](${elsewhere.url}) ![c](${foreign.url}) ![d](${sig.url}) ![e](https://example.com/x.png) ![again](${mine.url})`;
    const images = await bodyInlineImages(u.id, record, md);
    expect(images.map((i) => i.url)).toEqual([mine.url]);
    // Entra en 560 de ancho sin deformarse.
    expect(images[0]).toMatchObject({ filename: 'wide.png', mimetype: 'image/png', width: 560, height: 200 });
    expect(images[0].cid).toMatch(/^body1\.[\w-]+@zerosoft$/);
    expect(keepMarkdownImages(md, new Set(images.map((i) => i.url)))).toBe(`Look:\n\n![wide](${mine.url})\n\nb c d e ![again](${mine.url})`);
    expect(await bodyInlineImages(u.id, record, 'No images')).toEqual([]);
    // Hasta el tope por email.
    const many: string[] = [];
    for (let i = 0; i < EMAIL_BODY_IMAGES_MAX + 1; i++) many.push((await saveEmailBodyImage(u.id, u.id, record, { name: `n${i}.png`, type: 'image/png', data: PNG })).url);
    expect(await bodyInlineImages(u.id, record, many.map((url) => `![x](${url})`).join(' '))).toHaveLength(EMAIL_BODY_IMAGES_MAX);
  });

  it('el email sale con la imagen adentro y queda en lo registrado; una imagen de otro registro queda como texto', async () => {
    const u = await makeUser('bodyimg-send');
    await connectGmail(u.id);
    const gmail = fakeGmail();
    const c = await createContact(u.id, { firstName: 'Ana', email: 'ana-bi4@client.test' });
    const d = await createContact(u.id, { firstName: 'Beto', email: 'beto-bi4@client.test' });
    const mine = await saveEmailBodyImage(u.id, u.id, { type: 'contact', id: c.id }, { name: 'capture.png', type: 'image/png', data: PNG });
    const elsewhere = await saveEmailBodyImage(u.id, u.id, { type: 'contact', id: d.id }, { name: 'other.png', type: 'image/png', data: PNG });
    const sig = await saveSignatureImage(u.id, u.id, { name: 'logo.png', type: 'image/png', data: PNG });
    await setEmailSignature(u.id, u.id, `**Ana**\n\n![logo](${sig.url})`, 'md');
    const res = await sendCrmEmailAndSave(u.id, {
      recordType: 'contact',
      recordId: c.id,
      to: c.email,
      subject: 'Capture',
      body: `See **this**:\n\n![capture](${mine.url})\n\n![elsewhere](${elsewhere.url})`,
      bodyFormat: 'md',
      signature: true,
      fromEmail: u.email,
      senderId: u.id,
      tracking: false,
    });
    if (!res.ok || !res.email) throw new Error(res.error);
    const raw = gmail.raws[0];
    // Dos imágenes adentro: la del cuerpo y la de la firma, cada una con su Content-ID.
    expect(raw).toContain('multipart/related');
    expect(raw.match(/Content-ID: <body1\.[\w-]+@zerosoft>/g)).toHaveLength(1);
    expect(raw.match(/Content-ID: <sig1\.[\w-]+@zerosoft>/g)).toHaveLength(1);
    expect(raw).not.toContain('/api/files/');
    // Lo registrado: la imagen del cuerpo queda (la abre quien ve el registro); la de la firma y la ajena, no.
    const row = (await getDb().prepare('SELECT * FROM crm_emails WHERE id = ?').get(res.email.id)) as CrmEmailRow;
    expect(row.body_md).toContain(`![capture](${mine.url})`);
    expect(row.body_md).not.toContain(elsewhere.url);
    expect(row.body_md).toContain('elsewhere');
    expect(row.body_md).not.toContain(sig.url);
    expect(row.body_text).not.toContain('/api/files/');
    expect(row.body_html ?? '').not.toContain('<img');
  });

  it('un email de texto plano no lleva imágenes, y uno programado desde un ticket sí', async () => {
    const u = await makeUser('bodyimg-later');
    await connectGmail(u.id);
    const gmail = fakeGmail();
    const c = await createContact(u.id, { firstName: 'Ana', email: 'ana-bi5@client.test' });
    const ticket = await createTicket(u.id, { name: 'Printer' });
    await addTicketContact(u.id, ticket.id, c.id);
    const img = await saveEmailBodyImage(u.id, u.id, { type: 'ticket', id: ticket.id }, { name: 'steps.png', type: 'image/png', data: PNG });
    const base = { recordType: 'ticket' as const, recordId: ticket.id, to: c.email, subject: 'Steps', body: `![steps](${img.url})`, fromEmail: u.email, senderId: u.id, tracking: false };
    const plain = await sendCrmEmailAndSave(u.id, base);
    expect(plain.ok).toBe(true);
    expect(gmail.raws[0]).not.toContain('Content-ID:');
    const scheduled = await scheduleCrmEmail(u.id, { ...base, cc: '', bcc: '', bodyFormat: 'md', signature: false, threadId: null, attachments: [], sendAt: new Date(Date.now() + 120_000).toISOString() });
    if (!scheduled.ok) throw new Error(scheduled.error);
    await processScheduledEmails({ now: new Date(Date.now() + 300_000) });
    expect(gmail.raws).toHaveLength(2);
    expect(gmail.raws[1]).toMatch(/Content-ID: <body1\.[\w-]+@zerosoft>/);
  });
});
