/**
 * Registro de auditoría del CRM, lo que faltaba contra HubSpot: ediciones en masa, fusiones,
 * borrados de un registro, cambios por la API (borrados y lotes) y cambios en los workflows.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createTranslator } from 'next-intl';
import type { UserRow } from '@/lib/db';
import { createContact, createCustomField } from '@/lib/crm';
import { createApiKey } from '@/lib/api-auth';
import { addMember, createTeam } from '@/lib/teams';
import enCrm from '@/messages/en/crm.json';
import { makeUser } from './helpers';

const session = vi.hoisted(() => ({ user: null as null | Record<string, unknown> }));
vi.mock('@/lib/session', async (orig) => ({
  ...((await orig()) as object),
  getCurrentUser: async () => session.user,
}));

const bulkRoute = await import('@/app/api/crm/contacts/bulk/route');
const mergeRoute = await import('@/app/api/crm/contacts/merge/route');
const contactRoute = await import('@/lib/routes/crm/contacts/[id]/route');
const apiContactRoute = await import('@/lib/routes/v1/crm/contacts/[id]/route');
const apiBatch = await import('@/app/api/v1/crm/contacts/batch/route');
const workflowsRoute = await import('@/app/api/crm/workflows/route');
const workflowRoute = await import('@/lib/routes/crm/workflows/[id]/route');
const toggleRoute = await import('@/lib/routes/crm/workflows/[id]/toggle/route');
const audit = await import('@/lib/crm-audit');
const describeLib = await import('@/lib/crm-audit-describe');

beforeEach(() => {
  session.user = null;
});

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const send = (url: string, method: string, body?: unknown, headers: Record<string, string> = {}) =>
  new NextRequest(url, {
    method,
    body: body === undefined ? undefined : JSON.stringify(body),
    headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.9', ...headers },
  }) as never;

function actAs(owner: UserRow, person: UserRow, role: 'owner' | 'admin' | 'member') {
  session.user =
    person.id === owner.id
      ? { ...owner, role: 'owner', apps: '*', caps: [], team: null }
      : { ...owner, actingUser: person, role, apps: '*', caps: [], team: null };
}

async function workspace(tag: string) {
  const owner = await makeUser(`aur-${tag}-own`);
  const admin = await makeUser(`aur-${tag}-adm`);
  const team = await createTeam(owner.id, 'Sales');
  await addMember(team.id, admin.id, 'admin');
  const ids: string[] = [];
  for (const name of ['Ana', 'Bruno', 'Carla']) ids.push((await createContact(owner.id, { firstName: name, lastName: tag, email: `${name.toLowerCase()}@${tag}.test` })).id);
  return { owner, admin, ids };
}

const t = (() => {
  const tr = createTranslator({ locale: 'en', messages: { crm: enCrm } as never, namespace: 'crm.audit' as never });
  return tr as unknown as (k: string, v?: Record<string, string | number>) => string;
})();

describe('ediciones en masa, fusiones y borrados de a uno', () => {
  it('editar una propiedad en masa queda con la propiedad y cuántos registros', async () => {
    const w = await workspace('bulk');
    await createCustomField(w.owner.id, { entity: 'contacts', name: 'plan', label: 'Plan', type: 'text' });
    actAs(w.owner, w.admin, 'admin');
    expect((await bulkRoute.POST(send('http://x/api/crm/contacts/bulk', 'POST', { action: 'set_property', ids: w.ids, field: 'ownerId', value: w.admin.id }))).status).toBe(200);
    expect((await bulkRoute.POST(send('http://x/api/crm/contacts/bulk', 'POST', { action: 'set_property', ids: w.ids.slice(0, 2), field: 'custom:plan', value: 'Pro' }))).status).toBe(200);
    expect((await bulkRoute.POST(send('http://x/api/crm/contacts/bulk', 'POST', { action: 'set_lifecycle', ids: w.ids.slice(0, 1), value: 'customer' }))).status).toBe(200);

    // Dos eventos en el mismo milisegundo pueden salir en cualquier orden: por cantidad, que es distinta.
    const rows = (await audit.listCrmAudit(w.owner.id, { action: 'records' })).sort((a, b) => (a.count ?? 0) - (b.count ?? 0));
    expect(rows.map((r) => [r.action, r.count, JSON.parse(r.meta).field, r.target])).toEqual([
      ['records.bulk_edited', 1, 'lifecycleStage', ''],
      ['records.bulk_edited', 2, 'custom:plan', 'Plan'],
      ['records.bulk_edited', 3, 'ownerId', ''],
    ]);
    expect(rows[0]).toMatchObject({ actor_id: w.admin.id, entity: 'contacts', ip: '203.0.113.9' });
    expect(rows.map((r) => describeLib.describeAudit(t, r))).toEqual([
      'Edited lifecycle stage on contacts in bulk',
      'Edited Plan on contacts in bulk',
      'Edited owner on contacts in bulk',
    ]);
  });

  it('una fusión dice cuál quedó y cuál se descartó; un borrado de a uno, el nombre', async () => {
    const w = await workspace('merge');
    actAs(w.owner, w.admin, 'admin');
    expect((await mergeRoute.POST(send('http://x/api/crm/contacts/merge', 'POST', { keepId: w.ids[0], dropId: w.ids[1] }))).status).toBe(200);
    expect((await contactRoute.DELETE(send(`http://x/api/crm/contacts/${w.ids[2]}`, 'DELETE'), ctx(w.ids[2]))).status).toBe(204);

    const [del, merged] = await audit.listCrmAudit(w.owner.id);
    expect(merged).toMatchObject({ action: 'records.merged', entity: 'contacts', count: 2, target: 'Ana merge', actor_id: w.admin.id });
    expect(JSON.parse(merged.meta)).toEqual({ dropped: 'Bruno merge' });
    expect(describeLib.describeAudit(t, merged)).toBe('Merged Bruno merge into the contact Ana merge');
    expect(del).toMatchObject({ action: 'delete.record', entity: 'contacts', count: 1, target: 'Carla merge', ip: '203.0.113.9' });
    expect(describeLib.describeAudit(t, del)).toBe('Deleted the contact Carla merge');
    // Lo que no se borró no se anota: un id que ya no existe da 404 y no deja fila.
    expect((await contactRoute.DELETE(send('http://x/api/crm/contacts/nope', 'DELETE'), ctx('nope'))).status).toBe(404);
    expect(await audit.listCrmAudit(w.owner.id, { action: 'delete' })).toHaveLength(1);
  });
});

describe('cambios por la API', () => {
  it('un borrado y un lote quedan a nombre de quien creó la key, marcados como de la API', async () => {
    const w = await workspace('api');
    const key = (await createApiKey(w.owner.id, 'sync', w.admin.id)).key;
    const auth = { authorization: `Bearer ${key}` };
    expect((await apiContactRoute.DELETE(send(`http://x/api/v1/crm/contacts/${w.ids[0]}`, 'DELETE', undefined, auth), ctx(w.ids[0]))).status).toBe(204);
    const created = await apiBatch.POST(
      send('http://x/api/v1/crm/contacts/batch', 'POST', { action: 'create', inputs: [{ firstName: 'Dora', email: `dora-${w.owner.id}@api.test` }, { firstName: 'Eva', email: `eva-${w.owner.id}@api.test` }] }, auth),
    );
    expect(created.status).toBe(200);
    // Leer no se anota; borrar por lote deja una fila por registro.
    await apiBatch.POST(send('http://x/api/v1/crm/contacts/batch', 'POST', { action: 'read', inputs: [{ id: w.ids[1] }] }, auth));
    await apiBatch.POST(send('http://x/api/v1/crm/contacts/batch', 'POST', { action: 'delete', inputs: [{ id: w.ids[1] }, { id: w.ids[2] }] }, auth));

    const rows = await audit.listCrmAudit(w.owner.id);
    expect(rows.map((r) => r.action)).toEqual(['delete.record', 'delete.record', 'records.api_batch', 'delete.record']);
    for (const r of rows) {
      expect(r.actor_id).toBe(w.admin.id);
      expect(JSON.parse(r.meta).source).toBe('api');
    }
    const batch = rows[2];
    expect(batch).toMatchObject({ entity: 'contacts', count: 2 });
    expect(describeLib.describeAudit(t, batch)).toBe('Ran a batch on contacts');
    expect(describeLib.auditDetails(t, batch)).toEqual(['Create', 'Through the API']);
    expect(rows[3].target).toBe('Ana api');
  });
});

describe('workflows', () => {
  it('crear, apagar, prender y borrar un workflow queda con su nombre', async () => {
    const w = await workspace('wf');
    actAs(w.owner, w.admin, 'admin');
    const res = await workflowsRoute.POST(send('http://x/api/crm/workflows', 'POST', { name: 'Welcome', triggers: [{ type: 'contact_created' }], actions: [{ type: 'notify_user', config: {} }] }));
    expect(res.status).toBe(201);
    const { id } = (await res.json()) as { id: string };
    expect((await toggleRoute.POST(send(`http://x/api/crm/workflows/${id}/toggle`, 'POST', { enabled: false }), ctx(id))).status).toBe(200);
    expect((await toggleRoute.POST(send(`http://x/api/crm/workflows/${id}/toggle`, 'POST', { enabled: true }), ctx(id))).status).toBe(200);
    expect((await workflowRoute.PATCH(send(`http://x/api/crm/workflows/${id}`, 'PATCH', { name: 'Welcome v2' }), ctx(id))).status).toBe(200);
    expect((await workflowRoute.DELETE(send(`http://x/api/crm/workflows/${id}`, 'DELETE'), ctx(id))).status).toBe(204);

    const rows = await audit.listCrmAudit(w.owner.id, { action: 'settings' });
    // Dos eventos en el mismo milisegundo pueden salir en cualquier orden: se comparan sin orden.
    expect(rows.map((r) => [r.action, r.target]).sort()).toEqual([
      ['settings.workflow_created', 'Welcome'],
      ['settings.workflow_deleted', 'Welcome v2'],
      ['settings.workflow_disabled', 'Welcome'],
      ['settings.workflow_enabled', 'Welcome'],
      ['settings.workflow_updated', 'Welcome v2'],
    ]);
    expect(describeLib.describeAudit(t, rows.find((r) => r.action === 'settings.workflow_disabled')!)).toBe('Turned off the workflow Welcome');
  });
});
