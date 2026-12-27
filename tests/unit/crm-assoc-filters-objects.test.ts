/**
 * CRM: filtrar contactos, empresas y deals por los registros de objetos
 * propios asociados (`assoc.obj:<id>.<prop>`), como "Filtrar por propiedades
 * de registros asociados" de HubSpot con un objeto personalizado. Datos
 * inventados.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { CRM_FILTER_FIELDS, createCompany, createContact, createCustomField, createDeal, createPipeline, createStage, listCompanies, listContacts, listDeals } from '@/lib/crm';
import { createObject, createRecord, linkRecord, objectEntity } from '@/lib/crm-objects';
import { cleanFilterModel, OBJECT_ASSOC_KEYS, objectAssocKey, parseObjectAssocKey, type FilterCond, type FilterModel } from '@/lib/crm-filter-model';
import { assocFilterContext } from '@/lib/crm-assoc-filter-context';
import { compileRule, fieldDefOf } from '@/lib/crm-filters';
import { ownerScopeFor, setMemberVisibility } from '@/lib/crm-visibility';
import { addMember, createTeam } from '@/lib/teams';
import { filterFieldShapes, objectAssocFilterFields, objectAssocSources } from '@/components/crm/advancedFilterFields';
import type { SessionUser } from '@/lib/session';
import { asOwner, workspaceWithMember } from './access-helpers';
import { makeUser } from './helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({
  ...((await orig()) as object),
  getCurrentUser: async () => session.user,
}));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

const contactsRoute = await import('@/app/api/crm/contacts/route');

beforeEach(() => {
  session.user = null;
});

const model = (...groups: FilterCond[][]): FilterModel => ({ v: 1, groups: groups.map((rules) => ({ rules })) });

async function seed(ws: string) {
  const p = await createPipeline(ws, 'Sales');
  const open = (await createStage(ws, p.id, { name: 'Open' }))!;
  const made = await createObject(ws, { singular: 'Vehicle', plural: 'Vehicles' });
  if (!made.ok) throw new Error('limit');
  const vehicles = made.object;
  const other = await createObject(ws, { singular: 'Contract', plural: 'Contracts' });
  if (!other.ok) throw new Error('limit');
  await createCustomField(ws, { entity: objectEntity(vehicles.id), name: 'fuel', label: 'Fuel', type: 'select', options: ['Diesel', 'Electric'] });
  const acme = await createCompany(ws, { name: 'Acme' });
  const quiet = await createCompany(ws, { name: 'Quiet' });
  const ana = await createContact(ws, { firstName: 'Ana' });
  const beto = await createContact(ws, { firstName: 'Beto' });
  const caro = await createContact(ws, { firstName: 'Caro' });
  const r = await createDeal(ws, { name: 'Fleet', pipelineId: p.id, stageId: open.id, amount: 100 });
  if (!r.ok) throw new Error(r.reason);
  const lone = await createDeal(ws, { name: 'Lone', pipelineId: p.id, stageId: open.id, amount: 100 });
  if (!lone.ok) throw new Error(lone.reason);
  const truck = await createRecord(ws, vehicles.id, { name: 'Truck 7', custom: { fuel: 'Diesel' } });
  const van = await createRecord(ws, vehicles.id, { name: 'Van 2', custom: { fuel: 'Electric' } });
  // Un registro de otro objeto con el mismo nombre: no cuenta como vehículo.
  const paper = await createRecord(ws, other.object.id, { name: 'Truck 7' });
  // Ana: el camión diésel. Beto: la camioneta eléctrica. Caro: solo un contrato.
  await linkRecord(ws, truck.id, 'contact', ana.id);
  await linkRecord(ws, van.id, 'contact', beto.id);
  await linkRecord(ws, paper.id, 'contact', caro.id);
  await linkRecord(ws, truck.id, 'company', acme.id);
  await linkRecord(ws, van.id, 'company', acme.id);
  await linkRecord(ws, truck.id, 'deal', r.deal.id);
  return { p, vehicles, contracts: other.object, acme, quiet, ana, beto, caro, fleet: r.deal, lone: lone.deal, truck, van };
}

describe('filtro por registros de objetos propios asociados', () => {
  it('contactos, empresas y deals por el nombre, la cantidad y las propiedades propias del registro', async () => {
    const ws = (await makeUser('afo-basic')).id;
    const w = await seed(ws);
    const env = { assocCustomTypes: { [objectEntity(w.vehicles.id)]: { fuel: 'select' as const } } };
    const k = (prop: string) => objectAssocKey(w.vehicles.id, prop);
    const contacts = async (rule: FilterCond) =>
      (await listContacts(ws, { filters: model([rule]), filterEnv: env, pageSize: 100 })).rows.map((r) => r.first_name).sort();
    const companies = async (rule: FilterCond) => (await listCompanies(ws, { filters: model([rule]), filterEnv: env, pageSize: 100 })).rows.map((r) => r.name).sort();
    const deals = async (rule: FilterCond) =>
      (await listDeals(ws, { pipelineId: w.p.id, filters: model([rule]), filterEnv: env, pageSize: 100 })).rows.map((r) => r.name).sort();

    expect(await contacts({ f: k('name'), o: 'contains', v: ['truck'] })).toEqual(['Ana']);
    expect(await contacts({ f: k('custom:fuel'), o: 'is', v: ['Electric'] })).toEqual(['Beto']);
    expect(await contacts({ f: k('created'), o: 'known' })).toEqual(['Ana', 'Beto']);
    // Caro tiene un contrato, no un vehículo.
    expect(await contacts({ f: k('count'), o: 'eq', v: '0' })).toEqual(['Caro']);
    expect(await contacts({ f: objectAssocKey(w.contracts.id, 'count'), o: 'gte', v: '1' })).toEqual(['Caro']);

    expect(await companies({ f: k('count'), o: 'eq', v: '2' })).toEqual(['Acme']);
    expect(await companies({ f: k('count'), o: 'eq', v: '0' })).toEqual(['Quiet']);
    // "Todos los vehículos" de Acme no son diésel; alguno sí.
    expect(await companies({ f: k('custom:fuel'), o: 'is', v: ['Diesel'] })).toEqual(['Acme']);
    expect(await companies({ f: k('custom:fuel'), o: 'is', v: ['Diesel'], q: 'all' })).toEqual([]);

    expect(await deals({ f: k('name'), o: 'equals', v: ['Truck 7'] })).toEqual(['Fleet']);
    expect(await deals({ f: k('count'), o: 'eq', v: '0' })).toEqual(['Lone']);
  });

  it('el owner del registro, con "yo" y "sin owner"', async () => {
    const owner = await makeUser('afo-owner');
    const made = await createObject(owner.id, { singular: 'Asset', plural: 'Assets' });
    if (!made.ok) throw new Error('limit');
    const mine = await createContact(owner.id, { firstName: 'Mine' });
    const free = await createContact(owner.id, { firstName: 'Free' });
    const a = await createRecord(owner.id, made.object.id, { name: 'A', ownerId: owner.id });
    const b = await createRecord(owner.id, made.object.id, { name: 'B' });
    await linkRecord(owner.id, a.id, 'contact', mine.id);
    await linkRecord(owner.id, b.id, 'contact', free.id);
    const f = objectAssocKey(made.object.id, 'owner');
    const names = async (rule: FilterCond) =>
      (await listContacts(owner.id, { filters: model([rule]), filterEnv: { viewerId: owner.id }, pageSize: 100 })).rows.map((r) => r.first_name).sort();
    expect(await names({ f, o: 'is', v: ['me'] })).toEqual(['Mine']);
    expect(await names({ f, o: 'is', v: ['unassigned'] })).toEqual(['Free']);
  });

  it('un registro que quien mira no ve no cuenta', async () => {
    const owner = await makeUser('afo-vis-owner');
    const m1 = await makeUser('afo-vis-m1');
    const m2 = await makeUser('afo-vis-m2');
    const team = await createTeam(owner.id, 'Ops');
    await addMember(team.id, m1.id, 'member');
    await addMember(team.id, m2.id, 'member');
    const made = await createObject(owner.id, { singular: 'Asset', plural: 'Assets' });
    if (!made.ok) throw new Error('limit');
    const co = await createCompany(owner.id, { name: 'Shared', ownerId: m1.id });
    const hidden = await createRecord(owner.id, made.object.id, { name: 'Hidden', ownerId: m2.id });
    await linkRecord(owner.id, hidden.id, 'company', co.id);
    await setMemberVisibility(owner.id, 'mine');
    const scope = await ownerScopeFor({ workspaceId: owner.id, personId: m1.id, role: 'member' });
    const k = (prop: string) => objectAssocKey(made.object.id, prop);
    const asM1 = async (rule: FilterCond) => (await listCompanies(owner.id, { filters: model([rule]), ownerScope: scope, pageSize: 100 })).rows.map((r) => r.name);
    expect(await asM1({ f: k('name'), o: 'known' })).toEqual([]);
    expect(await asM1({ f: k('count'), o: 'eq', v: '0' })).toEqual(['Shared']);
    const all = await listCompanies(owner.id, { filters: model([{ f: k('name'), o: 'known' }]), pageSize: 100 });
    expect(all.rows.map((r) => r.name)).toEqual(['Shared']);
  });

  it('las claves: plantilla, ids raros y propiedades propias sin tipo', () => {
    const C = CRM_FILTER_FIELDS.contacts;
    const id = '0b5c0f6e-1111-4222-8333-944455556666';
    expect(parseObjectAssocKey(objectAssocKey(id, 'custom:fuel'))).toEqual({ objectId: id, prop: 'custom:fuel' });
    expect(parseObjectAssocKey('assoc.company.name')).toBeNull();
    // Cada propiedad de fábrica tiene su plantilla, con el id del objeto en el SQL.
    for (const key of OBJECT_ASSOC_KEYS) expect(fieldDefOf(C.fields, objectAssocKey(id, key))?.exists).toContain(`'${id}'`);
    expect(fieldDefOf(C.fields, objectAssocKey(id, 'count'))?.expr).toContain(`'${id}'`);
    // La plantilla misma no se puede pedir, ni un id con comillas, ni una propiedad que no existe.
    expect(compileRule({ alias: C.alias, fields: C.fields }, { f: 'assoc.obj:*.name', o: 'known' })).toBeNull();
    expect(compileRule({ alias: C.alias, fields: C.fields }, { f: "assoc.obj:x'y.name", o: 'known' })).toBeNull();
    expect(compileRule({ alias: C.alias, fields: C.fields }, { f: objectAssocKey(id, 'nope'), o: 'known' })).toBeNull();
    // Sin el tipo de la propiedad propia (oculta o borrada) no se aplica.
    expect(compileRule({ alias: C.alias, fields: C.fields }, { f: objectAssocKey(id, 'custom:fuel'), o: 'is', v: ['Diesel'] })).toBeNull();
    // "Todos los asociados" se conserva en las propiedades, no en la cantidad.
    const clean = cleanFilterModel({ groups: [{ rules: [
      { f: objectAssocKey(id, 'name'), o: 'known', q: 'all' },
      { f: objectAssocKey(id, 'count'), o: 'eq', v: '1', q: 'all' },
    ] }] });
    expect(clean.groups[0].rules.map((r) => r.q)).toEqual(['all', undefined]);
    // Una clave larga (id + nombre propio de 100) entra entera.
    const long = objectAssocKey(id, `custom:${'a'.repeat(100)}`);
    expect(cleanFilterModel([{ f: long, o: 'known' }]).groups[0].rules[0].f).toBe(long);
  });

  it('la API filtra por registros asociados y el contexto trae los objetos con sus propiedades', async () => {
    const w = await workspaceWithMember('afo-api');
    const s = await seed(w.owner.id);
    session.user = asOwner(w.owner);
    const url = (m: FilterModel) => `http://x/api/crm/contacts?filters=${encodeURIComponent(JSON.stringify(m))}`;
    const byName = await contactsRoute.GET(new NextRequest(url(model([{ f: objectAssocKey(s.vehicles.id, 'name'), o: 'contains', v: ['van'] }]))) as never);
    expect(byName.status).toBe(200);
    expect(((await byName.json()) as { rows: Array<{ id: string }> }).rows.map((r) => r.id)).toEqual([s.beto.id]);
    const custom = await contactsRoute.GET(new NextRequest(url(model([{ f: objectAssocKey(s.vehicles.id, 'custom:fuel'), o: 'is', v: ['Diesel'] }]))) as never);
    expect(custom.status).toBe(200);
    expect(((await custom.json()) as { rows: Array<{ id: string }> }).rows.map((r) => r.id)).toEqual([s.ana.id]);
    // Una propiedad que el objeto no tiene es un error, no una lista sin filtrar.
    const bad = await contactsRoute.GET(new NextRequest(url(model([{ f: objectAssocKey(s.vehicles.id, 'custom:nope'), o: 'known' }]))) as never);
    expect(bad.status).toBe(400);
    const ctx = await assocFilterContext({ workspaceId: w.owner.id, personId: w.owner.id, role: 'owner' } as never, w.owner.id, 'contacts');
    expect(ctx.objects.map((o) => o.plural)).toEqual(['Vehicles', 'Contracts']);
    expect(ctx.customTypes[objectEntity(s.vehicles.id)]).toEqual({ fuel: 'select' });
  });
});

describe('panel', () => {
  it('un grupo por objeto con lo que el server sabe cruzar', () => {
    const t = (k: string) => k;
    const tv = (k: string, v: Record<string, string>) => `${k}(${v.plural})`;
    const id = 'obj-1';
    const sources = objectAssocSources(
      [{ id, singular: 'Vehicle', plural: 'Vehicles', primaryLabel: 'Plate', customDefs: [{ name: 'fuel', label: 'Fuel', type: 'select', options: '["Diesel"]' } as never] }],
      tv,
    );
    const fields = objectAssocFilterFields(t, sources, [{ value: 'u1', label: 'Uma' }]);
    expect(fields.map((f) => f.key)).toEqual([
      objectAssocKey(id, 'name'),
      objectAssocKey(id, 'owner'),
      objectAssocKey(id, 'created'),
      objectAssocKey(id, 'updated'),
      objectAssocKey(id, 'custom:fuel'),
      objectAssocKey(id, 'count'),
    ]);
    for (const key of ['contacts', 'companies', 'deals'] as const) {
      for (const f of fields.filter((x) => !x.key.includes('.custom:'))) expect(fieldDefOf(CRM_FILTER_FIELDS[key].fields, f.key), `${key} ${f.key}`).toBeDefined();
    }
    expect(fields[0].label).toBe('filters.assocObject(Vehicles): Plate');
    expect(fields[0].group).toBe('filters.groupAssocObject(Vehicles)');
    expect(fields.at(-1)?.label).toBe('filters.assocCountObject(Vehicles)');
    expect(filterFieldShapes(fields)[objectAssocKey(id, 'count')]).toEqual({ type: 'number', ops: ['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'between'] });
  });
});
