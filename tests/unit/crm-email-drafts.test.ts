import { describe, expect, it } from 'vitest';
import { createContact } from '@/lib/crm';
import { getDb } from '@/lib/db';
import { deleteEmailDraft, draftHasContent, emailDraftSchema, getEmailDraft, saveEmailDraft } from '@/lib/crm-email-drafts';
import { makeUser } from './helpers';

/** Borradores de email guardados: uno por persona y por registro, solo de quien lo escribió. */
describe('borradores de email del CRM', () => {
  it('guarda y devuelve lo que había en el composer', async () => {
    const u = await makeUser('draft-save');
    const c = await createContact(u.id, { email: 'a@client.test' });
    const saved = await saveEmailDraft(u.id, u.id, {
      recordType: 'contact',
      recordId: c.id,
      to: 'a@client.test',
      cc: 'b@client.test',
      subject: 'Propuesta',
      body: 'El precio es **final**.',
      attachments: ['f1', 'f2', 'f1'],
      threadId: 'thread-1',
    });
    expect(saved).toMatchObject({ to: 'a@client.test', cc: 'b@client.test', bcc: '', subject: 'Propuesta', body: 'El precio es **final**.', threadId: 'thread-1', attachments: ['f1', 'f2'] });
    expect(Number.isNaN(Date.parse(saved!.updatedAt))).toBe(false);
    expect(await getEmailDraft(u.id, u.id, 'contact', c.id)).toEqual(saved);
  });

  it('hay uno solo por persona y registro: guardar de nuevo lo reemplaza', async () => {
    const u = await makeUser('draft-replace');
    const c = await createContact(u.id, { email: 'a@client.test' });
    await saveEmailDraft(u.id, u.id, { recordType: 'contact', recordId: c.id, subject: 'Uno', body: 'Primero' });
    await saveEmailDraft(u.id, u.id, { recordType: 'contact', recordId: c.id, subject: 'Dos' });
    const rows = (await getDb().prepare('SELECT subject, body FROM crm_email_drafts WHERE user_id = ?').all(u.id)) as Array<{ subject: string; body: string }>;
    expect(rows).toEqual([{ subject: 'Dos', body: '' }]);
  });

  it('es de quien lo escribió: otra persona del workspace y otro registro no lo ven', async () => {
    const u = await makeUser('draft-own');
    const c = await createContact(u.id, { email: 'a@client.test' });
    const other = await createContact(u.id, { email: 'b@client.test' });
    await saveEmailDraft(u.id, 'person-a', { recordType: 'contact', recordId: c.id, subject: 'De A' });
    expect(await getEmailDraft(u.id, 'person-b', 'contact', c.id)).toBeNull();
    expect(await getEmailDraft(u.id, 'person-a', 'contact', other.id)).toBeNull();
    expect(await getEmailDraft('otro-workspace', 'person-a', 'contact', c.id)).toBeNull();
    // Cada persona guarda el suyo sin pisar el de la otra.
    await saveEmailDraft(u.id, 'person-b', { recordType: 'contact', recordId: c.id, subject: 'De B' });
    expect((await getEmailDraft(u.id, 'person-a', 'contact', c.id))?.subject).toBe('De A');
    expect((await getEmailDraft(u.id, 'person-b', 'contact', c.id))?.subject).toBe('De B');
    // Borrar el de una no toca el de la otra.
    expect(await deleteEmailDraft(u.id, 'person-a', 'contact', c.id)).toBe(true);
    expect(await deleteEmailDraft(u.id, 'person-a', 'contact', c.id)).toBe(false);
    expect((await getEmailDraft(u.id, 'person-b', 'contact', c.id))?.subject).toBe('De B');
  });

  it('uno vacío no se guarda, y borra el que hubiera', async () => {
    const u = await makeUser('draft-empty');
    const c = await createContact(u.id, { email: 'a@client.test' });
    // Solo el destinatario (que el composer trae puesto) no es un borrador.
    expect(await saveEmailDraft(u.id, u.id, { recordType: 'contact', recordId: c.id, to: 'a@client.test' })).toBeNull();
    await saveEmailDraft(u.id, u.id, { recordType: 'contact', recordId: c.id, subject: 'Algo' });
    expect(await saveEmailDraft(u.id, u.id, { recordType: 'contact', recordId: c.id, to: 'a@client.test', subject: '  ', body: '\n' })).toBeNull();
    expect(await getEmailDraft(u.id, u.id, 'contact', c.id)).toBeNull();
    expect(draftHasContent({ attachments: ['f1'] })).toBe(true);
    expect(draftHasContent({ cc: 'x@client.test' })).toBe(true);
    expect(draftHasContent({})).toBe(false);
  });

  it('el cuerpo se guarda sin HTML crudo', async () => {
    const u = await makeUser('draft-clean');
    const c = await createContact(u.id, { email: 'a@client.test' });
    const saved = await saveEmailDraft(u.id, u.id, { recordType: 'contact', recordId: c.id, body: 'Hola <script>alert(1)</script> **vos**' });
    expect(saved!.body).not.toContain('<script');
    expect(saved!.body).toContain('**vos**');
  });

  it('el esquema acepta un borrador a medias y pone los mismos topes que el envío', () => {
    expect(emailDraftSchema.safeParse({ recordType: 'deal', recordId: 'd1', subject: 'Solo asunto' }).success).toBe(true);
    expect(emailDraftSchema.safeParse({ recordType: 'ticket', recordId: 't1', subject: 'x' }).success).toBe(false);
    expect(emailDraftSchema.safeParse({ recordType: 'deal', recordId: 'd1', body: 'x'.repeat(20001) }).success).toBe(false);
    expect(emailDraftSchema.safeParse({ recordType: 'deal', recordId: 'd1', attachments: Array.from({ length: 11 }, (_, i) => `f${i}`) }).success).toBe(false);
  });
});
