/**
 * CRM: quién edita y quién borra, aparte de quién ve (como View, Edit y Delete
 * de HubSpot). Un admin elige para los members 'all' | 'team' | 'mine' |
 * 'none' para editar y para borrar; nunca valen más que lo que ven. Por
 * defecto 'all': quien ve un registro lo edita y lo borra.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createCompany, createContact, getContact } from '@/lib/crm';
import { createLead } from '@/lib/crm-leads';
import { createSalesTeam, setMemberVisibility } from '@/lib/crm-visibility';
import {
  effectiveWriteLevel,
  getMemberAccess,
  normalizeWriteLevel,
  recordWriteAccess,
  sessionViewer,
  setMemberWriteLevels,
  writeScopeFor,
} from '@/lib/crm-record-access';
import { lockFields } from '@/lib/crm-record-access-shared';
import { visibilitySchema } from '@/lib/crm-schema';
import { createApiKey } from '@/lib/api-auth';
import type { SessionUser } from '@/lib/session';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({
  ...((await orig()) as object),
  getCurrentUser: async () => session.user,
}));

const contactRoute = await import('@/lib/routes/crm/contacts/[id]/route');
const leadRoute = await import('@/lib/routes/crm/leads/[id]/route');
const contactsBulk = await import('@/app/api/crm/contacts/bulk/route');
const contactsMerge = await import('@/app/api/crm/contacts/merge/route');
const visibilityRoute = await import('@/app/api/crm/visibility/route');
const v1Contact = await import('@/lib/routes/v1/crm/contacts/[id]/route');

beforeEach(() => {
  session.user = null;
});

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const json = (url: string, method: string, body?: unknown, headers: Record<string, string> = {}) =>
  new NextRequest(url, {
    method,
    headers: { 'content-type': 'application/json', ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }) as never;

/** member y friend; un contacto de cada uno. */
async function setup(label: string) {
  const w = await workspaceWithMember(label);
  const mine = await createContact(w.owner.id, { firstName: 'Mine', email: `mine-${label}@acc.test`, ownerId: w.member.id });
  const theirs = await createContact(w.owner.id, { firstName: 'Theirs', email: `theirs-${label}@acc.test`, ownerId: w.friend.id });
  return { w, mine, theirs };
}

describe('niveles: reglas puras', () => {
  it('editar y borrar nunca pasan de lo que ve', () => {
    expect(effectiveWriteLevel('all', 'team')).toBe('team');
    expect(effectiveWriteLevel('mine', 'all')).toBe('mine');
    expect(effectiveWriteLevel('team', 'all')).toBe('team');
    expect(effectiveWriteLevel('team', 'none')).toBe('none');
    expect(normalizeWriteLevel('bogus')).toBe('all');
    expect(normalizeWriteLevel(undefined)).toBe('all');
  });

  it('lockFields deja todo de solo lectura con el aviso, sin tocar las que ya lo eran', () => {
    const fields = [
      { key: 'a', readOnly: false, extra: 'x' },
      { key: 'b', readOnly: true, readOnlyNote: 'calc' },
    ];
    expect(lockFields(true, 'n', fields)).toBe(fields);
    expect(lockFields(false, 'n', fields)).toEqual([
      { key: 'a', readOnly: true, readOnlyNote: 'n', extra: undefined },
      { key: 'b', readOnly: true, readOnlyNote: 'calc', extra: undefined },
    ]);
  });

  it('el ajuste acepta cada campo por separado, pero no vacío', () => {
    expect(visibilitySchema.safeParse({ edit: 'mine' }).success).toBe(true);
    expect(visibilitySchema.safeParse({ delete: 'none', visibility: 'team' }).success).toBe(true);
    expect(visibilitySchema.safeParse({ edit: 'owner' }).success).toBe(false);
    expect(visibilitySchema.safeParse({}).success).toBe(false);
  });
});

describe('niveles: datos', () => {
  it('por defecto quien ve edita y borra; owners y admins siempre', async () => {
    const { w, theirs } = await setup('ra-default');
    expect(await getMemberAccess(w.owner.id)).toEqual({ visibility: 'all', edit: 'all', delete: 'all', objects: {} });
    const viewer = sessionViewer(asMember(w.owner, w.member));
    expect(await recordWriteAccess(viewer, 'contact', theirs.id)).toEqual({ edit: true, delete: true });
    await setMemberWriteLevels(w.owner.id, { edit: 'none', delete: 'none' });
    expect(await recordWriteAccess(viewer, 'contact', theirs.id)).toEqual({ edit: false, delete: false });
    expect(await recordWriteAccess(sessionViewer(asMember(w.owner, w.member, 'admin')), 'contact', theirs.id)).toEqual({ edit: true, delete: true });
    expect(await writeScopeFor(sessionViewer(asOwner(w.owner)), 'edit')).toBeNull();
  });

  it('"del equipo" edita lo de sus compañeros de equipo de venta', async () => {
    const { w, mine, theirs } = await setup('ra-team');
    const outsider = await createContact(w.owner.id, { firstName: 'Out', email: 'out-ra-team@acc.test', ownerId: w.owner.id });
    await createSalesTeam(w.owner.id, { name: 'Norte', members: [w.member.id, w.friend.id] });
    await setMemberWriteLevels(w.owner.id, { edit: 'team', delete: 'mine' });
    const viewer = sessionViewer(asMember(w.owner, w.member));
    expect(await recordWriteAccess(viewer, 'contact', mine.id)).toEqual({ edit: true, delete: true });
    expect(await recordWriteAccess(viewer, 'contact', theirs.id)).toEqual({ edit: true, delete: false });
    expect(await recordWriteAccess(viewer, 'contact', outsider.id)).toEqual({ edit: false, delete: false });
  });

  it('con "ve solo lo suyo", editar todo queda en editar lo suyo', async () => {
    const { w, mine } = await setup('ra-cap');
    await setMemberVisibility(w.owner.id, 'mine');
    await setMemberWriteLevels(w.owner.id, { edit: 'all' });
    const scope = await writeScopeFor(sessionViewer(asMember(w.owner, w.member)), 'edit');
    expect(scope).toEqual([w.member.id]);
    expect(await recordWriteAccess(sessionViewer(asMember(w.owner, w.member)), 'contact', mine.id)).toEqual({ edit: true, delete: true });
  });
});

describe('rutas', () => {
  it('ficha: ve el registro, pero editar y borrar dan 403 y el GET dice qué puede', async () => {
    const { w, mine, theirs } = await setup('ra-routes');
    await setMemberWriteLevels(w.owner.id, { edit: 'mine', delete: 'none' });
    session.user = asMember(w.owner, w.member);

    const got = await contactRoute.GET(json('http://x/api/crm/contacts/t', 'GET'), ctx(theirs.id));
    expect(got.status).toBe(200);
    expect(((await got.json()) as { access: unknown }).access).toEqual({ edit: false, delete: false });

    const denied = await contactRoute.PATCH(json('http://x/api/crm/contacts/t', 'PATCH', { jobTitle: 'CEO' }), ctx(theirs.id));
    expect(denied.status).toBe(403);
    expect(await denied.json()).toEqual({ error: 'edit_not_allowed' });
    expect((await getContact(w.owner.id, theirs.id))?.contact.job_title).not.toBe('CEO');

    const own = await contactRoute.PATCH(json('http://x/api/crm/contacts/t', 'PATCH', { jobTitle: 'CTO' }), ctx(mine.id));
    expect(own.status).toBe(200);

    const del = await contactRoute.DELETE(json('http://x/api/crm/contacts/t', 'DELETE'), ctx(mine.id));
    expect(del.status).toBe(403);
    expect(await del.json()).toEqual({ error: 'delete_not_allowed' });

    // El owner del workspace sí borra.
    session.user = asOwner(w.owner);
    expect((await contactRoute.DELETE(json('http://x/api/crm/contacts/t', 'DELETE'), ctx(theirs.id))).status).toBe(204);
  });

  it('un registro que no ve sigue dando 404 (no confirma que existe)', async () => {
    const { w, theirs } = await setup('ra-404');
    await setMemberVisibility(w.owner.id, 'mine');
    await setMemberWriteLevels(w.owner.id, { edit: 'none' });
    session.user = asMember(w.owner, w.member);
    expect((await contactRoute.PATCH(json('http://x/api/crm/contacts/t', 'PATCH', { jobTitle: 'X' }), ctx(theirs.id))).status).toBe(404);
  });

  it('leads: la misma regla', async () => {
    const { w } = await setup('ra-lead');
    const company = await createCompany(w.owner.id, { name: 'Acme ra-lead' });
    const lead = await createLead(w.owner.id, { name: 'Lead ra', companyId: company.id, ownerId: w.friend.id });
    await setMemberWriteLevels(w.owner.id, { edit: 'mine', delete: 'mine' });
    session.user = asMember(w.owner, w.member);
    const res = await leadRoute.PATCH(json('http://x/api/crm/leads/t', 'PATCH', { name: 'Renamed' }), ctx(lead.id));
    expect(res.status).toBe(403);
    expect((await leadRoute.DELETE(json('http://x/api/crm/leads/t', 'DELETE'), ctx(lead.id))).status).toBe(403);
  });

  it('edición en masa: solo los que puede editar, el resto vuelve como sin permiso', async () => {
    const { w, mine, theirs } = await setup('ra-bulk');
    await setMemberWriteLevels(w.owner.id, { edit: 'mine' });
    session.user = asMember(w.owner, w.member);
    const res = await contactsBulk.POST(
      json('http://x/api/crm/contacts/bulk', 'POST', { action: 'set_property', ids: [mine.id, theirs.id], field: 'jobTitle', value: 'Bulk' }),
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ count: 1, noAccess: 1 });
    expect((await getContact(w.owner.id, mine.id))?.contact.job_title).toBe('Bulk');
    expect((await getContact(w.owner.id, theirs.id))?.contact.job_title).not.toBe('Bulk');
  });

  it('combinar pide poder editar los dos', async () => {
    const { w, mine, theirs } = await setup('ra-merge');
    await setMemberWriteLevels(w.owner.id, { edit: 'mine' });
    session.user = asMember(w.owner, w.member);
    const res = await contactsMerge.POST(json('http://x/api/crm/contacts/merge', 'POST', { keepId: mine.id, dropId: theirs.id }));
    expect(res.status).toBe(403);
    expect(await getContact(w.owner.id, theirs.id)).not.toBeNull();
  });

  it('API v1: la key de un member cumple los mismos niveles', async () => {
    const { w, theirs } = await setup('ra-v1');
    await setMemberWriteLevels(w.owner.id, { edit: 'mine' });
    const key = (await createApiKey(w.owner.id, 'member', w.member.id)).key;
    const res = await v1Contact.PATCH(
      json('http://x/api/v1/crm/contacts/t', 'PATCH', { jobTitle: 'API' }, { authorization: `Bearer ${key}` }),
      ctx(theirs.id),
    );
    expect(res.status).toBe(403);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe('edit_not_allowed');
  });

  it('ajuste: solo admins lo cambian; cada campo por separado', async () => {
    const { w } = await setup('ra-settings');
    session.user = asMember(w.owner, w.member);
    expect((await visibilityRoute.PUT(json('http://x/api/crm/visibility', 'PUT', { edit: 'none' }))).status).toBe(403);
    session.user = asOwner(w.owner);
    const res = await visibilityRoute.PUT(json('http://x/api/crm/visibility', 'PUT', { edit: 'team' }));
    expect(await res.json()).toEqual({ visibility: 'all', edit: 'team', delete: 'all', objects: {} });
    await visibilityRoute.PUT(json('http://x/api/crm/visibility', 'PUT', { delete: 'mine' }));
    expect(await getMemberAccess(w.owner.id)).toEqual({ visibility: 'all', edit: 'team', delete: 'mine', objects: {} });
    expect((await visibilityRoute.PUT(json('http://x/api/crm/visibility', 'PUT', {}))).status).toBe(400);
  });
});
