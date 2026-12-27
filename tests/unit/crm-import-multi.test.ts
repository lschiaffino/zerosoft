/**
 * Import de varios objetos en un archivo (contactos, empresas y deals), como el
 * "multiple objects" de HubSpot: cómo se parten las filas, el auto-mapeo de las
 * columnas y la ruta de punta a punta con sus miradas (anónimo, otro
 * workspace, miembro con visibilidad "mine", owner). Datos inventados.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createCompany, createPipeline, createStage } from '@/lib/crm';
import { setMemberVisibility } from '@/lib/crm-visibility';
import { getDb } from '@/lib/db';
import { labelMultiError, splitMultiRows } from '@/lib/crm-import-multi';
import { finalizeMultiRow, guessMultiMapping, multiImportTargets, splitMultiTarget } from '@/components/crm/csv';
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

describe('partir las filas por objeto', () => {
  it('cada fila va a los objetos que trae, con la empresa y el contacto de la fila como vínculo', () => {
    const parts = splitMultiRows([
      { 'contact.email': 'ana@acme.test', 'contact.firstName': 'Ana', 'company.name': 'Acme', 'company.domain': 'acme.test', 'deal.name': 'Acme renewal', 'deal.amount': '1200' },
      { 'contact.email': 'bo@solo.test' },
      { 'company.name': 'Lone Co' },
      { 'deal.name': 'Orphan deal' },
    ]);
    expect(parts.companies).toEqual({ rows: [{ name: 'Acme', domain: 'acme.test' }, { name: 'Lone Co' }], rowNumbers: [1, 3] });
    expect(parts.contacts).toEqual({
      rows: [{ email: 'ana@acme.test', firstName: 'Ana', companyName: 'Acme', companyDomain: 'acme.test' }, { email: 'bo@solo.test' }],
      rowNumbers: [1, 2],
    });
    expect(parts.deals).toEqual({
      rows: [{ name: 'Acme renewal', amount: '1200', companyName: 'Acme', companyDomain: 'acme.test', contactEmail: 'ana@acme.test' }, { name: 'Orphan deal' }],
      rowNumbers: [1, 4],
    });
    expect(parts.tickets).toEqual({ rows: [], rowNumbers: [] });
  });

  it('cada fila con columnas de ticket es su ticket, con la empresa y el contacto de la fila', () => {
    const parts = splitMultiRows([
      { 'contact.email': 'ana@acme.test', 'company.domain': 'acme.test', 'ticket.name': 'Login broken', 'ticket.priority': 'High' },
      { 'contact.email': 'bo@acme.test', 'company.domain': 'acme.test', 'ticket.name': 'Login broken' },
      { 'ticket.name': 'Loose ticket', 'ticket.contactEmail': 'ignored@x.test' },
    ]);
    expect(parts.tickets).toEqual({
      rows: [
        { name: 'Login broken', priority: 'High', companyDomain: 'acme.test', contactEmail: 'ana@acme.test' },
        { name: 'Login broken', companyDomain: 'acme.test', contactEmail: 'bo@acme.test' },
        { name: 'Loose ticket' },
      ],
      rowNumbers: [1, 2, 3],
    });
    expect(labelMultiError('tickets', 'Row 2: x')).toBe('Row 2: Ticket: x');
  });

  it('una empresa o un deal repetidos van una vez, completados con las filas siguientes; el deal suma sus contactos', () => {
    const parts = splitMultiRows([
      { 'contact.email': 'ana@acme.test', 'company.domain': 'https://www.Acme.test/about', 'deal.name': 'Acme renewal' },
      { 'contact.email': 'bo@acme.test', 'company.domain': 'acme.test', 'company.industry': 'Retail', 'deal.name': 'acme renewal', 'deal.amount': '500' },
      { 'contact.email': 'ANA@acme.test', 'company.name': 'Beta', 'deal.name': 'Acme renewal' },
      { 'contact.email': 'cy@beta.test', 'company.name': 'beta' },
    ]);
    expect(parts.companies.rows).toEqual([{ domain: 'https://www.Acme.test/about', industry: 'Retail' }, { name: 'Beta' }]);
    expect(parts.companies.rowNumbers).toEqual([1, 3]);
    expect(parts.deals.rows).toHaveLength(1);
    expect(parts.deals.rows[0]).toMatchObject({ name: 'Acme renewal', amount: '500', contactEmail: 'ana@acme.test; bo@acme.test' });
    expect(parts.contacts.rows).toHaveLength(4);
  });

  it('las columnas de vínculo no se mapean a mano y los valores vacíos no cuentan', () => {
    const parts = splitMultiRows([{ 'contact.companyName': 'Sneaky', 'deal.contactEmail': 'x@y.test', 'contact.email': '  ', 'deal.name': '' }]);
    expect(parts.contacts.rows).toEqual([]);
    expect(parts.deals.rows).toEqual([]);
    expect(parts.companies.rows).toEqual([]);
  });

  it('los errores dicen de qué objeto son', () => {
    expect(labelMultiError('companies', 'Row 3: missing name and domain')).toBe('Row 3: Company: missing name and domain');
    expect(labelMultiError('deals', 'something broke')).toBe('Deal: something broke');
  });
});

describe('mapeo de columnas', () => {
  it('cada columna va al objeto que nombra, si no al primero que la reconoce (también los encabezados de HubSpot)', () => {
    const headers = ['First Name', 'Email', 'Company Name', 'Company Domain Name', 'Industry', 'Deal Name', 'Amount', 'Deal Stage', 'Phone Number', 'Unknown thing'];
    expect(guessMultiMapping(headers)).toEqual([
      'contact.firstName',
      'contact.email',
      'company.name',
      'company.domain',
      'company.industry',
      'deal.name',
      'deal.amount',
      'deal.stage',
      'contact.phone',
      '',
    ]);
    // Los tickets, solo con columnas que los nombran.
    expect(guessMultiMapping(['Ticket name', 'Ticket status', 'Ticket description', 'Email'])).toEqual(['ticket.name', 'ticket.stage', 'ticket.description', 'contact.email']);
    // Las propiedades propias de cada objeto también.
    expect(guessMultiMapping(['Tier'], { companies: [{ name: 'tier', label: 'Tier' }] })).toEqual(['company.custom.tier']);
  });

  it('los destinos no traen las columnas de vínculo, y un destino se parte en objeto y campo', () => {
    expect(multiImportTargets('contacts')).not.toContain('contact.companyName');
    expect(multiImportTargets('deals')).not.toContain('deal.contactEmail');
    expect(multiImportTargets('companies', [{ name: 'tier', label: 'Tier' }])).toContain('company.custom.tier');
    expect(splitMultiTarget('deal.custom.x')).toEqual({ object: 'deals', field: 'custom.x' });
    expect(splitMultiTarget('nope')).toBeNull();
    expect(finalizeMultiRow({ 'contact.fullName': 'Ana Lovelace', 'company.domain': 'a.test, b.test' })).toEqual({
      'contact.firstName': 'Ana',
      'contact.lastName': 'Lovelace',
      'company.domain': 'a.test',
    });
  });
});

type MultiOut = {
  total: number;
  created: number;
  updated: number;
  skipped: number;
  errors: string[];
  objects: Record<string, { created: number; updated: number; skipped: number }>;
};

async function importAs(user: SessionUser | null, body: Record<string, unknown>): Promise<{ status: number; body: MultiOut | null }> {
  session.user = user;
  const res = await importRoute.POST(
    new NextRequest('http://localhost/api/crm/import', {
      method: 'POST',
      body: JSON.stringify({ entity: 'multi', mode: 'skip', ...body }),
      headers: { 'content-type': 'application/json' },
    }),
  );
  return { status: res.status, body: res.status === 200 ? ((await res.json()) as MultiOut) : null };
}

describe('ruta de import con varios objetos', () => {
  async function setup(label: string) {
    const w = await workspaceWithMember(label);
    const ws = w.owner.id;
    const pipeline = await createPipeline(ws, 'Sales');
    await createStage(ws, pipeline.id, { name: 'New' });
    return { w, ws };
  }

  const file = (tag: string) => [
    { 'contact.email': `ana-${tag}@acme.test`, 'contact.firstName': 'Ana', 'company.name': `Acme ${tag}`, 'company.domain': `acme-${tag}.test`, 'deal.name': `Renewal ${tag}`, 'deal.amount': '1200' },
    { 'contact.email': `bo-${tag}@acme.test`, 'contact.firstName': 'Bo', 'company.name': `Acme ${tag}`, 'company.domain': `acme-${tag}.test`, 'deal.name': `Renewal ${tag}` },
    { 'contact.email': `cy-${tag}@beta.test`, 'company.name': `Beta ${tag}` },
    { 'company.name': '', 'deal.amount': 'abc', 'contact.email': 'not-an-email' },
  ];

  it('crea y asocia los tres objetos, sin duplicar la empresa repetida, y deja un import por objeto en el historial', async () => {
    const s = await setup('multi-route');
    const tag = 'mr';
    const res = await importAs(asOwner(s.w.owner), { rows: file(tag), source: { fileName: 'all.csv', headers: ['a'], rows: [['1'], ['2'], ['3'], ['4']] } });
    expect(res.status).toBe(200);
    const out = res.body!;
    expect(out.objects.companies).toMatchObject({ created: 2 });
    expect(out.objects.contacts).toMatchObject({ created: 3 });
    expect(out.objects.deals).toMatchObject({ created: 1 });
    expect(out.total).toBe(4);
    // La fila 4: el deal sin nombre y el email inválido, con su objeto y su número de fila.
    expect(out.errors.some((e) => e.startsWith('Row 4: Deal: '))).toBe(true);
    expect(out.errors.some((e) => e.startsWith('Row 4: Contact: '))).toBe(true);

    const db = getDb();
    const companies = (await db.prepare('SELECT id, name FROM crm_companies WHERE user_id = ? ORDER BY name').all(s.ws)) as Array<{ id: string; name: string }>;
    expect(companies.map((c) => c.name)).toEqual([`Acme ${tag}`, `Beta ${tag}`]);
    const acme = companies[0].id;
    const contacts = (await db.prepare('SELECT email, company_id FROM crm_contacts WHERE user_id = ? ORDER BY email').all(s.ws)) as Array<{ email: string; company_id: string | null }>;
    expect(contacts).toEqual([
      { email: `ana-${tag}@acme.test`, company_id: acme },
      { email: `bo-${tag}@acme.test`, company_id: acme },
      { email: `cy-${tag}@beta.test`, company_id: companies[1].id },
    ]);
    const deal = (await db.prepare('SELECT id, amount FROM crm_deals WHERE user_id = ?').get(s.ws)) as { id: string; amount: number };
    expect(deal.amount).toBe(1200);
    const dealCompanies = (await db.prepare('SELECT company_id FROM crm_deal_companies WHERE deal_id = ?').all(deal.id)) as Array<{ company_id: string }>;
    expect(dealCompanies.map((r) => r.company_id)).toEqual([acme]);
    const dealContacts = (await db
      .prepare('SELECT c.email FROM crm_deal_contacts dc JOIN crm_contacts c ON c.id = dc.contact_id WHERE dc.deal_id = ? ORDER BY c.email')
      .all(deal.id)) as Array<{ email: string }>;
    expect(dealContacts.map((r) => r.email)).toEqual([`ana-${tag}@acme.test`, `bo-${tag}@acme.test`]);
    const history = (await db.prepare("SELECT entity, file_name FROM crm_imports WHERE user_id = ? ORDER BY entity").all(s.ws)) as Array<{ entity: string; file_name: string }>;
    expect(history).toEqual([
      { entity: 'companies', file_name: 'all.csv' },
      { entity: 'contacts', file_name: 'all.csv' },
      { entity: 'deals', file_name: 'all.csv' },
    ]);

    // Otra vez el mismo archivo en "saltear": nada nuevo; una empresa ya guardada solo por nombre no se duplica.
    const again = await importAs(asOwner(s.w.owner), { rows: file(tag) });
    expect(again.body!.objects.companies).toMatchObject({ created: 0, skipped: 2 });
    expect(again.body!.objects.contacts).toMatchObject({ created: 0, skipped: 3 });
  });

  it('los tickets de cada fila quedan con la empresa y el contacto de su fila', async () => {
    const s = await setup('multi-tickets');
    const res = await importAs(asOwner(s.w.owner), {
      rows: [
        { 'contact.email': 'tk-ana@acme.test', 'company.name': 'Acme TK', 'company.domain': 'acme-tk.test', 'ticket.name': 'Login broken', 'ticket.priority': 'High' },
        { 'contact.email': 'tk-bo@acme.test', 'company.domain': 'acme-tk.test', 'ticket.name': 'Login broken' },
      ],
    });
    expect(res.status).toBe(200);
    expect(res.body!.objects.tickets).toMatchObject({ created: 2 });
    const db = getDb();
    const acme = (await db.prepare("SELECT id FROM crm_companies WHERE user_id = ? AND domain = 'acme-tk.test'").get(s.ws)) as { id: string };
    const tickets = (await db
      .prepare('SELECT t.company_id, c.email FROM crm_tickets t JOIN crm_contacts c ON c.id = t.contact_id WHERE t.user_id = ? ORDER BY c.email')
      .all(s.ws)) as Array<{ company_id: string; email: string }>;
    expect(tickets).toEqual([
      { company_id: acme.id, email: 'tk-ana@acme.test' },
      { company_id: acme.id, email: 'tk-bo@acme.test' },
    ]);
  });

  it('anónimo no entra, otro workspace no toca nada, un archivo sin columnas de ningún objeto es inválido, y sin clave de match', async () => {
    const s = await setup('multi-access');
    expect((await importAs(null, { rows: file('x') })).status).toBe(401);
    const other = await importAs(asOwner(s.w.stranger), { rows: file('st') });
    expect(other.status).toBe(200);
    expect(((await getDb().prepare('SELECT COUNT(*) AS c FROM crm_companies WHERE user_id = ?').get(s.ws)) as { c: number }).c).toBe(0);
    expect((await importAs(asOwner(s.w.owner), { rows: [{ email: 'a@b.test' }] })).status).toBe(400);
    expect((await importAs(asOwner(s.w.owner), { rows: file('m'), matchField: 'tier' })).status).toBe(400);
  });

  it('un miembro con "mine" no actualiza ni vincula una empresa que no ve', async () => {
    const s = await setup('multi-scope');
    await setMemberVisibility(s.ws, 'mine');
    const hiddenCo = await createCompany(s.ws, { name: 'Hidden Co', domain: 'hidden.test', ownerId: s.ws });
    const res = await importAs(asMember(s.w.owner, s.w.member), {
      mode: 'update',
      rows: [{ 'contact.email': 'mem@hidden.test', 'company.name': 'Hidden Co', 'company.domain': 'hidden.test', 'company.industry': 'Leak' }],
    });
    expect(res.status).toBe(200);
    const hidden = (await getDb().prepare('SELECT industry FROM crm_companies WHERE id = ?').get(hiddenCo.id)) as { industry: string | null };
    expect(hidden.industry).not.toBe('Leak');
    const contact = (await getDb().prepare("SELECT company_id FROM crm_contacts WHERE user_id = ? AND email = 'mem@hidden.test'").get(s.ws)) as { company_id: string | null };
    expect(contact.company_id).not.toBe(hiddenCo.id);
  });
});
