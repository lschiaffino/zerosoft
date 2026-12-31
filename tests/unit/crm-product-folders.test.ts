/**
 * CRM: carpetas del catálogo de productos (como las de HubSpot). Rutas de
 * carpetas por rol (anónimo, otro workspace, compañero, owner), mover un
 * producto a una carpeta (solo una del workspace), filtrar y contar por
 * carpeta, borrar una carpeta (sus productos quedan sin carpeta), el export y
 * el agrupado del selector de line items. Datos inventados.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createProduct, getProduct, listProducts, listProductsForExport } from '@/lib/crm-products';
import { cleanProductFolderName, createProductFolder, listProductFolders, productFolderCounts } from '@/lib/crm-product-folders';
import { groupProductsByFolder } from '@/components/crm/productFolderGroups';
import type { SessionUser } from '@/lib/session';
import { asMember, asOwner, roles, workspaceWithMember } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({
  ...((await orig()) as object),
  getCurrentUser: async () => session.user,
}));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

const folderRoute = await import('@/app/api/crm/product-folders/route');
const productsRoute = await import('@/app/api/crm/products/route');
const productRoute = await import('@/lib/routes/crm/products/[id]/route');

beforeEach(() => {
  session.user = null;
});

const req = (url: string, method: string, body?: unknown) =>
  new NextRequest(url, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
const F = 'http://x/api/crm/product-folders';
const P = 'http://x/api/crm/products';
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

async function newFolder(name: string): Promise<{ id: string; name: string }> {
  const res = await folderRoute.POST(req(F, 'POST', { name }));
  expect(res.status).toBe(201);
  return (await res.json()) as { id: string; name: string };
}

describe('carpetas: rutas por rol', () => {
  it('solo el dueño y los admins crean, renombran y borran; todos las ven', async () => {
    const w = await workspaceWithMember('pfold-roles');
    session.user = asOwner(w.owner);
    const plans = await newFolder('  Plans ');
    expect(plans.name).toBe('Plans');

    for (const r of roles(w)) {
      session.user = r.user;
      const list = await folderRoute.GET();
      const create = await folderRoute.POST(req(F, 'POST', { name: `X ${r.name}` }));
      const rename = await folderRoute.PATCH(req(F, 'PATCH', { id: plans.id, name: 'Plans' }));
      const del = await folderRoute.DELETE(req(`${F}?id=missing-${r.name}`, 'DELETE'));
      if (r.name === 'anonymous') {
        expect([list.status, create.status, rename.status, del.status]).toEqual([401, 401, 401, 401]);
      } else if (r.name === 'teammate') {
        // Ve las carpetas del catálogo, no las cambia.
        expect(((await list.json()) as { rows: Array<{ id: string }> }).rows.map((f) => f.id)).toEqual([plans.id]);
        expect([create.status, rename.status, del.status]).toEqual([403, 403, 403]);
      } else if (r.name === 'other_workspace') {
        expect(((await list.json()) as { rows: unknown[] }).rows).toEqual([]);
        // Crea en su propio workspace; la carpeta ajena no existe para él.
        expect(create.status).toBe(201);
        expect(rename.status).toBe(404);
        expect(del.status).toBe(404);
      } else {
        expect(create.status).toBe(201);
        expect(rename.status).toBe(200);
        expect(del.status).toBe(404);
      }
    }
    // Un admin del equipo también las administra.
    session.user = asMember(w.owner, w.friend, 'admin');
    expect((await folderRoute.POST(req(F, 'POST', { name: 'Add-ons' }))).status).toBe(201);
    expect((await listProductFolders(w.owner.id)).map((f) => f.name)).toEqual(['Add-ons', 'Plans', 'X owner']);
  });

  it('nombres únicos sin importar mayúsculas, y sin nombre no', async () => {
    const w = await workspaceWithMember('pfold-names');
    session.user = asOwner(w.owner);
    await newFolder('Services');
    const dup = await folderRoute.POST(req(F, 'POST', { name: 'services' }));
    expect(dup.status).toBe(409);
    expect(await dup.json()).toEqual({ error: 'folder_exists' });
    const empty = await folderRoute.POST(req(F, 'POST', { name: '   ' }));
    expect(empty.status).toBe(400);
    expect(cleanProductFolderName('  Add   ons ')).toBe('Add ons');
    expect(cleanProductFolderName('x'.repeat(120))).toHaveLength(80);
  });
});

describe('productos en carpetas', () => {
  it('crear y mover a una carpeta del workspace; una ajena o inexistente da invalid_folder', async () => {
    const w = await workspaceWithMember('pfold-move');
    session.user = asOwner(w.owner);
    const plans = await newFolder('Plans');

    const created = await productsRoute.POST(req(P, 'POST', { name: 'Pro', price: 100, folderId: plans.id }));
    expect(created.status).toBe(201);
    const pro = (await created.json()) as { id: string; folder_id: string | null };
    expect(pro.folder_id).toBe(plans.id);

    // Sacarlo de la carpeta.
    const out = await productRoute.PATCH(req(`${P}/${pro.id}`, 'PATCH', { folderId: null }), ctx(pro.id));
    expect(out.status).toBe(200);
    expect((await getProduct(w.owner.id, pro.id))!.folder_id).toBeNull();

    // Una carpeta de otro workspace no sirve.
    const foreign = await createProductFolder(w.stranger.id, 'Theirs');
    if (!foreign.ok) throw new Error('setup');
    const bad = await productRoute.PATCH(req(`${P}/${pro.id}`, 'PATCH', { folderId: foreign.row.id }), ctx(pro.id));
    expect(bad.status).toBe(400);
    expect(await bad.json()).toEqual({ error: 'invalid_folder' });
    const badCreate = await productsRoute.POST(req(P, 'POST', { name: 'Ghost', folderId: 'nope' }));
    expect(badCreate.status).toBe(400);
    expect((await getProduct(w.owner.id, pro.id))!.folder_id).toBeNull();

    // Un compañero no mueve productos (el catálogo es de los admins).
    session.user = asMember(w.owner, w.member);
    expect((await productRoute.PATCH(req(`${P}/${pro.id}`, 'PATCH', { folderId: plans.id }), ctx(pro.id))).status).toBe(403);
  });

  it('filtrar y contar por carpeta; borrar la carpeta deja sus productos sin carpeta', async () => {
    const w = await workspaceWithMember('pfold-filter');
    session.user = asOwner(w.owner);
    const plans = await newFolder('Plans');
    const addons = await newFolder('Add-ons');
    await createProduct(w.owner.id, { name: 'Starter', folderId: plans.id });
    await createProduct(w.owner.id, { name: 'Pro', folderId: plans.id });
    await createProduct(w.owner.id, { name: 'Old plan', folderId: plans.id, active: false });
    await createProduct(w.owner.id, { name: 'Extra seat', folderId: addons.id });
    await createProduct(w.owner.id, { name: 'Setup' });

    const names = async (folder?: string, active?: boolean) =>
      (await listProducts(w.owner.id, { folder, active })).rows.map((r) => r.name);
    expect(await names(plans.id, true)).toEqual(['Pro', 'Starter']);
    expect(await names(plans.id)).toEqual(['Pro', 'Starter', 'Old plan']);
    expect(await names('none', true)).toEqual(['Setup']);
    expect((await names(undefined, true)).length).toBe(4);

    const counts = await productFolderCounts(w.owner.id, { active: true });
    expect(counts.get(plans.id)).toBe(2);
    expect(counts.get(addons.id)).toBe(1);
    expect(counts.get(null)).toBe(1);

    // La API interna filtra con ?folder=.
    const viaApi = (await (await productsRoute.GET(req(`${P}?folder=${addons.id}`, 'GET'))).json()) as { rows: Array<{ name: string }> };
    expect(viaApi.rows.map((r) => r.name)).toEqual(['Extra seat']);

    // El export lleva el nombre de la carpeta.
    const exported = await listProductsForExport(w.owner.id);
    expect(exported.find((r) => r.name === 'Extra seat')?.folder_name).toBe('Add-ons');
    expect(exported.find((r) => r.name === 'Setup')?.folder_name).toBeNull();

    expect((await folderRoute.DELETE(req(`${F}?id=${plans.id}`, 'DELETE'))).status).toBe(204);
    // Ninguno se borró: los tres (también el archivado) quedaron sin carpeta.
    expect(await names('none')).toEqual(['Pro', 'Setup', 'Starter', 'Old plan']);
    expect((await productFolderCounts(w.owner.id)).get(null)).toBe(4);
  });
});

describe('selector de line items agrupado por carpeta', () => {
  it('carpetas por nombre y al final los que no tienen carpeta, cada grupo en su orden', () => {
    const groups = groupProductsByFolder([
      { id: 'a', folder: 'Services' },
      { id: 'b', folder: null },
      { id: 'c', folder: 'add-ons' },
      { id: 'd', folder: 'Services' },
      { id: 'e' },
    ]);
    expect(groups.map((g) => [g.folder, g.items.map((i) => i.id)])).toEqual([
      ['add-ons', ['c']],
      ['Services', ['a', 'd']],
      [null, ['b', 'e']],
    ]);
    const single: Array<{ id: string; folder?: string | null }> = [{ id: 'x' }];
    expect(groupProductsByFolder(single)).toEqual([{ folder: null, items: [{ id: 'x' }] }]);
    expect(groupProductsByFolder([])).toEqual([]);
  });
});
