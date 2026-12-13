import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { getDb, type UserRow } from '@/lib/db';
import { createActivity, createCompany, createContact, createCustomField, createDeal, createPipeline, createStage, listTimeline } from '@/lib/crm';
import { addMember, createTeam, type TeamRole } from '@/lib/teams';
import { canSeeActivity, createSalesTeam, setMemberVisibility } from '@/lib/crm-visibility';
import { setFieldPermissions } from '@/lib/crm-field-perms';
import {
  createTicket,
  createTicketStage,
  deleteTicket,
  deleteTicketStage,
  ensureTicketStages,
  getTicket,
  listTickets,
  listTicketsForBoard,
  updateTicket,
  updateTicketStage,
} from '@/lib/crm-tickets';
import { makeUser } from './helpers';

const session = vi.hoisted(() => ({ user: null as null | Record<string, unknown> }));
vi.mock('@/lib/session', () => ({
  getCurrentUser: async () => session.user,
  realUserId: (u: { id: string; actingUser?: { id: string } }) => u.actingUser?.id ?? u.id,
  isWorkspaceAdmin: (u: { role: string }) => u.role === 'owner' || u.role === 'admin',
}));

const ticketsRoute = await import('@/app/api/crm/tickets/route');
const ticketRoute = await import('@/lib/routes/crm/tickets/[id]/route');
const stagesRoute = await import('@/app/api/crm/ticket-stages/route');
const stageRoute = await import('@/lib/routes/crm/ticket-stages/[id]/route');
const activitiesRoute = await import('@/app/api/crm/activities/route');
const timelineRoute = await import('@/app/api/crm/timeline/route');

beforeEach(() => {
  session.user = null;
});

function actAs(owner: UserRow, person: UserRow, role: TeamRole) {
  session.user =
    person.id === owner.id ? { ...owner, role: 'owner', team: null } : { ...owner, actingUser: person, role, team: null };
}

const send = (url: string, method: string, body: unknown) =>
  new NextRequest(url, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }) as never;
const get = (url: string) => new NextRequest(url) as never;
const ctx = <T extends Record<string, string>>(p: T) => ({ params: Promise.resolve(p) });

async function workspace() {
  const owner = await makeUser('tk-own');
  const m1 = await makeUser('tk-m1');
  const m2 = await makeUser('tk-m2');
  const team = await createTeam(owner.id, 'Support');
  await addMember(team.id, m1.id, 'member');
  await addMember(team.id, m2.id, 'member');
  return { owner, m1, m2 };
}

describe('pipeline de tickets', () => {
  it('siembra las etapas de HubSpot una sola vez, con nombres traducidos', async () => {
    const { owner } = await workspace();
    const [a, b] = await Promise.all([
      ensureTicketStages(owner.id, { new: 'Nuevo', closed: 'Cerrado' }),
      ensureTicketStages(owner.id, { new: 'Nuevo', closed: 'Cerrado' }),
    ]);
    expect(a.map((s) => s.kind)).toEqual(['open', 'open', 'open', 'closed']);
    expect(b.map((s) => s.id)).toEqual(a.map((s) => s.id));
    expect(a[0].name).toBe('Nuevo');
    expect(a[1].name).toBe('Waiting on contact');
    expect((await ensureTicketStages(owner.id)).length).toBe(4);
  });

  it('una etapa con tickets o la última no se borran; cambiar el tipo mueve la fecha de cierre', async () => {
    const { owner } = await workspace();
    const stages = await ensureTicketStages(owner.id);
    const extra = await createTicketStage(owner.id, { name: 'Escalated' });
    expect(extra.kind).toBe('open');
    const t = await createTicket(owner.id, { name: 'Printer broken', stageId: extra.id });
    expect(t.closed_at).toBeNull();
    expect(await deleteTicketStage(owner.id, extra.id)).toEqual({ ok: false, reason: 'not_empty' });
    await updateTicketStage(owner.id, extra.id, { kind: 'closed' });
    expect((await getTicket(owner.id, t.id))!.closed_at).not.toBeNull();
    await updateTicketStage(owner.id, extra.id, { kind: 'open' });
    expect((await getTicket(owner.id, t.id))!.closed_at).toBeNull();
    await deleteTicket(owner.id, t.id);
    expect(await deleteTicketStage(owner.id, extra.id)).toEqual({ ok: true });
    for (const s of stages.slice(1)) await deleteTicketStage(owner.id, s.id);
    expect(await deleteTicketStage(owner.id, stages[0].id)).toEqual({ ok: false, reason: 'last' });
  });

  it('solo owner y admins editan el pipeline; otro workspace no lo toca', async () => {
    const { owner, m1 } = await workspace();
    const other = await makeUser('tk-other');
    actAs(owner, m1, 'member');
    expect((await stagesRoute.POST(send('http://x', 'POST', { name: 'Hack' }))).status).toBe(403);
    expect((await stagesRoute.GET()).status).toBe(200);
    actAs(owner, owner, 'owner');
    const res = await stagesRoute.POST(send('http://x', 'POST', { name: 'On hold', kind: 'open' }));
    expect(res.status).toBe(201);
    const stage = (await res.json()) as { id: string };
    expect((await stageRoute.PATCH(send('http://x', 'PATCH', { name: 'Paused' }), ctx({ id: stage.id }))).status).toBe(200);
    actAs(other, other, 'owner');
    expect((await stageRoute.PATCH(send('http://x', 'PATCH', { name: 'Mine' }), ctx({ id: stage.id }))).status).toBe(404);
    expect((await stageRoute.DELETE(get('http://x'), ctx({ id: stage.id }))).status).toBe(404);
    session.user = null;
    expect((await stagesRoute.GET()).status).toBe(401);
  });
});

describe('tickets', () => {
  it('crea, mueve entre etapas con fecha de cierre, filtra y arma el tablero', async () => {
    const { owner } = await workspace();
    const stages = await ensureTicketStages(owner.id);
    const closed = stages.find((s) => s.kind === 'closed')!;
    const contact = await createContact(owner.id, { firstName: 'Zoe', email: 'zoe@acme.test' });
    const company = await createCompany(owner.id, { name: 'Acme Tickets' });
    const t1 = await createTicket(owner.id, {
      name: 'Cannot log in',
      description: 'Password reset mail never arrives',
      priority: 'high',
      source: 'email',
      contactId: contact.id,
      companyId: company.id,
    });
    expect(t1.stage_id).toBe(stages[0].id);
    const t2 = await createTicket(owner.id, { name: 'Invoice question', priority: 'urgent', stageId: closed.id });
    expect(t2.closed_at).not.toBeNull();
    await expect(createTicket(owner.id, { name: '  ' })).rejects.toThrow('missing_name');
    await expect(createTicket(owner.id, { name: 'x', stageId: 'nope' })).rejects.toThrow('invalid_stage');

    const moved = (await updateTicket(owner.id, t1.id, { stageId: closed.id }))!;
    expect(moved.closed_at).not.toBeNull();
    const reopened = (await updateTicket(owner.id, t1.id, { stageId: stages[1].id }))!;
    expect(reopened.closed_at).toBeNull();

    const full = (await getTicket(owner.id, t1.id))!;
    expect(full.contact_name).toBe('Zoe');
    expect(full.company_name).toBe('Acme Tickets');
    expect(full.stage_kind).toBe('open');

    expect((await listTickets(owner.id, { q: 'acme' })).rows.map((r) => r.id)).toEqual([t1.id]);
    expect((await listTickets(owner.id, { q: 'zoe@' })).rows.map((r) => r.id)).toEqual([t1.id]);
    expect((await listTickets(owner.id, { status: 'closed' })).rows.map((r) => r.id)).toEqual([t2.id]);
    expect((await listTickets(owner.id, { priority: 'high' })).rows.map((r) => r.id)).toEqual([t1.id]);
    expect((await listTickets(owner.id, { contactId: contact.id })).total).toBe(1);
    expect((await listTickets(owner.id, { sort: 'priority' })).rows.map((r) => r.id)).toEqual([t2.id, t1.id]);

    const board = await listTicketsForBoard(owner.id);
    expect(board.map((s) => s.count)).toEqual([0, 1, 0, 1]);
    expect(board[1].tickets[0].id).toBe(t1.id);
  });

  it('los ids de otro workspace no se aceptan como asociados', async () => {
    const { owner } = await workspace();
    const other = await makeUser('tk-x');
    const foreign = await createContact(other.id, { firstName: 'Out' });
    await expect(createTicket(owner.id, { name: 'x', contactId: foreign.id })).rejects.toThrow();
    const t = await createTicket(owner.id, { name: 'x' });
    await expect(updateTicket(owner.id, t.id, { contactId: foreign.id })).rejects.toThrow();
    expect(await updateTicket(other.id, t.id, { name: 'stolen' })).toBeNull();
    expect(await deleteTicket(other.id, t.id)).toBe(false);
  });

  it('borrar un ticket borra su timeline', async () => {
    const { owner } = await workspace();
    const t = await createTicket(owner.id, { name: 'Gone' });
    await createActivity(owner.id, { type: 'note', body: 'note', ticketId: t.id });
    expect((await listTimeline(owner.id, { ticketId: t.id })).length).toBe(1);
    await deleteTicket(owner.id, t.id);
    const left = (await getDb().prepare('SELECT COUNT(*) AS n FROM crm_activities WHERE ticket_id = ?').get(t.id)) as { n: number };
    expect(left.n).toBe(0);
  });
});

describe('rutas de tickets: acceso', () => {
  it('anónimo 401; otro workspace 404; el owner por defecto es quien lo crea', async () => {
    const { owner, m1 } = await workspace();
    expect((await ticketsRoute.GET(get('http://x/api/crm/tickets'))).status).toBe(401);
    actAs(owner, m1, 'member');
    const res = await ticketsRoute.POST(send('http://x', 'POST', { name: 'Broken export', priority: 'medium', source: 'chat' }));
    expect(res.status).toBe(201);
    const t = (await res.json()) as { id: string; owner_id: string };
    expect(t.owner_id).toBe(m1.id);
    expect((await ticketsRoute.POST(send('http://x', 'POST', { name: 'x', priority: 'huge' }))).status).toBe(400);

    const stranger = await makeUser('tk-str');
    actAs(stranger, stranger, 'owner');
    expect((await ticketRoute.GET(get('http://x'), ctx({ id: t.id }))).status).toBe(404);
    expect((await ticketRoute.PATCH(send('http://x', 'PATCH', { name: 'mine' }), ctx({ id: t.id }))).status).toBe(404);
    expect((await ticketRoute.DELETE(get('http://x'), ctx({ id: t.id }))).status).toBe(404);
    const list = (await (await ticketsRoute.GET(get('http://x/api/crm/tickets'))).json()) as { total: number };
    expect(list.total).toBe(0);
  });

  it('visibilidad "mine": un compañero no ve el ticket, ni su timeline, ni le cuelga notas', async () => {
    const { owner, m1, m2 } = await workspace();
    await setMemberVisibility(owner.id, 'mine');
    const t = await createTicket(owner.id, { name: 'Private ticket', ownerId: m1.id });
    const note = await createActivity(owner.id, { type: 'note', body: 'secret', ticketId: t.id });

    actAs(owner, m2, 'member');
    expect((await ticketRoute.GET(get('http://x'), ctx({ id: t.id }))).status).toBe(404);
    expect((await ticketRoute.PATCH(send('http://x', 'PATCH', { name: 'x' }), ctx({ id: t.id }))).status).toBe(404);
    expect((await ticketRoute.DELETE(get('http://x'), ctx({ id: t.id }))).status).toBe(404);
    const list = (await (await ticketsRoute.GET(get('http://x/api/crm/tickets?q=Private'))).json()) as { total: number };
    expect(list.total).toBe(0);
    const board = (await (await ticketsRoute.GET(get('http://x/api/crm/tickets?view=board'))).json()) as { stages: Array<{ count: number }> };
    expect(board.stages.reduce((n, s) => n + s.count, 0)).toBe(0);
    expect((await timelineRoute.GET(get(`http://x/api/crm/timeline?kind=ticket&id=${t.id}`))).status).toBe(404);
    expect((await activitiesRoute.POST(send('http://x', 'POST', { type: 'note', body: 'hi', ticketId: t.id }))).status).toBe(404);
    expect(await canSeeActivity(owner.id, note.id, [m2.id])).toBe(false);

    actAs(owner, m1, 'member');
    expect((await ticketRoute.GET(get('http://x'), ctx({ id: t.id }))).status).toBe(200);
    const tl = (await (await timelineRoute.GET(get(`http://x/api/crm/timeline?kind=ticket&id=${t.id}`))).json()) as { items: Array<{ id: string }> };
    expect(tl.items.map((i) => i.id)).toEqual([note.id]);
    expect((await activitiesRoute.POST(send('http://x', 'POST', { type: 'note', body: 'reply', ticketId: t.id }))).status).toBe(201);
  });

  it('visibilidad por equipo: el equipo ve los tickets de sus miembros', async () => {
    const { owner, m1, m2 } = await workspace();
    const m3 = await makeUser('tk-m3');
    const team = await createTeam(owner.id, 'Other');
    await addMember(team.id, m3.id, 'member');
    await createSalesTeam(owner.id, { name: 'Support desk', members: [m1.id, m2.id] });
    await setMemberVisibility(owner.id, 'team');
    const t = await createTicket(owner.id, { name: 'Team ticket', ownerId: m1.id });
    actAs(owner, m2, 'member');
    expect((await ticketRoute.GET(get('http://x'), ctx({ id: t.id }))).status).toBe(200);
    actAs(owner, m3, 'member');
    expect((await ticketRoute.GET(get('http://x'), ctx({ id: t.id }))).status).toBe(404);
  });

  it('un asociado que la persona no ve: no se vincula, y en el ticket sale privado', async () => {
    const { owner, m1, m2 } = await workspace();
    await setMemberVisibility(owner.id, 'mine');
    const hidden = await createContact(owner.id, { firstName: 'Hidden', ownerId: m2.id });
    const pipeline = await createPipeline(owner.id, 'Sales');
    const stage = (await createStage(owner.id, pipeline.id, { name: 'New' }))!;
    const deal = await createDeal(owner.id, { name: 'Hidden deal', pipelineId: pipeline.id, stageId: stage.id, ownerId: m2.id });
    if (!deal.ok) throw new Error('deal');
    actAs(owner, m1, 'member');
    expect((await ticketsRoute.POST(send('http://x', 'POST', { name: 'x', contactId: hidden.id }))).status).toBe(404);
    expect((await ticketsRoute.POST(send('http://x', 'POST', { name: 'x', dealId: deal.deal.id }))).status).toBe(404);
    const t = await createTicket(owner.id, { name: 'Linked', ownerId: m1.id, contactId: hidden.id, dealId: deal.deal.id });
    const body = (await (await ticketRoute.GET(get('http://x'), ctx({ id: t.id }))).json()) as Record<string, unknown>;
    expect(body.contact_id).toBeNull();
    expect(body.contact_name).toBeNull();
    expect(body.contact_private).toBe(true);
    expect(body.deal_id).toBeNull();
    expect(body.deal_private).toBe(true);
    expect((await ticketRoute.PATCH(send('http://x', 'PATCH', { contactId: hidden.id }), ctx({ id: t.id }))).status).toBe(404);
    // Filtrar la lista por un contacto que no ve no dice qué tickets tiene.
    const list = (await (await ticketsRoute.GET(get(`http://x/api/crm/tickets?contactId=${hidden.id}`))).json()) as { total: number };
    expect(list.total).toBe(0);
  });

  it('permisos por campo: un campo propio de tickets oculto o de solo lectura', async () => {
    const { owner, m1 } = await workspace();
    const secret = await createCustomField(owner.id, { entity: 'tickets', name: 'refund', label: 'Refund', type: 'number' });
    const locked = await createCustomField(owner.id, { entity: 'tickets', name: 'sla', label: 'SLA', type: 'text' });
    await setFieldPermissions(owner.id, secret.id, [{ subject: 'role:member', access: 'hidden' }]);
    await setFieldPermissions(owner.id, locked.id, [{ subject: 'role:member', access: 'read' }]);
    const t = await createTicket(owner.id, { name: 'Refund ask', ownerId: m1.id, custom: { refund: 50, sla: 'gold' } });
    actAs(owner, m1, 'member');
    const body = (await (await ticketRoute.GET(get('http://x'), ctx({ id: t.id }))).json()) as { custom: string };
    expect(JSON.parse(body.custom)).toEqual({ sla: 'gold' });
    expect((await ticketRoute.PATCH(send('http://x', 'PATCH', { custom: { sla: 'silver' } }), ctx({ id: t.id }))).status).toBe(403);
    expect((await ticketsRoute.POST(send('http://x', 'POST', { name: 'n', custom: { sla: 'x' } }))).status).toBe(403);
    const ok = await ticketRoute.PATCH(send('http://x', 'PATCH', { custom: { sla: 'gold' }, priority: 'low' }), ctx({ id: t.id }));
    expect(ok.status).toBe(200);
    actAs(owner, owner, 'owner');
    const own = (await (await ticketRoute.GET(get('http://x'), ctx({ id: t.id }))).json()) as { custom: string; priority: string };
    expect(JSON.parse(own.custom)).toEqual({ refund: 50, sla: 'gold' });
    expect(own.priority).toBe('low');
  });
});
