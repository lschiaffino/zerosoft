/**
 * CRM: filtrar y exportar registros por etiqueta de asociación
 * (`assoc.<objeto>.label`), como en HubSpot: los contactos que son "Contacto de
 * facturación" de alguna empresa, los deals cuyo contacto es "Champion". Solo
 * cuentan los asociados que quien mira ve. Datos inventados.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import enCrm from '@/messages/en/crm.json';
import { CRM_FILTER_FIELDS, createCompany, createContact, createDeal, createPipeline, createStage, exportRows, listCompanies, listContacts, listDeals } from '@/lib/crm';
import { associate } from '@/lib/crm-assoc';
import { assocFilterLabelOptions, assocLabelPairOf, createAssociationLabel, customLabelValue, deleteAssociationLabel } from '@/lib/crm-assoc-labels';
import type { FilterCond, FilterModel } from '@/lib/crm-filter-model';
import { compileRule } from '@/lib/crm-filters';
import { ownerScopeFor, setMemberVisibility } from '@/lib/crm-visibility';
import { addMember, createTeam } from '@/lib/teams';
import { associatedFilterSets } from '@/components/crm/advancedFilterFields';
import type { SessionUser } from '@/lib/session';
import { asOwner, workspaceWithMember } from './access-helpers';
import { makeUser } from './helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({
  ...((await orig()) as object),
  getCurrentUser: async () => session.user,
}));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

function enT() {
  const lookup = (key: string): unknown => key.split('.').reduce<unknown>((o, k) => (o && typeof o === 'object' ? (o as Record<string, unknown>)[k] : undefined), enCrm);
  const t = (key: string) => {
    const v = lookup(key);
    return typeof v === 'string' ? v : key;
  };
  return Object.assign(t, { has: (key: string) => typeof lookup(key) === 'string' });
}
vi.mock('next-intl/server', () => ({ getTranslations: async () => enT() }));

const exportRoute = await import('@/app/api/crm/export/route');
const contactsRoute = await import('@/app/api/crm/contacts/route');

beforeEach(() => {
  session.user = null;
});

const model = (...groups: FilterCond[][]): FilterModel => ({ v: 1, groups: groups.map((rules) => ({ rules })) });

async function seed(ws: string) {
  const p = await createPipeline(ws, 'Sales');
  const open = (await createStage(ws, p.id, { name: 'Open' }))!;
  const acme = await createCompany(ws, { name: 'Acme Labels' });
  const beta = await createCompany(ws, { name: 'Beta Labels' });
  const ana = await createContact(ws, { firstName: 'Ana', companyId: acme.id });
  const beto = await createContact(ws, { firstName: 'Beto', companyId: beta.id });
  const caro = await createContact(ws, { firstName: 'Caro' });
  const champion = await createAssociationLabel(ws, 'deal_contact', 'Champion');
  const buyer = await createAssociationLabel(ws, 'deal_company', 'Buyer');
  const deal = async (name: string, companyId: string | null, contactIds: string[]) => {
    const r = await createDeal(ws, { name, pipelineId: p.id, stageId: open.id, amount: 100, companyId, contactIds });
    if (!r.ok) throw new Error(r.reason);
    return r.deal;
  };
  const big = await deal('Big', acme.id, [ana.id]);
  const small = await deal('Small', beta.id, [beto.id, caro.id]);
  // Ana: facturación y decisora en Acme (dos etiquetas); Beto: empleado en Beta y también vinculado a Acme sin etiqueta.
  await associate(ws, { fromType: 'contact', fromId: ana.id, toType: 'company', toId: acme.id, labels: ['billing', 'decision_maker'] });
  await associate(ws, { fromType: 'contact', fromId: beto.id, toType: 'company', toId: beta.id, labels: ['employee'] });
  await associate(ws, { fromType: 'contact', fromId: beto.id, toType: 'company', toId: acme.id });
  await associate(ws, { fromType: 'deal', fromId: small.id, toType: 'contact', toId: caro.id, labels: [customLabelValue(champion.id)] });
  await associate(ws, { fromType: 'deal', fromId: big.id, toType: 'company', toId: acme.id, labels: [customLabelValue(buyer.id)] });
  return { p, acme, beta, ana, beto, caro, big, small, champion, buyer };
}

describe('filtro por etiqueta de asociación', () => {
  it('cada listado tiene la etiqueta del vínculo con sus dos asociados; los valores van como parámetros', () => {
    expect(CRM_FILTER_FIELDS.contacts.fields['assoc.company.label']).toMatchObject({ type: 'select', assocLabels: true });
    expect(CRM_FILTER_FIELDS.contacts.fields['assoc.deal.label']).toBeDefined();
    expect(CRM_FILTER_FIELDS.companies.fields['assoc.contact.label']).toBeDefined();
    expect(CRM_FILTER_FIELDS.companies.fields['assoc.deal.label']).toBeDefined();
    expect(CRM_FILTER_FIELDS.deals.fields['assoc.company.label']).toBeDefined();
    expect(CRM_FILTER_FIELDS.deals.fields['assoc.contact.label']).toBeDefined();
    const C = CRM_FILTER_FIELDS.contacts;
    const cond = compileRule({ alias: C.alias, fields: C.fields }, { f: 'assoc.company.label', o: 'is', v: ["x'); DROP TABLE crm_contacts; --"] });
    expect(cond?.sql).not.toContain('DROP');
    expect(compileRule({ alias: C.alias, fields: C.fields }, { f: 'assoc.company.label', o: 'contains', v: ['x'] })).toBeNull();
    expect(compileRule({ alias: C.alias, fields: C.fields }, { f: 'assoc.company.label', o: 'is', v: [] })).toBeNull();
  });

  it('contactos por la etiqueta con su empresa y con sus deals', async () => {
    const ws = (await makeUser('alf-contacts')).id;
    const w = await seed(ws);
    const names = async (rule: FilterCond) => (await listContacts(ws, { filters: model([rule]), pageSize: 100 })).rows.map((r) => r.first_name).sort();
    // Cualquiera de las etiquetas de la lista cuenta, no solo la primera.
    expect(await names({ f: 'assoc.company.label', o: 'is', v: ['decision_maker'] })).toEqual(['Ana']);
    expect(await names({ f: 'assoc.company.label', o: 'is', v: ['billing', 'employee'] })).toEqual(['Ana', 'Beto']);
    // "No es": ningún vínculo con esa etiqueta (Caro no tiene empresa).
    expect(await names({ f: 'assoc.company.label', o: 'isnot', v: ['billing'] })).toEqual(['Beto', 'Caro']);
    expect(await names({ f: 'assoc.company.label', o: 'known' })).toEqual(['Ana', 'Beto']);
    expect(await names({ f: 'assoc.company.label', o: 'unknown' })).toEqual(['Caro']);
    expect(await names({ f: 'assoc.deal.label', o: 'is', v: [customLabelValue(w.champion.id)] })).toEqual(['Caro']);
    // Con otra regla del mismo grupo (Y).
    const both = await listContacts(ws, {
      filters: model([
        { f: 'assoc.company.label', o: 'known' },
        { f: 'assoc.deal.name', o: 'equals', v: ['Small'] },
      ]),
      pageSize: 100,
    });
    expect(both.rows.map((r) => r.first_name)).toEqual(['Beto']);
  });

  it('empresas por la etiqueta de sus contactos y deals; deals por la de su empresa y contactos', async () => {
    const ws = (await makeUser('alf-co-deals')).id;
    const w = await seed(ws);
    const companies = async (rule: FilterCond) => (await listCompanies(ws, { filters: model([rule]), pageSize: 100 })).rows.map((r) => r.name).sort();
    expect(await companies({ f: 'assoc.contact.label', o: 'is', v: ['billing'] })).toEqual(['Acme Labels']);
    expect(await companies({ f: 'assoc.contact.label', o: 'is', v: ['employee'] })).toEqual(['Beta Labels']);
    expect(await companies({ f: 'assoc.deal.label', o: 'is', v: [customLabelValue(w.buyer.id)] })).toEqual(['Acme Labels']);
    const deals = async (rule: FilterCond) => (await listDeals(ws, { pipelineId: w.p.id, filters: model([rule]), pageSize: 100 })).rows.map((r) => r.name).sort();
    expect(await deals({ f: 'assoc.company.label', o: 'is', v: [customLabelValue(w.buyer.id)] })).toEqual(['Big']);
    expect(await deals({ f: 'assoc.contact.label', o: 'is', v: [customLabelValue(w.champion.id)] })).toEqual(['Small']);
    expect(await deals({ f: 'assoc.contact.label', o: 'unknown' })).toEqual(['Big']);
    // El export de la vista aplica la misma regla.
    const exported = await exportRows(ws, 'deals', undefined, { model: model([{ f: 'assoc.contact.label', o: 'known' }]) });
    expect(exported.map((r) => (r as { name: string }).name)).toEqual(['Small']);
    // Al borrar la etiqueta, los vínculos la pierden y el filtro ya no encuentra nada.
    await deleteAssociationLabel(ws, w.champion.id);
    expect(await deals({ f: 'assoc.contact.label', o: 'is', v: [customLabelValue(w.champion.id)] })).toEqual([]);
  });

  it('un asociado que quien mira no ve no cuenta', async () => {
    const owner = await makeUser('alf-vis-owner');
    const m1 = await makeUser('alf-vis-m1');
    const m2 = await makeUser('alf-vis-m2');
    const team = await createTeam(owner.id, 'Sales');
    await addMember(team.id, m1.id, 'member');
    await addMember(team.id, m2.id, 'member');
    const hidden = await createCompany(owner.id, { name: 'Hidden Co', ownerId: m2.id });
    const mine = await createContact(owner.id, { firstName: 'Mine', ownerId: m1.id });
    await associate(owner.id, { fromType: 'contact', fromId: mine.id, toType: 'company', toId: hidden.id, labels: ['billing'] });
    await setMemberVisibility(owner.id, 'mine');
    const scope = await ownerScopeFor({ workspaceId: owner.id, personId: m1.id, role: 'member' });
    const rule: FilterCond = { f: 'assoc.company.label', o: 'is', v: ['billing'] };
    expect((await listContacts(owner.id, { filters: model([rule]), ownerScope: scope, pageSize: 100 })).rows).toEqual([]);
    expect((await listContacts(owner.id, { filters: model([rule]), pageSize: 100 })).rows.map((r) => r.id)).toEqual([mine.id]);
  });

  it('la API acepta la regla y rechaza un operador que no es de select', async () => {
    const w = await workspaceWithMember('alf-api');
    const s = await seed(w.owner.id);
    session.user = asOwner(w.owner);
    const url = (m: FilterModel) => `http://x/api/crm/contacts?filters=${encodeURIComponent(JSON.stringify(m))}`;
    const res = await contactsRoute.GET(new NextRequest(url(model([{ f: 'assoc.company.label', o: 'is', v: ['billing'] }]))) as never);
    expect(res.status).toBe(200);
    expect(((await res.json()) as { rows: Array<{ id: string }> }).rows.map((r) => r.id)).toEqual([s.ana.id]);
    const bad = await contactsRoute.GET(new NextRequest(url(model([{ f: 'assoc.company.label', o: 'contains', v: ['bill'] }]))) as never);
    expect(bad.status).toBe(400);
  });
});

describe('export con las etiquetas de asociación', () => {
  function parseCsv(text: string): string[][] {
    // Celdas con comas van entre comillas: un parser mínimo de RFC 4180.
    const rows: string[][] = [];
    for (const line of text.replace(/^\uFEFF/, '').trim().split('\r\n')) {
      const cells: string[] = [];
      let cur = '';
      let quoted = false;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (quoted) {
          if (ch === '"' && line[i + 1] === '"') {
            cur += '"';
            i++;
          } else if (ch === '"') quoted = false;
          else cur += ch;
        } else if (ch === '"') quoted = true;
        else if (ch === ',') {
          cells.push(cur);
          cur = '';
        } else cur += ch;
      }
      cells.push(cur);
      rows.push(cells);
    }
    return rows;
  }

  it('contactos, empresas y deals: una columna por objeto asociado con sus etiquetas', async () => {
    const w = await workspaceWithMember('alf-export');
    const s = await seed(w.owner.id);
    session.user = asOwner(w.owner);
    const csv = async (entity: string) => {
      const res = await exportRoute.GET(new NextRequest(`http://test.local/api/crm/export?entity=${entity}&format=csv&layout=readable`));
      expect(res.status).toBe(200);
      return parseCsv(await res.text());
    };
    const [ch, ...crows] = await csv('contacts');
    const ana = crows.find((r) => r[0] === s.ana.id)!;
    expect(ana[ch.indexOf('Company association labels')]).toBe('Acme Labels (Billing contact, Decision maker)');
    expect(ana[ch.indexOf('Deal association labels')]).toBe('');
    const caro = crows.find((r) => r[0] === s.caro.id)!;
    expect(caro[ch.indexOf('Deal association labels')]).toBe('Small (Champion)');

    const [coh, ...corows] = await csv('companies');
    const acme = corows.find((r) => r[0] === s.acme.id)!;
    // Beto está vinculado a Acme sin etiqueta: no aparece.
    expect(acme[coh.indexOf('Contact association labels')]).toBe('Ana (Billing contact, Decision maker)');
    expect(acme[coh.indexOf('Deal association labels')]).toBe('Big (Buyer)');

    const [dh, ...drows] = await csv('deals');
    const small = drows.find((r) => r[0] === s.small.id)!;
    expect(small[dh.indexOf('Contact association labels')]).toBe('Caro (Champion)');
    expect(small[dh.indexOf('Company association labels')]).toBe('');
  });
});

describe('opciones del panel', () => {
  it('cada objeto asociado con las etiquetas de su par', () => {
    expect(assocLabelPairOf('contacts', 'company')).toBe('contact_company');
    expect(assocLabelPairOf('deals', 'contact')).toBe('deal_contact');
    expect(assocLabelPairOf('companies', 'deal')).toBe('deal_company');
    expect(assocLabelPairOf('contacts', 'contact')).toBeNull();
    const custom = [
      { id: 'l1', name: 'Champion', pair: 'deal_contact' as const },
      { id: 'l2', name: 'Buyer', pair: 'deal_company' as const },
    ];
    const opts = assocFilterLabelOptions('contacts', custom, (k) => `T:${k}`);
    expect(opts.company?.[0]).toEqual({ value: 'employee', label: 'T:employee' });
    expect(opts.deal).toEqual([{ value: 'custom:l1', label: 'Champion' }]);
    expect(assocFilterLabelOptions('companies', custom, (k) => k).deal).toEqual([{ value: 'custom:l2', label: 'Buyer' }]);

    const fields = associatedFilterSets((k) => k, ['company', 'deal'], {
      owners: [],
      lifecycles: [],
      leadStatuses: [],
      sources: [],
      priorities: [],
      industries: [],
      pipelines: [],
      labels: { company: opts.company, deal: [] },
    });
    // Sin etiquetas en el par, no se ofrece el filtro.
    expect(fields.find((f) => f.key === 'assoc.deal.label')).toBeUndefined();
    expect(fields.find((f) => f.key === 'assoc.company.label')).toMatchObject({
      type: 'select',
      label: 'filters.assoc.company: filters.assocLabel',
      group: 'filters.groupAssoc.company',
    });
  });
});
