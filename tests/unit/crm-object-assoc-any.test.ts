import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { type UserRow } from '@/lib/db';
import { createContact } from '@/lib/crm';
import { createLead } from '@/lib/crm-leads';
import { createTicket } from '@/lib/crm-tickets';
import { makeScope } from '@/lib/crm-visibility';
import { addMember, createTeam } from '@/lib/teams';
import {
  canSeeLinkTarget,
  createObject,
  createRecord,
  deleteRecord,
  linkRecord,
  recordLinks,
  recordsLinkedTo,
  unlinkRecord,
} from '@/lib/crm-objects';
import { listTrash, restoreTrash } from '@/lib/crm-trash';
import { defaultRecordLayout } from '@/lib/crm-record-layout-shared';
import { makeUser } from './helpers';

const session = vi.hoisted(() => ({ user: null as null | Record<string, unknown> }));
vi.mock('@/lib/session', () => ({
  getCurrentUser: async () => session.user,
  realUserId: (u: { id: string; actingUser?: { id: string } }) => u.actingUser?.id ?? u.id,
  isWorkspaceAdmin: (u: { role: string }) => u.role === 'owner' || u.role === 'admin',
}));

const linksRoute = await import('@/lib/routes/crm/records/[id]/links/route');
const actions = await import('@/components/crm/objectActions');

beforeEach(() => {
  session.user = null;
});

const send = (method: string, body: unknown) =>
  new NextRequest('http://x/api/crm/records/r/links', {
    method,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }) as never;
const ctx = <T extends Record<string, string>>(p: T) => ({ params: Promise.resolve(p) });

async function setup() {
  const owner = await makeUser('own');
  const member = await makeUser('mem');
  const team = await createTeam(owner.id, 'Sales');
  await addMember(team.id, member.id, 'member');
  const vehicles = await createObject(owner.id, { singular: 'Vehicle', plural: 'Vehicles', primaryLabel: 'Plate' });
  const parts = await createObject(owner.id, { singular: 'Part', plural: 'Parts', primaryLabel: 'Code' });
  if (!vehicles.ok || !parts.ok) throw new Error('object');
  const car = await createRecord(owner.id, vehicles.object.id, { name: 'AB 123', ownerId: owner.id });
  const van = await createRecord(owner.id, vehicles.object.id, { name: 'CD 456', ownerId: owner.id });
  const wheel = await createRecord(owner.id, parts.object.id, { name: 'Wheel', ownerId: owner.id });
  const secret = await createRecord(owner.id, parts.object.id, { name: 'Engine', ownerId: owner.id });
  const mine = await createRecord(owner.id, parts.object.id, { name: 'Mirror', ownerId: member.id });
  return { owner, member, vehicles: vehicles.object, parts: parts.object, car, van, wheel, secret, mine };
}

function actAs(owner: UserRow, person: UserRow) {
  session.user = person.id === owner.id ? { ...owner, role: 'owner', team: null } : { ...owner, actingUser: person, role: 'member', team: null };
}

describe('registros de objetos propios asociados con cualquier objeto', () => {
  it('un registro se asocia con otro (del mismo objeto o de otro) y se ve desde las dos puntas', async () => {
    const s = await setup();
    expect(await linkRecord(s.owner.id, s.car.id, 'record', s.wheel.id)).toBe(true);
    expect(await linkRecord(s.owner.id, s.car.id, 'record', s.van.id)).toBe(true);
    // La vuelta no duplica el par.
    expect(await linkRecord(s.owner.id, s.wheel.id, 'record', s.car.id)).toBe(true);
    expect((await recordLinks(s.owner.id, s.car.id)).records.map((r) => r.name)).toEqual(['CD 456', 'Wheel']);
    const fromWheel = (await recordLinks(s.owner.id, s.wheel.id)).records;
    expect(fromWheel.map((r) => [r.name, r.slug])).toEqual([['AB 123', 'vehicles']]);
    expect((await recordsLinkedTo(s.owner.id, 'record', s.van.id)).map((r) => r.id)).toEqual([s.car.id]);

    // Consigo mismo no; con un registro de otro workspace tampoco.
    await expect(linkRecord(s.owner.id, s.car.id, 'record', s.car.id)).rejects.toThrow('invalid_record');
    const other = await makeUser('x');
    const foreignObj = await createObject(other.id, { singular: 'Thing', plural: 'Things', primaryLabel: 'Name' });
    if (!foreignObj.ok) throw new Error('object');
    const foreign = await createRecord(other.id, foreignObj.object.id, { name: 'Foreign' });
    await expect(linkRecord(s.owner.id, s.car.id, 'record', foreign.id)).rejects.toThrow('invalid_record');

    // Desasociar desde cualquiera de las dos puntas.
    expect(await unlinkRecord(s.owner.id, s.wheel.id, 'record', s.car.id)).toBe(true);
    expect((await recordLinks(s.owner.id, s.car.id)).records.map((r) => r.name)).toEqual(['CD 456']);
    expect(await unlinkRecord(s.owner.id, s.van.id, 'record', s.car.id)).toBe(true);
    expect((await recordLinks(s.owner.id, s.car.id)).records).toEqual([]);
  });

  it('leads y tickets: se asocian, se listan y respetan el alcance', async () => {
    const s = await setup();
    const lead = await createLead(s.owner.id, { name: 'Lead A', ownerId: s.owner.id });
    const ticket = await createTicket(s.owner.id, { name: 'Ticket A', ownerId: s.owner.id });
    const myLead = await createLead(s.owner.id, { name: 'Lead mine', ownerId: s.member.id });
    expect(await linkRecord(s.owner.id, s.car.id, 'lead', lead.id)).toBe(true);
    expect(await linkRecord(s.owner.id, s.car.id, 'lead', myLead.id)).toBe(true);
    expect(await linkRecord(s.owner.id, s.car.id, 'ticket', ticket.id)).toBe(true);
    const links = await recordLinks(s.owner.id, s.car.id);
    expect(links.leads.map((l) => l.name)).toEqual(['Lead A', 'Lead mine']);
    expect(links.tickets.map((x) => x.name)).toEqual(['Ticket A']);
    expect((await recordsLinkedTo(s.owner.id, 'lead', lead.id)).map((r) => r.id)).toEqual([s.car.id]);
    expect((await recordsLinkedTo(s.owner.id, 'ticket', ticket.id)).map((r) => r.id)).toEqual([s.car.id]);

    // Con alcance de "lo mío", solo lo del member.
    const scope = makeScope([s.member.id]);
    expect((await recordLinks(s.owner.id, s.car.id, scope)).leads.map((l) => l.name)).toEqual(['Lead mine']);
    expect((await recordLinks(s.owner.id, s.car.id, scope)).tickets).toEqual([]);
    expect(await canSeeLinkTarget(s.owner.id, 'lead', myLead.id, scope)).toBe(true);
    expect(await canSeeLinkTarget(s.owner.id, 'lead', lead.id, scope)).toBe(false);
    expect(await canSeeLinkTarget(s.owner.id, 'record', s.mine.id, scope)).toBe(true);
    expect(await canSeeLinkTarget(s.owner.id, 'record', s.secret.id, scope)).toBe(false);
    expect(await canSeeLinkTarget(s.owner.id, 'ticket', 'nope', null)).toBe(false);
    await expect(linkRecord(s.owner.id, s.car.id, 'lead', 'nope')).rejects.toThrow('invalid_lead');
  });

  it('API: asocia tickets y registros, valida la entidad y desasocia desde la otra punta', async () => {
    const s = await setup();
    const ticket = await createTicket(s.owner.id, { name: 'Ticket B', ownerId: s.owner.id });
    actAs(s.owner, s.owner);
    let res = await linksRoute.POST(send('POST', { entity: 'record', entityId: s.wheel.id }), ctx({ id: s.car.id }));
    expect(res.status).toBe(201);
    res = await linksRoute.POST(send('POST', { entity: 'ticket', entityId: ticket.id }), ctx({ id: s.car.id }));
    expect(res.status).toBe(201);
    res = await linksRoute.POST(send('POST', { entity: 'record', entityId: s.car.id }), ctx({ id: s.car.id }));
    expect(res.status).toBe(400);
    res = await linksRoute.POST(send('POST', { entity: 'invoice', entityId: s.wheel.id }), ctx({ id: s.car.id }));
    expect(res.status).toBe(400);
    const body = await (await linksRoute.GET(new NextRequest('http://x') as never, ctx({ id: s.car.id }))).json();
    expect(body.records.map((r: { name: string }) => r.name)).toEqual(['Wheel']);
    expect(body.tickets.map((r: { name: string }) => r.name)).toEqual(['Ticket B']);

    // Desasociar desde la otra punta del par.
    res = await linksRoute.DELETE(send('DELETE', { entity: 'record', entityId: s.car.id }), ctx({ id: s.wheel.id }));
    expect(res.status).toBe(204);
    expect((await recordLinks(s.owner.id, s.car.id)).records).toEqual([]);
  });

  it('acciones de la ficha: asociar desde un registro o un lead, y nunca consigo mismo', async () => {
    const s = await setup();
    const lead = await createLead(s.owner.id, { name: 'Lead C', ownerId: s.owner.id });
    actAs(s.owner, s.owner);
    // La tarjeta de un objeto en la ficha de otro registro (RelatedObjectRecords con entity "record").
    expect(await actions.linkFromEntity('record', s.car.id, s.wheel.id)).toBeUndefined();
    expect((await recordLinks(s.owner.id, s.car.id)).records.map((r) => r.name)).toEqual(['Wheel']);
    expect(await actions.linkFromEntity('lead', lead.id, s.van.id)).toBeUndefined();
    expect((await recordsLinkedTo(s.owner.id, 'lead', lead.id)).map((r) => r.id)).toEqual([s.van.id]);
    await actions.unlinkFromEntity('record', s.car.id, s.wheel.id);
    expect((await recordLinks(s.owner.id, s.car.id)).records).toEqual([]);
    expect(await actions.linkObjectRecord(s.car.id, 'record', s.car.id)).toEqual({ error: 'invalid_record' });
  });

  it('papelera: al borrar un registro sus pares desaparecen y vuelven al restaurarlo', async () => {
    const s = await setup();
    await linkRecord(s.owner.id, s.car.id, 'record', s.wheel.id);
    await linkRecord(s.owner.id, s.van.id, 'record', s.car.id);
    expect(await deleteRecord(s.owner.id, s.car.id)).toBe(true);
    expect((await recordLinks(s.owner.id, s.wheel.id)).records).toEqual([]);
    expect((await recordLinks(s.owner.id, s.van.id)).records).toEqual([]);
    const [entry] = await listTrash(s.owner.id, { entity: 'object_record' });
    expect((await restoreTrash(s.owner.id, entry.id)).ok).toBe(true);
    expect((await recordLinks(s.owner.id, s.wheel.id)).records.map((r) => r.name)).toEqual(['AB 123']);
    expect((await recordLinks(s.owner.id, s.van.id)).records.map((r) => r.name)).toEqual(['AB 123']);
  });

  it('ficha: los registros muestran leads, tickets y otros objetos; los leads, sus objetos propios', () => {
    expect(defaultRecordLayout('obj:abc').right).toEqual(['contacts', 'companies', 'deals', 'leads', 'tickets', 'objects']);
    expect(defaultRecordLayout('leads').right).toEqual(['contact', 'company', 'deal', 'objects', 'workflows']);
  });
});
