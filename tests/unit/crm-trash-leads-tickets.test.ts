import { describe, expect, it } from 'vitest';
import { createActivity, createContact } from '@/lib/crm';
import { createLead, createLeadStage, deleteLead, deleteLeadStage, ensureLeadStages, getLead } from '@/lib/crm-leads';
import { createTicket, createTicketStage, deleteTicket, deleteTicketStage, ensureTicketStages, getTicket } from '@/lib/crm-tickets';
import { listTrash, restoreTrash } from '@/lib/crm-trash';
import { getDb } from '@/lib/db';
import { makeUser } from './helpers';

const activitiesOf = async (col: 'ticket_id' | 'lead_id', id: string) =>
  ((await getDb().prepare(`SELECT id FROM crm_activities WHERE ${col} = ?`).all(id)) as Array<{ id: string }>).map((r) => r.id);

describe('papelera del CRM: leads y tickets', () => {
  it('borrar un ticket lo manda a la papelera con sus actividades; restaurar lo devuelve igual', async () => {
    const u = await makeUser('trash-tk');
    const c = await createContact(u.id, { firstName: 'Tina', email: 'tina@trash-tk.test' });
    const t = await createTicket(u.id, { name: 'Printer broken', contactId: c.id, priority: 'high' });
    const note = await createActivity(u.id, { type: 'note', subject: 'Called the customer', ticketId: t.id, contactId: c.id });

    expect(await deleteTicket(u.id, t.id, 'ana@trash.test')).toBe(true);
    expect(await getTicket(u.id, t.id)).toBeNull();
    expect(await activitiesOf('ticket_id', t.id)).toEqual([]);
    const [entry] = await listTrash(u.id, { entity: 'ticket' });
    expect(entry).toMatchObject({ entity: 'ticket', record_id: t.id, label: 'Printer broken', deleted_by: 'ana@trash.test' });

    expect(await restoreTrash(u.id, entry.id)).toEqual({ ok: true, entity: 'ticket', recordId: t.id });
    const back = await getTicket(u.id, t.id);
    expect(back).toMatchObject({ name: 'Printer broken', priority: 'high', contact_id: c.id, stage_id: t.stage_id });
    expect(await activitiesOf('ticket_id', t.id)).toEqual([note.id]);
    expect(await listTrash(u.id, { entity: 'ticket' })).toEqual([]);
  });

  it('un ticket cuya etapa se borró mientras estaba en la papelera vuelve a la primera abierta', async () => {
    const u = await makeUser('trash-tk-stage');
    const stages = await ensureTicketStages(u.id);
    const extra = (await createTicketStage(u.id, { name: 'Escalated', kind: 'closed' }))!;
    const t = await createTicket(u.id, { name: 'Old ticket', stageId: extra.id });
    expect(t.closed_at).not.toBeNull();
    await deleteTicket(u.id, t.id);
    expect(await deleteTicketStage(u.id, extra.id)).toEqual({ ok: true });
    const [entry] = await listTrash(u.id, { entity: 'ticket' });
    expect((await restoreTrash(u.id, entry.id)).ok).toBe(true);
    const back = await getTicket(u.id, t.id);
    expect(back!.stage_id).toBe(stages.find((s) => s.kind === 'open')!.id);
    expect(back!.closed_at).toBeNull();
  });

  it('borrar un lead lo manda a la papelera; restaurar lo devuelve (y a la primera etapa abierta si la suya ya no está)', async () => {
    const u = await makeUser('trash-ld');
    const stages = await ensureLeadStages(u.id);
    const extra = await createLeadStage(u.id, { name: 'Nurturing' });
    const lead = await createLead(u.id, { name: 'Website lead', stageId: extra.id, source: 'form' });
    const task = await createActivity(u.id, { type: 'task', subject: 'Follow up', leadId: lead.id, dueAt: '2030-01-01 10:00' });

    expect(await deleteLead(u.id, lead.id, 'ana@trash.test')).toBe(true);
    expect(await getLead(u.id, lead.id)).toBeNull();
    expect(await activitiesOf('lead_id', lead.id)).toEqual([]);
    expect(await deleteLeadStage(u.id, extra.id)).toEqual({ ok: true });

    const [entry] = await listTrash(u.id, { entity: 'lead' });
    expect(entry).toMatchObject({ entity: 'lead', record_id: lead.id, label: 'Website lead' });
    expect((await restoreTrash(u.id, entry.id)).ok).toBe(true);
    const back = await getLead(u.id, lead.id);
    expect(back).toMatchObject({ name: 'Website lead', source: 'form', stage_id: stages.find((s) => s.kind === 'open')!.id });
    expect(await activitiesOf('lead_id', lead.id)).toEqual([task.id]);
  });

  it('otro workspace no ve ni restaura la entrada', async () => {
    const u = await makeUser('trash-ld-a');
    const other = await makeUser('trash-ld-b');
    const t = await createTicket(u.id, { name: 'Private ticket' });
    await deleteTicket(u.id, t.id);
    expect(await deleteTicket(other.id, t.id)).toBe(false);
    const [entry] = await listTrash(u.id, { entity: 'ticket' });
    expect(await listTrash(other.id)).toEqual([]);
    expect(await restoreTrash(other.id, entry.id)).toEqual({ ok: false, reason: 'not_found' });
  });
});
