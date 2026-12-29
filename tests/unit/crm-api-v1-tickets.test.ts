import { describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { createContact } from '@/lib/crm';
import { addMember, createTeam } from '@/lib/teams';
import { setMemberVisibility } from '@/lib/crm-visibility';
import { createApiKey } from '@/lib/api-auth';
import { API_ENDPOINTS } from '@/lib/api-docs';
import { makeUser } from './helpers';

/** API v1 de tickets: listar, crear, ver, editar, borrar y los pipelines, con la visibilidad de quien creó la key. */

const listRoute = await import('@/app/api/v1/crm/tickets/route');
const oneRoute = await import('@/lib/routes/v1/crm/tickets/[id]/route');
const pipelinesRoute = await import('@/app/api/v1/crm/tickets/pipelines/route');

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const send = (url: string, method: string, body: unknown, key: string) =>
  new NextRequest(url, {
    method,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  }) as never;
const get = (url: string, key: string) => new NextRequest(url, { headers: { authorization: `Bearer ${key}` } }) as never;

type Ticket = Record<string, unknown> & { id: string; stage_id: string; closed_at: string | null };
type Pipelines = { pipelines: Array<{ id: string; name: string; stages: Array<{ id: string; kind: 'open' | 'closed' }> }> };

async function workspace() {
  const owner = await makeUser('tk-own');
  const member = await makeUser('tk-mem');
  const team = await createTeam(owner.id, 'Support');
  await addMember(team.id, member.id, 'member');
  return {
    owner,
    member,
    ownerKey: (await createApiKey(owner.id, 'owner')).key,
    memberKey: (await createApiKey(owner.id, 'member', member.id)).key,
    readKey: (await createApiKey(owner.id, 'read', owner.id, ['crm:read'])).key,
  };
}

describe('API v1: tickets', () => {
  it('crea, lista, filtra, mueve a una etapa cerrada y borra', async () => {
    const w = await workspace();
    const pipes = (await (await pipelinesRoute.GET(get('http://x/api/v1/crm/tickets/pipelines', w.readKey))).json()) as Pipelines;
    expect(pipes.pipelines.length).toBeGreaterThan(0);
    const stages = pipes.pipelines[0].stages;
    const open = stages.find((s) => s.kind === 'open')!;
    const closed = stages.find((s) => s.kind === 'closed')!;

    const contact = await createContact(w.owner.id, { firstName: 'Tess', email: `tess-${w.owner.id}@acme.io` });
    const res = await listRoute.POST(
      send('http://x/api/v1/crm/tickets', 'POST', { name: 'Wrong tax', priority: 'high', source: 'email', contactId: contact.id }, w.ownerKey),
    );
    expect(res.status).toBe(201);
    const ticket = (await res.json()) as Ticket;
    expect(ticket).toMatchObject({ name: 'Wrong tax', priority: 'high', source: 'email', contact_id: contact.id, owner_id: w.owner.id, stage_id: open.id });
    expect(ticket).not.toHaveProperty('user_id');
    await listRoute.POST(send('http://x/api/v1/crm/tickets', 'POST', { name: 'Low one', priority: 'low' }, w.ownerKey));

    const list = async (qs: string) =>
      (await (await listRoute.GET(get(`http://x/api/v1/crm/tickets?${qs}`, w.readKey))).json()) as { tickets: Ticket[]; total: number };
    expect((await list('')).total).toBe(2);
    expect((await list('priority=high')).tickets.map((t) => t.id)).toEqual([ticket.id]);
    expect((await list(`contactId=${contact.id}`)).tickets.map((t) => t.id)).toEqual([ticket.id]);
    expect((await list('sort=priority')).tickets[0].id).toBe(ticket.id);
    // El filtro avanzado, el mismo modelo que el listado de la app.
    const adv = encodeURIComponent(JSON.stringify({ v: 1, groups: [{ rules: [{ f: 'priority', o: 'is', v: ['low'] }] }] }));
    expect((await list(`filters=${adv}`)).tickets.map((t) => t.name)).toEqual(['Low one']);
    const bad = await listRoute.GET(get(`http://x/api/v1/crm/tickets?filters=${encodeURIComponent(JSON.stringify([{ f: 'nope', o: 'is', v: ['x'] }]))}`, w.readKey));
    expect(bad.status).toBe(400);

    // Una key de solo lectura no escribe.
    expect((await listRoute.POST(send('http://x/api/v1/crm/tickets', 'POST', { name: 'Nope' }, w.readKey))).status).toBe(403);
    // Una etapa de otro pipeline (o inventada) no entra.
    expect((await listRoute.POST(send('http://x/api/v1/crm/tickets', 'POST', { name: 'X', stageId: 'nope' }, w.ownerKey))).status).toBe(400);

    const patched = await oneRoute.PATCH(send(`http://x/api/v1/crm/tickets/${ticket.id}`, 'PATCH', { stageId: closed.id }, w.ownerKey), ctx(ticket.id));
    expect(patched.status).toBe(200);
    const after = (await patched.json()) as Ticket;
    expect(after.stage_id).toBe(closed.id);
    expect(after.closed_at).not.toBeNull();
    expect((await list('status=closed')).tickets.map((t) => t.id)).toEqual([ticket.id]);

    const one = await oneRoute.GET(get(`http://x/api/v1/crm/tickets/${ticket.id}`, w.readKey), ctx(ticket.id));
    expect(await one.json()).toMatchObject({ id: ticket.id, stage_kind: 'closed', contact_name: 'Tess' });

    expect((await oneRoute.DELETE(send(`http://x/api/v1/crm/tickets/${ticket.id}`, 'DELETE', undefined, w.ownerKey), ctx(ticket.id))).status).toBe(204);
    expect((await oneRoute.GET(get(`http://x/api/v1/crm/tickets/${ticket.id}`, w.readKey), ctx(ticket.id))).status).toBe(404);
  });

  it('una key de un member con "solo lo suyo" no ve ni toca los tickets de otros', async () => {
    const w = await workspace();
    await setMemberVisibility(w.owner.id, 'mine');
    const contact = await createContact(w.owner.id, { firstName: 'Private', email: `p-${w.owner.id}@acme.io`, ownerId: w.owner.id });
    const theirs = (await (await listRoute.POST(send('http://x/api/v1/crm/tickets', 'POST', { name: 'Owner ticket', contactId: contact.id }, w.ownerKey))).json()) as Ticket;

    const mine = await listRoute.POST(send('http://x/api/v1/crm/tickets', 'POST', { name: 'Member ticket' }, w.memberKey));
    expect(mine.status).toBe(201);
    expect(((await mine.json()) as Ticket).owner_id).toBe(w.member.id);
    // No lo cuelga de un contacto que no ve: el mismo error que uno que no existe.
    const hiddenRef = await listRoute.POST(send('http://x/api/v1/crm/tickets', 'POST', { name: 'Sneaky', contactId: contact.id }, w.memberKey));
    expect(hiddenRef.status).toBe(400);
    expect(await hiddenRef.json()).toMatchObject({ error: { code: 'invalid_contact' } });

    const listed = (await (await listRoute.GET(get('http://x/api/v1/crm/tickets', w.memberKey))).json()) as { tickets: Ticket[] };
    expect(listed.tickets.map((t) => t.name)).toEqual(['Member ticket']);
    const byHidden = (await (await listRoute.GET(get(`http://x/api/v1/crm/tickets?contactId=${contact.id}`, w.memberKey))).json()) as { tickets: Ticket[]; total: number };
    expect(byHidden).toMatchObject({ tickets: [], total: 0 });

    expect((await oneRoute.GET(get(`http://x/api/v1/crm/tickets/${theirs.id}`, w.memberKey), ctx(theirs.id))).status).toBe(404);
    expect((await oneRoute.PATCH(send(`http://x/api/v1/crm/tickets/${theirs.id}`, 'PATCH', { name: 'x' }, w.memberKey), ctx(theirs.id))).status).toBe(404);
    expect((await oneRoute.DELETE(send(`http://x/api/v1/crm/tickets/${theirs.id}`, 'DELETE', undefined, w.memberKey), ctx(theirs.id))).status).toBe(404);
  });

  it('está en la referencia de la API', () => {
    const paths = API_ENDPOINTS.filter((e) => e.sectionId === 'crm-tickets').map((e) => `${e.method} ${e.path}`);
    expect(paths).toEqual(
      expect.arrayContaining([
        'GET /api/v1/crm/tickets',
        'POST /api/v1/crm/tickets',
        'GET /api/v1/crm/tickets/{id}',
        'PATCH /api/v1/crm/tickets/{id}',
        'DELETE /api/v1/crm/tickets/{id}',
        'GET /api/v1/crm/tickets/pipelines',
      ]),
    );
  });
});
