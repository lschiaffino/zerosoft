import { describe, expect, it } from 'vitest';
import { createContact, listTimeline } from '@/lib/crm';
import { getDb, type CrmEmailRow } from '@/lib/db';
import { listEmailThreads, sendCrmEmail } from '@/lib/crm-email';
import { parseStoredAttachments } from '@/lib/crm-email-attachments';
import { deleteEmailDraft, getEmailDraft, saveEmailDraft } from '@/lib/crm-email-drafts';
import { listScheduledEmails, processScheduledEmails, scheduleCrmEmail } from '@/lib/crm-email-scheduled';
import { createRecordFile, listRecordFiles } from '@/lib/crm-files';
import { restoreTrash, listTrash } from '@/lib/crm-trash';
import { createTicket, deleteTicket } from '@/lib/crm-tickets';
import { emailRecordCheck, sendCrmEmailAndSave } from '@/lib/crm-workflows';
import { saveUpload } from '@/lib/uploads';
import { addTicketContact, ticketEmailContact } from '@/lib/crm-ticket-contacts';
import { makeScope } from '@/lib/crm-visibility';
import { sendCrmEmailSchema } from '@/lib/crm-workflows-schema';
import { makeUser } from './helpers';

/** Email desde un ticket: a qué contacto se registra y dónde queda la actividad. */
describe('email desde un ticket', () => {
  it('se registra en el contacto del ticket al que va; si no va a ninguno, en el principal', async () => {
    const u = await makeUser('tke-who');
    const ana = await createContact(u.id, { firstName: 'Ana', email: 'ana-tke@client.test' });
    const beto = await createContact(u.id, { firstName: 'Beto', email: 'Beto-TKE@client.test' });
    const ticket = await createTicket(u.id, { name: 'Printer' });
    expect(await ticketEmailContact(u.id, ticket.id, 'ana-tke@client.test')).toBeNull();
    await addTicketContact(u.id, ticket.id, ana.id);
    await addTicketContact(u.id, ticket.id, beto.id);
    expect(await ticketEmailContact(u.id, ticket.id, 'ana-tke@client.test')).toBe(ana.id);
    // Por dirección, sin distinguir mayúsculas, y aunque venga con nombre o entre varios.
    expect(await ticketEmailContact(u.id, ticket.id, 'Beto <beto-tke@client.test>')).toBe(beto.id);
    expect(await ticketEmailContact(u.id, ticket.id, 'other@elsewhere.test, beto-tke@client.test')).toBe(beto.id);
    expect(await ticketEmailContact(u.id, ticket.id, 'other@elsewhere.test')).toBe(ana.id);
    expect(await ticketEmailContact(u.id, ticket.id, 'not an address')).toBe(ana.id);
  });

  it('solo entre los contactos que ve quien envía', async () => {
    const u = await makeUser('tke-scope');
    const ana = await createContact(u.id, { firstName: 'Ana', email: 'ana-tks@client.test', ownerId: u.id });
    const ticket = await createTicket(u.id, { name: 'Scoped' });
    await addTicketContact(u.id, ticket.id, ana.id);
    expect(await ticketEmailContact(u.id, ticket.id, 'ana-tks@client.test', makeScope([u.id]))).toBe(ana.id);
    expect(await ticketEmailContact(u.id, ticket.id, 'ana-tks@client.test', makeScope(['otra-persona']))).toBeNull();
    // Otro workspace: nada.
    const other = await makeUser('tke-scope2');
    expect(await ticketEmailContact(other.id, ticket.id, 'ana-tks@client.test')).toBeNull();
  });

  it('la actividad queda en el timeline del ticket y el email en la ficha del contacto', async () => {
    const u = await makeUser('tke-send');
    const ana = await createContact(u.id, { firstName: 'Ana', email: 'ana-tkx@client.test' });
    const ticket = await createTicket(u.id, { name: 'Invoice' });
    const elsewhere = await createTicket(u.id, { name: 'Another' });
    await addTicketContact(u.id, ticket.id, ana.id);
    const res = await sendCrmEmail(u.id, {
      senderId: u.id,
      senderEmail: u.email,
      contactId: ana.id,
      ticketId: ticket.id,
      to: 'ana-tkx@client.test',
      subject: 'About your invoice',
      body: 'We **fixed** it.',
      bodyFormat: 'md',
      tracking: false,
    });
    if (!res.ok) throw new Error(res.error);
    const onTicket = await listTimeline(u.id, { ticketId: ticket.id });
    expect(onTicket.map((a) => [a.type, a.subject, a.body])).toEqual([['email', 'About your invoice', 'We fixed it.']]);
    expect(onTicket[0].contact_id).toBe(ana.id);
    expect(await listTimeline(u.id, { ticketId: elsewhere.id })).toEqual([]);
    const threads = await listEmailThreads(u.id, { contactId: ana.id });
    expect(threads.threads.map((t) => t.subject)).toEqual(['About your invoice']);
  });

  it('el schema acepta ticket como registro', () => {
    const base = { recordId: 'abc', to: 'a@client.test', subject: 's', body: 'b' };
    expect(sendCrmEmailSchema.safeParse({ ...base, recordType: 'ticket' }).success).toBe(true);
    expect(sendCrmEmailSchema.safeParse({ ...base, recordType: 'lead' }).success).toBe(false);
  });
});

/** Un archivo guardado de verdad en los Archivos de un ticket. */
async function ticketFile(ws: string, ticketId: string, name: string, text: string) {
  const data = Buffer.from(text, 'utf8');
  const url = await saveUpload('tasks', name, 'text/plain', data, { workspaceId: ws, userId: ws });
  return createRecordFile(ws, 'ticket', ticketId, { filename: name, contentType: 'text/plain', size: data.length, url });
}

/** El composer completo en un ticket: adjuntos (archivos del ticket), enviar más tarde y borradores. */
describe('email desde un ticket: adjuntos, programado y borrador', () => {
  it('por el camino de las fichas: va al contacto del ticket, con un archivo del ticket adjunto', async () => {
    const u = await makeUser('tkf-send');
    const ana = await createContact(u.id, { firstName: 'Ana', email: 'ana-tkf@client.test' });
    const ticket = await createTicket(u.id, { name: 'Router' });
    const mail = { recordType: 'ticket' as const, recordId: ticket.id, to: 'ana-tkf@client.test', subject: 'Steps', body: 'Attached.', fromEmail: u.email, senderId: u.id };
    // Sin contactos no hay a quién registrárselo.
    expect(await emailRecordCheck(u.id, u.id, 'ticket', ticket.id, mail.to)).toBe('missing_contact');
    expect(await sendCrmEmailAndSave(u.id, mail)).toEqual({ ok: false, error: 'missing_contact' });
    await addTicketContact(u.id, ticket.id, ana.id);
    expect(await emailRecordCheck(u.id, u.id, 'ticket', ticket.id, mail.to)).toBe('ok');
    expect(await emailRecordCheck(u.id, u.id, 'ticket', 'no-existe', mail.to)).toBe('not_found');

    const file = await ticketFile(u.id, ticket.id, 'steps.txt', 'Step one');
    const res = await sendCrmEmailAndSave(u.id, { ...mail, attachments: [file.id] });
    expect(res.ok).toBe(true);
    const row = (await getDb().prepare('SELECT * FROM crm_emails WHERE id = ?').get(res.email!.id)) as CrmEmailRow;
    expect(row.contact_id).toBe(ana.id);
    expect(parseStoredAttachments(row.attachments).map((a) => a.filename)).toEqual(['steps.txt']);
    expect((await listTimeline(u.id, { ticketId: ticket.id })).map((a) => [a.type, a.subject])).toEqual([['email', 'Steps']]);
  });

  it('un archivo de otro ticket o de un contacto no se adjunta; otro workspace no manda desde el ticket', async () => {
    const u = await makeUser('tkf-refuse');
    const other = await makeUser('tkf-other');
    const ana = await createContact(u.id, { firstName: 'Ana', email: 'ana-tkr@client.test' });
    const ticket = await createTicket(u.id, { name: 'One' });
    const second = await createTicket(u.id, { name: 'Two' });
    await addTicketContact(u.id, ticket.id, ana.id);
    const elsewhere = await ticketFile(u.id, second.id, 'two.txt', 'x');
    const onContact = await createRecordFile(u.id, 'contact', ana.id, { filename: 'c.txt', contentType: 'text/plain', size: 1, url: '/api/files/x/c.txt' });
    const mail = { recordType: 'ticket' as const, recordId: ticket.id, to: 'ana-tkr@client.test', subject: 's', body: 'b', fromEmail: u.email, senderId: u.id };
    expect(await sendCrmEmailAndSave(u.id, { ...mail, attachments: [elsewhere.id] })).toEqual({ ok: false, error: 'attachment_not_found' });
    expect(await sendCrmEmailAndSave(u.id, { ...mail, attachments: [onContact.id] })).toEqual({ ok: false, error: 'attachment_not_found' });
    expect(await sendCrmEmailAndSave(other.id, { ...mail, fromEmail: other.email, senderId: other.id })).toEqual({ ok: false, error: 'not_found' });
    const n = (await getDb().prepare('SELECT COUNT(*) AS n FROM crm_emails WHERE user_id IN (?, ?)').get(u.id, other.id)) as { n: number };
    expect(Number(n.n)).toBe(0);
    // Cada ficha lista solo sus archivos.
    expect((await listRecordFiles(u.id, 'ticket', ticket.id)).length).toBe(0);
    expect((await listRecordFiles(u.id, 'ticket', second.id)).map((f) => f.id)).toEqual([elsewhere.id]);
    expect((await listRecordFiles(u.id, 'contact', ana.id)).map((f) => f.id)).toEqual([onContact.id]);
  });

  it('programado: el cron lo manda a su hora y queda en el timeline del ticket', async () => {
    const u = await makeUser('tkf-later');
    const ana = await createContact(u.id, { firstName: 'Ana', email: 'ana-tkl@client.test' });
    const ticket = await createTicket(u.id, { name: 'Later' });
    await addTicketContact(u.id, ticket.id, ana.id);
    const file = await ticketFile(u.id, ticket.id, 'later.txt', 'Later');
    const now = new Date('2027-03-01T10:00:00Z');
    const res = await scheduleCrmEmail(
      u.id,
      { senderId: u.id, fromEmail: u.email, recordType: 'ticket', recordId: ticket.id, to: 'ana-tkl@client.test', subject: 'Follow up', body: 'Hi', attachments: [file.id], sendAt: '2027-03-01T12:00:00Z' },
      now,
    );
    if (!res.ok) throw new Error(res.error);
    expect((await listScheduledEmails(u.id, u.id, 'ticket', ticket.id)).map((s) => [s.subject, s.attachments])).toEqual([['Follow up', 1]]);
    // Es de quien lo programó: otra persona del workspace no lo ve en esa ficha.
    expect(await listScheduledEmails(u.id, 'otra-persona', 'ticket', ticket.id)).toEqual([]);
    expect(await processScheduledEmails({ now })).toEqual({ sent: 0, failed: 0 });
    expect(await processScheduledEmails({ now: new Date('2027-03-01T12:00:30Z') })).toEqual({ sent: 1, failed: 0 });
    expect(await listScheduledEmails(u.id, u.id, 'ticket', ticket.id)).toEqual([]);
    const onTicket = await listTimeline(u.id, { ticketId: ticket.id });
    expect(onTicket.map((a) => [a.type, a.subject, a.contact_id])).toEqual([['email', 'Follow up', ana.id]]);
  });

  it('el borrador es por persona y por ticket', async () => {
    const u = await makeUser('tkf-draft');
    const ticket = await createTicket(u.id, { name: 'Draft' });
    const saved = await saveEmailDraft(u.id, u.id, { recordType: 'ticket', recordId: ticket.id, subject: 'Half', body: 'Not **yet**.' });
    expect(saved?.subject).toBe('Half');
    expect((await getEmailDraft(u.id, u.id, 'ticket', ticket.id))?.body).toBe('Not **yet**.');
    expect(await getEmailDraft(u.id, 'otra-persona', 'ticket', ticket.id)).toBeNull();
    // El mismo id como otro tipo de registro no lo trae.
    expect(await getEmailDraft(u.id, u.id, 'deal', ticket.id)).toBeNull();
    expect(await deleteEmailDraft(u.id, u.id, 'ticket', ticket.id)).toBe(true);
    expect(await getEmailDraft(u.id, u.id, 'ticket', ticket.id)).toBeNull();
  });

  it('los archivos se van a la papelera con el ticket y vuelven al restaurarlo', async () => {
    const u = await makeUser('tkf-trash');
    const ticket = await createTicket(u.id, { name: 'Trashed' });
    const file = await ticketFile(u.id, ticket.id, 'keep.txt', 'Keep');
    expect(await deleteTicket(u.id, ticket.id)).toBe(true);
    expect(await listRecordFiles(u.id, 'ticket', ticket.id)).toEqual([]);
    const entry = (await listTrash(u.id)).find((e) => e.record_id === ticket.id);
    expect(entry).toBeTruthy();
    await restoreTrash(u.id, entry!.id);
    expect((await listRecordFiles(u.id, 'ticket', ticket.id)).map((f) => [f.id, f.filename])).toEqual([[file.id, 'keep.txt']]);
  });
});
