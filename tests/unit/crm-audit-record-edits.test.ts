/**
 * Registro de auditoría del CRM: lo que faltaba contra HubSpot. Una edición de un registro suelto
 * (desde la app o la API, con las propiedades que de verdad cambiaron) y los cambios de propiedades
 * que hace un workflow (actualizar, copiar, rotar owner), con el workflow como autor.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createTranslator } from 'next-intl';
import type { UserRow } from '@/lib/db';
import { createContact, createCustomField, createDeal, createPipeline, createStage } from '@/lib/crm';
import { createWorkflow } from '@/lib/crm-workflows';
import { createLead } from '@/lib/crm-leads';
import { createTicket } from '@/lib/crm-tickets';
import { createApiKey } from '@/lib/api-auth';
import { addMember, createTeam } from '@/lib/teams';
import enCrm from '@/messages/en/crm.json';
import { makeUser } from './helpers';

const session = vi.hoisted(() => ({ user: null as null | Record<string, unknown> }));
vi.mock('@/lib/session', async (orig) => ({
  ...((await orig()) as object),
  getCurrentUser: async () => session.user,
}));

const contactRoute = await import('@/lib/routes/crm/contacts/[id]/route');
const dealRoute = await import('@/lib/routes/crm/deals/[id]/route');
const moveRoute = await import('@/lib/routes/crm/deals/[id]/move/route');
const apiContactRoute = await import('@/lib/routes/v1/crm/contacts/[id]/route');
const leadRoute = await import('@/lib/routes/crm/leads/[id]/route');
const ticketRoute = await import('@/lib/routes/crm/tickets/[id]/route');
const audit = await import('@/lib/crm-audit');
const describeLib = await import('@/lib/crm-audit-describe');

beforeEach(() => {
  session.user = null;
});

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const send = (url: string, method: string, body?: unknown, headers: Record<string, string> = {}) =>
  new NextRequest(url, {
    method,
    body: body === undefined ? undefined : JSON.stringify(body),
    headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.7', ...headers },
  }) as never;

function actAs(owner: UserRow, person: UserRow, role: 'owner' | 'admin' | 'member') {
  session.user =
    person.id === owner.id
      ? { ...owner, role: 'owner', apps: '*', caps: [], team: null }
      : { ...owner, actingUser: person, role, apps: '*', caps: [], team: null };
}

async function workspace(tag: string) {
  const owner = await makeUser(`are-${tag}-own`);
  const admin = await makeUser(`are-${tag}-adm`);
  const team = await createTeam(owner.id, 'Sales');
  await addMember(team.id, admin.id, 'admin');
  return { owner, admin };
}

const t = (() => {
  const tr = createTranslator({ locale: 'en', messages: { crm: enCrm } as never, namespace: 'crm.audit' as never });
  return tr as unknown as (k: string, v?: Record<string, string | number>) => string;
})();

describe('editedProperties', () => {
  it('solo las claves del pedido que cambiaron, y cada propiedad propia por separado', () => {
    const before = { id: 'x', job_title: 'Dev', city: 'Lima', custom: '{"plan":"Free","seats":3}' };
    const after = { id: 'x', job_title: 'CTO', city: 'Lima', custom: '{"plan":"Pro","seats":3,"tier":"A"}' };
    expect(audit.editedProperties(before, after, ['jobTitle', 'city', 'custom', 'contactIds'])).toEqual(['jobTitle', 'custom:plan', 'custom:tier']);
    expect(audit.editedProperties(before, before, ['jobTitle', 'custom'])).toEqual([]);
  });
});

describe('edición de un registro suelto', () => {
  it('desde la app: una fila con las propiedades que cambiaron, el registro y un link a la ficha', async () => {
    const w = await workspace('app');
    await createCustomField(w.owner.id, { entity: 'contacts', name: 'plan', label: 'Plan', type: 'text' });
    const c = await createContact(w.owner.id, { firstName: 'Ana', lastName: 'app', email: 'ana@app.test', jobTitle: 'Dev' });
    actAs(w.owner, w.admin, 'admin');
    const res = await contactRoute.PATCH(send(`http://x/api/crm/contacts/${c.id}`, 'PATCH', { jobTitle: 'CTO', city: 'Rosario', custom: { plan: 'Pro' } }), ctx(c.id));
    expect(res.status).toBe(200);
    // Guardar lo mismo otra vez no deja fila.
    expect((await contactRoute.PATCH(send(`http://x/api/crm/contacts/${c.id}`, 'PATCH', { jobTitle: 'CTO' }), ctx(c.id))).status).toBe(200);

    const rows = await audit.listCrmAudit(w.owner.id, { action: 'records' });
    expect(rows).toHaveLength(1);
    const [row] = rows;
    expect(row).toMatchObject({ action: 'records.edited', entity: 'contacts', count: 1, target: 'Ana app', actor_id: w.admin.id, ip: '203.0.113.7' });
    expect(JSON.parse(row.meta)).toMatchObject({ fields: 'jobTitle,city,custom:plan', recordId: c.id });
    expect(describeLib.describeAudit(t, row)).toBe('Edited job title, city, Plan on the contact Ana app');
    expect(describeLib.auditRecordHref(row)).toBe(`/app/crm/contacts/${c.id}`);
  });

  it('más de tres propiedades se resumen; un deal movido de etapa también queda', async () => {
    const w = await workspace('deal');
    const p = await createPipeline(w.owner.id, 'Sales');
    const s1 = (await createStage(w.owner.id, p.id, { name: 'New' })) as { id: string };
    const s2 = (await createStage(w.owner.id, p.id, { name: 'Demo' })) as { id: string };
    const deal = await createDeal(w.owner.id, { name: 'Big deal', pipelineId: p.id, stageId: s1.id });
    if (!deal.ok) throw new Error('deal');
    actAs(w.owner, w.owner, 'owner');
    const id = deal.deal.id;
    expect((await dealRoute.PATCH(send(`http://x/api/crm/deals/${id}`, 'PATCH', { amount: 900, nextStep: 'Call', dealType: 'newbusiness', description: 'Notes', closeDate: '2027-01-15' }), ctx(id))).status).toBe(200);
    expect((await moveRoute.POST(send(`http://x/api/crm/deals/${id}/move`, 'POST', { stageId: s2.id }), ctx(id))).status).toBe(200);

    const rows = await audit.listCrmAudit(w.owner.id, { action: 'records' });
    expect(rows).toHaveLength(2);
    const moved = rows.find((r) => JSON.parse(r.meta).fields === 'stageId')!;
    const edited = rows.find((r) => r !== moved)!;
    expect(describeLib.describeAudit(t, edited)).toBe('Edited amount, close date, description and 2 more on the deal Big deal');
    expect(moved).toMatchObject({ action: 'records.edited', entity: 'deals', target: 'Big deal' });
    expect(describeLib.describeAudit(t, moved)).toBe('Edited stage on the deal Big deal');
  });

  it('por la API: a nombre de quien creó la key y marcada como de la API', async () => {
    const w = await workspace('api');
    const c = await createContact(w.owner.id, { firstName: 'Bruno', lastName: 'api', email: 'bruno@api.test' });
    const key = (await createApiKey(w.owner.id, 'sync', w.admin.id)).key;
    const res = await apiContactRoute.PATCH(send(`http://x/api/v1/crm/contacts/${c.id}`, 'PATCH', { phone: '+5491100000000' }, { authorization: `Bearer ${key}` }), ctx(c.id));
    expect(res.status).toBe(200);
    const [row] = await audit.listCrmAudit(w.owner.id, { action: 'records.edited' });
    expect(row).toMatchObject({ actor_id: w.admin.id, target: 'Bruno api' });
    expect(describeLib.auditDetails(t, row)).toEqual(['Through the API']);
  });
});

describe('leads y tickets', () => {
  it('editar un lead o un ticket queda igual; cambiarlo de lugar en el tablero no', async () => {
    const w = await workspace('lt');
    const lead = await createLead(w.owner.id, { name: 'Lead lt' });
    const ticket = await createTicket(w.owner.id, { name: 'Ticket lt' });
    actAs(w.owner, w.owner, 'owner');
    expect((await leadRoute.PATCH(send(`http://x/api/crm/leads/${lead.id}`, 'PATCH', { source: 'referral', position: 3 }), ctx(lead.id))).status).toBe(200);
    expect((await leadRoute.PATCH(send(`http://x/api/crm/leads/${lead.id}`, 'PATCH', { position: 1 }), ctx(lead.id))).status).toBe(200);
    expect((await ticketRoute.PATCH(send(`http://x/api/crm/tickets/${ticket.id}`, 'PATCH', { description: 'Printer on fire' }), ctx(ticket.id))).status).toBe(200);

    const rows = await audit.listCrmAudit(w.owner.id, { action: 'records.edited' });
    expect(rows.map((r) => [r.entity, r.target, JSON.parse(r.meta).fields]).sort()).toEqual([
      ['leads', 'Lead lt', 'source'],
      ['tickets', 'Ticket lt', 'description'],
    ]);
    const tk = rows.find((r) => r.entity === 'tickets')!;
    expect(describeLib.describeAudit(t, tk)).toBe('Edited description on the ticket Ticket lt');
    expect(describeLib.auditRecordHref(tk)).toBe(`/app/crm/tickets/${ticket.id}`);
  });
});

describe('cambios de un workflow', () => {
  it('actualizar una propiedad queda con el workflow como autor y solo si el valor cambió', async () => {
    const w = await workspace('wf');
    await createWorkflow(w.owner.id, {
      name: 'Set city',
      triggers: [{ type: 'contact_created' }],
      actions: [{ type: 'update_field', config: { entity: 'contact', field: 'city', value: 'Rosario' } }],
    });
    await createContact(w.owner.id, { firstName: 'Carla', lastName: 'wf', email: 'carla@wf.test' });
    // Ya en Rosario: el workflow corre pero no cambia nada.
    await createContact(w.owner.id, { firstName: 'Dora', lastName: 'wf', email: 'dora@wf.test', city: 'Rosario' });

    const rows = await audit.listCrmAudit(w.owner.id, { action: 'records.workflow_edited' });
    expect(rows).toHaveLength(1);
    const [row] = rows;
    expect(row).toMatchObject({ actor_id: null, actor_label: '', entity: 'contacts', count: 1, target: 'Set city' });
    // Un solo registro: se nombra en la línea, como una edición desde la ficha.
    expect(describeLib.describeAudit(t, row)).toBe('Workflow Set city changed city on the contact Carla wf');
    expect(describeLib.auditDetails(t, row)).toEqual([]);
    // Varios registros: el objeto, sin nombres.
    const many = { ...row, count: 4, meta: JSON.stringify({ field: 'city' }) };
    expect(describeLib.describeAudit(t, many)).toBe('Workflow Set city changed city on contacts');
    // No aparece como persona en el filtro.
    expect((await audit.listCrmAuditActors(w.owner.id)).map((a) => a.id)).not.toContain(null);
  });
});
