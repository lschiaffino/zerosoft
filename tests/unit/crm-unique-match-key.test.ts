/**
 * CRM: una propiedad de valor único como clave para encontrar registros
 * (el "unique identifier" del import de HubSpot y el idProperty de su API).
 * Import de contactos, empresas y deals con matchField (texto y número, sin
 * distinguir mayúsculas; el Record ID gana; sin valor, la clave de siempre),
 * la ruta (propiedad no única u oculta: 400), y el lote de la API v1 con
 * idProperty (read, update, delete y upsert; visibilidad de la key; propiedad
 * oculta). Datos inventados.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import {
  MAX_UNIQUE_PER_OBJECT,
  createCompany,
  createContact,
  createCustomField,
  createDeal,
  createPipeline,
  createStage,
  getContact,
  updateCustomField,
} from '@/lib/crm';
import { importCompanies, importContacts, importDeals } from '@/lib/crm-import';
import { findByUniqueValue } from '@/lib/crm-unique';
import { MEMBER_SUBJECT, setFieldPermissions } from '@/lib/crm-field-perms';
import { createApiKey } from '@/lib/api-auth';
import { addMember, createTeam } from '@/lib/teams';
import { getDb } from '@/lib/db';
import type { SessionUser } from '@/lib/session';
import { asMember, asOwner } from './access-helpers';
import { makeUser } from './helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({
  ...((await orig()) as object),
  getCurrentUser: async () => session.user,
}));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

const importRoute = await import('@/app/api/crm/import/route');
const contactsBatch = await import('@/app/api/v1/crm/contacts/batch/route');
const dealsBatch = await import('@/app/api/v1/crm/deals/batch/route');

beforeEach(() => {
  session.user = null;
});

async function customOf(table: string, id: string): Promise<Record<string, unknown>> {
  const row = (await getDb().prepare(`SELECT custom FROM ${table} WHERE id = ?`).get(id)) as { custom: string };
  return JSON.parse(row.custom || '{}') as Record<string, unknown>;
}

async function countRows(table: string, userId: string): Promise<number> {
  return ((await getDb().prepare(`SELECT COUNT(*) AS c FROM ${table} WHERE user_id = ?`).get(userId)) as { c: number }).c;
}

describe('import con una propiedad única como clave', () => {
  it('contactos: encuentra por el valor (sin mayúsculas) y le cambia el email; sin clave, el valor repetido es un error', async () => {
    const u = await makeUser('umk-c');
    await createCustomField(u.id, { entity: 'contacts', name: 'customer_id', label: 'Customer ID', type: 'text', isUnique: true });
    const ana = await createContact(u.id, { firstName: 'Ana', email: 'ana@old.test', custom: { customer_id: 'C-100' } });
    const before = await countRows('crm_contacts', u.id);

    const res = await importContacts(u.id, [{ email: 'ana@new.test', jobTitle: 'CFO', custom: { customer_id: ' c-100 ' } }], 'update', { matchField: 'customer_id' });
    expect(res).toMatchObject({ created: 0, updated: 1 });
    const after = (await getContact(u.id, ana.id))!.contact;
    expect(after.email).toBe('ana@new.test');
    expect(after.job_title).toBe('CFO');
    expect(await countRows('crm_contacts', u.id)).toBe(before);

    // Sin elegir la clave, va por email (que no existe): el alta choca con el valor único.
    const plain = await importContacts(u.id, [{ email: 'other@new.test', custom: { customer_id: 'C-100' } }], 'update');
    expect(plain.created).toBe(0);
    expect(plain.errors.join(' ')).toMatch(/customer_id|unique|already/i);

    // Una fila sin ese valor sigue por email.
    const byEmail = await importContacts(u.id, [{ email: 'ana@new.test', jobTitle: 'CEO' }], 'update', { matchField: 'customer_id' });
    expect(byEmail.updated).toBe(1);
    expect((await getContact(u.id, ana.id))!.contact.job_title).toBe('CEO');

    // Un valor que nadie tiene crea el contacto con ese valor.
    const fresh = await importContacts(u.id, [{ email: 'bo@new.test', custom: { customer_id: 'C-200' } }], 'update', { matchField: 'customer_id' });
    expect(fresh.created).toBe(1);

    // "Saltear": encontrado por la clave, no se toca.
    const skipped = await importContacts(u.id, [{ email: 'x@new.test', jobTitle: 'X', custom: { customer_id: 'C-100' } }], 'skip', { matchField: 'customer_id' });
    expect(skipped).toMatchObject({ skipped: 1, updated: 0, created: 0 });
  });

  it('el Record ID gana sobre la clave', async () => {
    const u = await makeUser('umk-rid');
    await createCustomField(u.id, { entity: 'contacts', name: 'customer_id', label: 'Customer ID', type: 'text', isUnique: true });
    const a = await createContact(u.id, { firstName: 'A', custom: { customer_id: 'A-1' } });
    const b = await createContact(u.id, { firstName: 'B' });
    const res = await importContacts(u.id, [{ recordId: b.id, jobTitle: 'Picked by id', custom: { customer_id: 'A-1' } }], 'update', { matchField: 'customer_id' });
    // Va a B por su Record ID; el valor ya es de A, así que la fila no entra.
    expect(res.updated).toBe(0);
    expect((await getContact(u.id, a.id))!.contact.job_title ?? '').not.toBe('Picked by id');
  });

  it('empresas: propiedad numérica, "1001" encuentra 1001', async () => {
    const u = await makeUser('umk-co');
    await createCustomField(u.id, { entity: 'companies', name: 'erp_id', label: 'ERP id', type: 'number', isUnique: true });
    const acme = await createCompany(u.id, { name: 'Acme', custom: { erp_id: 1001 } });
    const res = await importCompanies(u.id, [{ name: 'Acme Corp', custom: { erp_id: '1001' } }], 'update', { matchField: 'erp_id' });
    expect(res).toMatchObject({ created: 0, updated: 1 });
    const row = (await getDb().prepare('SELECT name FROM crm_companies WHERE id = ?').get(acme.id)) as { name: string };
    expect(row.name).toBe('Acme Corp');
    expect(await customOf('crm_companies', acme.id)).toMatchObject({ erp_id: 1001 });
  });

  it('deals: por la clave, también en "saltear"', async () => {
    const u = await makeUser('umk-d');
    const p = await createPipeline(u.id, 'Sales');
    const s = (await createStage(u.id, p.id, { name: 'New' }))!;
    await createCustomField(u.id, { entity: 'deals', name: 'deal_ref', label: 'Deal ref', type: 'text', isUnique: true });
    const created = await createDeal(u.id, { name: 'Old name', pipelineId: p.id, stageId: s.id, custom: { deal_ref: 'D-9' } });
    if (!created.ok) throw new Error('setup');
    const deal = created.deal;
    const res = await importDeals(u.id, [{ name: 'Renamed', amount: '500', custom: { deal_ref: 'd-9' } }], 'update', { matchField: 'deal_ref' });
    expect(res).toMatchObject({ created: 0, updated: 1 });
    const row = (await getDb().prepare('SELECT name, amount FROM crm_deals WHERE id = ?').get(deal.id)) as { name: string; amount: number };
    expect(row).toMatchObject({ name: 'Renamed', amount: 500 });
    const skipped = await importDeals(u.id, [{ name: 'Again', custom: { deal_ref: 'D-9' } }], 'skip', { matchField: 'deal_ref' });
    expect(skipped).toMatchObject({ skipped: 1, created: 0 });
  });

  it('con alcance solo encuentra lo que ese filtro deja ver', async () => {
    const owner = await makeUser('umk-vis');
    const member = await makeUser('umk-vis-m');
    await createCustomField(owner.id, { entity: 'contacts', name: 'customer_id', label: 'Customer ID', type: 'text', isUnique: true });
    await createContact(owner.id, { firstName: 'Hidden', ownerId: owner.id, custom: { customer_id: 'H-1' } });
    const scoped = await findByUniqueValue(owner.id, 'contacts', { name: 'customer_id', type: 'text' }, 'H-1', {
      scope: { sql: 'owner_id = ?', args: [member.id] },
    });
    expect(scoped).toBeNull();
    expect(await findByUniqueValue(owner.id, 'contacts', { name: 'customer_id', type: 'text' }, 'h-1')).not.toBeNull();
    // Un campo que no es de los tipos únicos no busca nada.
    expect(await findByUniqueValue(owner.id, 'contacts', { name: 'customer_id', type: 'date' }, 'H-1')).toBeNull();
  });
});

describe('ruta del import: matchField', () => {
  const post = (body: unknown) =>
    importRoute.POST(new NextRequest('http://x/api/crm/import', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }));

  it('acepta una propiedad única que la persona edita; rechaza otra, una oculta y los tickets', async () => {
    const owner = await makeUser('umk-route');
    const member = await makeUser('umk-route-m');
    const team = await createTeam(owner.id, 'T');
    await addMember(team.id, member.id, 'member');
    await createCustomField(owner.id, { entity: 'contacts', name: 'customer_id', label: 'Customer ID', type: 'text', isUnique: true });
    await createCustomField(owner.id, { entity: 'contacts', name: 'nickname', label: 'Nickname', type: 'text' });
    const locked = await createCustomField(owner.id, { entity: 'contacts', name: 'erp_code', label: 'ERP code', type: 'text', isUnique: true });
    await setFieldPermissions(owner.id, locked.id, [{ subject: MEMBER_SUBJECT, access: 'read' }]);
    const c = await createContact(owner.id, { firstName: 'Zoe', custom: { customer_id: 'Z-1' } });

    session.user = asOwner(owner);
    const ok = await post({ entity: 'contacts', mode: 'update', matchField: 'customer_id', rows: [{ 'custom.customer_id': 'z-1', jobTitle: 'Head of ops' }] });
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ updated: 1, created: 0 });
    expect((await getContact(owner.id, c.id))!.contact.job_title).toBe('Head of ops');

    const notUnique = await post({ entity: 'contacts', mode: 'update', matchField: 'nickname', rows: [{ email: 'a@x.test' }] });
    expect(notUnique.status).toBe(400);
    expect(await notUnique.json()).toEqual({ error: 'invalid_match_field' });
    expect((await post({ entity: 'tickets', mode: 'update', matchField: 'customer_id', rows: [{ name: 'T' }] })).status).toBe(400);

    // Para un miembro que no edita erp_code, no sirve de clave.
    session.user = asMember(owner, member);
    const hidden = await post({ entity: 'contacts', mode: 'update', matchField: 'erp_code', rows: [{ email: 'b@x.test' }] });
    expect(hidden.status).toBe(400);
  });
});

describe('API v1 por lote con idProperty', () => {
  type BatchJson = { results: Array<{ index: number; status: number; id?: string; record?: Record<string, unknown>; error?: { code: string } }>; succeeded: number; failed: number };
  const call = async (route: typeof contactsBatch, obj: string, body: unknown, key: string) => {
    const res = await route.POST(
      new NextRequest(`http://x/api/v1/crm/${obj}/batch`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` }, body: JSON.stringify(body) }) as never,
    );
    return { status: res.status, json: (await res.json()) as BatchJson & { error?: { code: string } } };
  };

  it('upsert crea y después edita; read, update y delete por el valor; 404 si nadie lo tiene', async () => {
    const owner = await makeUser('umk-api');
    const key = (await createApiKey(owner.id, 'owner')).key;
    await createCustomField(owner.id, { entity: 'contacts', name: 'customer_id', label: 'Customer ID', type: 'text', isUnique: true });

    const first = await call(contactsBatch, 'contacts', { action: 'upsert', idProperty: 'customer_id', inputs: [{ id: 'K-1', firstName: 'Kim' }] }, key);
    expect(first.status).toBe(200);
    expect(first.json.results[0].status).toBe(201);
    const id = first.json.results[0].id!;
    expect(await customOf('crm_contacts', id)).toMatchObject({ customer_id: 'K-1' });

    const second = await call(contactsBatch, 'contacts', { action: 'upsert', idProperty: 'customer_id', inputs: [{ id: 'k-1', jobTitle: 'VP' }] }, key);
    expect(second.json.results[0]).toMatchObject({ status: 200, id });
    expect((await getContact(owner.id, id))!.contact.job_title).toBe('VP');

    const read = await call(contactsBatch, 'contacts', { action: 'read', idProperty: 'customer_id', inputs: [{ id: 'K-1' }, { id: 'nobody' }] }, key);
    expect(read.status).toBe(207);
    expect(read.json.results[0]).toMatchObject({ status: 200, id });
    expect(read.json.results[1]).toMatchObject({ status: 404, error: { code: 'not_found' } });

    const update = await call(contactsBatch, 'contacts', { action: 'update', idProperty: 'customer_id', inputs: [{ id: 'K-1', jobTitle: 'CTO' }] }, key);
    expect(update.json.results[0]).toMatchObject({ status: 200, id });
    expect((await getContact(owner.id, id))!.contact.job_title).toBe('CTO');

    const del = await call(contactsBatch, 'contacts', { action: 'delete', idProperty: 'customer_id', inputs: [{ id: 'K-1' }] }, key);
    expect(del.json.results[0].status).toBe(204);
    expect(await getContact(owner.id, id)).toBeNull();
  });

  it('número en deals; upsert sin idProperty, una propiedad no única o una oculta para la key: 400', async () => {
    const owner = await makeUser('umk-api2');
    const member = await makeUser('umk-api2-m');
    const team = await createTeam(owner.id, 'T');
    await addMember(team.id, member.id, 'member');
    const ownerKey = (await createApiKey(owner.id, 'owner')).key;
    const memberKey = (await createApiKey(owner.id, 'member', member.id)).key;
    const p = await createPipeline(owner.id, 'Sales');
    const s = (await createStage(owner.id, p.id, { name: 'New' }))!;
    await createCustomField(owner.id, { entity: 'deals', name: 'erp_no', label: 'ERP no', type: 'number', isUnique: true });
    await createCustomField(owner.id, { entity: 'deals', name: 'note_x', label: 'Note', type: 'text' });
    const created = await createDeal(owner.id, { name: 'Big one', pipelineId: p.id, stageId: s.id, custom: { erp_no: 77 } });
    if (!created.ok) throw new Error('setup');
    const deal = created.deal;

    const byNumber = await call(dealsBatch, 'deals', { action: 'read', idProperty: 'erp_no', inputs: [{ id: 77 }, { id: '77' }] }, ownerKey);
    expect(byNumber.json.results.map((r) => r.id)).toEqual([deal.id, deal.id]);

    expect((await call(dealsBatch, 'deals', { action: 'upsert', inputs: [{ id: '1' }] }, ownerKey)).status).toBe(400);
    const notUnique = await call(dealsBatch, 'deals', { action: 'read', idProperty: 'note_x', inputs: [{ id: 'a' }] }, ownerKey);
    expect(notUnique.status).toBe(400);
    expect(notUnique.json.error?.code).toBe('invalid_id_property');

    const field = (await getDb().prepare("SELECT id FROM crm_custom_fields WHERE user_id = ? AND name = 'erp_no'").get(owner.id)) as { id: string };
    await setFieldPermissions(owner.id, field.id, [{ subject: MEMBER_SUBJECT, access: 'hidden' }]);
    const hidden = await call(dealsBatch, 'deals', { action: 'read', idProperty: 'erp_no', inputs: [{ id: 77 }] }, memberKey);
    expect(hidden.status).toBe(400);
    expect(hidden.json.error?.code).toBe('invalid_id_property');
  });
});

describe('tope de propiedades únicas por objeto', () => {
  it('hasta 10 por objeto, como HubSpot; otro objeto tiene su propio tope', async () => {
    const u = await makeUser('umk-cap');
    for (let i = 0; i < MAX_UNIQUE_PER_OBJECT; i++) {
      await createCustomField(u.id, { entity: 'contacts', name: `key_${i}`, label: `Key ${i}`, type: 'text', isUnique: true });
    }
    await expect(createCustomField(u.id, { entity: 'contacts', name: 'key_extra', label: 'Extra', type: 'text', isUnique: true })).rejects.toMatchObject({
      code: 'too_many_unique',
    });
    // Sin la regla, el campo se crea igual; prenderla después choca con el tope.
    const plain = await createCustomField(u.id, { entity: 'contacts', name: 'key_plain', label: 'Plain', type: 'text' });
    await expect(updateCustomField(u.id, plain.id, { isUnique: true })).rejects.toMatchObject({ code: 'too_many_unique' });
    await expect(createCustomField(u.id, { entity: 'companies', name: 'key_co', label: 'Co', type: 'text', isUnique: true })).resolves.toMatchObject({ is_unique: 1 });
  });
});
