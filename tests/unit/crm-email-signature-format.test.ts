import { describe, expect, it } from 'vitest';
import { createContact } from '@/lib/crm';
import { getDb, type CrmEmailRow } from '@/lib/db';
import { sendCrmEmail } from '@/lib/crm-email';
import { personalEmailSettingsSchema } from '@/lib/crm-email-schema';
import { getEmailSignature, getEmailSignatureParts, setEmailSignature, tightSignatureLines } from '@/lib/crm-email-signature';
import { makeUser } from './helpers';

/** Firma de email con formato (negrita, cursiva, links con texto), como la de HubSpot. */
describe('firma de email con formato', () => {
  it('cada línea va pegada a la anterior; las listas y las citas siguen como bloques', () => {
    expect(tightSignatureLines('Ana Seller\n\nSales, **Acme**\n\n+1 555 0100')).toBe('Ana Seller\nSales, **Acme**\n+1 555 0100');
    expect(tightSignatureLines('Ana\n\n- Sales\n- Support\n\nAcme')).toBe('Ana\n\n- Sales\n- Support\n\nAcme');
    expect(tightSignatureLines('Ana\n\n> Quote\n\n\n\nAcme\n\nInc')).toBe('Ana\n\n> Quote\n\nAcme\nInc');
    expect(tightSignatureLines('Ana')).toBe('Ana');
    expect(tightSignatureLines('')).toBe('');
  });

  it('se guarda con su formato, sin HTML crudo ni links peligrosos; vacía se borra', async () => {
    const u = await makeUser('sigfmt-save');
    expect(await getEmailSignatureParts(u.id, u.id)).toEqual({ body: '', format: 'text' });
    const saved = await setEmailSignature(u.id, u.id, '**Ana Seller**\n\n[Book a call](https://example.com/meet)  \n\n<script>alert(1)</script> [x](javascript:alert(1))', 'md');
    expect(saved).toContain('**Ana Seller**\n[Book a call](https://example.com/meet)');
    expect(saved).not.toContain('<script>');
    expect(saved).not.toContain('javascript:');
    expect(await getEmailSignatureParts(u.id, u.id)).toEqual({ body: saved, format: 'md' });
    expect(await getEmailSignature(u.id, u.id)).toBe(saved);
    // Solo marcas, sin texto: no es una firma.
    expect(await setEmailSignature(u.id, u.id, '****', 'md')).toBe('');
    expect(await getEmailSignatureParts(u.id, u.id)).toEqual({ body: '', format: 'text' });
    // Guardarla de nuevo en texto plano vuelve al formato de antes.
    await setEmailSignature(u.id, u.id, 'Ana * Acme');
    expect(await getEmailSignatureParts(u.id, u.id)).toEqual({ body: 'Ana * Acme', format: 'text' });
    // Es de cada persona en cada workspace.
    const other = await makeUser('sigfmt-other');
    expect(await getEmailSignatureParts(other.id, u.id)).toEqual({ body: '', format: 'text' });
  });

  it('en un email con formato sale con negrita y link; en el texto plano, sin marcas y con el destino del link', async () => {
    const u = await makeUser('sigfmt-send');
    const c = await createContact(u.id, { email: 'a@client.test' });
    await setEmailSignature(u.id, u.id, '**Ana Seller**\n\nSales, Acme\n\n[Book a call](https://example.com/meet)', 'md');
    const res = await sendCrmEmail(u.id, { senderId: u.id, senderEmail: u.email, contactId: c.id, to: 'a@client.test', subject: 'Plan', body: 'Hi *there*.', bodyFormat: 'md', signature: true, tracking: false });
    if (!res.ok) throw new Error(res.error);
    const row = (await getDb().prepare('SELECT * FROM crm_emails WHERE id = ?').get(res.email.id)) as CrmEmailRow;
    expect(row.body_md).toBe('Hi *there*.\n\n**Ana Seller**\nSales, Acme\n[Book a call](https://example.com/meet)');
    expect(row.body_html).toContain('<strong>Ana Seller</strong>');
    expect(row.body_html).toContain('href="https://example.com/meet"');
    expect(row.body_html).toContain('>Book a call</a>');
    expect(row.body_text).toBe('Hi there.\n\nAna Seller\nSales, Acme\nBook a call (https://example.com/meet)');
  });

  it('en un email de texto plano (la API sin bodyFormat) la firma con formato va sin marcas', async () => {
    const u = await makeUser('sigfmt-plain');
    const c = await createContact(u.id, { email: 'a@client.test' });
    await setEmailSignature(u.id, u.id, '**Ana Seller**\n\n[Site](https://example.com)', 'md');
    const res = await sendCrmEmail(u.id, { senderId: u.id, senderEmail: u.email, contactId: c.id, to: 'a@client.test', subject: 's', body: 'Price: 2 * 3', signature: true, tracking: false });
    if (!res.ok) throw new Error(res.error);
    const row = (await getDb().prepare('SELECT * FROM crm_emails WHERE id = ?').get(res.email.id)) as CrmEmailRow;
    expect(row.body_text).toBe('Price: 2 * 3\n\nAna Seller\nSite (https://example.com)');
    expect(row.body_md ?? '').toBe('');
    expect(row.body_html).not.toContain('**');
  });

  it('una firma de antes, en texto plano, sale igual que siempre', async () => {
    const u = await makeUser('sigfmt-old');
    const c = await createContact(u.id, { email: 'a@client.test' });
    await setEmailSignature(u.id, u.id, 'Ana Seller\nSales * Acme');
    const res = await sendCrmEmail(u.id, { senderId: u.id, senderEmail: u.email, contactId: c.id, to: 'a@client.test', subject: 's', body: 'Hi.', bodyFormat: 'md', signature: true, tracking: false });
    if (!res.ok) throw new Error(res.error);
    const row = (await getDb().prepare('SELECT * FROM crm_emails WHERE id = ?').get(res.email.id)) as CrmEmailRow;
    expect(row.body_text).toBe('Hi.\n\nAna Seller\nSales * Acme');
    expect(row.body_html).toContain('Sales * Acme');
  });

  it('el schema acepta el formato de la firma', () => {
    expect(personalEmailSettingsSchema.safeParse({ signature: '**Ana**', signatureFormat: 'md' }).success).toBe(true);
    expect(personalEmailSettingsSchema.safeParse({ signature: 'Ana' }).success).toBe(true);
    expect(personalEmailSettingsSchema.safeParse({ signature: 'Ana', signatureFormat: 'html' }).success).toBe(false);
  });
});
