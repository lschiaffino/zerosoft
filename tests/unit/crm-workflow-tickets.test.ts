/**
 * CRM workflows de tickets (como los "Ticket-based workflows" de HubSpot):
 * disparadores ticket creado, propiedad cambiada (con valor), etapa cambiada
 * y cerrado; filtros y ramas sobre propiedades del ticket; acciones que
 * cambian una propiedad del ticket, rotan su owner y cuelgan tareas del
 * ticket y de su contacto. El historial del workflow muestra el ticket.
 */
import { describe, expect, it } from 'vitest';
import { createContact } from '@/lib/crm';
import { createTicket, ensureTicketPipelines, updateTicket } from '@/lib/crm-tickets';
import { createWorkflow, listWorkflowRunViews, listWorkflowRuns } from '@/lib/crm-workflows';
import { criteriaEntity, eventChangedFields, isTicketTrigger, parseCondition, webhookBody } from '@/lib/crm-workflow-rules';
import { TRIGGER_GROUPS } from '@/lib/crm-workflow-catalog';
import { getDb } from '@/lib/db';
import { makeUser } from './helpers';

async function ticket(id: string) {
  return (await getDb().prepare('SELECT priority, owner_id, stage_id, custom FROM crm_tickets WHERE id = ?').get(id)) as {
    priority: string;
    owner_id: string | null;
    stage_id: string;
    custom: string;
  };
}

async function tasksOf(ws: string, ticketId: string) {
  return (await getDb()
    .prepare("SELECT subject, contact_id, ticket_id FROM crm_activities WHERE user_id = ? AND ticket_id = ? AND type = 'task'")
    .all(ws, ticketId)) as Array<{ subject: string; contact_id: string | null; ticket_id: string }>;
}

async function runsOf(ws: string, workflowId: string) {
  return listWorkflowRuns(ws, workflowId, 50);
}

function results(run: { output?: string | null }) {
  return (JSON.parse(String(run.output ?? '{}')) as { results?: Array<{ ok: boolean; type: string; error?: string; result?: unknown }> }).results ?? [];
}

describe('workflows de tickets: reglas', () => {
  it('los disparadores de tickets van en su grupo del editor', () => {
    expect(TRIGGER_GROUPS.find((g) => g.key === 'tickets')?.types).toEqual(['ticket_created', 'ticket_updated', 'ticket_stage_changed', 'ticket_closed']);
    expect(isTicketTrigger('ticket_closed')).toBe(true);
    expect(isTicketTrigger('deal_won')).toBe(false);
  });

  it('un ticket tiene la pertenencia a sus listas y el disparador por criterios', () => {
    expect(parseCondition({ entity: 'ticket', field: '@list', op: 'not_equals', value: 'l1' })).toEqual({ entity: 'ticket', field: '@list', op: 'not_equals', value: 'l1' });
    expect(parseCondition({ entity: 'ticket', field: '@list', op: 'equals', value: '' })).toBeNull();
    expect(parseCondition({ entity: 'ticket', field: 'priority', op: 'equals', value: 'high' })).toEqual({ entity: 'ticket', field: 'priority', op: 'equals', value: 'high' });
    expect(criteriaEntity({ entity: 'ticket' })).toBe('ticket');
    expect(criteriaEntity({ entity: 'nope' })).toBe('contact');
    expect(eventChangedFields('ticket_stage_changed', undefined)).toEqual(['stage_id']);
  });

  it('el webhook lleva el ticket sin sus campos ocultos, y solo cuando lo hay', () => {
    const withTicket = JSON.parse(
      webhookBody({
        workflowId: 'w',
        runId: 'r',
        event: { type: 'ticket_created', entity: 'ticket', entityId: 't1' },
        records: { ticket: { id: 't1', name: 'Caído', priority: 'high', custom: JSON.stringify({ sla: 'gold', secret: 'x' }) } },
        hidden: { ticket: new Set(['secret']) },
      }),
    ) as Record<string, unknown>;
    expect(withTicket.ticket).toEqual({ id: 't1', name: 'Caído', priority: 'high', custom: { sla: 'gold' } });
    const without = JSON.parse(webhookBody({ workflowId: 'w', runId: 'r', event: { type: 'contact_created', entity: 'contact', entityId: 'c' }, records: {}, hidden: {} })) as Record<string, unknown>;
    expect('ticket' in without).toBe(false);
  });
});

describe('workflows de tickets: corren', () => {
  it('ticket creado: sube la prioridad del ticket y le cuelga una tarea con su contacto', async () => {
    const ws = (await makeUser('wf-tk-created')).id;
    const wf = await createWorkflow(ws, {
      name: 'Triage',
      triggers: [{ type: 'ticket_created' }],
      actions: [
        { type: 'update_field', config: { entity: 'ticket', field: 'priority', value: 'high' } },
        { type: 'create_task', config: { subject: 'Responder {{ticket.name}}', dueInDays: 1 } },
      ],
    });
    const c = await createContact(ws, { email: 'tk@created.test' });
    const t = await createTicket(ws, { name: 'No anda', contactId: c.id });
    expect((await ticket(t.id)).priority).toBe('high');
    expect(await tasksOf(ws, t.id)).toEqual([{ subject: 'Responder No anda', contact_id: c.id, ticket_id: t.id }]);
    // El historial del workflow nombra el ticket.
    const [view] = await listWorkflowRunViews(ws, wf.id, undefined);
    expect(view.record).toEqual({ entity: 'ticket', id: t.id, label: 'No anda' });
  });

  it('propiedad cambiada con valor: solo cuando la prioridad pasa a urgente; mover en el tablero no cuenta', async () => {
    const ws = (await makeUser('wf-tk-updated')).id;
    const wf = await createWorkflow(ws, {
      name: 'Urgente',
      triggers: [{ type: 'ticket_updated', config: { field: 'priority', value: 'urgent' } }],
      actions: [{ type: 'update_field', config: { entity: 'ticket', field: 'custom.escalated', value: 'yes' } }],
    });
    const t = await createTicket(ws, { name: 'Lento' });
    await updateTicket(ws, t.id, { position: 5 });
    await updateTicket(ws, t.id, { description: 'más datos' });
    await updateTicket(ws, t.id, { priority: 'low' });
    expect(await runsOf(ws, wf.id)).toHaveLength(0);
    await updateTicket(ws, t.id, { priority: 'urgent' });
    expect(JSON.parse((await ticket(t.id)).custom)).toEqual({ escalated: 'yes' });
    expect(await runsOf(ws, wf.id)).toHaveLength(1);
  });

  it('etapa cambiada hacia una etapa elegida, y cerrado una sola vez al cerrar', async () => {
    const ws = (await makeUser('wf-tk-stage')).id;
    const [support] = await ensureTicketPipelines(ws);
    const open = support.stages.filter((s) => s.kind !== 'closed');
    const closed = support.stages.find((s) => s.kind === 'closed')!;
    const toSecond = await createWorkflow(ws, {
      name: 'A la segunda',
      triggers: [{ type: 'ticket_stage_changed', config: { toStageId: open[1].id } }],
      actions: [{ type: 'create_task', config: { subject: 'Segunda etapa' } }],
    });
    const onClose = await createWorkflow(ws, {
      name: 'Encuesta',
      settings: { reenroll: true },
      triggers: [{ type: 'ticket_closed' }],
      actions: [{ type: 'create_task', config: { subject: 'Encuesta' } }],
    });
    const t = await createTicket(ws, { name: 'Factura' });
    await updateTicket(ws, t.id, { stageId: open[1].id });
    await updateTicket(ws, t.id, { stageId: closed.id });
    // Cambiar otra cosa de un ticket cerrado no lo "cierra" de nuevo.
    await updateTicket(ws, t.id, { name: 'Factura vieja' });
    expect(await runsOf(ws, toSecond.id)).toHaveLength(1);
    expect(await runsOf(ws, onClose.id)).toHaveLength(1);
    expect((await tasksOf(ws, t.id)).map((x) => x.subject).sort()).toEqual(['Encuesta', 'Segunda etapa']);
  });

  it('filtro de inscripción y rama sobre propiedades del ticket', async () => {
    const ws = (await makeUser('wf-tk-filter')).id;
    const wf = await createWorkflow(ws, {
      name: 'Por email',
      settings: { reenroll: false, filters: [{ entity: 'ticket', field: 'source', op: 'equals', value: 'email' }] },
      triggers: [{ type: 'ticket_created' }],
      actions: [
        { type: 'branch', config: { entity: 'ticket', field: 'priority', op: 'equals', value: 'urgent' } },
        { type: 'update_field', config: { entity: 'ticket', field: 'custom.lane', value: 'fast', when: 'yes' } },
        { type: 'update_field', config: { entity: 'ticket', field: 'custom.lane', value: 'normal', when: 'no' } },
      ],
    });
    const phone = await createTicket(ws, { name: 'Por teléfono', source: 'phone' });
    const fast = await createTicket(ws, { name: 'Urgente', source: 'email', priority: 'urgent' });
    const normal = await createTicket(ws, { name: 'Normal', source: 'email', priority: 'low' });
    expect(JSON.parse((await ticket(phone.id)).custom)).toEqual({});
    expect(JSON.parse((await ticket(fast.id)).custom)).toEqual({ lane: 'fast' });
    expect(JSON.parse((await ticket(normal.id)).custom)).toEqual({ lane: 'normal' });
    expect(await runsOf(ws, wf.id)).toHaveLength(2);
  });

  it('rotar owner en un workflow de tickets rota el owner del ticket', async () => {
    const ws = (await makeUser('wf-tk-rotate')).id;
    await createWorkflow(ws, {
      name: 'Asignar',
      triggers: [{ type: 'ticket_created' }],
      actions: [{ type: 'rotate_owner', config: { ownerIds: [ws] } }],
    });
    const t = await createTicket(ws, { name: 'Sin dueño' });
    expect((await ticket(t.id)).owner_id).toBe(ws);
  });

  it('una prioridad que no existe o una propiedad desconocida fallan con un código corto y no tocan el ticket', async () => {
    const ws = (await makeUser('wf-tk-bad')).id;
    const wf = await createWorkflow(ws, {
      name: 'Roto',
      triggers: [{ type: 'ticket_created' }],
      actions: [
        { type: 'update_field', config: { entity: 'ticket', field: 'priority', value: 'altísima' } },
        { type: 'update_field', config: { entity: 'ticket', field: 'amount', value: '3' } },
      ],
    });
    const t = await createTicket(ws, { name: 'X', priority: 'low' });
    expect((await ticket(t.id)).priority).toBe('low');
    const [run] = await runsOf(ws, wf.id);
    expect(results(run as { output?: string | null }).map((r) => r.error)).toEqual(['invalid_priority', 'unknown_field']);
  });

  it('una acción sobre el ticket en un workflow de contactos no encuentra ticket', async () => {
    const ws = (await makeUser('wf-tk-wrong')).id;
    const wf = await createWorkflow(ws, {
      name: 'Mal armado',
      triggers: [{ type: 'contact_created' }],
      actions: [{ type: 'update_field', config: { entity: 'ticket', field: 'priority', value: 'high' } }],
    });
    await createContact(ws, { email: 'wrong@ticket.test' });
    const [run] = await runsOf(ws, wf.id);
    expect(results(run as { output?: string | null })[0]).toMatchObject({ ok: false, error: 'missing_target' });
  });
});
