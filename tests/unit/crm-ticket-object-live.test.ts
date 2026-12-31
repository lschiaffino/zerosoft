/**
 * CRM en vivo: tickets y objetos propios. POST /api/crm/live con
 * { list: 'tickets' }, { record: { kind: 'ticket' } }, { object } y
 * { record: { kind: 'object' } }, con las miradas de acceso (anónimo, otro
 * workspace, member que solo ve lo suyo, member con una propiedad oculta). La
 * firma nunca cambia por algo que la persona no ve; sí con un cambio visible,
 * una nota o un registro nuevo suyo; borrado, 404. Datos inventados.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createActivity, createContact, createCustomField } from '@/lib/crm';
import { createTicket, updateTicket } from '@/lib/crm-tickets';
import { createObject, createRecord, deleteRecord, linkRecord, objectEntity, updateRecord } from '@/lib/crm-objects';
import { MEMBER_SUBJECT, setFieldPermissions } from '@/lib/crm-field-perms';
import { setMemberVisibility } from '@/lib/crm-visibility';
import type { SessionUser } from '@/lib/session';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({
  ...((await orig()) as object),
  getCurrentUser: async () => session.user,
}));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

const route = await import('@/app/api/crm/live/route');

beforeEach(() => {
  session.user = null;
});

const post = (body: unknown) =>
  route.POST(new NextRequest('http://x/api/crm/live', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }));

async function sig(body: unknown): Promise<string> {
  const res = await post(body);
  expect(res.status).toBe(200);
  return ((await res.json()) as { sig: string }).sig;
}

describe('en vivo: tickets', () => {
  async function setup(label: string) {
    const w = await workspaceWithMember(label);
    const ws = w.owner.id;
    await setMemberVisibility(ws, 'mine');
    const secret = await createCustomField(ws, { entity: 'tickets', name: 'secret', label: 'Secret', type: 'text' });
    await setFieldPermissions(ws, secret.id, [{ subject: MEMBER_SUBJECT, access: 'hidden' }]);
    const hiddenA = await createContact(ws, { firstName: 'Hidden A', ownerId: w.friend.id });
    const hiddenB = await createContact(ws, { firstName: 'Hidden B', ownerId: w.friend.id });
    const mine = await createTicket(ws, { name: 'Ticket mine', ownerId: w.member.id, contactId: hiddenA.id, custom: { secret: 'a' } });
    const theirs = await createTicket(ws, { name: 'Ticket theirs', ownerId: w.friend.id });
    return { w, ws, mine, theirs, hiddenB };
  }

  it('la ficha: anónimo 401, otro workspace y el ticket de otro 404', async () => {
    const s = await setup('ticket-live-access');
    expect((await post({ record: { kind: 'ticket', id: s.mine.id } })).status).toBe(401);
    session.user = asOwner(s.w.stranger);
    expect((await post({ record: { kind: 'ticket', id: s.mine.id } })).status).toBe(404);
    session.user = asMember(s.w.owner, s.w.member);
    expect((await post({ record: { kind: 'ticket', id: s.theirs.id } })).status).toBe(404);
    expect((await post({ record: { kind: 'ticket', id: s.mine.id } })).status).toBe(200);
  });

  it('la ficha: lo oculto no la mueve; un cambio visible y una nota sí', async () => {
    const s = await setup('ticket-live-record');
    session.user = asMember(s.w.owner, s.w.member);
    const rec = { record: { kind: 'ticket', id: s.mine.id } };
    const r0 = await sig(rec);
    await updateTicket(s.ws, s.mine.id, { custom: { secret: 'b' } });
    await updateTicket(s.ws, s.mine.id, { contactId: s.hiddenB.id });
    await updateTicket(s.ws, s.theirs.id, { name: 'Renamed theirs' });
    expect(await sig(rec)).toBe(r0);
    await updateTicket(s.ws, s.mine.id, { name: 'Renamed mine' });
    const r1 = await sig(rec);
    expect(r1).not.toBe(r0);
    await createActivity(s.ws, { type: 'note', subject: 'n', body: 'x', ticketId: s.mine.id, ownerId: s.w.member.id });
    expect(await sig(rec)).not.toBe(r1);
  });

  it('la tabla y el board: el ticket de otro no la mueve; uno nuevo suyo sí', async () => {
    const s = await setup('ticket-live-list');
    session.user = asMember(s.w.owner, s.w.member);
    const list = { list: 'tickets', ids: [s.mine.id, s.theirs.id] };
    const l0 = await sig(list);
    await updateTicket(s.ws, s.theirs.id, { name: 'Renamed theirs' });
    await createTicket(s.ws, { name: 'Another theirs', ownerId: s.w.friend.id });
    await updateTicket(s.ws, s.mine.id, { custom: { secret: 'c' } });
    expect(await sig(list)).toBe(l0);
    await createTicket(s.ws, { name: 'Another mine', ownerId: s.w.member.id });
    expect(await sig(list)).not.toBe(l0);
  });
});

describe('en vivo: objetos propios', () => {
  async function setup(label: string) {
    const w = await workspaceWithMember(label);
    const ws = w.owner.id;
    await setMemberVisibility(ws, 'mine');
    const made = await createObject(ws, { singular: 'Vehicle', plural: 'Vehicles' });
    if (!made.ok) throw new Error('no object');
    const obj = made.object;
    const secret = await createCustomField(ws, { entity: objectEntity(obj.id), name: 'secret', label: 'Secret', type: 'text' });
    await setFieldPermissions(ws, secret.id, [{ subject: MEMBER_SUBJECT, access: 'hidden' }]);
    const mine = await createRecord(ws, obj.id, { name: 'Truck mine', ownerId: w.member.id, custom: { secret: 'a' } });
    const theirs = await createRecord(ws, obj.id, { name: 'Truck theirs', ownerId: w.friend.id });
    const hidden = await createContact(ws, { firstName: 'Hidden', ownerId: w.friend.id });
    const seen = await createContact(ws, { firstName: 'Seen', ownerId: w.member.id });
    return { w, ws, obj, mine, theirs, hidden, seen };
  }

  it('anónimo 401; otro workspace 404; el registro de otro 404', async () => {
    const s = await setup('object-live-access');
    expect((await post({ object: s.obj.id })).status).toBe(401);
    session.user = asOwner(s.w.stranger);
    expect((await post({ object: s.obj.id })).status).toBe(404);
    expect((await post({ record: { kind: 'object', id: s.mine.id } })).status).toBe(404);
    session.user = asMember(s.w.owner, s.w.member);
    expect((await post({ record: { kind: 'object', id: s.theirs.id } })).status).toBe(404);
    expect((await post({ record: { kind: 'object', id: s.mine.id } })).status).toBe(200);
    expect((await post({ object: s.obj.id, ids: [s.mine.id] })).status).toBe(200);
  });

  it('el listado: lo de otro y lo oculto no lo mueven; un cambio visible y un registro nuevo suyo sí', async () => {
    const s = await setup('object-live-list');
    session.user = asMember(s.w.owner, s.w.member);
    const list = { object: s.obj.id, ids: [s.mine.id, s.theirs.id] };
    const l0 = await sig(list);
    await updateRecord(s.ws, s.theirs.id, { name: 'Renamed theirs' });
    await createRecord(s.ws, s.obj.id, { name: 'Another theirs', ownerId: s.w.friend.id });
    await updateRecord(s.ws, s.mine.id, { custom: { secret: 'b' } });
    expect(await sig(list)).toBe(l0);
    await updateRecord(s.ws, s.mine.id, { name: 'Renamed mine' });
    const l1 = await sig(list);
    expect(l1).not.toBe(l0);
    await createRecord(s.ws, s.obj.id, { name: 'Another mine', ownerId: s.w.member.id });
    expect(await sig(list)).not.toBe(l1);
  });

  it('la ficha: un asociado que no ve no la mueve; uno que ve, una nota y un cambio sí; borrado, 404', async () => {
    const s = await setup('object-live-record');
    session.user = asMember(s.w.owner, s.w.member);
    const rec = { record: { kind: 'object', id: s.mine.id } };
    const r0 = await sig(rec);
    await linkRecord(s.ws, s.mine.id, 'contact', s.hidden.id);
    await updateRecord(s.ws, s.mine.id, { custom: { secret: 'c' } });
    expect(await sig(rec)).toBe(r0);
    await linkRecord(s.ws, s.mine.id, 'contact', s.seen.id);
    const r1 = await sig(rec);
    expect(r1).not.toBe(r0);
    await createActivity(s.ws, { type: 'note', subject: 'n', body: 'x', objectRecordId: s.mine.id, ownerId: s.w.member.id });
    const r2 = await sig(rec);
    expect(r2).not.toBe(r1);
    await updateRecord(s.ws, s.mine.id, { name: 'Renamed mine' });
    expect(await sig(rec)).not.toBe(r2);
    await deleteRecord(s.ws, s.mine.id);
    expect((await post(rec)).status).toBe(404);
  });
});
