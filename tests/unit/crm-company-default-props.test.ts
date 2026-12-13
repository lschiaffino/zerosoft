/**
 * CRM: propiedades de fábrica de empresa que HubSpot trae de serie
 * (facturación anual, tipo, dirección, provincia o estado, código postal y
 * zona horaria). Alta, cambio y vaciado; tipo y zona que no existen
 * rechazados; acceso a las rutas (anónimo, otro workspace, member sin acceso,
 * owner); import CSV (alias, montos con formato y valores malos que no frenan
 * la fila), merge, export legible, y el sync de dos vías con HubSpot (entra,
 * sale y vuelve igual). Contra el portal falso. Datos inventados.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createCompany, updateCompany } from '@/lib/crm';
import { mergeCompanies } from '@/lib/crm-company-merge';
import { CrmRefError } from '@/lib/crm-refs';
import { cleanAnnualRevenue, cleanCompanyType, COMPANY_TYPES } from '@/lib/crm-company-props';
import { importCompanies } from '@/lib/crm-import';
import { setMemberVisibility } from '@/lib/crm-visibility';
import { guessMapping, hubspotMapping } from '@/components/crm/csv';
import { getDb } from '@/lib/db';
import type { SessionUser } from '@/lib/session';
import { resetFakeHubspotPortal, seedSyncPortal, type FakeHubspotPortal } from '@/lib/hubspot/fake-portal';
import { connectSync } from '@/lib/crm-hubspot-sync/connection';
import { getInbound, runInboundStep, startInbound } from '@/lib/crm-hubspot-sync/inbound';
import { previewOutbound, runOutboundStep, setOutboundMode } from '@/lib/crm-hubspot-sync/outbound';
import { emptyPlan, localValues, mapRecord } from '@/lib/crm-hubspot-sync/inbound-map';
import { toHubspot, type OutboundCtx } from '@/lib/crm-hubspot-sync/outbound-map';
import { diffRecord } from '@/lib/crm-hubspot-sync/fields';
import { addMember, createTeam } from '@/lib/teams';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';
import { makeUser } from './helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({ ...((await orig()) as object), getCurrentUser: async () => session.user }));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

const list = await import('@/app/api/crm/companies/route');
const one = await import('@/lib/routes/crm/companies/[id]/route');

let portal: FakeHubspotPortal;
beforeEach(() => {
  session.user = null;
  vi.stubEnv('CRM_IMPORT_FAKE', '1');
  portal = resetFakeHubspotPortal('crm', seedSyncPortal);
});
afterEach(() => {
  vi.unstubAllEnvs();
});

const uid = () => Math.random().toString(36).slice(2, 8);
const json = (url: string, method: string, body: unknown) =>
  new NextRequest(url, { method, body: JSON.stringify(body), headers: { 'content-type': 'application/json' } });
const patch = (id: string, body: unknown) => one.PATCH(json(`http://x/api/crm/companies/${id}`, 'PATCH', body), { params: Promise.resolve({ id }) });
const row = (id: string) =>
  getDb().prepare('SELECT annual_revenue, company_type, street_address, state, postal_code, time_zone FROM crm_companies WHERE id = ?').get(id) as Promise<
    Record<string, string | number | null>
  >;

const PROPS = {
  annualRevenue: 5_400_000,
  companyType: 'partner',
  streetAddress: 'Av. San Martín 1200',
  state: 'Mendoza',
  postalCode: 'M5500',
  timeZone: 'europe/madrid',
};

describe('propiedades de empresa (puro)', () => {
  it('tipo por clave, mayúsculas o nombre en español; facturación no negativa con dos decimales', () => {
    expect(COMPANY_TYPES).toEqual(['prospect', 'partner', 'reseller', 'vendor', 'other']);
    expect(cleanCompanyType('PARTNER')).toBe('partner');
    expect(cleanCompanyType('Proveedor')).toBe('vendor');
    expect(cleanCompanyType('')).toBe('');
    expect(cleanCompanyType('Customer')).toBeNull();
    expect(cleanAnnualRevenue('1200000.456')).toBe(1200000.46);
    expect(cleanAnnualRevenue(-5)).toBeNull();
    expect(cleanAnnualRevenue('')).toBeNull();
    expect(cleanAnnualRevenue('abc')).toBeNull();
  });
});

describe('propiedades de empresa: guardar', () => {
  it('alta, cambio y vaciado; un tipo o una zona que no existen no se guardan', async () => {
    const w = await workspaceWithMember('co-props');
    const ws = w.owner.id;
    const c = await createCompany(ws, { name: `Andes ${uid()}`, ...PROPS });
    expect(await row(c.id)).toEqual({
      annual_revenue: 5_400_000,
      company_type: 'partner',
      street_address: 'Av. San Martín 1200',
      state: 'Mendoza',
      postal_code: 'M5500',
      time_zone: 'Europe/Madrid',
    });
    expect(await updateCompany(ws, c.id, { state: 'San Juan', timeZone: '', annualRevenue: null, companyType: '' })).toMatchObject({
      state: 'San Juan',
      time_zone: '',
      annual_revenue: null,
      company_type: '',
      postal_code: 'M5500',
    });
    await expect(updateCompany(ws, c.id, { timeZone: 'Mars/Base' })).rejects.toBeInstanceOf(CrmRefError);
    await expect(updateCompany(ws, c.id, { companyType: 'customer' })).rejects.toBeInstanceOf(CrmRefError);
    await expect(createCompany(ws, { name: 'Bad', timeZone: 'Mars/Base' })).rejects.toBeInstanceOf(CrmRefError);
  });

  it('rutas: anónimo 401; owner crea y cambia; tipo o zona malos 400; otro workspace y member sin acceso 404', async () => {
    const w = await workspaceWithMember('co-props-route');
    const ws = w.owner.id;
    expect((await list.POST(json('http://x/api/crm/companies', 'POST', { name: 'Anon', ...PROPS }))).status).toBe(401);

    session.user = asOwner(w.owner);
    const res = await list.POST(json('http://x/api/crm/companies', 'POST', { name: `Route ${uid()}`, ...PROPS }));
    expect(res.status).toBe(201);
    const created = (await res.json()) as { id: string; time_zone: string; company_type: string; annual_revenue: number };
    expect(created).toMatchObject({ time_zone: 'Europe/Madrid', company_type: 'partner', annual_revenue: 5_400_000 });
    expect((await patch(created.id, { postalCode: 'X5000', annualRevenue: 7_000_000 })).status).toBe(200);
    expect((await patch(created.id, { timeZone: 'Mars/Base' })).status).toBe(400);
    expect((await patch(created.id, { companyType: 'customer' })).status).toBe(400);
    expect((await patch(created.id, { annualRevenue: -1 })).status).toBe(400);
    expect(await row(created.id)).toMatchObject({ postal_code: 'X5000', annual_revenue: 7_000_000, company_type: 'partner' });

    session.user = asOwner(w.stranger);
    expect((await patch(created.id, { state: 'Elsewhere' })).status).toBe(404);

    await setMemberVisibility(ws, 'mine');
    session.user = asMember(w.owner, w.member);
    expect((await patch(created.id, { state: 'Mine' })).status).toBe(404);
    expect((await row(created.id)).state).toBe('Mendoza');
  });
});

describe('propiedades de empresa: import y merge', () => {
  it('import CSV: alias y preset de HubSpot; montos con formato; tipo o zona malos quedan afuera con aviso y la fila entra', async () => {
    expect(guessMapping(['Annual Revenue', 'Type', 'Street Address', 'State/Region', 'Zip', 'Time zone'], 'companies')).toEqual([
      'annualRevenue',
      'companyType',
      'streetAddress',
      'state',
      'postalCode',
      'timeZone',
    ]);
    expect(hubspotMapping(['Company name', 'Annual Revenue', 'Type'], 'companies')).toEqual(['name', 'annualRevenue', 'companyType']);
    const w = await workspaceWithMember('co-props-import');
    const ws = w.owner.id;
    const domain = `imp-${uid()}.example`;
    const bad = `bad-${uid()}.example`;
    const res = await importCompanies(
      ws,
      [
        { name: 'Imp', domain, annualRevenue: '$1,250,000.50', companyType: 'Reseller', state: 'Córdoba', timeZone: 'America/New York' },
        { name: 'Bad', domain: bad, annualRevenue: 'lots', companyType: 'Customer', timeZone: 'Mars/Base', postalCode: 'B1000' },
      ],
      'skip',
    );
    expect(res.created).toBe(2);
    expect(res.errors.some((e) => e.includes('annual revenue'))).toBe(true);
    expect(res.errors.some((e) => e.includes('company type'))).toBe(true);
    expect(res.errors.some((e) => e.includes('time zone'))).toBe(true);
    const rows = (await getDb()
      .prepare('SELECT domain, annual_revenue, company_type, state, postal_code, time_zone FROM crm_companies WHERE user_id = ? AND domain IN (?, ?)')
      .all(ws, domain, bad)) as Array<Record<string, string | number | null>>;
    expect(rows.find((r) => r.domain === domain)).toMatchObject({ annual_revenue: 1250000.5, company_type: 'reseller', state: 'Córdoba', time_zone: 'America/New_York' });
    expect(rows.find((r) => r.domain === bad)).toMatchObject({ annual_revenue: null, company_type: '', time_zone: '', postal_code: 'B1000' });
  });

  it('merge: la que queda completa lo que le falta con la otra', async () => {
    const w = await workspaceWithMember('co-props-merge');
    const ws = w.owner.id;
    const keep = await createCompany(ws, { name: `Keep ${uid()}`, state: 'Salta' });
    const drop = await createCompany(ws, { name: `Drop ${uid()}`, ...PROPS });
    await mergeCompanies(ws, keep.id, drop.id);
    expect(await row(keep.id)).toMatchObject({ state: 'Salta', annual_revenue: 5_400_000, company_type: 'partner', postal_code: 'M5500', time_zone: 'Europe/Madrid' });
  });
});

const KEY = 'pat-na1-company-default-props';
const one2 = <T>(q: string, ...a: Array<string | number | null>) => getDb().prepare(q).get(...a) as Promise<T | undefined>;

async function inboundPass(ws: string) {
  await getDb().prepare('UPDATE crm_hubspot_inbound SET next_run_at = NULL, locked_until = NULL WHERE user_id = ?').run(ws);
  for (let i = 0; i < 100; i++) {
    const r = await runInboundStep(ws, { budgetMs: 30_000 });
    if (r === 'idle') return;
    expect(r).toBe('progress');
  }
  throw new Error('inbound pass did not finish');
}

async function outboundPass(ws: string) {
  await getDb().prepare('UPDATE crm_hubspot_outbound SET next_run_at = NULL, locked_until = NULL WHERE user_id = ?').run(ws);
  for (let i = 0; i < 20; i++) {
    const r = await runOutboundStep(ws, { budgetMs: 30_000 });
    if (r !== 'progress') return r;
  }
  throw new Error('outbound pass did not finish');
}

async function live(label: string) {
  const w = await makeUser(label);
  const mate = await makeUser(`${label}-mate`);
  const team = await createTeam(w.id, 'Sales');
  await addMember(team.id, mate.id, 'member');
  portal.owners.get('81')!.email = w.email;
  portal.owners.get('82')!.email = mate.email;
  expect((await connectSync(w.id, w.id, KEY)).ok).toBe(true);
  expect((await startInbound(w.id, w.id)).ok).toBe(true);
  await inboundPass(w.id);
  expect((await getInbound(w.id)).state).toBe('live');
  return w;
}

describe('HubSpot ↔ empresas: facturación, tipo, dirección y zona horaria', () => {
  it('mapeo puro: entra normalizado; un tipo o una zona desconocidos no tocan lo nuestro; sale como lo acepta HubSpot', () => {
    const m = mapRecord(
      'companies',
      { name: 'Andes', annualrevenue: '5400000', type: 'PARTNER', address: 'Av. San Martín 1200', state: 'Mendoza', zip: 'M5500', timezone: 'america_slash_new_york' },
      emptyPlan(),
    );
    expect(m.values).toMatchObject({ annual_revenue: '5400000', company_type: 'partner', street_address: 'Av. San Martín 1200', state: 'Mendoza', postal_code: 'M5500', time_zone: 'America/New_York' });
    const odd = mapRecord('companies', { name: 'Odd', type: 'CUSTOMER', timezone: 'mars_slash_base' }, emptyPlan());
    expect(odd.skip.has('company_type')).toBe(true);
    expect(odd.skip.has('time_zone')).toBe(true);
    // Lo nuestro se compara normalizado igual: 5400000.0 es lo mismo que "5400000".
    expect(localValues('companies', { annual_revenue: 5400000, company_type: 'partner' })).toMatchObject({ annual_revenue: '5400000', company_type: 'partner' });
    expect(diffRecord('companies', { name: 'Andes', annualrevenue: '100', type: 'VENDOR' }, { name: 'Andes', annual_revenue: 100, company_type: 'partner' }, { owners: {}, stages: {} })).toEqual({
      conflicting: ['company_type'],
      filling: [],
    });

    const ctx = {
      owners: new Map(),
      stages: new Map(),
      fields: [],
      defs: {
        type: { type: 'enumeration', readOnly: false, options: [{ value: 'PARTNER', label: 'Partner' }] },
        timezone: { type: 'enumeration', readOnly: false, options: [{ value: 'america_slash_new_york', label: 'New York' }] },
        annualrevenue: { type: 'number', readOnly: false },
      },
    } as unknown as OutboundCtx;
    expect(toHubspot('companies', 'company_type', 'partner', ctx)).toEqual({ ok: true, props: { type: 'PARTNER' } });
    expect(toHubspot('companies', 'company_type', 'vendor', ctx)).toEqual({ ok: false, code: 'value_not_accepted' });
    expect(toHubspot('companies', 'time_zone', 'America/New_York', ctx)).toEqual({ ok: true, props: { timezone: 'america_slash_new_york' } });
    expect(toHubspot('companies', 'annual_revenue', '5400000', ctx)).toEqual({ ok: true, props: { annualrevenue: '5400000' } });
    // Una zona de texto libre va con su nombre IANA.
    const free = { ...ctx, defs: { timezone: { type: 'string', readOnly: false } } } as unknown as OutboundCtx;
    expect(toHubspot('companies', 'time_zone', 'Asia/Tokyo', free)).toEqual({ ok: true, props: { timezone: 'Asia/Tokyo' } });
  });

  it('ida y vuelta con el portal: entran, un cambio acá sale a HubSpot y la próxima entrada no ve diferencias', async () => {
    Object.assign(portal.companies.get('3001')!.properties, {
      annualrevenue: '5400000',
      type: 'PARTNER',
      address: 'Av. San Martín 1200',
      state: 'Mendoza',
      zip: 'M5500',
      timezone: 'europe_slash_madrid',
    });
    const w = await live('co-hs-props');
    const link = (await one2<{ record_id: string; shadow: string }>("SELECT record_id, shadow FROM crm_hubspot_links WHERE user_id = ? AND object = 'company' AND hubspot_id = '3001'", w.id))!;
    expect(await row(link.record_id)).toEqual({
      annual_revenue: 5400000,
      company_type: 'partner',
      street_address: 'Av. San Martín 1200',
      state: 'Mendoza',
      postal_code: 'M5500',
      time_zone: 'Europe/Madrid',
    });
    expect(JSON.parse(link.shadow)).toMatchObject({ company_type: 'partner', time_zone: 'Europe/Madrid' });

    expect((await previewOutbound(w.id)).ok).toBe(true);
    expect((await setOutboundMode(w.id, w.id, true)).ok).toBe(true);
    await updateCompany(w.id, link.record_id, { companyType: 'reseller', annualRevenue: 6_000_000, timeZone: 'America/New_York', state: 'San Juan' });
    expect(Number((await one2<{ n: number }>("SELECT COUNT(*) AS n FROM crm_hubspot_outbox WHERE user_id = ? AND object = 'company' AND record_id = ?", w.id, link.record_id))!.n)).toBe(1);
    await outboundPass(w.id);
    expect(portal.companies.get('3001')!.properties).toMatchObject({ type: 'RESELLER', annualrevenue: '6000000', timezone: 'america_slash_new_york', state: 'San Juan', zip: 'M5500' });

    await inboundPass(w.id);
    expect(await row(link.record_id)).toMatchObject({ company_type: 'reseller', annual_revenue: 6_000_000, time_zone: 'America/New_York', state: 'San Juan' });
    const conflicts = await one2<{ n: number }>('SELECT COUNT(*) AS n FROM crm_hubspot_sync_conflicts WHERE user_id = ?', w.id);
    expect(Number(conflicts!.n)).toBe(0);
  });
});
