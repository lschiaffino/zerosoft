/**
 * Vista previa por equipo: cada vista de equipo de la ficha (Ajustes › Datos ›
 * Ficha de registro) puede tener su vista previa. Quien está en ese equipo la
 * ve en el panel lateral; mientras no tenga una propia, la de por defecto. Una
 * vista que se borra se lleva su vista previa. Las propiedades ocultas no salen.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createCustomField } from '@/lib/crm';
import { MEMBER_SUBJECT, setFieldPermissions } from '@/lib/crm-field-perms';
import { createSalesTeam } from '@/lib/crm-visibility';
import { getDb } from '@/lib/db';
import { defaultRecordLayout } from '@/lib/crm-record-layout-shared';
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

beforeEach(() => {
  session.user = null;
});

const req = (url: string, method = 'GET', body?: unknown) =>
  new NextRequest(url, body === undefined ? { method } : { method, body: JSON.stringify(body), headers: { 'content-type': 'application/json' } });
const L = 'http://x/api/crm/layouts';
const R = 'http://x/api/crm/record-layouts';

type Preview = { layout: { properties: string[]; sections: string[] }; own?: boolean };

async function setup(label: string) {
  const w = await workspaceWithMember(label);
  const ws = w.owner.id;
  const secret = await createCustomField(ws, { entity: 'contacts', name: 'secret', label: 'Secret', type: 'text' });
  await setFieldPermissions(ws, secret.id, [{ subject: MEMBER_SUBJECT, access: 'hidden' }]);
  const sales = await createSalesTeam(ws, { name: 'Ventas', members: [w.member.id] });
  session.user = asOwner(w.owner);
  const d = defaultRecordLayout('contacts');
  const put = await records.PUT(req(R, 'PUT', { entity: 'contacts', default: d, views: [{ id: 'v-sales', name: 'Ventas', teamIds: [sales.id], layout: d }] }));
  expect(put.status).toBe(200);
  return { w, ws, sales, d };
}

describe('vista previa por equipo', () => {
  it('la vista de equipo usa la de por defecto hasta tener una propia; el member del equipo ve la suya, sin lo oculto', async () => {
    const s = await setup('pv-team');
    // Por defecto: email primero.
    expect((await layouts.PUT(req(L, 'PUT', { kind: 'preview', entity: 'contacts', properties: ['email', 'phone'], sections: ['deals'] }))).status).toBe(200);

    let got = (await (await layouts.GET(req(`${L}?kind=preview&entity=contacts&view=v-sales`))).json()) as Preview;
    expect(got.own).toBe(false);
    expect(got.layout.properties).toEqual(['email', 'phone']);

    const put = await layouts.PUT(
      req(L, 'PUT', { kind: 'preview', entity: 'contacts', viewId: 'v-sales', properties: ['jobTitle', 'custom.secret'], sections: ['companies', 'deals'] }),
    );
    expect(put.status).toBe(200);
    got = (await (await layouts.GET(req(`${L}?kind=preview&entity=contacts&view=v-sales`))).json()) as Preview;
    expect(got.own).toBe(true);
    expect(got.layout.properties).toEqual(['jobTitle', 'custom.secret']);

    // La de por defecto sigue igual, aunque se pida explícita.
    got = (await (await layouts.GET(req(`${L}?kind=preview&entity=contacts&view=`))).json()) as Preview;
    expect(got.layout.properties).toEqual(['email', 'phone']);

    // El member está en Ventas: el panel lateral le muestra la de su equipo, sin la propiedad oculta.
    session.user = asMember(s.w.owner, s.w.member);
    const res = await layouts.GET(req(`${L}?kind=preview&entity=contacts`));
    const text = await res.text();
    expect(text).not.toContain('custom.secret');
    expect((JSON.parse(text) as Preview).layout).toEqual({ properties: ['jobTitle'], sections: ['companies', 'deals'] });
    // Y no la cambia.
    expect((await layouts.PUT(req(L, 'PUT', { kind: 'preview', entity: 'contacts', viewId: 'v-sales', properties: ['email'], sections: [] }))).status).toBe(403);
    expect((await layouts.DELETE(req(`${L}?kind=preview&entity=contacts&view=v-sales`, 'DELETE'))).status).toBe(403);

    // El owner no está en ningún equipo: la de por defecto.
    session.user = asOwner(s.w.owner);
    got = (await (await layouts.GET(req(`${L}?kind=preview&entity=contacts`))).json()) as Preview;
    expect(got.layout.properties).toEqual(['email', 'phone']);

    // "Usar la de por defecto": la vista de equipo vuelve a heredar.
    expect((await layouts.DELETE(req(`${L}?kind=preview&entity=contacts&view=v-sales`, 'DELETE'))).status).toBe(200);
    got = (await (await layouts.GET(req(`${L}?kind=preview&entity=contacts&view=v-sales`))).json()) as Preview;
    expect(got.own).toBe(false);
    expect(got.layout.properties).toEqual(['email', 'phone']);
  });

  it('una vista que no existe o de otro workspace: 404; una vista borrada se lleva su vista previa', async () => {
    const s = await setup('pv-gone');
    const body = { kind: 'preview', entity: 'contacts', viewId: 'v-sales', properties: ['jobTitle'], sections: [] };
    expect((await layouts.PUT(req(L, 'PUT', { ...body, viewId: 'v-nope' }))).status).toBe(404);
    expect((await layouts.GET(req(`${L}?kind=preview&entity=contacts&view=v-nope`))).status).toBe(404);
    expect((await layouts.PUT(req(L, 'PUT', { ...body, entity: 'deals' }))).status).toBe(404);
    expect((await layouts.PUT(req(L, 'PUT', body))).status).toBe(200);

    session.user = asOwner(s.w.stranger);
    expect((await layouts.PUT(req(L, 'PUT', body))).status).toBe(404);
    expect((await layouts.GET(req(`${L}?kind=preview&entity=contacts&view=v-sales`))).status).toBe(404);
    expect((await layouts.DELETE(req(`${L}?kind=preview&entity=contacts&view=v-sales`, 'DELETE'))).status).toBe(404);

    // El admin borra la vista de equipo: su vista previa se va con ella.
    session.user = asOwner(s.w.owner);
    expect((await records.PUT(req(R, 'PUT', { entity: 'contacts', default: s.d, views: [] }))).status).toBe(200);
    const rows = (await getDb()
      .prepare(`SELECT scope FROM crm_record_layouts WHERE user_id = ? AND kind = 'preview' AND entity = 'contacts'`)
      .all(s.ws)) as Array<{ scope: string }>;
    expect(rows.map((r) => r.scope)).not.toContain('v-sales');
    session.user = asMember(s.w.owner, s.w.member);
    const got = (await (await layouts.GET(req(`${L}?kind=preview&entity=contacts`))).json()) as Preview;
    expect(got.layout.properties).not.toEqual(['jobTitle']);
  });
});
