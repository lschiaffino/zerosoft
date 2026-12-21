/**
 * CRM workflows: acción "Crear un ticket" (como "Crear registro › Ticket" de
 * HubSpot). El ticket queda en el pipeline elegido (en la etapa elegida o en
 * la primera abierta), con la prioridad, asociado al contacto, la empresa y el
 * deal del registro inscripto, y con el owner del registro.
 */
import { describe, expect, it } from 'vitest';
import { createCompany, createContact } from '@/lib/crm';
import { createTicketPipeline, ensureTicketPipelines } from '@/lib/crm-tickets';
import { createWorkflow, listWorkflowRuns } from '@/lib/crm-workflows';
import { actionMissing, defaultActionConfig } from '@/lib/crm-workflow-catalog';
import { getDb } from '@/lib/db';
import { makeUser } from './helpers';

type TicketRow = { name: string; stage_id: string; priority: string; owner_id: string | null; contact_id: string | null; company_id: string | null; deal_id: string | null };

async function ticketsFor(ws: string, contactId: string): Promise<TicketRow[]> {
  return (await getDb()
    .prepare('SELECT name, stage_id, priority, owner_id, contact_id, company_id, deal_id FROM crm_tickets WHERE user_id = ? AND contact_id = ? ORDER BY name')
    .all(ws, contactId)) as TicketRow[];
}

describe('acción crear un ticket: catálogo', () => {
  it('pide nombre y pipeline; la etapa es opcional', () => {
    expect(defaultActionConfig('create_ticket')).toMatchObject({ pipelineId: '', stageId: '' });
    expect(actionMissing('create_ticket', { name: 'x', pipelineId: 'p' })).toEqual([]);
    expect(actionMissing('create_ticket', { name: '', pipelineId: '' })).toEqual(['name', 'pipelineId']);
  });
});

describe('acción crear un ticket: corre en el workflow', () => {
  it('crea el ticket asociado al contacto y su empresa, con el owner, la prioridad y la primera etapa abierta', async () => {
    const ws = (await makeUser('wf-ticket')).id;
    const [support] = await ensureTicketPipelines(ws);
    const firstOpen = support.stages.find((s) => s.kind !== 'closed')!;
    await createWorkflow(ws, {
      name: 'Onboarding',
      triggers: [{ type: 'contact_created' }],
      actions: [{ type: 'create_ticket', config: { name: 'Onboarding {{contact.email}}', pipelineId: support.id, priority: 'high' } }],
    });
    const company = await createCompany(ws, { name: 'Acme' });
    const c = await createContact(ws, { email: 'o@ticket.test', companyId: company.id, ownerId: ws });
    const tickets = await ticketsFor(ws, c.id);
    expect(tickets).toEqual([
      { name: 'Onboarding o@ticket.test', stage_id: firstOpen.id, priority: 'high', owner_id: ws, contact_id: c.id, company_id: company.id, deal_id: null },
    ]);
  });

  it('usa la etapa elegida de otro pipeline e ignora una prioridad desconocida', async () => {
    const ws = (await makeUser('wf-ticket-stage')).id;
    const other = await createTicketPipeline(ws, { name: 'Onboarding', stages: [{ name: 'Kickoff' }, { name: 'Setup' }, { name: 'Done', kind: 'closed' }] });
    const setup = other.stages.find((s) => s.name === 'Setup')!;
    await createWorkflow(ws, {
      name: 'Setup',
      triggers: [{ type: 'contact_created' }],
      actions: [{ type: 'create_ticket', config: { name: 'Setup', pipelineId: other.id, stageId: setup.id, priority: 'raro' } }],
    });
    const c = await createContact(ws, { email: 's@ticket.test' });
    const [t] = await ticketsFor(ws, c.id);
    expect(t).toMatchObject({ stage_id: setup.id, priority: '', owner_id: null, company_id: null });
  });

  it('un pipeline que ya no existe (o de otro workspace) falla con un código corto y no crea nada', async () => {
    const ws = (await makeUser('wf-ticket-gone')).id;
    const other = (await makeUser('wf-ticket-other')).id;
    const [foreign] = await ensureTicketPipelines(other);
    const wf = await createWorkflow(ws, {
      name: 'Roto',
      triggers: [{ type: 'contact_created' }],
      actions: [{ type: 'create_ticket', config: { name: 'X', pipelineId: foreign.id } }],
    });
    const c = await createContact(ws, { email: 'g@ticket.test' });
    expect(await ticketsFor(ws, c.id)).toEqual([]);
    const [run] = await listWorkflowRuns(ws, wf.id, 5);
    const out = JSON.parse(String((run as unknown as { output?: string }).output ?? '{}')) as { results?: Array<{ ok: boolean; error?: string }> };
    if (out.results) expect(out.results[0]).toMatchObject({ ok: false, error: 'invalid_ticket_pipeline' });
    const foreignTickets = (await getDb().prepare('SELECT COUNT(*) AS n FROM crm_tickets WHERE user_id = ?').get(other)) as { n: number };
    expect(foreignTickets.n).toBe(0);
  });
});
