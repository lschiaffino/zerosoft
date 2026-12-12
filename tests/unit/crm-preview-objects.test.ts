/**
 * Vista previa de registros de objetos propios: cada objeto (`obj:<id>`) tiene
 * su vista previa configurable, con la de por defecto y una por vista de
 * equipo de su ficha, igual que contactos o deals. Solo objetos del workspace,
 * solo admins la cambian y las propiedades ocultas por permisos no salen. El
 * timeline de la vista previa respeta la visibilidad del registro.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createCustomField } from '@/lib/crm';
import { MEMBER_SUBJECT, setFieldPermissions } from '@/lib/crm-field-perms';
import { createSalesTeam } from '@/lib/crm-visibility';
import { createObject, createRecord, objectEntity } from '@/lib/crm-objects';
import { defaultRecordLayout } from '@/lib/crm-record-layout-shared';
import {
  defaultPreviewLayout,
  isLayoutEntity,
  previewKind,
  previewLabelKey,
  sanitizePreviewLayout,
  sectionLabelKey,
} from '@/lib/crm-layouts-shared';
import type { SessionUser } from '@/lib/session';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({
  ...((await orig()) as object),
  getCurrentUser: async () => session.user,
}));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

const layouts = await import('@/app/api/crm/layouts/route');
const records = await import('@/app/api/crm/record-layouts/route');
const timeline = await import('@/app/api/crm/timeline/route');

beforeEach(() => {
  session.user = null;
});

const req = (url: string, method = 'GET', body?: unknown) =>
  new NextRequest(url, body === undefined ? { method } : { method, body: JSON.stringify(body), headers: { 'content-type': 'application/json' } });
const L = 'http://x/api/crm/layouts';
const R = 'http://x/api/crm/record-layouts';

type Preview = { layout: { properties: string[]; sections: string[] }; own?: boolean };

describe('catálogo de la vista previa de objetos propios', () => {
  it('acepta obj:<id>, usa un catálogo propio y etiquetas de objeto', () => {
    expect(isLayoutEntity('obj:abc-1')).toBe(true);
    expect(isLayoutEntity('obj:')).toBe(false);
    expect(isLayoutEntity('obj:a b')).toBe(false);
    expect(previewKind('obj:abc')).toBe('objects');
    expect(defaultPreviewLayout('obj:abc')).toEqual({ properties: ['name', 'ownerId'], sections: ['activity', 'contacts', 'companies', 'deals', 'custom'] });
    // Propiedades de otro objeto (email, stage) y tarjetas que no son suyas se descartan.
    const clean = sanitizePreviewLayout('obj:abc', { properties: ['name', 'email', 'custom.model', 'custom.nope'], sections: ['stage', 'deals', 'activity'] }, new Set(['model']));
    expect(clean).toEqual({ properties: ['name', 'custom.model'], sections: ['deals', 'activity'] });
    expect(previewLabelKey('obj:abc', 'ownerId')).toBe('objects.owner');
    expect(sectionLabelKey('obj:abc', 'contacts')).toBe('objects.assocContacts');
  });
});

describe('vista previa de objetos propios', () => {
  async function setup(label: string) {
    const w = await workspaceWithMember(label);
    const ws = w.owner.id;
    const created = await createObject(ws, { singular: 'Vessel', plural: 'Vessels' });
    if (!created.ok) throw new Error('object');
    const entity = objectEntity(created.object.id) as `obj:${string}`;
    await createCustomField(ws, { entity, name: 'model', label: 'Model', type: 'text' });
    const secret = await createCustomField(ws, { entity, name: 'secret', label: 'Secret', type: 'text' });
    await setFieldPermissions(ws, secret.id, [{ subject: MEMBER_SUBJECT, access: 'hidden' }]);
    return { w, ws, entity, objectId: created.object.id };
  }

  it('el admin la guarda; el member la lee sin lo oculto y no la cambia', async () => {
    const s = await setup('pv-obj');
    session.user = asOwner(s.w.owner);
    const put = await layouts.PUT(
      req(L, 'PUT', { kind: 'preview', entity: s.entity, properties: ['custom.model', 'custom.secret', 'email'], sections: ['contacts', 'stage'] }),
    );
    expect(put.status).toBe(200);
    expect(((await put.json()) as Preview).layout).toEqual({ properties: ['custom.model', 'custom.secret'], sections: ['contacts'] });

    session.user = asMember(s.w.owner, s.w.member);
    const got = (await (await layouts.GET(req(`${L}?kind=preview&entity=${encodeURIComponent(s.entity)}`))).json()) as Preview;
    expect(got.layout.properties).toEqual(['custom.model']);
    expect((await layouts.PUT(req(L, 'PUT', { kind: 'preview', entity: s.entity, properties: [], sections: [] }))).status).toBe(403);
  });

  it('un objeto de otro workspace (o que no existe) da 404', async () => {
    const a = await setup('pv-obj-a');
    const b = await setup('pv-obj-b');
    session.user = asOwner(a.w.owner);
    expect((await layouts.GET(req(`${L}?kind=preview&entity=${encodeURIComponent(b.entity)}`))).status).toBe(404);
    expect((await layouts.GET(req(`${L}?kind=preview&entity=obj:nope`))).status).toBe(404);
    expect((await layouts.PUT(req(L, 'PUT', { kind: 'preview', entity: b.entity, properties: [], sections: [] }))).status).toBe(404);
    expect((await layouts.DELETE(req(`${L}?kind=preview&entity=${encodeURIComponent(b.entity)}`, 'DELETE'))).status).toBe(404);
  });

  it('cada vista de equipo de la ficha del objeto puede tener la suya', async () => {
    const s = await setup('pv-obj-team');
    const sales = await createSalesTeam(s.ws, { name: 'Ventas', members: [s.w.member.id] });
    session.user = asOwner(s.w.owner);
    const d = defaultRecordLayout(s.entity);
    expect((await records.PUT(req(R, 'PUT', { entity: s.entity, default: d, views: [{ id: 'v-obj', name: 'Ventas', teamIds: [sales.id], layout: d }] }))).status).toBe(200);
    expect(
      (await layouts.PUT(req(L, 'PUT', { kind: 'preview', entity: s.entity, viewId: 'v-obj', properties: ['name'], sections: ['deals'] }))).status,
    ).toBe(200);
    // El owner no está en el equipo: la de por defecto.
    let got = (await (await layouts.GET(req(`${L}?kind=preview&entity=${encodeURIComponent(s.entity)}`))).json()) as Preview;
    expect(got.layout.sections).toContain('activity');
    session.user = asMember(s.w.owner, s.w.member);
    got = (await (await layouts.GET(req(`${L}?kind=preview&entity=${encodeURIComponent(s.entity)}`))).json()) as Preview;
    expect(got.layout).toEqual({ properties: ['name'], sections: ['deals'] });
  });

  it('el timeline de la vista previa: 404 si la persona no ve el registro', async () => {
    const s = await setup('pv-obj-tl');
    const rec = await createRecord(s.ws, s.objectId, { name: 'H-1' });
    session.user = asOwner(s.w.owner);
    const ok = await timeline.GET(req(`http://x/api/crm/timeline?kind=objectRecord&id=${rec.id}`));
    expect(ok.status).toBe(200);
    expect(((await ok.json()) as { items: unknown[] }).items).toEqual([]);
    expect((await timeline.GET(req('http://x/api/crm/timeline?kind=objectRecord&id=nope'))).status).toBe(404);
  });
});
