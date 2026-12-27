/**
 * CRM: nivel de edición y borrado por objeto, como los permisos por objeto de
 * HubSpot (contactos, empresas, deals, leads y tickets por separado). Manda la
 * excepción de la persona, después el nivel del objeto y después el de todos;
 * nunca pasa de lo que ve.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createContact, createDeal, createPipeline, createStage, getContact } from '@/lib/crm';
import { setMemberVisibility } from '@/lib/crm-visibility';
import {
  getMemberAccess,
  getObjectWriteLevels,
  recordWriteAccess,
  resolveWriteLevel,
  sessionViewer,
  setMemberWriteLevels,
  setObjectWriteLevels,
  writableIds,
  writeScopeFor,
} from '@/lib/crm-record-access';
import { setMemberAccessOverride } from '@/lib/crm-member-access';
import { visibilitySchema } from '@/lib/crm-schema';
import { createApiKey } from '@/lib/api-auth';
import type { SessionUser } from '@/lib/session';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({
  ...((await orig()) as object),
  getCurrentUser: async () => session.user,
}));

const dealRoute = await import('@/lib/routes/crm/deals/[id]/route');
const contactRoute = await import('@/lib/routes/crm/contacts/[id]/route');
const dealsBulk = await import('@/app/api/crm/deals/bulk/route');
const visibilityRoute = await import('@/app/api/crm/visibility/route');
const v1Deal = await import('@/lib/routes/v1/crm/deals/[id]/route');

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

/** Un contacto y un deal de `friend`, otro deal de `member`. */
async function setup(label: string) {
  const w = await workspaceWithMember(label);
  const ws = w.owner.id;
  const contact = await createContact(ws, { firstName: 'Theirs', email: `c-${label}@obj.test`, ownerId: w.friend.id });
  const p = await createPipeline(ws, 'Sales');
  const open = (await createStage(ws, p.id, { name: 'Open' }))!;
  const deal = async (name: string, ownerId: string) => {
    const d = await createDeal(ws, { name, pipelineId: p.id, stageId: open.id, ownerId });
    if (!d.ok) throw new Error('deal');
    return d.deal;
  };
  return { w, ws, contact, theirDeal: await deal('Their deal', w.friend.id), myDeal: await deal('My deal', w.member.id) };
}

describe('reglas puras', () => {
  it('la persona manda, después el objeto, después todos', () => {
    expect(resolveWriteLevel({ personLevel: 'all', objectLevel: 'mine', memberLevel: 'none' })).toBe('all');
    expect(resolveWriteLevel({ personLevel: null, objectLevel: 'mine', memberLevel: 'all' })).toBe('mine');
    expect(resolveWriteLevel({ personLevel: null, objectLevel: null, memberLevel: 'team' })).toBe('team');
  });

  it('el ajuste acepta objetos sueltos, null para volver al de todos, y rechaza objetos o niveles raros', () => {
    expect(visibilitySchema.safeParse({ objects: { deal: { edit: 'mine' } } }).success).toBe(true);
    expect(visibilitySchema.safeParse({ objects: { ticket: { delete: null } } }).success).toBe(true);
    expect(visibilitySchema.safeParse({ objects: { quote: { edit: 'mine' } } }).success).toBe(false);
    expect(visibilitySchema.safeParse({ objects: { deal: { edit: 'owner' } } }).success).toBe(false);
    expect(visibilitySchema.safeParse({ objects: {} }).success).toBe(false);
  });
});

describe('datos', () => {
  it('guardar, leer y volver al de todos', async () => {
    const { ws } = await setup('ow-store');
    expect(await getObjectWriteLevels(ws)).toEqual({});
    await setObjectWriteLevels(ws, 'deal', { edit: 'mine' });
    await setObjectWriteLevels(ws, 'deal', { delete: 'none' });
    expect(await getObjectWriteLevels(ws)).toEqual({ deal: { edit: 'mine', delete: 'none' } });
    expect((await getMemberAccess(ws)).objects).toEqual({ deal: { edit: 'mine', delete: 'none' } });
    await setObjectWriteLevels(ws, 'deal', { edit: null, delete: null });
    expect(await getObjectWriteLevels(ws)).toEqual({});
  });

  it('deals solo los propios, contactos todos: cada objeto con su nivel', async () => {
    const { w, ws, contact, theirDeal, myDeal } = await setup('ow-split');
    await setObjectWriteLevels(ws, 'deal', { edit: 'mine', delete: 'none' });
    const viewer = sessionViewer(asMember(w.owner, w.member));
    expect(await recordWriteAccess(viewer, 'deal', theirDeal.id)).toEqual({ edit: false, delete: false });
    expect(await recordWriteAccess(viewer, 'deal', myDeal.id)).toEqual({ edit: true, delete: false });
    expect(await recordWriteAccess(viewer, 'contact', contact.id)).toEqual({ edit: true, delete: true });
    expect(await writableIds(viewer, 'edit', 'crm_deals', [theirDeal.id, myDeal.id])).toEqual([myDeal.id]);
    // Sin objeto, el nivel de todos.
    expect(await writeScopeFor(viewer, 'edit')).toBeNull();
    // Owners y admins hacen todo.
    expect(await recordWriteAccess(sessionViewer(asMember(w.owner, w.member, 'admin')), 'deal', theirDeal.id)).toEqual({ edit: true, delete: true });
  });

  it('un objeto puede dar más que el de todos, pero nunca más que lo que ve', async () => {
    const { w, ws, contact, theirDeal } = await setup('ow-wider');
    await setMemberWriteLevels(ws, { edit: 'none' });
    await setObjectWriteLevels(ws, 'deal', { edit: 'all' });
    const viewer = sessionViewer(asMember(w.owner, w.member));
    expect((await recordWriteAccess(viewer, 'deal', theirDeal.id)).edit).toBe(true);
    expect((await recordWriteAccess(viewer, 'contact', contact.id)).edit).toBe(false);
    await setMemberVisibility(ws, 'mine');
    expect(await writeScopeFor(viewer, 'edit', 'deal')).toEqual([w.member.id]);
  });

  it('la excepción de la persona gana sobre el nivel del objeto', async () => {
    const { w, ws, theirDeal } = await setup('ow-person');
    await setObjectWriteLevels(ws, 'deal', { edit: 'none' });
    await setMemberAccessOverride(ws, w.member.id, { edit: 'all' });
    expect((await recordWriteAccess(sessionViewer(asMember(w.owner, w.member)), 'deal', theirDeal.id)).edit).toBe(true);
    expect((await recordWriteAccess(sessionViewer(asMember(w.owner, w.friend)), 'deal', theirDeal.id)).edit).toBe(false);
  });
});

describe('rutas', () => {
  it('solo un admin cambia el nivel de un objeto, y GET lo devuelve', async () => {
    const { w, ws } = await setup('ow-route');
    session.user = asMember(w.owner, w.member);
    expect((await visibilityRoute.PUT(json('http://x/api/crm/visibility', 'PUT', { objects: { deal: { edit: 'mine' } } }))).status).toBe(403);
    session.user = asOwner(w.owner);
    const res = await visibilityRoute.PUT(json('http://x/api/crm/visibility', 'PUT', { objects: { deal: { edit: 'mine' }, lead: { delete: 'none' } } }));
    expect(res.status).toBe(200);
    expect(((await res.json()) as { objects: unknown }).objects).toEqual({ deal: { edit: 'mine', delete: null }, lead: { edit: null, delete: 'none' } });
    const got = (await (await visibilityRoute.GET()).json()) as { edit: string; objects: unknown };
    expect(got.edit).toBe('all');
    expect(got.objects).toEqual({ deal: { edit: 'mine', delete: null }, lead: { edit: null, delete: 'none' } });
    expect(await getObjectWriteLevels(ws)).toHaveProperty('deal');
  });

  it('ficha, edición en masa y API v1 cumplen el nivel del objeto', async () => {
    const { w, ws, contact, theirDeal, myDeal } = await setup('ow-paths');
    await setObjectWriteLevels(ws, 'deal', { edit: 'mine', delete: 'mine' });
    session.user = asMember(w.owner, w.member);

    const denied = await dealRoute.PATCH(json('http://x/api/crm/deals/t', 'PATCH', { name: 'Renamed' }), ctx(theirDeal.id));
    expect(denied.status).toBe(403);
    expect(await denied.json()).toEqual({ error: 'edit_not_allowed' });
    expect((await dealRoute.DELETE(json('http://x/api/crm/deals/t', 'DELETE'), ctx(theirDeal.id))).status).toBe(403);
    expect((await dealRoute.PATCH(json('http://x/api/crm/deals/t', 'PATCH', { name: 'Mine renamed' }), ctx(myDeal.id))).status).toBe(200);

    // Los contactos siguen con el nivel de todos.
    expect((await contactRoute.PATCH(json('http://x/api/crm/contacts/t', 'PATCH', { jobTitle: 'CEO' }), ctx(contact.id))).status).toBe(200);
    expect((await getContact(ws, contact.id))?.contact.job_title).toBe('CEO');

    const bulk = await dealsBulk.POST(
      json('http://x/api/crm/deals/bulk', 'POST', { action: 'set_property', ids: [theirDeal.id, myDeal.id], field: 'priority', value: 'high' }),
    );
    expect(bulk.status).toBe(200);
    expect(await bulk.json()).toMatchObject({ count: 1, noAccess: 1 });

    const key = (await createApiKey(ws, 'member', w.member.id)).key;
    const v1 = await v1Deal.PATCH(json('http://x/api/v1/crm/deals/t', 'PATCH', { name: 'API' }, { authorization: `Bearer ${key}` }), ctx(theirDeal.id));
    expect(v1.status).toBe(403);
  });
});
