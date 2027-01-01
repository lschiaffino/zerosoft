/**
 * Listas de tickets en los workflows de tickets (como "List membership" de
 * HubSpot en los workflows de tickets): un filtro de inscripción y una rama
 * miran si el ticket es o no es miembro de una lista estática o dinámica de
 * tickets, y "Agregar a una lista" / "Quitar de una lista" con una lista de
 * tickets agregan o quitan el ticket inscripto (con una de contactos sigue
 * siendo su contacto).
 */
import { describe, expect, it } from 'vitest';
import { addListMembers, createContact, createList, recordInList } from '@/lib/crm';
import { createTicket, updateTicket } from '@/lib/crm-tickets';
import { createWorkflow, listWorkflowRuns } from '@/lib/crm-workflows';
import { getDb } from '@/lib/db';
import { makeUser } from './helpers';

async function custom(id: string): Promise<Record<string, unknown>> {
  const row = (await getDb().prepare('SELECT custom FROM crm_tickets WHERE id = ?').get(id)) as { custom: string };
  return JSON.parse(row.custom || '{}') as Record<string, unknown>;
}

function results(run: { output?: string | null }) {
  return (JSON.parse(String(run.output ?? '{}')) as { results?: Array<{ ok: boolean; type: string; error?: string }> }).results ?? [];
}

describe('workflows de tickets con listas de tickets', () => {
  it('el filtro de inscripción por una lista estática de tickets: solo entra el ticket que es miembro', async () => {
    const ws = (await makeUser('wf-tl-filter')).id;
    const vip = await createList(ws, { name: 'VIP', entity: 'tickets', kind: 'static' });
    const wf = await createWorkflow(ws, {
      name: 'Solo VIP',
      settings: { reenroll: true, filters: [{ entity: 'ticket', field: '@list', op: 'equals', value: vip.id }] },
      triggers: [{ type: 'ticket_updated' }],
      actions: [{ type: 'update_field', config: { entity: 'ticket', field: 'custom.lane', value: 'vip' } }],
    });
    const inList = await createTicket(ws, { name: 'Del cliente grande' });
    const outside = await createTicket(ws, { name: 'Otro' });
    expect(await addListMembers(ws, vip.id, [inList.id])).toBe(1);
    await updateTicket(ws, inList.id, { description: 'más datos' });
    await updateTicket(ws, outside.id, { description: 'más datos' });
    expect(await custom(inList.id)).toEqual({ lane: 'vip' });
    expect(await custom(outside.id)).toEqual({});
    expect(await listWorkflowRuns(ws, wf.id, 50)).toHaveLength(1);
  });

  it('"no es miembro" de una lista dinámica de tickets, y una rama sobre otra lista', async () => {
    const ws = (await makeUser('wf-tl-dynamic')).id;
    const urgent = await createList(ws, { name: 'Urgentes', entity: 'tickets', kind: 'dynamic', filter: { filters: [{ f: 'priority', o: 'is', v: 'urgent' }] } });
    const escalated = await createList(ws, { name: 'Escalados', entity: 'tickets', kind: 'static' });
    await createWorkflow(ws, {
      name: 'Sin urgentes',
      settings: { reenroll: false, filters: [{ entity: 'ticket', field: '@list', op: 'not_equals', value: urgent.id }] },
      triggers: [{ type: 'ticket_created' }],
      actions: [
        { type: 'branch', config: { entity: 'ticket', field: '@list', op: 'equals', value: escalated.id } },
        { type: 'update_field', config: { entity: 'ticket', field: 'custom.seen', value: 'escalated', when: 'yes' } },
        { type: 'update_field', config: { entity: 'ticket', field: 'custom.seen', value: 'normal', when: 'no' } },
      ],
    });
    const hot = await createTicket(ws, { name: 'Caído', priority: 'urgent' });
    const calm = await createTicket(ws, { name: 'Consulta', priority: 'low' });
    expect(await custom(hot.id)).toEqual({});
    expect(await custom(calm.id)).toEqual({ seen: 'normal' });
  });

  it('agregar y quitar de una lista de tickets mueve el ticket inscripto; con una de contactos, su contacto', async () => {
    const ws = (await makeUser('wf-tl-actions')).id;
    const triage = await createList(ws, { name: 'Triage', entity: 'tickets', kind: 'static' });
    const done = await createList(ws, { name: 'Atendidos', entity: 'tickets', kind: 'static' });
    const people = await createList(ws, { name: 'Con tickets', entity: 'contacts', kind: 'static' });
    const wf = await createWorkflow(ws, {
      name: 'Mover',
      triggers: [{ type: 'ticket_created' }],
      actions: [
        { type: 'add_to_list', config: { listId: done.id } },
        { type: 'remove_from_list', config: { listId: triage.id } },
        { type: 'add_to_list', config: { listId: people.id } },
      ],
    });
    const c = await createContact(ws, { email: 'tl@actions.test' });
    const t = await createTicket(ws, { name: 'Factura', contactId: c.id });
    expect(await recordInList(ws, done.id, 'tickets', t.id)).toBe(true);
    expect(await recordInList(ws, people.id, 'contacts', c.id)).toBe(true);
    const [run] = await listWorkflowRuns(ws, wf.id, 50);
    expect(results(run).map((r) => r.ok)).toEqual([true, true, true]);

    // Sin contacto, la lista de contactos falla con su código y las de tickets andan igual.
    const lone = await createTicket(ws, { name: 'Sin contacto' });
    expect(await recordInList(ws, done.id, 'tickets', lone.id)).toBe(true);
    const runs = await listWorkflowRuns(ws, wf.id, 50);
    const loneRun = runs.find((r) => r.id !== run.id)!;
    expect(results(loneRun).map((r) => r.error ?? 'ok')).toEqual(['ok', 'ok', 'missing_contact']);
  });

  it('quitar de una lista de tickets saca al ticket que estaba', async () => {
    const ws = (await makeUser('wf-tl-remove')).id;
    const triage = await createList(ws, { name: 'Triage', entity: 'tickets', kind: 'static' });
    await createWorkflow(ws, {
      name: 'Salir de triage',
      triggers: [{ type: 'ticket_updated', config: { field: 'priority' } }],
      actions: [{ type: 'remove_from_list', config: { listId: triage.id } }],
    });
    const t = await createTicket(ws, { name: 'Lento' });
    await addListMembers(ws, triage.id, [t.id]);
    expect(await recordInList(ws, triage.id, 'tickets', t.id)).toBe(true);
    await updateTicket(ws, t.id, { priority: 'high' });
    expect(await recordInList(ws, triage.id, 'tickets', t.id)).toBe(false);
  });
});
