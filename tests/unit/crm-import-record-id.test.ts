/**
 * CRM: Record ID como en HubSpot. Una columna "Record ID" del CSV (elegida a
 * mano en el mapeo) actualiza ese registro: contactos, empresas y deals. Un id
 * que no existe y uno que quien importa no ve dan el mismo error; una celda
 * vacía en la fila no borra el email ni el dominio; un deal se queda en su
 * pipeline. El export de HubSpot (su propio Record ID) no se mapea solo.
 * Datos inventados.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createCompany, createContact, createDeal, createPipeline, createStage } from '@/lib/crm';
import { importCompanies, importContacts, importDeals } from '@/lib/crm-import';
import { setMemberVisibility } from '@/lib/crm-visibility';
import { guessMapping, hubspotMapping, IMPORT_FIELDS } from '@/components/crm/csv';
import { CONTACT_COLUMNS, COMPANY_COLUMNS, DEAL_COLUMNS } from '@/components/crm/tableColumns';
import { getDb } from '@/lib/db';
import type { SessionUser } from '@/lib/session';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({
  ...((await orig()) as object),
  getCurrentUser: async () => session.user,
}));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

const importRoute = await import('@/app/api/crm/import/route');

beforeEach(() => {
  session.user = null;
  vi.stubEnv('RATE_LIMIT_DISABLED', 'true');
});
afterEach(() => {
  vi.unstubAllEnvs();
});

const uid = () => crypto.randomUUID().slice(0, 8);

async function contactRow(id: string) {
  return (await getDb().prepare('SELECT email, job_title, city FROM crm_contacts WHERE id = ?').get(id)) as { email: string; job_title: string; city: string };
}

describe('Record ID en el mapeo y en las tablas', () => {
  it('es un campo de import de las tres entidades y una columna oculta por defecto', () => {
    for (const entity of ['contacts', 'companies', 'deals'] as const) expect(IMPORT_FIELDS[entity]).toContain('recordId');
    for (const cols of [CONTACT_COLUMNS, COMPANY_COLUMNS, DEAL_COLUMNS]) {
      expect(cols.find((c) => c.id === 'recordId')?.defaultVisible).toBe(false);
    }
  });

  it('el Record ID de otro CRM no se mapea solo', () => {
    expect(guessMapping(['Record ID', 'Email'], 'contacts')).toEqual(['', 'email']);
    expect(hubspotMapping(['Record ID', 'Email'], 'contacts')).toEqual(['', 'email']);
    expect(guessMapping(['Record ID', 'Name'], 'deals')).toEqual(['', 'name']);
  });
});

describe('contactos por Record ID', () => {
  it('actualiza ese contacto aunque cambie el email, y una fila sin email no lo borra', async () => {
    const w = await workspaceWithMember('rid-c');
    const ws = w.owner.id;
    const c = await createContact(ws, { firstName: 'Ana', email: `ana-${uid()}@norte.test`, jobTitle: 'Old' });
    const next = `ana-${uid()}@sur.test`;
    const r1 = await importContacts(ws, [{ recordId: c.id, email: next, jobTitle: 'New' }], 'update');
    expect(r1).toMatchObject({ updated: 1, created: 0, errors: [] });
    expect(await contactRow(c.id)).toMatchObject({ email: next, job_title: 'New' });

    const r2 = await importContacts(ws, [{ recordId: c.id, city: 'Rosario' }], 'update');
    expect(r2.updated).toBe(1);
    expect(await contactRow(c.id)).toMatchObject({ email: next, city: 'Rosario' });
  });

  it('id desconocido: error y nada creado; en modo saltear, uno existente se saltea', async () => {
    const w = await workspaceWithMember('rid-c2');
    const ws = w.owner.id;
    const before = Number(((await getDb().prepare('SELECT COUNT(*) AS n FROM crm_contacts WHERE user_id = ?').get(ws)) as { n: number }).n);
    const r = await importContacts(ws, [{ recordId: 'nope', email: `x-${uid()}@norte.test` }], 'update');
    expect(r.created).toBe(0);
    expect(r.errors).toEqual(['Row 1: record ID "nope" not found, skipped']);
    expect(Number(((await getDb().prepare('SELECT COUNT(*) AS n FROM crm_contacts WHERE user_id = ?').get(ws)) as { n: number }).n)).toBe(before);

    const c = await createContact(ws, { email: `b-${uid()}@norte.test`, jobTitle: 'Keep' });
    const skip = await importContacts(ws, [{ recordId: c.id, jobTitle: 'Changed' }], 'skip');
    expect(skip.skipped).toBe(1);
    expect((await contactRow(c.id)).job_title).toBe('Keep');
  });

  it('un email nuevo que ya es de otro contacto: la fila se saltea sin tocar nada', async () => {
    const w = await workspaceWithMember('rid-c3');
    const ws = w.owner.id;
    const taken = `t-${uid()}@norte.test`;
    await createContact(ws, { email: taken });
    const c = await createContact(ws, { email: `c-${uid()}@norte.test`, jobTitle: 'Keep' });
    const r = await importContacts(ws, [{ recordId: c.id, email: taken, jobTitle: 'Changed' }], 'update');
    expect(r).toMatchObject({ updated: 0, skipped: 1 });
    expect((await contactRow(c.id)).job_title).toBe('Keep');
  });

  it('un contacto que quien importa no ve da el mismo error que uno que no existe', async () => {
    const w = await workspaceWithMember('rid-c4');
    const ws = w.owner.id;
    const hidden = await createContact(ws, { email: `h-${uid()}@norte.test`, jobTitle: 'Keep', ownerId: ws });
    const r = await importContacts(ws, [{ recordId: hidden.id, jobTitle: 'Changed' }], 'update', { linkScope: [w.member.id] });
    expect(r.errors).toEqual([`Row 1: record ID "${hidden.id}" not found, skipped`]);
    expect((await contactRow(hidden.id)).job_title).toBe('Keep');
  });
});

describe('empresas por Record ID', () => {
  it('actualiza esa empresa sin nombre ni dominio en la fila, y no borra el dominio', async () => {
    const w = await workspaceWithMember('rid-co');
    const ws = w.owner.id;
    const domain = `norte-${uid()}.test`;
    const co = await createCompany(ws, { name: 'Norte', domain });
    const r = await importCompanies(ws, [{ recordId: co.id, industry: 'Software' }], 'update');
    expect(r).toMatchObject({ updated: 1, created: 0, errors: [] });
    const row = (await getDb().prepare('SELECT name, domain, industry FROM crm_companies WHERE id = ?').get(co.id)) as { name: string; domain: string; industry: string };
    expect(row).toEqual({ name: 'Norte', domain, industry: 'Software' });
    const bad = await importCompanies(ws, [{ recordId: 'nope', industry: 'X' }], 'update');
    expect(bad.errors).toEqual(['Row 1: record ID "nope" not found, skipped']);
  });
});

describe('deals por Record ID', () => {
  it('actualiza ese deal en su pipeline, mueve la etapa dentro de él y conserva el nombre', async () => {
    const w = await workspaceWithMember('rid-d');
    const ws = w.owner.id;
    const first = await createPipeline(ws, 'First');
    await createStage(ws, first.id, { name: 'Intro' });
    const second = await createPipeline(ws, 'Second');
    const a = (await createStage(ws, second.id, { name: 'Alpha' }))!;
    const b = (await createStage(ws, second.id, { name: 'Beta' }))!;
    const created = await createDeal(ws, { name: 'Renewal', pipelineId: second.id, stageId: a.id });
    if (!created.ok) throw new Error(created.reason);
    const id = created.deal.id;
    const r = await importDeals(ws, [{ recordId: id, amount: '1500', stage: 'Beta' }], 'update');
    expect(r).toMatchObject({ updated: 1, created: 0, errors: [] });
    const row = (await getDb().prepare('SELECT name, amount, pipeline_id, stage_id FROM crm_deals WHERE id = ?').get(id)) as { name: string; amount: number; pipeline_id: string; stage_id: string };
    expect(row).toEqual({ name: 'Renewal', amount: 1500, pipeline_id: second.id, stage_id: b.id });

    const skip = await importDeals(ws, [{ recordId: id, amount: '9' }], 'skip');
    expect(skip.skipped).toBe(1);
    const bad = await importDeals(ws, [{ recordId: 'nope', name: 'X' }], 'update');
    expect(bad).toMatchObject({ created: 0, errors: ['Row 1: record ID "nope" not found, skipped'] });
  });
});

describe('POST /api/crm/import con recordId', () => {
  const post = (body: unknown) =>
    new NextRequest('http://x/api/crm/import', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } });

  it('anónimo 401; otro workspace no lo encuentra; un miembro con "mine" no actualiza lo ajeno; el owner sí', async () => {
    const w = await workspaceWithMember('rid-route');
    const ws = w.owner.id;
    await setMemberVisibility(ws, 'mine');
    const c = await createContact(ws, { email: `r-${uid()}@norte.test`, jobTitle: 'Keep', ownerId: ws });
    const body = { entity: 'contacts', mode: 'update', rows: [{ recordId: c.id, jobTitle: 'Changed' }] };
    expect((await importRoute.POST(post(body))).status).toBe(401);

    for (const user of [asOwner(w.stranger), asMember(w.owner, w.member)]) {
      session.user = user;
      const res = await importRoute.POST(post(body));
      expect(res.status).toBe(200);
      const out = (await res.json()) as { updated: number; errors: string[] };
      expect(out.updated).toBe(0);
      expect(out.errors).toEqual([`Row 1: record ID "${c.id}" not found, skipped`]);
    }
    expect((await contactRow(c.id)).job_title).toBe('Keep');

    session.user = asOwner(w.owner);
    const ok = (await (await importRoute.POST(post(body))).json()) as { updated: number };
    expect(ok.updated).toBe(1);
    expect((await contactRow(c.id)).job_title).toBe('Changed');
  });
});
