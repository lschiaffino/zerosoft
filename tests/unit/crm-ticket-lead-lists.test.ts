/**
 * CRM: listas de tickets y de leads (como los segmentos de HubSpot). Estáticas
 * (agregar, sacar, ids ajenos o de otro objeto ignorados, borrar y restaurar),
 * dinámicas (propiedades, estado, propiedades propias y "Miembro de la
 * lista"), y las rutas: anónimo, otro workspace, compañero que solo ve lo suyo
 * y owner. Datos inventados.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { addListMembers, createCompany, createCustomField, createList, getList, listLists, removeListMember } from '@/lib/crm';
import { createTicket, deleteTicket, ensureTicketStages } from '@/lib/crm-tickets';
import { createLead, deleteLead, ensureLeadStages } from '@/lib/crm-leads';
import { listTrash, restoreTrash } from '@/lib/crm-trash';
import { setMemberVisibility } from '@/lib/crm-visibility';
import type { SessionUser } from '@/lib/session';
import { makeUser } from './helpers';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({
  ...((await orig()) as object),
  getCurrentUser: async () => session.user,
}));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

const listsRoute = await import('@/app/api/crm/lists/route');
const listRoute = await import('@/lib/routes/crm/lists/[id]/route');
const membersRoute = await import('@/lib/routes/crm/lists/[id]/members/route');

beforeEach(() => {
  session.user = null;
});

const req = (url: string, method: string, body?: unknown) =>
  new NextRequest(url, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
const params = (id: string) => ({ params: Promise.resolve({ id }) });

describe('listas estáticas de tickets y leads', () => {
  it('agregan solo registros de su objeto y del workspace; sacan; cuentan', async () => {
    const u = await makeUser('tl-static');
    const other = await makeUser('tl-static-other');
    const a = await createTicket(u.id, { name: 'No anda el login' });
    const b = await createTicket(u.id, { name: 'Factura duplicada' });
    const foreign = await createTicket(other.id, { name: 'Ajeno' });
    const lead = await createLead(u.id, { name: 'Prospecto norte' });
    const company = await createCompany(u.id, { name: 'Empresa suelta' });

    const tickets = await createList(u.id, { name: 'Escalados', entity: 'tickets', kind: 'static' });
    expect(tickets.entity).toBe('tickets');
    // Un lead, una empresa y un ticket de otro workspace no entran en una lista de tickets.
    expect(await addListMembers(u.id, tickets.id, [a.id, b.id, lead.id, company.id, foreign.id])).toBe(2);
    expect(await addListMembers(u.id, tickets.id, [a.id])).toBe(0);
    const detail = (await getList(u.id, tickets.id))!;
    expect(detail.tickets.map((t) => t.name).sort()).toEqual(['Factura duplicada', 'No anda el login']);
    expect(detail.tickets.every((t) => t.stage_name && t.pipeline_name)).toBe(true);
    expect(detail.members).toEqual([]);
    expect(detail.leads).toEqual([]);
    expect(detail.memberCount).toBe(2);
    expect((await listLists(u.id)).find((l) => l.id === tickets.id)?.memberCount).toBe(2);
    expect(await removeListMember(u.id, tickets.id, a.id)).toBe(true);
    expect((await getList(u.id, tickets.id))!.memberCount).toBe(1);

    const leads = await createList(u.id, { name: 'Para llamar', entity: 'leads', kind: 'static' });
    expect(await addListMembers(u.id, leads.id, [lead.id, b.id])).toBe(1);
    const ld = (await getList(u.id, leads.id))!;
    expect(ld.leads.map((l) => l.name)).toEqual(['Prospecto norte']);
    expect(ld.leads[0].stage_name).toBeTruthy();

    // listLists por objeto: solo las de ese objeto.
    expect((await listLists(u.id, undefined, undefined, 'leads')).map((l) => l.id)).toEqual([leads.id]);
  });

  it('borrar el ticket o el lead lo saca de la lista; restaurarlo de la papelera lo devuelve', async () => {
    const u = await makeUser('tl-trash');
    const tk = await createTicket(u.id, { name: 'Vuelve' });
    const ld = await createLead(u.id, { name: 'Vuelve también' });
    const tl = await createList(u.id, { name: 'T', entity: 'tickets', kind: 'static' });
    const ll = await createList(u.id, { name: 'L', entity: 'leads', kind: 'static' });
    await addListMembers(u.id, tl.id, [tk.id]);
    await addListMembers(u.id, ll.id, [ld.id]);

    expect(await deleteTicket(u.id, tk.id)).toBe(true);
    expect(await deleteLead(u.id, ld.id)).toBe(true);
    expect((await getList(u.id, tl.id))!.memberCount).toBe(0);
    expect((await getList(u.id, ll.id))!.memberCount).toBe(0);

    const te = (await listTrash(u.id, { entity: 'ticket' })).find((r) => r.record_id === tk.id)!;
    expect((await restoreTrash(u.id, te.id)).ok).toBe(true);
    const le = (await listTrash(u.id, { entity: 'lead' })).find((r) => r.record_id === ld.id)!;
    expect((await restoreTrash(u.id, le.id)).ok).toBe(true);
    expect((await getList(u.id, tl.id))!.tickets.map((t) => t.id)).toEqual([tk.id]);
    expect((await getList(u.id, ll.id))!.leads.map((l) => l.id)).toEqual([ld.id]);
  });
});

describe('listas dinámicas de tickets y leads', () => {
  it('tickets por prioridad y estado, todas o cualquiera', async () => {
    const u = await makeUser('tl-dyn-t');
    const stages = await ensureTicketStages(u.id);
    const closed = stages.find((s) => s.kind === 'closed')!;
    await createTicket(u.id, { name: 'Urgente abierto', priority: 'urgent' });
    await createTicket(u.id, { name: 'Urgente cerrado', priority: 'urgent', stageId: closed.id });
    await createTicket(u.id, { name: 'Bajo abierto', priority: 'low' });
    const rules = [
      { f: 'priority', o: 'is', v: 'urgent' },
      { f: 'status', o: 'is', v: 'open' },
    ];
    const all = await createList(u.id, { name: 'Urgentes abiertos', entity: 'tickets', kind: 'dynamic', filter: { filters: rules } });
    expect((await getList(u.id, all.id))!.tickets.map((t) => t.name)).toEqual(['Urgente abierto']);
    const any = await createList(u.id, { name: 'Urgentes o abiertos', entity: 'tickets', kind: 'dynamic', filter: { filters: rules, match: 'any' } });
    expect((await getList(u.id, any.id))!.memberCount).toBe(3);
    // La búsqueda por nombre de la lista dinámica.
    const q = await createList(u.id, { name: 'Bajos', entity: 'tickets', kind: 'dynamic', filter: { q: 'Bajo' } });
    expect((await getList(u.id, q.id))!.tickets.map((t) => t.name)).toEqual(['Bajo abierto']);
  });

  it('leads por estado, propiedad propia y "Miembro de la lista"', async () => {
    const u = await makeUser('tl-dyn-l');
    await createCustomField(u.id, { entity: 'leads', name: 'region', label: 'Región', type: 'text' });
    const disq = (await ensureLeadStages(u.id)).find((s) => s.kind === 'disqualified');
    const norte = await createLead(u.id, { name: 'Norte', custom: { region: 'norte' } });
    await createLead(u.id, { name: 'Sur', custom: { region: 'sur' } });
    if (disq) await createLead(u.id, { name: 'Norte descartado', stageId: disq.id, custom: { region: 'norte' } });

    const byRegion = await createList(u.id, {
      name: 'Norte abiertos',
      entity: 'leads',
      kind: 'dynamic',
      filter: { filters: [{ f: 'custom:region', o: 'equals', v: 'norte' }, { f: 'status', o: 'is', v: 'open' }] },
    });
    expect((await getList(u.id, byRegion.id))!.leads.map((l) => l.name)).toEqual(['Norte']);

    const vip = await createList(u.id, { name: 'VIP', entity: 'leads', kind: 'static' });
    await addListMembers(u.id, vip.id, [norte.id]);
    const notVip = await createList(u.id, { name: 'No VIP', entity: 'leads', kind: 'dynamic', filter: { filters: [{ f: 'list', o: 'isnot', v: vip.id }] } });
    const names = (await getList(u.id, notVip.id))!.leads.map((l) => l.name);
    expect(names).not.toContain('Norte');
    expect(names).toContain('Sur');
  });
});

describe('rutas y acceso', () => {
  it('crear por la ruta, agregar y sacar por la ruta; otro workspace no ve la lista', async () => {
    const w = await workspaceWithMember('tl-route');
    const tk = await createTicket(w.owner.id, { name: 'Por ruta' });

    session.user = null;
    expect((await listsRoute.POST(req('http://x/api/crm/lists', 'POST', { name: 'X', entity: 'tickets' }))).status).toBe(401);

    session.user = asOwner(w.owner);
    const created = await listsRoute.POST(req('http://x/api/crm/lists', 'POST', { name: 'Escalados', entity: 'tickets', kind: 'static' }));
    expect(created.status).toBe(201);
    const list = (await created.json()) as { id: string; entity: string };
    expect(list.entity).toBe('tickets');

    const add = await membersRoute.POST(req(`http://x/api/crm/lists/${list.id}/members`, 'POST', { recordIds: [tk.id] }), params(list.id));
    expect(((await add.json()) as { count: number }).count).toBe(1);
    // "Todos los que coinciden" también en tickets: el único ticket ya está en la lista.
    const matching = await membersRoute.POST(req(`http://x/api/crm/lists/${list.id}/members`, 'POST', { matching: { query: '' } }), params(list.id));
    expect(matching.status).toBe(200);
    expect(((await matching.json()) as { count: number }).count).toBe(0);
    const got = (await (await listRoute.GET(req(`http://x/api/crm/lists/${list.id}`, 'GET'), params(list.id))).json()) as {
      tickets: Array<{ id: string }>;
      members: unknown[];
    };
    expect(got.tickets.map((t) => t.id)).toEqual([tk.id]);
    expect(got.members).toEqual([]);

    session.user = asOwner(w.stranger);
    expect((await listRoute.GET(req(`http://x/api/crm/lists/${list.id}`, 'GET'), params(list.id))).status).toBe(404);
    expect((await membersRoute.POST(req(`http://x/api/crm/lists/${list.id}/members`, 'POST', { recordIds: [tk.id] }), params(list.id))).status).toBe(404);

    session.user = asOwner(w.owner);
    const del = await membersRoute.DELETE(req(`http://x/api/crm/lists/${list.id}/members`, 'DELETE', { recordId: tk.id }), params(list.id));
    expect(del.status).toBe(204);
  });

  it('un compañero que solo ve lo suyo ve, agrega y saca solo sus leads', async () => {
    const w = await workspaceWithMember('tl-scope');
    await setMemberVisibility(w.owner.id, 'mine');
    const mine = await createLead(w.owner.id, { name: 'Mío', ownerId: w.member.id });
    const theirs = await createLead(w.owner.id, { name: 'Del owner', ownerId: w.owner.id });
    const list = await createList(w.owner.id, { name: 'Compartida', entity: 'leads', kind: 'static' });
    await addListMembers(w.owner.id, list.id, [theirs.id]);

    session.user = asMember(w.owner, w.member);
    const add = await membersRoute.POST(req(`http://x/api/crm/lists/${list.id}/members`, 'POST', { recordIds: [mine.id, theirs.id] }), params(list.id));
    expect(((await add.json()) as { count: number }).count).toBe(1);
    const got = (await (await listRoute.GET(req(`http://x/api/crm/lists/${list.id}`, 'GET'), params(list.id))).json()) as {
      leads: Array<{ id: string }>;
      memberCount: number;
    };
    expect(got.leads.map((l) => l.id)).toEqual([mine.id]);
    expect(got.memberCount).toBe(1);
    const del = await membersRoute.DELETE(req(`http://x/api/crm/lists/${list.id}/members`, 'DELETE', { recordId: theirs.id }), params(list.id));
    expect(del.status).toBe(404);
  });
});
