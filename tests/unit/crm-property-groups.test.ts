/**
 * CRM: grupos de propiedades en un solo lugar (HubSpot "Property groups").
 * Renombrar (si el nombre ya es de otro grupo, se juntan), subir o bajar (el
 * orden de las tarjetas de la ficha) y borrar pasando las propiedades a otro
 * grupo o a ninguno. Solo admins; un workspace no toca los grupos de otro.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createCustomField, listCustomFields } from '@/lib/crm';
import { groupCustomFields } from '@/lib/crm-custom-fields';
import {
  deletePropertyGroup,
  listPropertyGroups,
  movePropertyGroup,
  PropertyGroupError,
  renamePropertyGroup,
} from '@/lib/crm-property-groups';
import { propertyGroupPatchSchema } from '@/lib/crm-schema';
import { listCrmAudit } from '@/lib/crm-audit';
import type { SessionUser } from '@/lib/session';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';
import { makeUser } from './helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({
  ...((await orig()) as object),
  getCurrentUser: async () => session.user,
}));

const route = await import('@/app/api/crm/property-groups/route');

beforeEach(() => {
  session.user = null;
});

const req = (method: string, body?: unknown, qs = '') =>
  new NextRequest(`http://x/api/crm/property-groups${qs}`, {
    method,
    headers: { 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }) as never;

/** Propiedades de contactos: dos sin grupo, dos en Facturación, una en Soporte, una en Éxito. */
async function seed(owner: string) {
  let position = 0;
  const make = (name: string, group: string) =>
    createCustomField(owner, { entity: 'contacts', name, label: name, type: 'text', position: position++, group });
  await make('plain_a', '');
  await make('bill_a', 'Facturación');
  await make('sup_a', 'Soporte');
  await make('bill_b', 'facturación ');
  await make('ok_a', 'Éxito');
  await make('plain_b', '');
  // Otro objeto con el mismo grupo: no se toca.
  await createCustomField(owner, { entity: 'deals', name: 'deal_bill', label: 'deal_bill', type: 'text', group: 'Facturación' });
}

const groupsOf = async (owner: string) => (await listPropertyGroups(owner, 'contacts')).map((g) => `${g.name}:${g.count}`);
const cardOrder = async (owner: string) => groupCustomFields(await listCustomFields(owner, 'contacts')).map((g) => g.group);

describe('grupos de propiedades: datos', () => {
  it('lista los grupos en el orden de la ficha, sin distinguir mayúsculas ni espacios', async () => {
    const owner = await makeUser('pg-list');
    await seed(owner.id);
    expect(await groupsOf(owner.id)).toEqual(['Facturación:2', 'Soporte:1', 'Éxito:1']);
  });

  it('renombrar cambia todas sus propiedades; con el nombre de otro grupo se juntan', async () => {
    const owner = await makeUser('pg-rename');
    await seed(owner.id);
    expect((await renamePropertyGroup(owner.id, 'contacts', 'FACTURACIÓN', 'Cobros')).map((g) => g.name)).toEqual(['Cobros', 'Soporte', 'Éxito']);
    const fields = await listCustomFields(owner.id, 'contacts');
    expect(fields.filter((f) => f.group_name === 'Cobros').map((f) => f.name).sort()).toEqual(['bill_a', 'bill_b']);
    // El otro objeto queda igual.
    expect((await listPropertyGroups(owner.id, 'deals')).map((g) => g.name)).toEqual(['Facturación']);
    // Juntar: Soporte pasa a llamarse "cobros" y todos quedan con ese nombre.
    await renamePropertyGroup(owner.id, 'contacts', 'Soporte', 'cobros');
    expect(await groupsOf(owner.id)).toEqual(['cobros:3', 'Éxito:1']);
    await expect(renamePropertyGroup(owner.id, 'contacts', 'No existe', 'X')).rejects.toBeInstanceOf(PropertyGroupError);
    await expect(renamePropertyGroup(owner.id, 'contacts', 'Éxito', '  ')).rejects.toBeInstanceOf(PropertyGroupError);
  });

  it('borrar pasa sus propiedades a otro grupo o a ninguno, sin perder ninguna', async () => {
    const owner = await makeUser('pg-delete');
    await seed(owner.id);
    await deletePropertyGroup(owner.id, 'contacts', 'Soporte', 'éxito');
    expect(await groupsOf(owner.id)).toEqual(['Facturación:2', 'Éxito:2']);
    await deletePropertyGroup(owner.id, 'contacts', 'Facturación', '');
    expect(await groupsOf(owner.id)).toEqual(['Éxito:2']);
    expect((await listCustomFields(owner.id, 'contacts')).length).toBe(6);
    await expect(deletePropertyGroup(owner.id, 'contacts', 'Éxito', 'Éxito')).rejects.toBeInstanceOf(PropertyGroupError);
    await expect(deletePropertyGroup(owner.id, 'contacts', 'Éxito', 'Nada')).rejects.toBeInstanceOf(PropertyGroupError);
  });

  it('subir y bajar cambia el orden de las tarjetas sin desordenar cada grupo', async () => {
    const owner = await makeUser('pg-move');
    await seed(owner.id);
    await movePropertyGroup(owner.id, 'contacts', 'Éxito', 'up');
    expect(await cardOrder(owner.id)).toEqual(['', 'Facturación', 'Éxito', 'Soporte']);
    await movePropertyGroup(owner.id, 'contacts', 'Facturación', 'down');
    expect(await cardOrder(owner.id)).toEqual(['', 'Éxito', 'Facturación', 'Soporte']);
    const fields = await listCustomFields(owner.id, 'contacts');
    // Dentro de Facturación sigue el orden de antes; las sin grupo, primero.
    expect(fields.map((f) => f.name)).toEqual(['plain_a', 'plain_b', 'ok_a', 'bill_a', 'bill_b', 'sup_a']);
    // En la punta no se mueve.
    await movePropertyGroup(owner.id, 'contacts', 'Éxito', 'up');
    expect(await cardOrder(owner.id)).toEqual(['', 'Éxito', 'Facturación', 'Soporte']);
  });
});

describe('grupos de propiedades: ruta', () => {
  it('el pedido lleva una sola acción', () => {
    expect(propertyGroupPatchSchema.safeParse({ entity: 'contacts', name: 'A', rename: 'B' }).success).toBe(true);
    expect(propertyGroupPatchSchema.safeParse({ entity: 'contacts', name: 'A', rename: 'B', move: 'up' }).success).toBe(false);
    expect(propertyGroupPatchSchema.safeParse({ entity: 'contacts', name: 'A' }).success).toBe(false);
    expect(propertyGroupPatchSchema.safeParse({ entity: 'obj:x', name: 'A', move: 'up' }).success).toBe(false);
  });

  it('solo admins; anónimo 401; queda en la auditoría', async () => {
    const w = await workspaceWithMember('pg-route');
    await seed(w.owner.id);
    expect((await route.GET(req('GET', undefined, '?entity=contacts'))).status).toBe(401);
    session.user = asMember(w.owner, w.member);
    expect((await route.GET(req('GET', undefined, '?entity=contacts'))).status).toBe(403);
    expect((await route.PATCH(req('PATCH', { entity: 'contacts', name: 'Soporte', rename: 'X' }))).status).toBe(403);
    expect((await route.DELETE(req('DELETE', undefined, '?entity=contacts&name=Soporte'))).status).toBe(403);

    session.user = asMember(w.owner, w.friend, 'admin');
    const renamed = await route.PATCH(req('PATCH', { entity: 'contacts', name: 'Soporte', rename: 'Ayuda' }));
    expect(renamed.status).toBe(200);
    expect(((await renamed.json()) as { groups: Array<{ name: string }> }).groups.map((g) => g.name)).toEqual(['Facturación', 'Ayuda', 'Éxito']);
    const moved = await route.PATCH(req('PATCH', { entity: 'contacts', name: 'Ayuda', move: 'up' }));
    expect(((await moved.json()) as { groups: Array<{ name: string }> }).groups.map((g) => g.name)).toEqual(['Ayuda', 'Facturación', 'Éxito']);
    const del = await route.DELETE(req('DELETE', undefined, `?entity=contacts&name=${encodeURIComponent('Éxito')}&moveTo=Ayuda`));
    expect(((await del.json()) as { groups: Array<{ name: string; count: number }> }).groups).toEqual([
      { name: 'Ayuda', count: 2 },
      { name: 'Facturación', count: 2 },
    ]);
    expect((await route.PATCH(req('PATCH', { entity: 'contacts', name: 'Nada', move: 'up' }))).status).toBe(404);

    const actions = (await listCrmAudit(w.owner.id)).map((r) => r.action);
    expect(actions).toContain('settings.property_group_updated');
    expect(actions).toContain('settings.property_group_deleted');
  });

  it('otro workspace no ve ni toca los grupos', async () => {
    const w = await workspaceWithMember('pg-iso');
    await seed(w.owner.id);
    session.user = asOwner(w.stranger);
    const res = await route.GET(req('GET', undefined, '?entity=contacts'));
    expect(((await res.json()) as { groups: unknown[] }).groups).toEqual([]);
    expect((await route.PATCH(req('PATCH', { entity: 'contacts', name: 'Soporte', rename: 'Hack' }))).status).toBe(404);
    expect(await groupsOf(w.owner.id)).toEqual(['Facturación:2', 'Soporte:1', 'Éxito:1']);
  });
});
