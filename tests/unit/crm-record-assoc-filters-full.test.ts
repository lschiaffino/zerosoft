/**
 * CRM: el listado de un objeto propio filtra por todas las propiedades de sus
 * asociados, como el resto de los listados: las de fábrica (industria de la
 * empresa, etapa del deal…), las propias del asociado y de los registros de
 * otros objetos, "Todos los registros asociados" (`q: 'all'`) y grupos con O.
 * La página, la ruta y el export leen el filtro igual (objectListFilterFor) y la
 * API v1 lo valida (requestObjectFilter). Datos inventados.
 */
import { describe, expect, it } from 'vitest';
import { createCompany, createContact, createCustomField } from '@/lib/crm';
import { createObject, createRecord, linkRecord, listRecords } from '@/lib/crm-objects';
import { objectAssocKey, type FilterCond, type FilterFieldType, type FilterModel } from '@/lib/crm-filter-model';
import { objectListFilterFor, requestObjectFilter } from '@/lib/crm-filter-http';
import { makeUser } from './helpers';

const model = (...groups: FilterCond[][]): FilterModel => ({ v: 1, groups: groups.map((rules) => ({ rules })) });

async function seed(ws: string) {
  const vehicles = await createObject(ws, { singular: 'Vehicle', plural: 'Vehicles' });
  const parts = await createObject(ws, { singular: 'Part', plural: 'Parts' });
  if (!vehicles.ok || !parts.ok) throw new Error('limit');
  await createCustomField(ws, { entity: 'companies', name: 'tier', label: 'Tier', type: 'select', options: ['Gold', 'Silver'] });
  await createCustomField(ws, { entity: `obj:${parts.object.id}`, name: 'weight', label: 'Weight', type: 'number' });
  const truck = await createRecord(ws, vehicles.object.id, { name: 'Truck' });
  const van = await createRecord(ws, vehicles.object.id, { name: 'Van' });
  const bike = await createRecord(ws, vehicles.object.id, { name: 'Bike' });
  const wheel = await createRecord(ws, parts.object.id, { name: 'Wheel', custom: { weight: 20 } });
  const bolt = await createRecord(ws, parts.object.id, { name: 'Bolt', custom: { weight: 1 } });
  const acme = await createCompany(ws, { name: 'Acme', industry: 'Logistics', custom: { tier: 'Gold' } });
  const beta = await createCompany(ws, { name: 'Beta', industry: 'Retail', custom: { tier: 'Silver' } });
  const ana = await createContact(ws, { firstName: 'Ana', jobTitle: 'Driver' });
  // Camión: Acme y Beta, Ana, rueda y tornillo. Camioneta: solo Acme y la rueda. Bici: nada.
  await linkRecord(ws, truck.id, 'company', acme.id);
  await linkRecord(ws, truck.id, 'company', beta.id);
  await linkRecord(ws, truck.id, 'contact', ana.id);
  await linkRecord(ws, van.id, 'company', acme.id);
  await linkRecord(ws, wheel.id, 'record', truck.id);
  await linkRecord(ws, truck.id, 'record', bolt.id);
  await linkRecord(ws, van.id, 'record', wheel.id);
  return { vehicles: vehicles.object, parts: parts.object, bike };
}

describe('listado de un objeto propio: todas las propiedades de sus asociados', () => {
  it('propiedades de fábrica, propias, "todos los asociados" y grupos', async () => {
    const ws = (await makeUser('rafx-full')).id;
    const s = await seed(ws);
    const types: Record<string, Record<string, FilterFieldType>> = { company: { tier: 'select' }, [`obj:${s.parts.id}`]: { weight: 'number' } };
    const names = async (filters: FilterModel) =>
      (await listRecords(ws, s.vehicles.id, { filters, filterEnv: { assocCustomTypes: types }, pageSize: 100 })).rows.map((r) => r.name).sort();

    // De fábrica, más allá del nombre y el owner.
    expect(await names(model([{ f: 'assoc.company.industry', o: 'is', v: ['Logistics'] }]))).toEqual(['Truck', 'Van']);
    expect(await names(model([{ f: 'assoc.contact.jobTitle', o: 'contains', v: 'driv' }]))).toEqual(['Truck']);
    // "Todos los registros asociados": la camioneta solo tiene Acme; el camión también tiene Beta. Sin asociados no entra.
    expect(await names(model([{ f: 'assoc.company.industry', o: 'is', v: ['Logistics'], q: 'all' }]))).toEqual(['Van']);
    // Propiedad propia del asociado, con y sin "todos".
    expect(await names(model([{ f: 'assoc.company.custom:tier', o: 'is', v: ['Silver'] }]))).toEqual(['Truck']);
    expect(await names(model([{ f: 'assoc.company.custom:tier', o: 'is', v: ['Gold'], q: 'all' }]))).toEqual(['Van']);
    // Propiedad propia de los registros de otro objeto.
    const weight = objectAssocKey(s.parts.id, 'custom:weight');
    expect(await names(model([{ f: weight, o: 'lt', v: '5' }]))).toEqual(['Truck']);
    expect(await names(model([{ f: weight, o: 'gt', v: '10', q: 'all' }]))).toEqual(['Van']);
    // Dos grupos: uno u otro.
    expect(await names(model([{ f: 'assoc.contact.count', o: 'gt', v: '0' }], [{ f: 'assoc.company.count', o: 'eq', v: '0' }]))).toEqual(['Bike', 'Truck']);
    // Sin el tipo de la propiedad propia (quien mira no la ve) la regla no filtra.
    const noTypes = (await listRecords(ws, s.vehicles.id, { filters: model([{ f: 'assoc.company.custom:tier', o: 'is', v: ['Silver'] }]), pageSize: 100 })).rows;
    expect(noTypes).toHaveLength(3);
  });

  it('la página, la ruta y el export: links viejos, reglas que no se aplican y "Yo" en el owner', async () => {
    const owner = await makeUser('rafx-page');
    const ws = owner.id;
    const s = await seed(ws);
    const viewer = { workspaceId: ws, personId: ws, role: 'owner' as const };
    const who = { viewerId: ws, timeZone: 'UTC', scope: undefined };
    // La lista plana de antes sigue abriendo, como un grupo.
    const flat = await objectListFilterFor(viewer, s.vehicles.id, JSON.stringify([{ f: 'assoc.company.name', o: 'equals', v: 'Acme' }]), who);
    expect(flat.filters?.groups).toHaveLength(1);
    // Una propiedad que no existe se descarta en silencio; una propia del asociado trae su tipo.
    const mixed = await objectListFilterFor(
      viewer,
      s.vehicles.id,
      JSON.stringify(model([{ f: 'assoc.company.nope', o: 'known' }, { f: 'assoc.company.custom:tier', o: 'is', v: ['Gold'], q: 'all' }])),
      who,
    );
    expect(mixed.model.groups[0].rules.map((r) => r.f)).toEqual(['assoc.company.custom:tier']);
    const rows = await listRecords(ws, s.vehicles.id, { filters: mixed.filters, filterEnv: mixed.filterEnv, customTypes: mixed.customTypes, pageSize: 100 });
    expect(rows.rows.map((r) => r.name)).toEqual(['Van']);
    // "Yo" como owner: los registros de quien mira (los demás no tienen owner).
    await createRecord(ws, s.vehicles.id, { name: 'Mine', ownerId: ws });
    const mine = await objectListFilterFor(viewer, s.vehicles.id, JSON.stringify(model([{ f: 'owner', o: 'is', v: ['me'] }])), who);
    const mineRows = await listRecords(ws, s.vehicles.id, { filters: mine.filters, filterEnv: mine.filterEnv, pageSize: 100 });
    expect(mineRows.rows.map((r) => r.name)).toEqual(['Mine']);
  });

  it('la API v1 valida el filtro: 400 con una propiedad que no existe', async () => {
    const ws = (await makeUser('rafx-api')).id;
    const s = await seed(ws);
    const viewer = { workspaceId: ws, personId: ws, role: 'owner' as const };
    const who = { viewer, viewerId: ws, scope: undefined };
    const sp = (filters: unknown) => new URLSearchParams({ filters: JSON.stringify(filters) });
    expect(await requestObjectFilter(new URLSearchParams(), s.vehicles.id, who)).toEqual({});
    expect(await requestObjectFilter(sp(model([{ f: 'assoc.company.nope', o: 'known' }])), s.vehicles.id, who)).toEqual({ error: true });
    expect(await requestObjectFilter(new URLSearchParams({ filters: '{' }), s.vehicles.id, who)).toEqual({ error: true });
    const ok = await requestObjectFilter(sp(model([{ f: 'assoc.company.custom:tier', o: 'is', v: ['Gold'], q: 'all' }])), s.vehicles.id, who);
    if ('error' in ok) throw new Error('invalid');
    const rows = await listRecords(ws, s.vehicles.id, { ...ok, pageSize: 100 });
    expect(rows.rows.map((r) => r.name)).toEqual(['Van']);
  });
});
