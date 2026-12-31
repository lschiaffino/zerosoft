/**
 * CRM: filtrar por las etiquetas de las asociaciones de objetos propios, como
 * en HubSpot. En los listados de contactos, empresas y deals
 * (`assoc.obj:<id>.label`) y en el listado de cada objeto propio
 * (`assoc.<objeto>.label` y `assoc.obj:<id>.label`, el par de registros en
 * cualquiera de las dos direcciones). Datos inventados.
 */
import { describe, expect, it } from 'vitest';
import { createCompany, createContact, listCompanies, listContacts } from '@/lib/crm';
import { createObject, createRecord, linkRecord, listRecords, setRecordLinkLabels } from '@/lib/crm-objects';
import { createAssociationLabel, customLabelValue, objectLabelPair } from '@/lib/crm-assoc-labels';
import { objectAssocKey, type FilterCond, type FilterModel } from '@/lib/crm-filter-model';
import { assocFilterContext } from '@/lib/crm-assoc-filter-context';
import { objectAssocFilterFields, objectAssocSources } from '@/components/crm/advancedFilterFields';
import { ownerScopeFor, setMemberVisibility } from '@/lib/crm-visibility';
import { addMember, createTeam } from '@/lib/teams';
import { makeUser } from './helpers';

const model = (rule: FilterCond): FilterModel => ({ v: 1, groups: [{ rules: [rule] }] });

async function seed(ws: string) {
  const v = await createObject(ws, { singular: 'Vehicle', plural: 'Vehicles' });
  const p = await createObject(ws, { singular: 'Part', plural: 'Parts' });
  if (!v.ok || !p.ok) throw new Error('object');
  const vehicles = v.object;
  const parts = p.object;
  const driver = customLabelValue((await createAssociationLabel(ws, objectLabelPair(vehicles.id), 'Driver')).id);
  const owner = customLabelValue((await createAssociationLabel(ws, objectLabelPair(vehicles.id), 'Owner')).id);
  const spare = customLabelValue((await createAssociationLabel(ws, objectLabelPair(parts.id), 'Spare')).id);
  const ana = await createContact(ws, { firstName: 'Ana' });
  const beto = await createContact(ws, { firstName: 'Beto' });
  const caro = await createContact(ws, { firstName: 'Caro' });
  const acme = await createCompany(ws, { name: 'Acme' });
  const truck = await createRecord(ws, vehicles.id, { name: 'Truck' });
  const van = await createRecord(ws, vehicles.id, { name: 'Van' });
  const bus = await createRecord(ws, vehicles.id, { name: 'Bus' });
  const wheel = await createRecord(ws, parts.id, { name: 'Wheel' });
  const seat = await createRecord(ws, parts.id, { name: 'Seat' });
  // Ana conduce el camión; Beto es dueño de la camioneta; Caro está en el colectivo sin etiqueta.
  await linkRecord(ws, truck.id, 'contact', ana.id);
  await setRecordLinkLabels(ws, truck.id, 'contact', ana.id, [driver]);
  await linkRecord(ws, van.id, 'contact', beto.id);
  await setRecordLinkLabels(ws, van.id, 'contact', beto.id, [owner, driver]);
  await linkRecord(ws, bus.id, 'contact', caro.id);
  await linkRecord(ws, truck.id, 'company', acme.id);
  await setRecordLinkLabels(ws, truck.id, 'company', acme.id, [owner]);
  // Piezas: la rueda se guardó del lado del camión, el asiento del lado del asiento.
  await linkRecord(ws, truck.id, 'record', wheel.id);
  await setRecordLinkLabels(ws, truck.id, 'record', wheel.id, [spare]);
  await linkRecord(ws, seat.id, 'record', van.id);
  await setRecordLinkLabels(ws, seat.id, 'record', van.id, [driver]);
  return { vehicles, parts, driver, owner, spare, ana, beto, caro, acme, truck, van, bus, wheel, seat };
}

describe('filtro por etiquetas de asociaciones de objetos propios', () => {
  it('contactos y empresas por la etiqueta del vínculo con un registro de objeto propio', async () => {
    const ws = (await makeUser('olf-contacts')).id;
    const s = await seed(ws);
    const k = objectAssocKey(s.vehicles.id, 'label');
    const contacts = async (rule: FilterCond) => (await listContacts(ws, { filters: model(rule), pageSize: 100 })).rows.map((r) => r.first_name).sort();

    expect(await contacts({ f: k, o: 'is', v: [s.driver] })).toEqual(['Ana', 'Beto']);
    expect(await contacts({ f: k, o: 'is', v: [s.owner] })).toEqual(['Beto']);
    expect(await contacts({ f: k, o: 'isnot', v: [s.driver] })).toEqual(['Caro']);
    expect(await contacts({ f: k, o: 'known' })).toEqual(['Ana', 'Beto']);
    expect(await contacts({ f: k, o: 'unknown' })).toEqual(['Caro']);
    // Las de otro objeto no se cruzan.
    expect(await contacts({ f: objectAssocKey(s.parts.id, 'label'), o: 'known' })).toEqual([]);
    expect((await listCompanies(ws, { filters: model({ f: k, o: 'is', v: [s.owner] }), pageSize: 100 })).rows.map((r) => r.name)).toEqual(['Acme']);
  });

  it('el listado del objeto por la etiqueta del vínculo con contactos, empresas y otros registros (las dos direcciones)', async () => {
    const ws = (await makeUser('olf-records')).id;
    const s = await seed(ws);
    const vehicles = async (rule: FilterCond) => (await listRecords(ws, s.vehicles.id, { filters: [rule] as never, pageSize: 100 })).rows.map((r) => r.name).sort();
    const parts = async (rule: FilterCond) => (await listRecords(ws, s.parts.id, { filters: [rule] as never, pageSize: 100 })).rows.map((r) => r.name).sort();

    expect(await vehicles({ f: 'assoc.contact.label', o: 'is', v: [s.driver] })).toEqual(['Truck', 'Van']);
    expect(await vehicles({ f: 'assoc.contact.label', o: 'unknown' })).toEqual(['Bus']);
    expect(await vehicles({ f: 'assoc.company.label', o: 'is', v: [s.owner] })).toEqual(['Truck']);
    // Vehículos por la etiqueta del vínculo con sus piezas, y piezas por la del vínculo con sus vehículos.
    expect(await vehicles({ f: objectAssocKey(s.parts.id, 'label'), o: 'is', v: [s.spare] })).toEqual(['Truck']);
    expect(await vehicles({ f: objectAssocKey(s.parts.id, 'label'), o: 'is', v: [s.driver] })).toEqual(['Van']);
    expect(await parts({ f: objectAssocKey(s.vehicles.id, 'label'), o: 'is', v: [s.spare] })).toEqual(['Wheel']);
    expect(await parts({ f: objectAssocKey(s.vehicles.id, 'label'), o: 'known' })).toEqual(['Seat', 'Wheel']);
    expect(await parts({ f: objectAssocKey(s.vehicles.id, 'label'), o: 'isnot', v: [s.driver] })).toEqual(['Wheel']);
  });

  it('solo cuentan los asociados que la persona ve', async () => {
    const owner = await makeUser('olf-own');
    const m1 = await makeUser('olf-m1');
    const m2 = await makeUser('olf-m2');
    const team = await createTeam(owner.id, 'Ops');
    await addMember(team.id, m1.id, 'member');
    await addMember(team.id, m2.id, 'member');
    const made = await createObject(owner.id, { singular: 'Asset', plural: 'Assets' });
    if (!made.ok) throw new Error('limit');
    const label = customLabelValue((await createAssociationLabel(owner.id, objectLabelPair(made.object.id), 'User')).id);
    const asset = await createRecord(owner.id, made.object.id, { name: 'Shared', ownerId: m1.id });
    const hidden = await createContact(owner.id, { firstName: 'Hidden', ownerId: m2.id });
    await linkRecord(owner.id, asset.id, 'contact', hidden.id);
    await setRecordLinkLabels(owner.id, asset.id, 'contact', hidden.id, [label]);
    await setMemberVisibility(owner.id, 'mine');
    const scope = await ownerScopeFor({ workspaceId: owner.id, personId: m1.id, role: 'member' });
    const rule = { f: 'assoc.contact.label', o: 'is', v: [label] };
    expect((await listRecords(owner.id, made.object.id, { filters: [rule] as never, ownerScope: scope, pageSize: 100 })).rows).toEqual([]);
    expect((await listRecords(owner.id, made.object.id, { filters: [rule] as never, pageSize: 100 })).rows.map((r) => r.name)).toEqual(['Shared']);
  });

  it('el panel ofrece la etiqueta solo en los objetos que tienen alguna', async () => {
    const ws = (await makeUser('olf-panel')).id;
    const s = await seed(ws);
    const lonely = await createObject(ws, { singular: 'Contract', plural: 'Contracts' });
    if (!lonely.ok) throw new Error('object');
    const ctx = await assocFilterContext({ workspaceId: ws, personId: ws, role: 'owner' } as never, ws, 'contacts');
    const fields = objectAssocFilterFields((k) => k, objectAssocSources(ctx.objects, (k) => k), []);
    const label = fields.find((f) => f.key === objectAssocKey(s.vehicles.id, 'label'));
    expect(label?.options?.map((o) => o.value).sort()).toEqual([s.driver, s.owner].sort());
    expect(fields.some((f) => f.key === objectAssocKey(lonely.object.id, 'label'))).toBe(false);
  });
});
