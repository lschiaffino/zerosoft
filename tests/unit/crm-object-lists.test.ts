/**
 * CRM: listas de empresas y de deals (como los segmentos de HubSpot). Estáticas
 * (agregar, sacar, ids ajenos o de otro objeto ignorados), dinámicas (reglas
 * del filtro avanzado del objeto, todas o cualquiera), "Miembro de la lista"
 * en el filtro de empresas y deals, el borrado, la fusión y la papelera, y las
 * rutas: anónimo, otro workspace, compañero que solo ve lo suyo y owner.
 * Datos inventados.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import {
  addListMembers,
  createCompany,
  createDeal,
  createList,
  createPipeline,
  createStage,
  deleteCompany,
  getList,
  listCompanies,
  listEntityOf,
  listLists,
  removeListMember,
  updateList,
} from '@/lib/crm';
import { mergeCompanies } from '@/lib/crm-company-merge';
import { listTrash, restoreTrash } from '@/lib/crm-trash';
import { setMemberVisibility } from '@/lib/crm-visibility';
import { listsForViewer } from '@/lib/crm-list-access';
import { sessionFieldViewer } from '@/lib/crm-field-perms';
import { listCreateSchema, listUpdateSchema } from '@/lib/crm-schema';
import type { SessionUser } from '@/lib/session';
import { getDb } from '@/lib/db';
import { makeUser } from './helpers';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({
  ...((await orig()) as object),
  getCurrentUser: async () => session.user,
}));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

const listsRoute = await import('@/app/api/crm/lists/route');
const listRoute = await import('@/lib/routes/crm/lists/[id]/route');
const membersRoute = await import('@/lib/routes/crm/lists/[id]/members/route');

beforeEach(() => {
  session.user = null;
});

const req = (url: string, method: string, body?: unknown) =>
  new NextRequest(url, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
const params = (id: string) => ({ params: Promise.resolve({ id }) });

async function pipelineWithStages(userId: string) {
  const p = await createPipeline(userId, 'Sales');
  const open = (await createStage(userId, p.id, { name: 'Open' }))!;
  const won = (await createStage(userId, p.id, { name: 'Won' }))!;
  await getDb().prepare('UPDATE crm_stages SET is_won = 1 WHERE id = ?').run(won.id);
  return { p, open, won };
}

async function deal(userId: string, pipelineId: string, stageId: string, name: string, amount: number, ownerId?: string) {
  const r = await createDeal(userId, { name, pipelineId, stageId, amount, ownerId });
  if (!r.ok) throw new Error(r.reason);
  return r.deal;
}

describe('objeto de una lista', () => {
  it('contactos, empresas, deals, tickets o leads; cualquier otro valor cuenta como contactos', () => {
    expect(listEntityOf({ entity: 'companies' })).toBe('companies');
    expect(listEntityOf({ entity: 'deals' })).toBe('deals');
    expect(listEntityOf({ entity: 'contacts' })).toBe('contacts');
    expect(listEntityOf({ entity: 'tickets' })).toBe('tickets');
    expect(listEntityOf({ entity: 'leads' })).toBe('leads');
    expect(listEntityOf({ entity: 'quotes' })).toBe('contacts');
  });

  it('el esquema acepta los cinco al crear, y al editar no cambia ni el objeto ni el tipo', () => {
    expect(listCreateSchema.safeParse({ name: 'A', entity: 'companies' }).success).toBe(true);
    expect(listCreateSchema.safeParse({ name: 'A', entity: 'deals' }).success).toBe(true);
    expect(listCreateSchema.safeParse({ name: 'A', entity: 'tickets' }).success).toBe(true);
    expect(listCreateSchema.safeParse({ name: 'A', entity: 'leads' }).success).toBe(true);
    expect(listCreateSchema.safeParse({ name: 'A', entity: 'quotes' }).success).toBe(false);
    const patch = listUpdateSchema.parse({ name: 'B', entity: 'deals', kind: 'dynamic' });
    expect(patch).toEqual({ name: 'B' });
  });
});

describe('listas estáticas de empresas y deals', () => {
  it('agrega solo registros del objeto y del workspace; saca; cuenta', async () => {
    const u = await makeUser('ol-static');
    const other = await makeUser('ol-static-other');
    const a = await createCompany(u.id, { name: 'Acme Norte' });
    const b = await createCompany(u.id, { name: 'Brisa Sur' });
    const foreign = await createCompany(other.id, { name: 'Ajena' });
    const { p, open } = await pipelineWithStages(u.id);
    const d = await deal(u.id, p.id, open.id, 'Renovación', 500);

    const list = await createList(u.id, { name: 'Cuentas objetivo', entity: 'companies', kind: 'static' });
    // Un deal y una empresa de otro workspace no entran en una lista de empresas.
    expect(await addListMembers(u.id, list.id, [a.id, b.id, d.id, foreign.id])).toBe(2);
    expect(await addListMembers(u.id, list.id, [a.id])).toBe(0);
    const detail = (await getList(u.id, list.id))!;
    expect(detail.companies.map((c) => c.name).sort()).toEqual(['Acme Norte', 'Brisa Sur']);
    expect(detail.members).toEqual([]);
    expect(detail.memberCount).toBe(2);
    expect((await listLists(u.id)).find((l) => l.id === list.id)?.memberCount).toBe(2);

    expect(await removeListMember(u.id, list.id, a.id)).toBe(true);
    expect(await removeListMember(u.id, list.id, a.id)).toBe(false);
    expect((await getList(u.id, list.id))!.memberCount).toBe(1);

    const deals = await createList(u.id, { name: 'Renovaciones', entity: 'deals', kind: 'static' });
    expect(await addListMembers(u.id, deals.id, [d.id, a.id])).toBe(1);
    const dd = (await getList(u.id, deals.id))!;
    expect(dd.deals.map((x) => [x.name, x.stage_name, x.pipeline_name])).toEqual([['Renovación', 'Open', 'Sales']]);

    // listLists por objeto: solo las de ese objeto.
    expect((await listLists(u.id, undefined, undefined, 'deals')).map((l) => l.id)).toEqual([deals.id]);
    expect((await listLists(u.id, undefined, undefined, 'contacts')).length).toBe(0);
  });

  it('borrar la empresa la saca de la lista; restaurarla de la papelera la devuelve', async () => {
    const u = await makeUser('ol-trash');
    const a = await createCompany(u.id, { name: 'Volver SA' });
    const list = await createList(u.id, { name: 'L', entity: 'companies', kind: 'static' });
    await addListMembers(u.id, list.id, [a.id]);
    expect(await deleteCompany(u.id, a.id)).toBe(true);
    expect((await getList(u.id, list.id))!.memberCount).toBe(0);
    const entry = (await listTrash(u.id, { entity: 'company' })).find((r) => r.record_id === a.id)!;
    const res = await restoreTrash(u.id, entry.id);
    expect(res.ok).toBe(true);
    expect((await getList(u.id, list.id))!.companies.map((c) => c.id)).toEqual([a.id]);
  });

  it('fusionar empresas pasa las listas de la que se va a la que queda', async () => {
    const u = await makeUser('ol-merge');
    const keep = await createCompany(u.id, { name: 'Queda' });
    const drop = await createCompany(u.id, { name: 'Se va' });
    const both = await createList(u.id, { name: 'Las dos', entity: 'companies', kind: 'static' });
    const onlyDrop = await createList(u.id, { name: 'Solo la que se va', entity: 'companies', kind: 'static' });
    await addListMembers(u.id, both.id, [keep.id, drop.id]);
    await addListMembers(u.id, onlyDrop.id, [drop.id]);
    const r = await mergeCompanies(u.id, keep.id, drop.id);
    expect(r.ok).toBe(true);
    expect((await getList(u.id, both.id))!.companies.map((c) => c.id)).toEqual([keep.id]);
    expect((await getList(u.id, onlyDrop.id))!.companies.map((c) => c.id)).toEqual([keep.id]);
  });
});

describe('listas dinámicas de empresas y deals', () => {
  it('empresas por reglas de su objeto, todas o cualquiera; renombrar no cambia el objeto', async () => {
    const u = await makeUser('ol-dyn-co');
    await createCompany(u.id, { name: 'Grande', employees: 500, country: 'Chile' });
    await createCompany(u.id, { name: 'Chica', employees: 5, country: 'Chile' });
    await createCompany(u.id, { name: 'Lejana', employees: 800, country: 'Perú' });
    const rules = [
      { f: 'employees', o: 'gt', v: '100' },
      { f: 'country', o: 'equals', v: 'Chile' },
    ];
    const all = await createList(u.id, { name: 'Grandes de Chile', entity: 'companies', kind: 'dynamic', filter: { filters: rules } });
    expect((await getList(u.id, all.id))!.companies.map((c) => c.name)).toEqual(['Grande']);
    const any = await createList(u.id, { name: 'Grandes o de Chile', entity: 'companies', kind: 'dynamic', filter: { filters: rules, match: 'any' } });
    const anyDetail = (await getList(u.id, any.id))!;
    expect(anyDetail.companies.map((c) => c.name).sort()).toEqual(['Chica', 'Grande', 'Lejana']);
    expect((await listLists(u.id)).find((l) => l.id === any.id)?.memberCount).toBe(3);

    const renamed = (await updateList(u.id, all.id, { name: 'Otro nombre' }))!;
    expect(renamed.entity).toBe('companies');
  });

  it('deals de todos los pipelines por estado y monto', async () => {
    const u = await makeUser('ol-dyn-deal');
    const { p, open, won } = await pipelineWithStages(u.id);
    await deal(u.id, p.id, open.id, 'Abierto grande', 9000);
    await deal(u.id, p.id, open.id, 'Abierto chico', 10);
    await deal(u.id, p.id, won.id, 'Ganado grande', 9000);
    const list = await createList(u.id, {
      name: 'Abiertos grandes',
      entity: 'deals',
      kind: 'dynamic',
      filter: { filters: [{ f: 'status', o: 'is', v: 'open' }, { f: 'amount', o: 'gt', v: '1000' }] },
    });
    const detail = (await getList(u.id, list.id))!;
    expect(detail.deals.map((d) => d.name)).toEqual(['Abierto grande']);
    expect(detail.memberCount).toBe(1);
  });

  it('"Miembro de la lista" filtra el índice de empresas', async () => {
    const u = await makeUser('ol-member-rule');
    const a = await createCompany(u.id, { name: 'Adentro' });
    await createCompany(u.id, { name: 'Afuera' });
    const list = await createList(u.id, { name: 'L', entity: 'companies', kind: 'static' });
    await addListMembers(u.id, list.id, [a.id]);
    const names = async (o: string) =>
      (await listCompanies(u.id, { filters: [{ f: 'list', o, v: list.id }], pageSize: 100 })).rows.map((r) => r.name).sort();
    expect(await names('is')).toEqual(['Adentro']);
    expect(await names('isnot')).toEqual(['Afuera']);
    // Una dinámica de empresas que pide estar en la estática.
    const dyn = await createList(u.id, { name: 'D', entity: 'companies', kind: 'dynamic', filter: { filters: [{ f: 'list', o: 'is', v: list.id }] } });
    expect((await getList(u.id, dyn.id))!.companies.map((c) => c.name)).toEqual(['Adentro']);
  });
});

describe('rutas y acceso', () => {
  it('crear por la ruta, agregar y sacar por la ruta; otro workspace no ve la lista', async () => {
    const w = await workspaceWithMember('ol-route');
    const co = await createCompany(w.owner.id, { name: 'Por ruta' });

    session.user = null;
    expect((await listsRoute.POST(req('http://x/api/crm/lists', 'POST', { name: 'X', entity: 'companies' }))).status).toBe(401);

    session.user = asOwner(w.owner);
    const created = await listsRoute.POST(req('http://x/api/crm/lists', 'POST', { name: 'Cuentas', entity: 'companies', kind: 'static' }));
    expect(created.status).toBe(201);
    const list = (await created.json()) as { id: string; entity: string };
    expect(list.entity).toBe('companies');

    const add = await membersRoute.POST(req(`http://x/api/crm/lists/${list.id}/members`, 'POST', { recordIds: [co.id] }), params(list.id));
    expect(((await add.json()) as { count: number }).count).toBe(1);
    const got = (await (await listRoute.GET(req(`http://x/api/crm/lists/${list.id}`, 'GET'), params(list.id))).json()) as {
      companies: Array<{ id: string }>;
      members: unknown[];
    };
    expect(got.companies.map((c) => c.id)).toEqual([co.id]);
    expect(got.members).toEqual([]);

    session.user = asOwner(w.stranger);
    expect((await listRoute.GET(req(`http://x/api/crm/lists/${list.id}`, 'GET'), params(list.id))).status).toBe(404);
    expect((await membersRoute.POST(req(`http://x/api/crm/lists/${list.id}/members`, 'POST', { recordIds: [co.id] }), params(list.id))).status).toBe(404);

    session.user = asOwner(w.owner);
    const del = await membersRoute.DELETE(req(`http://x/api/crm/lists/${list.id}/members`, 'DELETE', { recordId: co.id }), params(list.id));
    expect(del.status).toBe(204);
  });

  it('un compañero que solo ve lo suyo ve y agrega solo sus empresas', async () => {
    const w = await workspaceWithMember('ol-scope');
    await setMemberVisibility(w.owner.id, 'mine');
    const mine = await createCompany(w.owner.id, { name: 'Mía', ownerId: w.member.id });
    const theirs = await createCompany(w.owner.id, { name: 'Del owner', ownerId: w.owner.id });
    const list = await createList(w.owner.id, { name: 'Compartida', entity: 'companies', kind: 'static' });
    await addListMembers(w.owner.id, list.id, [theirs.id]);

    session.user = asMember(w.owner, w.member);
    const add = await membersRoute.POST(req(`http://x/api/crm/lists/${list.id}/members`, 'POST', { recordIds: [mine.id, theirs.id] }), params(list.id));
    // La del owner ya estaba y además no la ve: solo entra la suya.
    expect(((await add.json()) as { count: number }).count).toBe(1);
    const got = (await (await listRoute.GET(req(`http://x/api/crm/lists/${list.id}`, 'GET'), params(list.id))).json()) as {
      companies: Array<{ id: string }>;
      memberCount: number;
    };
    expect(got.companies.map((c) => c.id)).toEqual([mine.id]);
    expect(got.memberCount).toBe(1);
    const index = await listsForViewer(sessionFieldViewer(asMember(w.owner, w.member)), undefined);
    expect(index.some((l) => l.id === list.id)).toBe(true);
    // No puede sacar una que no ve.
    const del = await membersRoute.DELETE(req(`http://x/api/crm/lists/${list.id}/members`, 'DELETE', { recordId: theirs.id }), params(list.id));
    expect(del.status).toBe(404);
  });

  it('una lista de contactos sigue tomando contactIds', async () => {
    const w = await workspaceWithMember('ol-compat');
    session.user = asOwner(w.owner);
    const created = await listsRoute.POST(req('http://x/api/crm/lists', 'POST', { name: 'Contactos' }));
    const list = (await created.json()) as { id: string; entity: string };
    expect(list.entity).toBe('contacts');
    const bad = await membersRoute.POST(req(`http://x/api/crm/lists/${list.id}/members`, 'POST', {}), params(list.id));
    expect(bad.status).toBe(400);
  });
});
