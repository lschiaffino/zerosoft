/**
 * CRM: listas de objetos propios (como los segmentos de HubSpot de un custom
 * object). La clave `obj:<id>`, estáticas (solo registros de ese objeto y del
 * workspace, sacar, borrar y restaurar, borrar el objeto se lleva sus
 * listas), dinámicas (nombre, owner, propiedades propias y "Miembro de la
 * lista") y las rutas: anónimo, otro workspace, un objeto ajeno, compañero
 * que solo ve lo suyo y owner. Datos inventados.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { addListMembers, createCustomField, createList, getList, listLists, removeListMember } from '@/lib/crm';
import { createObject, createRecord, deleteObject, deleteRecord, listRecords, objectEntity } from '@/lib/crm-objects';
import { isObjectListKey, listEntityOf, listKeyOf, listObjectIdOf } from '@/lib/crm-list-shared';
import { listTrash, restoreTrash } from '@/lib/crm-trash';
import { listCreateSchema } from '@/lib/crm-schema';
import { setMemberVisibility } from '@/lib/crm-visibility';
import { getDb } from '@/lib/db';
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

async function makeObject(ws: string, plural = 'Vehicles') {
  const made = await createObject(ws, { singular: plural.slice(0, -1), plural });
  if (!made.ok) throw new Error('object limit');
  return made.object;
}

describe('la clave de una lista de objeto propio', () => {
  it('obj:<id> es el objeto records; lo demás sigue como antes', () => {
    expect(isObjectListKey('obj:abc-123')).toBe(true);
    expect(isObjectListKey('obj:')).toBe(false);
    expect(isObjectListKey('records')).toBe(false);
    expect(listEntityOf({ entity: 'obj:abc-123' })).toBe('records');
    expect(listKeyOf({ entity: 'obj:abc-123' })).toBe('obj:abc-123');
    expect(listObjectIdOf({ entity: 'obj:abc-123' })).toBe('abc-123');
    // "records" suelto no es un objeto: cuenta como contactos, como cualquier valor raro.
    expect(listEntityOf({ entity: 'records' })).toBe('contacts');
    expect(listKeyOf({ entity: 'tickets' })).toBe('tickets');
    expect(listObjectIdOf({ entity: 'tickets' })).toBeNull();
    // El esquema de crear acepta obj:<id>, no una clave rota.
    expect(listCreateSchema.safeParse({ name: 'A', entity: 'obj:abc-123' }).success).toBe(true);
    expect(listCreateSchema.safeParse({ name: 'A', entity: 'obj:' }).success).toBe(false);
    expect(listCreateSchema.safeParse({ name: 'A', entity: 'obj:a b' }).success).toBe(false);
  });
});

describe('listas estáticas de un objeto propio', () => {
  it('agregan solo registros de ese objeto y del workspace; sacan; cuentan', async () => {
    const u = await makeUser('cobj-static');
    const other = await makeUser('cobj-static-other');
    const vehicles = await makeObject(u.id);
    const pets = await makeObject(u.id, 'Pets');
    const truck = await createRecord(u.id, vehicles.id, { name: 'Truck' });
    const van = await createRecord(u.id, vehicles.id, { name: 'Van' });
    const cat = await createRecord(u.id, pets.id, { name: 'Cat' });
    const foreignObj = await makeObject(other.id);
    const foreign = await createRecord(other.id, foreignObj.id, { name: 'Foreign' });

    const list = await createList(u.id, { name: 'Fleet', entity: objectEntity(vehicles.id), kind: 'static' });
    expect(list.entity).toBe(`obj:${vehicles.id}`);
    // Un registro de otro objeto y uno de otro workspace no entran.
    expect(await addListMembers(u.id, list.id, [truck.id, van.id, cat.id, foreign.id])).toBe(2);
    expect(await addListMembers(u.id, list.id, [truck.id])).toBe(0);
    const detail = (await getList(u.id, list.id))!;
    expect(detail.records.map((r) => r.name).sort()).toEqual(['Truck', 'Van']);
    expect(detail.members).toEqual([]);
    expect(detail.memberCount).toBe(2);
    expect((await listLists(u.id)).find((l) => l.id === list.id)?.memberCount).toBe(2);
    // El índice del objeto filtra por "Miembro de la lista" (es y no es).
    const inList = await listRecords(u.id, vehicles.id, { filters: [{ f: 'list', o: 'is', v: list.id }] });
    expect(inList.rows.map((r) => r.name).sort()).toEqual(['Truck', 'Van']);
    expect(await removeListMember(u.id, list.id, truck.id)).toBe(true);
    expect((await getList(u.id, list.id))!.records.map((r) => r.id)).toEqual([van.id]);
    const notIn = await listRecords(u.id, vehicles.id, { filters: [{ f: 'list', o: 'isnot', v: list.id }] });
    expect(notIn.rows.map((r) => r.name)).toEqual(['Truck']);
  });

  it('borrar el registro lo saca; restaurarlo lo devuelve; borrar el objeto se lleva sus listas', async () => {
    const u = await makeUser('cobj-trash');
    const vehicles = await makeObject(u.id);
    const truck = await createRecord(u.id, vehicles.id, { name: 'Truck' });
    const list = await createList(u.id, { name: 'Fleet', entity: objectEntity(vehicles.id), kind: 'static' });
    await addListMembers(u.id, list.id, [truck.id]);

    expect(await deleteRecord(u.id, truck.id)).toBe(true);
    expect((await getList(u.id, list.id))!.memberCount).toBe(0);
    const entry = (await listTrash(u.id, { entity: 'object_record' })).find((r) => r.record_id === truck.id)!;
    expect((await restoreTrash(u.id, entry.id)).ok).toBe(true);
    expect((await getList(u.id, list.id))!.records.map((r) => r.id)).toEqual([truck.id]);

    expect(await deleteObject(u.id, vehicles.id)).toBe(true);
    expect(await getList(u.id, list.id)).toBeNull();
    const left = (await getDb().prepare('SELECT COUNT(*) AS n FROM crm_list_records WHERE list_id = ?').get(list.id)) as { n: number };
    expect(left.n).toBe(0);
  });
});

describe('listas dinámicas de un objeto propio', () => {
  it('solo los registros de su objeto, por nombre, propiedad propia y "Miembro de la lista"', async () => {
    const u = await makeUser('cobj-dyn');
    const vehicles = await makeObject(u.id);
    const pets = await makeObject(u.id, 'Pets');
    await createCustomField(u.id, { entity: objectEntity(vehicles.id), name: 'color', label: 'Color', type: 'text' });
    const red = await createRecord(u.id, vehicles.id, { name: 'Red truck', custom: { color: 'red' } });
    await createRecord(u.id, vehicles.id, { name: 'Blue van', custom: { color: 'blue' } });
    await createRecord(u.id, pets.id, { name: 'Red cat' });

    const all = await createList(u.id, { name: 'All vehicles', entity: objectEntity(vehicles.id), kind: 'dynamic', filter: {} });
    expect((await getList(u.id, all.id))!.memberCount).toBe(2);
    const byName = await createList(u.id, { name: 'Red', entity: objectEntity(vehicles.id), kind: 'dynamic', filter: { q: 'Red' } });
    expect((await getList(u.id, byName.id))!.records.map((r) => r.name)).toEqual(['Red truck']);
    const byColor = await createList(u.id, {
      name: 'Blue',
      entity: objectEntity(vehicles.id),
      kind: 'dynamic',
      filter: { filters: [{ f: 'custom:color', o: 'equals', v: 'blue' }] },
    });
    expect((await getList(u.id, byColor.id))!.records.map((r) => r.name)).toEqual(['Blue van']);

    const vip = await createList(u.id, { name: 'VIP', entity: objectEntity(vehicles.id), kind: 'static' });
    await addListMembers(u.id, vip.id, [red.id]);
    const inVip = await createList(u.id, { name: 'In VIP', entity: objectEntity(vehicles.id), kind: 'dynamic', filter: { filters: [{ f: 'list', o: 'is', v: vip.id }] } });
    expect((await getList(u.id, inVip.id))!.records.map((r) => r.name)).toEqual(['Red truck']);
    const notVip = await createList(u.id, { name: 'Not VIP', entity: objectEntity(vehicles.id), kind: 'dynamic', filter: { filters: [{ f: 'list', o: 'isnot', v: vip.id }] } });
    expect((await getList(u.id, notVip.id))!.records.map((r) => r.name)).toEqual(['Blue van']);
  });
});

describe('rutas y acceso', () => {
  it('crear por la ruta, agregar y sacar; un objeto ajeno no; otro workspace no ve la lista', async () => {
    const w = await workspaceWithMember('cobj-route');
    const vehicles = await makeObject(w.owner.id);
    const truck = await createRecord(w.owner.id, vehicles.id, { name: 'Truck' });
    const strangerObj = await makeObject(w.stranger.id);

    session.user = null;
    expect((await listsRoute.POST(req('http://x/api/crm/lists', 'POST', { name: 'X', entity: objectEntity(vehicles.id) }))).status).toBe(401);

    session.user = asOwner(w.owner);
    // El objeto tiene que ser del workspace.
    const bad = await listsRoute.POST(req('http://x/api/crm/lists', 'POST', { name: 'X', entity: objectEntity(strangerObj.id) }));
    expect(bad.status).toBe(400);
    const created = await listsRoute.POST(req('http://x/api/crm/lists', 'POST', { name: 'Fleet', entity: objectEntity(vehicles.id), kind: 'static' }));
    expect(created.status).toBe(201);
    const list = (await created.json()) as { id: string; entity: string };
    expect(list.entity).toBe(`obj:${vehicles.id}`);

    const add = await membersRoute.POST(req(`http://x/api/crm/lists/${list.id}/members`, 'POST', { recordIds: [truck.id] }), params(list.id));
    expect(((await add.json()) as { count: number }).count).toBe(1);
    const got = (await (await listRoute.GET(req(`http://x/api/crm/lists/${list.id}`, 'GET'), params(list.id))).json()) as {
      records: Array<{ id: string }>;
      members: unknown[];
    };
    expect(got.records.map((r) => r.id)).toEqual([truck.id]);
    expect(got.members).toEqual([]);

    session.user = asOwner(w.stranger);
    expect((await listRoute.GET(req(`http://x/api/crm/lists/${list.id}`, 'GET'), params(list.id))).status).toBe(404);
    expect((await membersRoute.POST(req(`http://x/api/crm/lists/${list.id}/members`, 'POST', { recordIds: [truck.id] }), params(list.id))).status).toBe(404);

    session.user = asOwner(w.owner);
    const del = await membersRoute.DELETE(req(`http://x/api/crm/lists/${list.id}/members`, 'DELETE', { recordId: truck.id }), params(list.id));
    expect(del.status).toBe(204);
  });

  it('un compañero que solo ve lo suyo ve, agrega y saca solo sus registros', async () => {
    const w = await workspaceWithMember('cobj-scope');
    await setMemberVisibility(w.owner.id, 'mine');
    const vehicles = await makeObject(w.owner.id);
    const mine = await createRecord(w.owner.id, vehicles.id, { name: 'Mine', ownerId: w.member.id });
    const theirs = await createRecord(w.owner.id, vehicles.id, { name: 'Owner', ownerId: w.owner.id });
    const list = await createList(w.owner.id, { name: 'Shared', entity: objectEntity(vehicles.id), kind: 'static' });
    await addListMembers(w.owner.id, list.id, [theirs.id]);

    session.user = asMember(w.owner, w.member);
    const add = await membersRoute.POST(req(`http://x/api/crm/lists/${list.id}/members`, 'POST', { recordIds: [mine.id, theirs.id] }), params(list.id));
    expect(((await add.json()) as { count: number }).count).toBe(1);
    const got = (await (await listRoute.GET(req(`http://x/api/crm/lists/${list.id}`, 'GET'), params(list.id))).json()) as {
      records: Array<{ id: string }>;
      memberCount: number;
    };
    expect(got.records.map((r) => r.id)).toEqual([mine.id]);
    expect(got.memberCount).toBe(1);
    const del = await membersRoute.DELETE(req(`http://x/api/crm/lists/${list.id}/members`, 'DELETE', { recordId: theirs.id }), params(list.id));
    expect(del.status).toBe(404);
  });
});
