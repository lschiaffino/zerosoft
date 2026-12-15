import { describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { createContact, createCustomField, createList, getContact } from '@/lib/crm';
import { addMember, createTeam } from '@/lib/teams';
import { setMemberVisibility } from '@/lib/crm-visibility';
import { MEMBER_SUBJECT, setFieldPermissions } from '@/lib/crm-field-perms';
import { createApiKey } from '@/lib/api-auth';
import { builtInProperties, humanLabel } from '@/lib/crm-api-properties';
import { API_ENDPOINTS } from '@/lib/api-docs';
import { buildOpenApiSpec } from '@/lib/openapi';
import { makeUser } from './helpers';

const contactsBatch = await import('@/app/api/v1/crm/contacts/batch/route');
const companiesBatch = await import('@/app/api/v1/crm/companies/batch/route');
const propertiesRoute = await import('@/app/api/v1/crm/properties/route');
const ownersRoute = await import('@/app/api/v1/crm/owners/route');
const listsRoute = await import('@/app/api/v1/crm/lists/route');
const listRoute = await import('@/lib/routes/v1/crm/lists/[id]/route');
const membersRoute = await import('@/lib/routes/v1/crm/lists/[id]/members/route');

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const send = (url: string, method: string, body: unknown, key: string) =>
  new NextRequest(url, {
    method,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  }) as never;
const get = (url: string, key: string) => new NextRequest(url, { headers: { authorization: `Bearer ${key}` } }) as never;

type BatchJson = {
  action: string;
  succeeded: number;
  failed: number;
  results: Array<{ index: number; status: number; id?: string; record?: Record<string, unknown>; error?: { code: string } }>;
};

async function batch(route: typeof contactsBatch, obj: string, body: unknown, key: string) {
  const res = await route.POST(send(`http://x/api/v1/crm/${obj}/batch`, 'POST', body, key));
  return { status: res.status, json: (await res.json()) as BatchJson };
}

async function workspace() {
  const owner = await makeUser('bt-own');
  const member = await makeUser('bt-mem');
  const team = await createTeam(owner.id, 'Sales');
  await addMember(team.id, member.id, 'member');
  const ownerKey = (await createApiKey(owner.id, 'owner')).key;
  const memberKey = (await createApiKey(owner.id, 'member', member.id)).key;
  const readKey = (await createApiKey(owner.id, 'read', owner.id, ['crm:read'])).key;
  return { owner, member, ownerKey, memberKey, readKey };
}

describe('API v1: endpoints por lote', () => {
  it('crea, edita, lee y borra contactos en una llamada', async () => {
    const w = await workspace();
    const created = await batch(
      contactsBatch,
      'contacts',
      { action: 'create', inputs: [{ firstName: 'Ana', email: `ana-${w.owner.id}@acme.io` }, { firstName: 'Bruno', email: `bruno-${w.owner.id}@acme.io` }] },
      w.ownerKey,
    );
    expect(created.status).toBe(200);
    expect(created.json).toMatchObject({ action: 'create', succeeded: 2, failed: 0 });
    expect(created.json.results.map((r) => r.status)).toEqual([201, 201]);
    const [a, b] = created.json.results.map((r) => r.id!);
    expect(created.json.results[0].record).toMatchObject({ id: a, first_name: 'Ana' });

    const updated = await batch(contactsBatch, 'contacts', { action: 'update', inputs: [{ id: a, lifecycleStage: 'customer' }, { id: b, jobTitle: 'CTO' }] }, w.ownerKey);
    expect(updated.json.succeeded).toBe(2);
    expect((await getContact(w.owner.id, a))!.contact.lifecycle_stage).toBe('customer');
    expect((await getContact(w.owner.id, b))!.contact.job_title).toBe('CTO');

    const read = await batch(contactsBatch, 'contacts', { action: 'read', inputs: [{ id: a }, { id: 'missing' }] }, w.readKey);
    expect(read.status).toBe(207);
    expect(read.json).toMatchObject({ succeeded: 1, failed: 1 });
    expect(read.json.results[0]).toMatchObject({ index: 0, status: 200, id: a });
    expect(read.json.results[1]).toMatchObject({ index: 1, status: 404, id: 'missing', error: { code: 'not_found' } });

    const deleted = await batch(contactsBatch, 'contacts', { action: 'delete', inputs: [{ id: a }, { id: b }] }, w.ownerKey);
    expect(deleted.json.results.map((r) => r.status)).toEqual([204, 204]);
    expect(await getContact(w.owner.id, a)).toBeNull();
  });

  it('una entrada que falla no frena a las demás y cada una trae su error', async () => {
    const w = await workspace();
    const res = await batch(
      companiesBatch,
      'companies',
      { action: 'create', inputs: [{ name: 'Acme' }, { employees: 'many' }, { name: 'Initech' }] },
      w.ownerKey,
    );
    expect(res.status).toBe(207);
    expect(res.json.results.map((r) => r.status)).toEqual([201, 400, 201]);
    expect(res.json.results[1].error?.code).toBeTruthy();
    const noId = await batch(companiesBatch, 'companies', { action: 'update', inputs: [{ name: 'x' }] }, w.ownerKey);
    expect(noId.json.results[0]).toMatchObject({ status: 400, error: { code: 'invalid_input' } });
  });

  it('respeta scopes, visibilidad y el tope de 100', async () => {
    const w = await workspace();
    await setMemberVisibility(w.owner.id, 'mine');
    const mine = await createContact(w.owner.id, { firstName: 'Mine', ownerId: w.member.id });
    const other = await createContact(w.owner.id, { firstName: 'Other', ownerId: w.owner.id });

    // Una key de solo lectura no escribe por lote.
    const denied = await batch(contactsBatch, 'contacts', { action: 'delete', inputs: [{ id: mine.id }] }, w.readKey);
    expect(denied.status).toBe(403);
    expect((denied.json as unknown as { error: { code: string } }).error.code).toBe('insufficient_scope');

    // El miembro ve solo lo suyo: el registro ajeno sale como no encontrado y no se toca.
    const res = await batch(contactsBatch, 'contacts', { action: 'update', inputs: [{ id: mine.id, jobTitle: 'A' }, { id: other.id, jobTitle: 'B' }] }, w.memberKey);
    expect(res.json.results.map((r) => r.status)).toEqual([200, 404]);
    expect((await getContact(w.owner.id, other.id))!.contact.job_title).not.toBe('B');

    const tooMany = await batch(contactsBatch, 'contacts', { action: 'read', inputs: Array.from({ length: 101 }, (_, i) => ({ id: `c${i}` })) }, w.ownerKey);
    expect(tooMany.status).toBe(400);
    expect((tooMany.json as unknown as { error: { code: string } }).error.code).toBe('too_many_inputs');
    const bad = await batch(contactsBatch, 'contacts', { action: 'merge', inputs: [{}] }, w.ownerKey);
    expect(bad.status).toBe(400);
  });
});

describe('API v1: propiedades y owners', () => {
  it('lista las de fábrica y las propias, sin las ocultas para la key', async () => {
    const w = await workspace();
    const plan = await createCustomField(w.owner.id, { entity: 'contacts', name: 'plan', label: 'Plan', type: 'select', options: ['Free', 'Pro'] });
    const secret = await createCustomField(w.owner.id, { entity: 'contacts', name: 'secret', label: 'Secret', type: 'text' });
    const locked = await createCustomField(w.owner.id, { entity: 'contacts', name: 'locked', label: 'Locked', type: 'text' });
    await setFieldPermissions(w.owner.id, secret.id, [{ subject: MEMBER_SUBJECT, access: 'hidden' }]);
    await setFieldPermissions(w.owner.id, locked.id, [{ subject: MEMBER_SUBJECT, access: 'read' }]);
    void plan;

    type Props = { properties: Array<{ field: string; builtIn: boolean; readOnly: boolean; options?: string[]; type: string }> };
    const asOwner = (await (await propertiesRoute.GET(get('http://x/api/v1/crm/properties?object=contacts', w.ownerKey))).json()) as Props;
    const fields = asOwner.properties.map((p) => p.field);
    expect(fields).toEqual(expect.arrayContaining(['firstName', 'email', 'ownerId', 'custom.plan', 'custom.secret', 'custom.locked']));
    expect(fields).not.toContain('custom');
    expect(asOwner.properties.find((p) => p.field === 'custom.plan')).toMatchObject({ builtIn: false, type: 'select', options: ['Free', 'Pro'] });

    const asMember = (await (await propertiesRoute.GET(get('http://x/api/v1/crm/properties?object=contacts', w.memberKey))).json()) as Props;
    expect(asMember.properties.map((p) => p.field)).not.toContain('custom.secret');
    expect(asMember.properties.find((p) => p.field === 'custom.locked')?.readOnly).toBe(true);

    expect((await propertiesRoute.GET(get('http://x/api/v1/crm/properties?object=widgets', w.ownerKey))).status).toBe(400);
  });

  it('crea una propiedad propia con las reglas de Settings › Data', async () => {
    const w = await workspace();
    const post = (body: unknown, key: string) => propertiesRoute.POST(send('http://x/api/v1/crm/properties', 'POST', body, key));
    const res = await post({ object: 'deals', name: 'region', label: 'Region', type: 'select', options: ['North', 'South'], group: 'Geo' }, w.memberKey);
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ field: 'custom.region', type: 'select', options: ['North', 'South'], group: 'Geo', readOnly: false });
    expect((await post({ object: 'deals', name: 'region', label: 'Again', type: 'text' }, w.ownerKey)).status).toBe(409);
    expect((await post({ object: 'deals', name: 'code', label: 'Code', type: 'text', isUnique: true }, w.memberKey)).status).toBe(403);
    expect((await post({ object: 'deals', name: 'code', label: 'Code', type: 'text', isUnique: true }, w.ownerKey)).status).toBe(201);
    expect((await post({ object: 'deals', name: 'calc', label: 'Calc', type: 'number', calc: { op: 'add' } }, w.ownerKey)).status).toBe(400);
    expect((await post({ object: 'tickets', name: 'x', label: 'X', type: 'text' }, w.ownerKey)).status).toBe(400);
    expect((await post({ object: 'deals', name: 'x', label: 'X', type: 'text' }, w.readKey)).status).toBe(403);
    // Y sale en el listado.
    const list = (await (await propertiesRoute.GET(get('http://x/api/v1/crm/properties?object=deals', w.ownerKey))).json()) as { properties: Array<{ field: string }> };
    expect(list.properties.map((p) => p.field)).toEqual(expect.arrayContaining(['custom.region', 'custom.code']));
  });

  it('las de fábrica salen del esquema del alta', () => {
    const deals = builtInProperties('deals');
    expect(deals.find((p) => p.name === 'pipelineId')).toMatchObject({ required: true, builtIn: true });
    expect(deals.find((p) => p.name === 'contactIds')?.type).toBe('string[]');
    const companies = builtInProperties('companies');
    expect(companies.find((p) => p.name === 'companyType')?.options).toEqual(expect.arrayContaining(['prospect', 'partner']));
    expect(companies.find((p) => p.name === 'employees')).toMatchObject({ type: 'integer', nullable: true });
    expect(humanLabel('linkedinUrl')).toBe('Linkedin URL');
    expect(humanLabel('companyIds')).toBe('Company IDs');
  });

  it('owners: el dueño y los miembros, filtrables por email', async () => {
    const w = await workspace();
    type Owners = { owners: Array<{ id: string; email: string }> };
    const all = (await (await ownersRoute.GET(get('http://x/api/v1/crm/owners', w.memberKey))).json()) as Owners;
    expect(all.owners.map((o) => o.id).sort()).toEqual([w.owner.id, w.member.id].sort());
    const one = (await (await ownersRoute.GET(get(`http://x/api/v1/crm/owners?email=${encodeURIComponent(w.member.email.toUpperCase())}`, w.ownerKey))).json()) as Owners;
    expect(one.owners.map((o) => o.id)).toEqual([w.member.id]);
  });
});

describe('API v1: listas', () => {
  it('crea una lista, suma y saca contactos, y la lee', async () => {
    const w = await workspace();
    await setMemberVisibility(w.owner.id, 'mine');
    const mine = await createContact(w.owner.id, { firstName: 'Mine', ownerId: w.member.id });
    const other = await createContact(w.owner.id, { firstName: 'Other', ownerId: w.owner.id });

    const created = await listsRoute.POST(send('http://x/api/v1/crm/lists', 'POST', { name: 'Static list', kind: 'static' }, w.memberKey));
    expect(created.status).toBe(201);
    const list = (await created.json()) as { id: string; kind: string };
    expect(list.kind).toBe('static');

    // El contacto ajeno no entra por la key del miembro.
    const add = await membersRoute.POST(send(`http://x/api/v1/crm/lists/${list.id}/members`, 'POST', { contactIds: [mine.id, other.id] }, w.memberKey), ctx(list.id));
    expect(await add.json()).toEqual({ changed: 1 });

    const detail = (await (await listRoute.GET(get(`http://x/api/v1/crm/lists/${list.id}`, w.ownerKey), ctx(list.id))).json()) as {
      memberCount: number;
      members: Array<{ id: string; user_id?: string }>;
    };
    expect(detail.memberCount).toBe(1);
    expect(detail.members.map((m) => m.id)).toEqual([mine.id]);
    expect(detail.members[0].user_id).toBeUndefined();

    const lists = (await (await listsRoute.GET(get('http://x/api/v1/crm/lists', w.ownerKey))).json()) as { lists: Array<{ id: string; memberCount: number }> };
    expect(lists.lists.find((l) => l.id === list.id)?.memberCount).toBe(1);

    const remove = await membersRoute.POST(send(`http://x/api/v1/crm/lists/${list.id}/members`, 'POST', { action: 'remove', contactIds: [mine.id] }, w.ownerKey), ctx(list.id));
    expect(await remove.json()).toEqual({ changed: 1 });

    const renamed = await listRoute.PATCH(send(`http://x/api/v1/crm/lists/${list.id}`, 'PATCH', { name: 'Renamed' }, w.ownerKey), ctx(list.id));
    expect(((await renamed.json()) as { name: string }).name).toBe('Renamed');
    expect((await listRoute.DELETE(send(`http://x/api/v1/crm/lists/${list.id}`, 'DELETE', undefined, w.ownerKey), ctx(list.id))).status).toBe(204);
    expect((await listRoute.GET(get(`http://x/api/v1/crm/lists/${list.id}`, w.ownerKey), ctx(list.id))).status).toBe(404);
  });

  it('una lista dinámica no acepta miembros a mano y una ajena no existe', async () => {
    const w = await workspace();
    const dyn = await createList(w.owner.id, { name: 'Dynamic', kind: 'dynamic', filter: { rules: [] } as never });
    const c = await createContact(w.owner.id, { firstName: 'C' });
    const res = await membersRoute.POST(send(`http://x/api/v1/crm/lists/${dyn.id}/members`, 'POST', { contactIds: [c.id] }, w.ownerKey), ctx(dyn.id));
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe('list_is_dynamic');

    const stranger = await workspace();
    expect((await listRoute.GET(get(`http://x/api/v1/crm/lists/${dyn.id}`, stranger.ownerKey), ctx(dyn.id))).status).toBe(404);
    expect((await listsRoute.POST(send('http://x/api/v1/crm/lists', 'POST', { name: 'x' }, w.readKey))).status).toBe(403);
  });
});

describe('API v1: documentación', () => {
  it('los endpoints nuevos están en /docs y en la spec OpenAPI', () => {
    const ids = new Set(API_ENDPOINTS.map((e) => e.id));
    for (const id of ['contacts-batch', 'companies-batch', 'deals-batch', 'leads-batch', 'lists-list', 'lists-members', 'properties-list', 'owners-list']) {
      expect(ids.has(id)).toBe(true);
    }
    const spec = buildOpenApiSpec() as { paths: Record<string, Record<string, unknown>> };
    expect(spec.paths['/api/v1/crm/contacts/batch']?.post).toBeTruthy();
    expect(spec.paths['/api/v1/crm/lists/{id}/members']?.post).toBeTruthy();
    expect(spec.paths['/api/v1/crm/properties']?.get).toBeTruthy();
    expect(spec.paths['/api/v1/crm/owners']?.get).toBeTruthy();
  });
});
