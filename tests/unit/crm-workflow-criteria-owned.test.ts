/**
 * CRM: inscripción por criterios ("When filter criteria is met" de HubSpot)
 * también para tickets y leads. El ticket o lead entra cuando cumple los
 * criterios al crearse o al cambiar, también cuando cambia su contacto, y
 * "inscribir los que ya cumplen" recorre tickets y leads. Datos inventados.
 */
import { describe, expect, it } from 'vitest';
import { updateContact, createContact } from '@/lib/crm';
import { createTicket, updateTicket } from '@/lib/crm-tickets';
import { createLead, updateLead } from '@/lib/crm-leads';
import { createWorkflow, enrollExistingRecords, listWorkflowRuns, resumeWaitingWorkflowRuns } from '@/lib/crm-workflows';
import { associationChanged, criteriaEventTypes, CRITERIA_ENTITIES, RELATED_RECHECK, triggerObject } from '@/lib/crm-workflow-rules';
import { makeUser } from './helpers';

const criteria = (entity: 'ticket' | 'lead') => [{ type: 'criteria_met' as const, config: { entity } }];
const runs = async (ws: string, wf: string) => (await listWorkflowRuns(ws, wf, 50)).filter((r) => r.trigger_entity_id);

describe('criterios en tickets y leads: reglas', () => {
  it('tickets y leads tienen el disparador por criterios, revisado al crearse, cambiar o moverse de etapa', () => {
    expect(CRITERIA_ENTITIES).toEqual(['contact', 'company', 'deal', 'ticket', 'lead']);
    expect(criteriaEventTypes('ticket')).toEqual(['ticket_created', 'ticket_updated', 'ticket_stage_changed', 'criteria_met']);
    expect(criteriaEventTypes('lead')).toEqual(['lead_created', 'lead_updated', 'lead_stage_changed', 'criteria_met']);
    expect(criteriaEventTypes('contact')).toEqual(['contact_created', 'contact_updated', 'criteria_met']);
    // El editor los trata como workflows de tickets o de leads.
    expect(triggerObject({ type: 'criteria_met', config: { entity: 'ticket' } })).toBe('ticket');
    expect(triggerObject({ type: 'criteria_met', config: { entity: 'lead' } })).toBe('lead');
    expect(triggerObject({ type: 'criteria_met', config: { entity: 'deal' } })).toBeNull();
    expect(triggerObject({ type: 'ticket_closed' })).toBe('ticket');
    expect(triggerObject({ type: 'contact_created' })).toBeNull();
    // Un cambio del contacto o la empresa revisa los tickets y leads que los tienen.
    expect(RELATED_RECHECK.contact).toContain('ticket');
    expect(RELATED_RECHECK.company).toContain('lead');
    expect(associationChanged([{ entity: 'contact', field: 'city', op: 'equals', value: 'x' }], 'ticket', ['contact_id'])).toBe(true);
    expect(associationChanged([{ entity: 'ticket', field: 'priority', op: 'equals', value: 'x' }], 'ticket', ['contact_id'])).toBe(false);
  });
});

describe('criterios en tickets y leads: corren', () => {
  it('un ticket entra cuando cumple los criterios (al crearse o al cambiar), y no entra dos veces sin reinscripción', async () => {
    const a = await makeUser('crit-ticket');
    const wf = await createWorkflow(a.id, {
      name: 'Urgent tickets',
      settings: { filters: [{ entity: 'ticket', field: 'priority', op: 'equals', value: 'urgent' }] },
      triggers: criteria('ticket'),
      actions: [{ type: 'create_task', config: { subject: 'Look now' } }],
    });
    const now = await createTicket(a.id, { name: 'Down', priority: 'urgent' });
    const later = await createTicket(a.id, { name: 'Slow', priority: 'low' });
    expect((await runs(a.id, wf.id)).map((r) => r.trigger_entity_id)).toEqual([now.id]);
    expect((await runs(a.id, wf.id))[0].trigger_entity).toBe('ticket');
    await updateTicket(a.id, later.id, { priority: 'urgent' });
    expect(new Set((await runs(a.id, wf.id)).map((r) => r.trigger_entity_id))).toEqual(new Set([now.id, later.id]));
    // Cambiar otra cosa no lo vuelve a inscribir.
    await updateTicket(a.id, later.id, { name: 'Very slow' });
    expect(await runs(a.id, wf.id)).toHaveLength(2);
  });

  it('un ticket cuyos criterios miran a su contacto entra cuando el contacto cambia', async () => {
    const a = await makeUser('crit-ticket-contact');
    const c = await createContact(a.id, { email: 'vip@crit.test', city: 'Rosario' });
    const t = await createTicket(a.id, { name: 'Question', priority: 'medium', contactId: c.id });
    const wf = await createWorkflow(a.id, {
      name: 'Tickets from Córdoba',
      settings: { filters: [{ entity: 'contact', field: 'city', op: 'equals', value: 'Córdoba' }] },
      triggers: criteria('ticket'),
      actions: [{ type: 'create_task', config: { subject: 'Local team' } }],
    });
    expect(await runs(a.id, wf.id)).toHaveLength(0);
    await updateContact(a.id, c.id, { city: 'Córdoba' });
    const r = await runs(a.id, wf.id);
    expect(r.map((x) => [x.trigger_entity, x.trigger_entity_id])).toEqual([['ticket', t.id]]);
  });

  it('un lead entra cuando cumple los criterios', async () => {
    const a = await makeUser('crit-lead');
    const wf = await createWorkflow(a.id, {
      name: 'Leads from ads',
      settings: { filters: [{ entity: 'lead', field: 'source', op: 'equals', value: 'ads' }] },
      triggers: criteria('lead'),
      actions: [{ type: 'create_task', config: { subject: 'Call fast' } }],
    });
    const l = await createLead(a.id, { name: 'Acme lead' });
    expect(await runs(a.id, wf.id)).toHaveLength(0);
    await updateLead(a.id, l.id, { source: 'ads' });
    expect((await runs(a.id, wf.id)).map((r) => [r.trigger_entity, r.trigger_entity_id])).toEqual([['lead', l.id]]);
  });

  it('"inscribir los que ya cumplen" recorre tickets y leads, y no repite', async () => {
    const a = await makeUser('crit-backfill-owned');
    const yes = await createTicket(a.id, { name: 'Old urgent', priority: 'urgent' });
    await createTicket(a.id, { name: 'Old low', priority: 'low' });
    const lYes = await createLead(a.id, { name: 'Old lead', source: 'ads' });
    await createLead(a.id, { name: 'Other lead' });
    const tw = await createWorkflow(a.id, {
      name: 'Urgent backlog',
      settings: { filters: [{ entity: 'ticket', field: 'priority', op: 'equals', value: 'urgent' }] },
      triggers: criteria('ticket'),
      actions: [{ type: 'create_task', config: { subject: 'Backfilled' } }],
    });
    const lw = await createWorkflow(a.id, {
      name: 'Ads backlog',
      settings: { filters: [{ entity: 'lead', field: 'source', op: 'equals', value: 'ads' }] },
      triggers: criteria('lead'),
      actions: [{ type: 'create_task', config: { subject: 'Backfilled' } }],
    });
    expect(await enrollExistingRecords(a.id, tw.id)).toEqual({ checked: 2, enrolled: 1, capped: false });
    expect(await enrollExistingRecords(a.id, lw.id)).toEqual({ checked: 2, enrolled: 1, capped: false });
    expect((await runs(a.id, tw.id)).map((r) => r.trigger_entity_id)).toEqual([yes.id]);
    expect((await runs(a.id, lw.id)).map((r) => r.trigger_entity_id)).toEqual([lYes.id]);
    await resumeWaitingWorkflowRuns();
    expect((await runs(a.id, tw.id)).map((r) => r.status)).toEqual(['done']);
    expect((await enrollExistingRecords(a.id, tw.id))?.enrolled).toBe(0);
  });
});
