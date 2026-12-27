import { describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import {
  ASSOC_FILTER_KEYS,
  CRM_FILTER_FIELDS,
  createCompany,
  createContact,
  createDeal,
  createPipeline,
  createStage,
  exportRows,
  listCompanies,
  listContacts,
  listDeals,
} from '@/lib/crm';
import type { FilterCond, FilterModel } from '@/lib/crm-filter-model';
import { compileRule } from '@/lib/crm-filters';
import { ownerScopeFor, setMemberVisibility } from '@/lib/crm-visibility';
import { addMember, createTeam } from '@/lib/teams';
import { associatedFilterSets, filterFieldShapes } from '@/components/crm/advancedFilterFields';
import { makeUser } from './helpers';

/**
 * Filtrar por propiedades de registros asociados (`assoc.<objeto>.<propiedad>`):
 * la industria de la empresa de un contacto, la etapa de los deals de una
 * empresa, el lifecycle de los contactos de un deal. Una regla se cumple si al
 * menos un asociado que quien mira ve la cumple.
 */

const session = vi.hoisted(() => ({ user: null as null | Record<string, unknown> }));
vi.mock('@/lib/session', () => ({
  getCurrentUser: async () => session.user,
  realUserId: (u: { id: string; actingUser?: { id: string } }) => u.actingUser?.id ?? u.id,
  isWorkspaceAdmin: (u: { role: string }) => u.role === 'owner' || u.role === 'admin',
}));

const contactsRoute = await import('@/app/api/crm/contacts/route');

const model = (...groups: FilterCond[][]): FilterModel => ({ v: 1, groups: groups.map((rules) => ({ rules })) });

async function seed(tag: string) {
  const u = await makeUser(`af-assoc-${tag}`);
  const p = await createPipeline(u.id, 'Sales');
  const open = (await createStage(u.id, p.id, { name: 'Open' }))!;
  const freight = await createCompany(u.id, { name: 'Andes Freight', industry: 'Logistics', city: 'Lima', employees: 400 });
  const labs = await createCompany(u.id, { name: 'Bahia Labs', industry: 'Biotech', city: 'Salvador', employees: 12 });
  const ana = await createContact(u.id, { firstName: 'Ana', companyId: freight.id, lifecycleStage: 'customer', jobTitle: 'CFO' });
  const beto = await createContact(u.id, { firstName: 'Beto', companyId: labs.id, lifecycleStage: 'lead', jobTitle: 'Founder' });
  const caro = await createContact(u.id, { firstName: 'Caro', lifecycleStage: 'lead' });
  const deal = async (name: string, amount: number, companyId: string | null, contactIds: string[]) => {
    const r = await createDeal(u.id, { name, pipelineId: p.id, stageId: open.id, amount, companyId, contactIds });
    if (!r.ok) throw new Error(r.reason);
    return r.deal;
  };
  const big = await deal('Big', 25000, freight.id, [ana.id]);
  const small = await deal('Small', 300, labs.id, [beto.id, caro.id]);
  return { u, p, open, freight, labs, ana, beto, caro, big, small };
}

describe('filtro por propiedades de asociados', () => {
  it('cada objeto ofrece las propiedades de los otros dos, y nada más', () => {
    // Las plantillas de los objetos propios (`assoc.obj:*.<prop>`) tienen su test (crm-assoc-filters-objects).
    const keys = (e: keyof typeof CRM_FILTER_FIELDS) =>
      Object.keys(CRM_FILTER_FIELDS[e].fields).filter((k) => k.startsWith('assoc.') && !k.startsWith('assoc.obj:*.'));
    expect(keys('contacts').every((k) => /^assoc\.(company|deal|lead|ticket)\./.test(k))).toBe(true);
    expect(keys('companies').every((k) => /^assoc\.(contact|deal|lead|ticket)\./.test(k))).toBe(true);
    expect(keys('deals').every((k) => /^assoc\.(company|contact|lead|ticket)\./.test(k))).toBe(true);
    // Más, por cada asociado, el vínculo para sus propiedades propias y su cantidad, y la etiqueta (salvo leads y tickets).
    expect(keys('contacts')).toHaveLength(
      ASSOC_FILTER_KEYS.company.length + ASSOC_FILTER_KEYS.deal.length + ASSOC_FILTER_KEYS.lead.length + ASSOC_FILTER_KEYS.ticket.length + 4 * 2 + 2,
    );
    // Una regla de un asociado que no existe para ese objeto no compila.
    const C = CRM_FILTER_FIELDS.contacts;
    expect(compileRule({ alias: C.alias, fields: C.fields }, { f: 'assoc.contact.name', o: 'contains', v: ['x'] })).toBeNull();
    expect(compileRule({ alias: C.alias, fields: C.fields }, { f: 'assoc.company.custom:x', o: 'known' })).toBeNull();
    // Los valores van como parámetros.
    const cond = compileRule({ alias: C.alias, fields: C.fields }, { f: 'assoc.company.name', o: 'contains', v: ["x'); DROP TABLE crm_contacts; --"] });
    expect(cond?.sql).not.toContain('DROP');
  });

  it('contactos por su empresa y por sus deals', async () => {
    const w = await seed('contacts');
    const names = async (rules: FilterCond[]) =>
      (await listContacts(w.u.id, { filters: model(rules), pageSize: 100 })).rows.map((r) => r.first_name).sort();
    expect(await names([{ f: 'assoc.company.industry', o: 'is', v: ['Logistics'] }])).toEqual(['Ana']);
    expect(await names([{ f: 'assoc.company.employees', o: 'lt', v: '100' }])).toEqual(['Beto']);
    expect(await names([{ f: 'assoc.company.city', o: 'contains', v: ['salv'] }])).toEqual(['Beto']);
    expect(await names([{ f: 'assoc.deal.amount', o: 'gte', v: '1000' }])).toEqual(['Ana']);
    expect(await names([{ f: 'assoc.deal.name', o: 'equals', v: ['Small'] }])).toEqual(['Beto', 'Caro']);
    expect(await names([{ f: 'assoc.deal.status', o: 'is', v: ['open'] }])).toEqual(['Ana', 'Beto', 'Caro']);
    // Con su propio filtro en el mismo grupo (Y) y en otro grupo (O).
    expect(
      await names([
        { f: 'assoc.deal.name', o: 'equals', v: ['Small'] },
        { f: 'jobTitle', o: 'equals', v: ['Founder'] },
        { f: 'assoc.company.industry', o: 'is', v: ['Biotech'] },
      ]),
    ).toEqual(['Beto']);
    const either = await listContacts(w.u.id, {
      filters: model([{ f: 'assoc.company.industry', o: 'is', v: ['Logistics'] }], [{ f: 'assoc.deal.amount', o: 'lt', v: '1000' }]),
      pageSize: 100,
    });
    expect(either.rows.map((r) => r.first_name).sort()).toEqual(['Ana', 'Beto', 'Caro']);
  });

  it('empresas por sus contactos y deals; deals por su empresa y contactos', async () => {
    const w = await seed('co-deals');
    const companies = async (rule: FilterCond) =>
      (await listCompanies(w.u.id, { filters: model([rule]), pageSize: 100 })).rows.map((r) => r.name).sort();
    expect(await companies({ f: 'assoc.contact.jobTitle', o: 'equals', v: ['cfo'] })).toEqual(['Andes Freight']);
    expect(await companies({ f: 'assoc.contact.jobTitle', o: 'starts', v: ['found'] })).toEqual(['Bahia Labs']);
    expect(await companies({ f: 'assoc.deal.amount', o: 'between', v: '100', v2: '1000' })).toEqual(['Bahia Labs']);
    expect(await companies({ f: 'assoc.deal.stage', o: 'is', v: [w.open.id] })).toEqual(['Andes Freight', 'Bahia Labs']);

    const deals = async (rule: FilterCond) =>
      (await listDeals(w.u.id, { pipelineId: w.p.id, filters: model([rule]), pageSize: 100 })).rows.map((r) => r.name).sort();
    expect(await deals({ f: 'assoc.company.industry', o: 'is', v: ['Biotech'] })).toEqual(['Small']);
    expect(await deals({ f: 'assoc.company.employees', o: 'gt', v: '100' })).toEqual(['Big']);
    expect(await deals({ f: 'assoc.contact.name', o: 'contains', v: ['caro'] })).toEqual(['Small']);
    expect(await deals({ f: 'assoc.contact.jobTitle', o: 'equals', v: ['CFO'] })).toEqual(['Big']);
    // "Distinto de": hay al menos un asociado con otro valor (o sin valor).
    expect(await deals({ f: 'assoc.contact.jobTitle', o: 'not_equals', v: ['CFO'] })).toEqual(['Small']);
    // Un select del asociado (el lifecycle que el CRM le dio al contacto al tener un deal).
    expect(await deals({ f: 'assoc.contact.lifecycle', o: 'known' })).toEqual(['Big', 'Small']);

    // El export aplica la misma regla.
    const exported = await exportRows(w.u.id, 'deals', undefined, { model: model([{ f: 'assoc.company.industry', o: 'is', v: ['Logistics'] }]) });
    expect(exported.map((r) => (r as { name: string }).name)).toEqual(['Big']);
  });

  it('un asociado que quien mira no ve no cuenta (ni delata el vínculo)', async () => {
    const owner = await makeUser('af-assoc-vis-owner');
    const m1 = await makeUser('af-assoc-vis-m1');
    const m2 = await makeUser('af-assoc-vis-m2');
    const team = await createTeam(owner.id, 'Sales');
    await addMember(team.id, m1.id, 'member');
    await addMember(team.id, m2.id, 'member');
    // La empresa es de m2; el contacto, de m1.
    const hidden = await createCompany(owner.id, { name: 'Secret Co', industry: 'Defense', ownerId: m2.id });
    const seen = await createCompany(owner.id, { name: 'Open Co', industry: 'Retail', ownerId: m1.id });
    const mine = await createContact(owner.id, { firstName: 'Mine', companyId: hidden.id, ownerId: m1.id });
    const mine2 = await createContact(owner.id, { firstName: 'Mine2', companyId: seen.id, ownerId: m1.id });
    await setMemberVisibility(owner.id, 'mine');
    const scope = await ownerScopeFor({ workspaceId: owner.id, personId: m1.id, role: 'member' });

    const asMember = async (rule: FilterCond) =>
      (await listContacts(owner.id, { filters: model([rule]), ownerScope: scope, pageSize: 100 })).rows.map((r) => r.id);
    expect(await asMember({ f: 'assoc.company.industry', o: 'is', v: ['Defense'] })).toEqual([]);
    expect(await asMember({ f: 'assoc.company.industry', o: 'known' })).toEqual([mine2.id]);
    expect(await asMember({ f: 'assoc.company.industry', o: 'is', v: ['Retail'] })).toEqual([mine2.id]);
    // El owner (sin alcance) sí ve las dos.
    const all = await listContacts(owner.id, { filters: model([{ f: 'assoc.company.industry', o: 'is', v: ['Defense'] }]), pageSize: 100 });
    expect(all.rows.map((r) => r.id)).toEqual([mine.id]);

    // La ruta de sesión, como member: la misma respuesta, y una propiedad de asociado inventada es 400.
    session.user = { ...owner, actingUser: m1, role: 'member', team: null };
    const url = (m: FilterModel) => `http://x/api/crm/contacts?filters=${encodeURIComponent(JSON.stringify(m))}`;
    const res = await contactsRoute.GET(new NextRequest(url(model([{ f: 'assoc.company.industry', o: 'is', v: ['Defense'] }]))) as never);
    expect(res.status).toBe(200);
    expect(((await res.json()) as { rows: unknown[] }).rows).toEqual([]);
    const bad = await contactsRoute.GET(new NextRequest(url(model([{ f: 'assoc.company.secret', o: 'known' }]))) as never);
    expect(bad.status).toBe(400);
    session.user = null;
  });
});

describe('panel de filtros: propiedades de asociados', () => {
  const t = (k: string) => k;
  const sources = {
    owners: [{ value: 'u1', label: 'Ana' }],
    lifecycles: [{ value: 'lead', label: 'Lead' }],
    leadStatuses: [],
    sources: [],
    priorities: [{ value: 'high', label: 'High' }],
    industries: [{ value: 'Biotech', label: 'Biotech' }],
    pipelines: [
      { id: 'p1', name: 'Sales', stages: [{ id: 's1', name: 'Intro' }] },
      { id: 'p2', name: 'Renewals', stages: [{ id: 's2', name: 'Due' }] },
    ],
  };

  it('ofrece solo lo que el server sabe cruzar, con el objeto en el nombre y sus opciones', () => {
    const fields = associatedFilterSets(t, ['company', 'deal'], sources);
    const server = new Set(Object.keys(CRM_FILTER_FIELDS.contacts.fields));
    for (const f of fields) expect(server.has(f.key)).toBe(true);
    const industry = fields.find((f) => f.key === 'assoc.company.industry');
    expect(industry).toMatchObject({ type: 'select', label: 'filters.assoc.company: companies.form.industry', group: 'filters.groupAssoc.company' });
    expect(industry?.options).toEqual([{ value: 'Biotech', label: 'Biotech' }]);
    // Las etapas de varios pipelines llevan el pipeline adelante.
    expect(fields.find((f) => f.key === 'assoc.deal.stage')?.options?.map((o) => o.label)).toEqual(['Sales › Intro', 'Renewals › Due']);
    expect(fields.find((f) => f.key === 'assoc.deal.pipeline')?.options?.map((o) => o.value)).toEqual(['p1', 'p2']);
    expect(filterFieldShapes(fields)['assoc.deal.status']).toEqual({ type: 'select', ops: ['is', 'isnot'] });
  });

  it('empresas y deals también: cada listado con sus dos asociados', () => {
    const companies = associatedFilterSets(t, ['contact', 'deal'], sources).map((f) => f.key);
    const deals = associatedFilterSets(t, ['company', 'contact'], sources).map((f) => f.key);
    for (const k of companies) expect(Object.keys(CRM_FILTER_FIELDS.companies.fields)).toContain(k);
    for (const k of deals) expect(Object.keys(CRM_FILTER_FIELDS.deals.fields)).toContain(k);
    expect(companies).toContain('assoc.contact.jobTitle');
    expect(deals).toContain('assoc.contact.email');
  });
});
