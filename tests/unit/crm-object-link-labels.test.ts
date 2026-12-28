import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createContact } from '@/lib/crm';
import { createObject, createRecord, linkRecord, recordLinks, recordsLinkedTo, setRecordLinkLabels } from '@/lib/crm-objects';
import {
  createAssociationLabel,
  customLabelValue,
  deleteAssociationLabel,
  isLabelPair,
  listAssociationLabels,
  objectLabelPair,
  objectOfLabelPair,
  parseLinkLabels,
} from '@/lib/crm-assoc-labels';
import { makeUser } from './helpers';

const session = vi.hoisted(() => ({ user: null as null | Record<string, unknown> }));
vi.mock('@/lib/session', () => ({
  getCurrentUser: async () => session.user,
  realUserId: (u: { id: string; actingUser?: { id: string } }) => u.actingUser?.id ?? u.id,
  isWorkspaceAdmin: (u: { role: string }) => u.role === 'owner' || u.role === 'admin',
}));

const linksRoute = await import('@/lib/routes/crm/records/[id]/links/route');
const labelsRoute = await import('@/app/api/crm/association-labels/route');

beforeEach(() => {
  session.user = null;
});

const send = (url: string, method: string, body: unknown) =>
  new NextRequest(url, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }) as never;
const ctx = <T extends Record<string, string>>(p: T) => ({ params: Promise.resolve(p) });

async function setup() {
  const owner = await makeUser('lbl');
  const vehicles = await createObject(owner.id, { singular: 'Vehicle', plural: 'Vehicles', primaryLabel: 'Plate' });
  const parts = await createObject(owner.id, { singular: 'Part', plural: 'Parts', primaryLabel: 'Code' });
  if (!vehicles.ok || !parts.ok) throw new Error('object');
  const car = await createRecord(owner.id, vehicles.object.id, { name: 'AB 123', ownerId: owner.id });
  const wheel = await createRecord(owner.id, parts.object.id, { name: 'Wheel', ownerId: owner.id });
  const contact = await createContact(owner.id, { email: 'driver@example.com', firstName: 'Driver' });
  return { owner, vehicles: vehicles.object, parts: parts.object, car, wheel, contact };
}

describe('etiquetas en las asociaciones de objetos propios', () => {
  it('el par de un objeto se arma, se reconoce y se lee', () => {
    expect(objectLabelPair('abc')).toBe('object:abc');
    expect(objectOfLabelPair('object:abc')).toBe('abc');
    expect(objectOfLabelPair('deal_contact')).toBeNull();
    expect(isLabelPair('object:abc-1')).toBe(true);
    expect(isLabelPair('contact_company')).toBe(true);
    expect(isLabelPair('object:')).toBe(false);
    expect(isLabelPair('object:a b')).toBe(false);
    expect(parseLinkLabels('')).toEqual([]);
    expect(parseLinkLabels('nope')).toEqual([]);
    expect(parseLinkLabels('["custom:a"," custom:a ","custom:b",3]')).toEqual(['custom:a', 'custom:b']);
  });

  it('cada objeto tiene su juego; se eligen en el vínculo desde las dos puntas y se borran con el label', async () => {
    const s = await setup();
    const owner = await createAssociationLabel(s.owner.id, objectLabelPair(s.vehicles.id), 'Owner');
    const driver = await createAssociationLabel(s.owner.id, objectLabelPair(s.vehicles.id), 'Driver');
    const spare = await createAssociationLabel(s.owner.id, objectLabelPair(s.parts.id), 'Spare');
    const dealLabel = await createAssociationLabel(s.owner.id, 'deal_contact', 'Decision maker');
    // Un objeto de otro workspace no.
    const other = await makeUser('lbl-x');
    await expect(createAssociationLabel(other.id, objectLabelPair(s.vehicles.id), 'X')).rejects.toThrow('invalid_label');

    await linkRecord(s.owner.id, s.car.id, 'contact', s.contact.id);
    await linkRecord(s.owner.id, s.car.id, 'record', s.wheel.id);

    // Vehículo ↔ contacto: solo las del objeto Vehículos.
    expect(await setRecordLinkLabels(s.owner.id, s.car.id, 'contact', s.contact.id, [customLabelValue(owner.id), customLabelValue(driver.id)])).toEqual([
      customLabelValue(owner.id),
      customLabelValue(driver.id),
    ]);
    await expect(setRecordLinkLabels(s.owner.id, s.car.id, 'contact', s.contact.id, [customLabelValue(spare.id)])).rejects.toThrow('invalid_label');
    await expect(setRecordLinkLabels(s.owner.id, s.car.id, 'contact', s.contact.id, [customLabelValue(dealLabel.id)])).rejects.toThrow('invalid_label');
    await expect(setRecordLinkLabels(s.owner.id, s.car.id, 'contact', s.contact.id, ['champion'])).rejects.toThrow('invalid_label');
    expect((await recordLinks(s.owner.id, s.car.id)).contacts[0].labels).toEqual([customLabelValue(owner.id), customLabelValue(driver.id)]);
    expect((await recordsLinkedTo(s.owner.id, 'contact', s.contact.id))[0].labels).toEqual([customLabelValue(owner.id), customLabelValue(driver.id)]);

    // Entre dos registros valen las de los dos objetos, desde cualquiera de las puntas.
    expect(await setRecordLinkLabels(s.owner.id, s.wheel.id, 'record', s.car.id, [customLabelValue(spare.id), customLabelValue(owner.id)])).toHaveLength(2);
    expect((await recordLinks(s.owner.id, s.car.id)).records[0].labels).toEqual([customLabelValue(spare.id), customLabelValue(owner.id)]);
    expect((await recordsLinkedTo(s.owner.id, 'record', s.wheel.id))[0].labels).toEqual([customLabelValue(spare.id), customLabelValue(owner.id)]);

    // Sin vínculo: null.
    const bike = await createRecord(s.owner.id, s.vehicles.id, { name: 'Bike', ownerId: s.owner.id });
    expect(await setRecordLinkLabels(s.owner.id, bike.id, 'contact', s.contact.id, [])).toBeNull();

    // Borrar un label lo saca de los vínculos y deja los demás.
    expect(await deleteAssociationLabel(s.owner.id, owner.id)).toBe(true);
    expect((await recordLinks(s.owner.id, s.car.id)).contacts[0].labels).toEqual([customLabelValue(driver.id)]);
    expect((await recordLinks(s.owner.id, s.car.id)).records[0].labels).toEqual([customLabelValue(spare.id)]);
    expect((await listAssociationLabels(s.owner.id, objectLabelPair(s.vehicles.id))).map((l) => l.name)).toEqual(['Driver']);
  });

  it('por la API: crear el label del objeto y ponerlo en un vínculo', async () => {
    const s = await setup();
    session.user = { ...s.owner, role: 'owner', team: null };
    let res = await labelsRoute.POST(send('http://x/api/crm/association-labels', 'POST', { pair: `object:${s.vehicles.id}`, name: 'Owner' }));
    expect(res.status).toBe(201);
    const label = (await res.json()) as { id: string; pair: string };
    expect(label.pair).toBe(`object:${s.vehicles.id}`);
    res = await labelsRoute.POST(send('http://x/api/crm/association-labels', 'POST', { pair: 'object:bad id', name: 'X' }));
    expect(res.status).toBe(400);
    res = await labelsRoute.GET(new NextRequest(`http://x/api/crm/association-labels?pair=object:${s.vehicles.id}`) as never);
    expect(((await res.json()) as { rows: unknown[] }).rows).toHaveLength(1);

    await linkRecord(s.owner.id, s.car.id, 'contact', s.contact.id);
    const url = `http://x/api/crm/records/${s.car.id}/links`;
    res = await linksRoute.PATCH(send(url, 'PATCH', { entity: 'contact', entityId: s.contact.id, labels: [customLabelValue(label.id)] }), ctx({ id: s.car.id }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ labels: [customLabelValue(label.id)] });
    res = await linksRoute.PATCH(send(url, 'PATCH', { entity: 'contact', entityId: s.contact.id, labels: ['custom:nope'] }), ctx({ id: s.car.id }));
    expect(res.status).toBe(400);
    const body = (await (await linksRoute.GET(new NextRequest(url) as never, ctx({ id: s.car.id }))).json()) as { contacts: Array<{ labels: string[] }> };
    expect(body.contacts[0].labels).toEqual([customLabelValue(label.id)]);
  });
});
