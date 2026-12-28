/**
 * CRM: filtrar los registros de un objeto propio por sus asociados
 * (contactos, empresas, deals, leads, tickets y registros de otros objetos),
 * como "Filtrar por propiedades de registros asociados" de HubSpot en el
 * listado de un objeto personalizado. Datos inventados.
 */
import { describe, expect, it } from 'vitest';
import { createCompany, createContact } from '@/lib/crm';
import { createLead } from '@/lib/crm-leads';
import { createTicket } from '@/lib/crm-tickets';
import { createObject, createRecord, linkRecord, listRecords } from '@/lib/crm-objects';
import { objectAssocKey, type FilterCond } from '@/lib/crm-filter-model';
import { ownerScopeFor, setMemberVisibility } from '@/lib/crm-visibility';
import { addMember, createTeam } from '@/lib/teams';
import { makeUser } from './helpers';

async function seed(ws: string) {
  const vehicles = await createObject(ws, { singular: 'Vehicle', plural: 'Vehicles' });
  const parts = await createObject(ws, { singular: 'Part', plural: 'Parts' });
  if (!vehicles.ok || !parts.ok) throw new Error('limit');
  const truck = await createRecord(ws, vehicles.object.id, { name: 'Truck' });
  const van = await createRecord(ws, vehicles.object.id, { name: 'Van' });
  const bike = await createRecord(ws, vehicles.object.id, { name: 'Bike' });
  const wheel = await createRecord(ws, parts.object.id, { name: 'Wheel' });
  const ana = await createContact(ws, { firstName: 'Ana' });
  const acme = await createCompany(ws, { name: 'Acme' });
  const lead = await createLead(ws, { name: 'Fleet lead' });
  const ticket = await createTicket(ws, { name: 'Broken door' });
  // Camión: Ana, Acme, el ticket y la rueda. Camioneta: Acme y el lead. Bici: nada.
  await linkRecord(ws, truck.id, 'contact', ana.id);
  await linkRecord(ws, truck.id, 'company', acme.id);
  await linkRecord(ws, van.id, 'company', acme.id);
  await linkRecord(ws, van.id, 'lead', lead.id);
  await linkRecord(ws, truck.id, 'ticket', ticket.id);
  // El par se guarda desde la rueda: el camión lo ve igual.
  await linkRecord(ws, wheel.id, 'record', truck.id);
  return { vehicles: vehicles.object, parts: parts.object };
}

describe('listado de un objeto propio filtrado por sus asociados', () => {
  it('por nombre, cantidad y registros de otros objetos, desde las dos puntas', async () => {
    const ws = (await makeUser('raf-basic')).id;
    const s = await seed(ws);
    const names = async (objectId: string, ...filters: FilterCond[]) =>
      (await listRecords(ws, objectId, { filters: filters as never, pageSize: 100 })).rows.map((r) => r.name).sort();

    expect(await names(s.vehicles.id, { f: 'assoc.contact.name', o: 'contains', v: 'an' })).toEqual(['Truck']);
    expect(await names(s.vehicles.id, { f: 'assoc.company.name', o: 'equals', v: 'acme' })).toEqual(['Truck', 'Van']);
    expect(await names(s.vehicles.id, { f: 'assoc.lead.name', o: 'starts', v: 'Fleet' })).toEqual(['Van']);
    expect(await names(s.vehicles.id, { f: 'assoc.ticket.name', o: 'contains', v: 'door' })).toEqual(['Truck']);
    expect(await names(s.vehicles.id, { f: 'assoc.company.count', o: 'eq', v: '0' })).toEqual(['Bike']);
    expect(await names(s.vehicles.id, { f: 'assoc.deal.count', o: 'gt', v: '0' })).toEqual([]);
    // Dos reglas: con Acme y sin contactos.
    expect(await names(s.vehicles.id, { f: 'assoc.company.name', o: 'equals', v: 'Acme' }, { f: 'assoc.contact.count', o: 'eq', v: '0' })).toEqual(['Van']);
    // Registros de otro objeto, guardados desde cualquiera de las dos puntas.
    expect(await names(s.vehicles.id, { f: objectAssocKey(s.parts.id, 'name'), o: 'equals', v: 'Wheel' })).toEqual(['Truck']);
    expect(await names(s.parts.id, { f: objectAssocKey(s.vehicles.id, 'name'), o: 'equals', v: 'Truck' })).toEqual(['Wheel']);
    expect(await names(s.parts.id, { f: objectAssocKey(s.vehicles.id, 'count'), o: 'eq', v: '1' })).toEqual(['Wheel']);
    // Del mismo objeto no hay pares: ninguno se cuenta a sí mismo.
    expect(await names(s.vehicles.id, { f: objectAssocKey(s.vehicles.id, 'count'), o: 'gt', v: '0' })).toEqual([]);
    // Una clave que no existe no filtra.
    expect(await names(s.vehicles.id, { f: 'assoc.contact.nope', o: 'known' })).toEqual(['Bike', 'Truck', 'Van']);
  });

  it('solo cuentan los asociados que quien mira ve', async () => {
    const owner = await makeUser('raf-own');
    const m1 = await makeUser('raf-m1');
    const m2 = await makeUser('raf-m2');
    const team = await createTeam(owner.id, 'Ops');
    await addMember(team.id, m1.id, 'member');
    await addMember(team.id, m2.id, 'member');
    const made = await createObject(owner.id, { singular: 'Asset', plural: 'Assets' });
    if (!made.ok) throw new Error('limit');
    const asset = await createRecord(owner.id, made.object.id, { name: 'Shared', ownerId: m1.id });
    const hidden = await createContact(owner.id, { firstName: 'Hidden', ownerId: m2.id });
    await linkRecord(owner.id, asset.id, 'contact', hidden.id);
    await setMemberVisibility(owner.id, 'mine');
    const scope = await ownerScopeFor({ workspaceId: owner.id, personId: m1.id, role: 'member' });
    const asM1 = async (rule: FilterCond) =>
      (await listRecords(owner.id, made.object.id, { filters: [rule] as never, ownerScope: scope, pageSize: 100 })).rows.map((r) => r.name);
    expect(await asM1({ f: 'assoc.contact.name', o: 'equals', v: 'Hidden' })).toEqual([]);
    expect(await asM1({ f: 'assoc.contact.count', o: 'eq', v: '0' })).toEqual(['Shared']);
    const all = await listRecords(owner.id, made.object.id, { filters: [{ f: 'assoc.contact.name', o: 'equals', v: 'Hidden' }] as never, pageSize: 100 });
    expect(all.rows.map((r) => r.name)).toEqual(['Shared']);
  });
});
