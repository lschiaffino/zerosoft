/**
 * CRM: excepciones por persona a qué ven, editan y borran los members (como
 * los permisos por usuario de HubSpot). Una persona con excepción usa sus
 * niveles; las demás, los de todos. Editar y borrar nunca pasan de lo que ve.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createContact, getContact } from '@/lib/crm';
import { getDb } from '@/lib/db';
import { ownerScopeFor, setMemberVisibility } from '@/lib/crm-visibility';
import { recordWriteAccess, sessionViewer, setMemberWriteLevels, writeScopeFor } from '@/lib/crm-record-access';
import {
  anyMemberSeesLess,
  getPersonAccess,
  listMemberAccessOverrides,
  setMemberAccessOverride,
} from '@/lib/crm-member-access';
import { memberAccessSchema } from '@/lib/crm-schema';
import { createApiKey } from '@/lib/api-auth';
import type { SessionUser } from '@/lib/session';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({
  ...((await orig()) as object),
  getCurrentUser: async () => session.user,
}));

const membersRoute = await import('@/app/api/crm/visibility/members/route');
const contactRoute = await import('@/lib/routes/crm/contacts/[id]/route');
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

/** member y friend (los dos members); un contacto de cada uno. */
async function setup(label: string) {
  const w = await workspaceWithMember(label);
  const mine = await createContact(w.owner.id, { firstName: 'Mine', email: `mine-${label}@ma.test`, ownerId: w.member.id });
  const theirs = await createContact(w.owner.id, { firstName: 'Theirs', email: `theirs-${label}@ma.test`, ownerId: w.friend.id });
  return { w, mine, theirs };
}

describe('excepciones: datos', () => {
  it('sin excepción vale el nivel de todos; con excepción, el suyo campo por campo', async () => {
    const { w } = await setup('ma-merge');
    await setMemberVisibility(w.owner.id, 'mine');
    await setMemberWriteLevels(w.owner.id, { edit: 'mine', delete: 'none' });
    expect(await getPersonAccess(w.owner.id, w.member.id)).toEqual({ visibility: 'mine', edit: 'mine', delete: 'none' });

    await setMemberAccessOverride(w.owner.id, w.member.id, { visibility: 'all' });
    expect(await getPersonAccess(w.owner.id, w.member.id)).toEqual({ visibility: 'all', edit: 'mine', delete: 'none' });
    // La otra persona sigue con los de todos.
    expect(await getPersonAccess(w.owner.id, w.friend.id)).toEqual({ visibility: 'mine', edit: 'mine', delete: 'none' });

    await setMemberAccessOverride(w.owner.id, w.member.id, { edit: 'all' });
    expect(await getPersonAccess(w.owner.id, w.member.id)).toEqual({ visibility: 'all', edit: 'all', delete: 'none' });
  });

  it('null vuelve al de todos y con los tres en null la excepción desaparece', async () => {
    const { w } = await setup('ma-null');
    await setMemberAccessOverride(w.owner.id, w.member.id, { visibility: 'mine', delete: 'none' });
    expect(await listMemberAccessOverrides(w.owner.id)).toEqual([{ personId: w.member.id, visibility: 'mine', edit: null, delete: 'none' }]);
    expect(await setMemberAccessOverride(w.owner.id, w.member.id, { visibility: null })).toEqual({
      personId: w.member.id,
      visibility: null,
      edit: null,
      delete: 'none',
    });
    expect(await setMemberAccessOverride(w.owner.id, w.member.id, { delete: null })).toBeNull();
    expect(await listMemberAccessOverrides(w.owner.id)).toEqual([]);
  });

  it('una excepción que ve menos cuenta para lo que leen todos (quotes, IA)', async () => {
    const { w } = await setup('ma-less');
    expect(await anyMemberSeesLess(w.owner.id)).toBe(false);
    await setMemberAccessOverride(w.owner.id, w.member.id, { edit: 'none' });
    expect(await anyMemberSeesLess(w.owner.id)).toBe(false);
    await setMemberAccessOverride(w.owner.id, w.member.id, { visibility: 'team' });
    expect(await anyMemberSeesLess(w.owner.id)).toBe(true);
  });

  it('el pedido acepta cada nivel por separado y null, pero no vacío ni sin persona', () => {
    expect(memberAccessSchema.safeParse({ personId: 'p', edit: 'mine' }).success).toBe(true);
    expect(memberAccessSchema.safeParse({ personId: 'p', visibility: null }).success).toBe(true);
    expect(memberAccessSchema.safeParse({ personId: 'p', visibility: 'none' }).success).toBe(false);
    expect(memberAccessSchema.safeParse({ personId: 'p' }).success).toBe(false);
    expect(memberAccessSchema.safeParse({ edit: 'all' }).success).toBe(false);
  });
});

describe('excepciones: alcance', () => {
  it('lo que ve: la persona con excepción ve todo y el resto solo lo suyo', async () => {
    const { w } = await setup('ma-scope');
    await setMemberVisibility(w.owner.id, 'mine');
    await setMemberAccessOverride(w.owner.id, w.member.id, { visibility: 'all' });
    expect(await ownerScopeFor(sessionViewer(asMember(w.owner, w.member)))).toBeNull();
    expect(await ownerScopeFor(sessionViewer(asMember(w.owner, w.friend)))).toEqual([w.friend.id]);
  });

  it('al revés: todos ven todo y una persona solo lo suyo', async () => {
    const { w, theirs } = await setup('ma-narrow');
    await setMemberAccessOverride(w.owner.id, w.member.id, { visibility: 'mine' });
    expect(await ownerScopeFor(sessionViewer(asMember(w.owner, w.member)))).toEqual([w.member.id]);
    session.user = asMember(w.owner, w.member);
    expect((await contactRoute.GET(json('http://x/api/crm/contacts/t', 'GET'), ctx(theirs.id))).status).toBe(404);
    session.user = asMember(w.owner, w.friend);
    expect((await contactRoute.GET(json('http://x/api/crm/contacts/t', 'GET'), ctx(theirs.id))).status).toBe(200);
  });

  it('editar y borrar: su nivel, topado por lo que ve', async () => {
    const { w, mine, theirs } = await setup('ma-write');
    await setMemberWriteLevels(w.owner.id, { edit: 'all', delete: 'all' });
    await setMemberAccessOverride(w.owner.id, w.member.id, { edit: 'mine', delete: 'none' });
    const member = sessionViewer(asMember(w.owner, w.member));
    expect(await recordWriteAccess(member, 'contact', theirs.id)).toEqual({ edit: false, delete: false });
    expect(await recordWriteAccess(member, 'contact', mine.id)).toEqual({ edit: true, delete: false });
    expect(await recordWriteAccess(sessionViewer(asMember(w.owner, w.friend)), 'contact', mine.id)).toEqual({ edit: true, delete: true });

    // Ve solo lo suyo con su excepción: editar todo queda en editar lo suyo.
    await setMemberAccessOverride(w.owner.id, w.member.id, { visibility: 'mine', edit: 'all' });
    expect(await writeScopeFor(member, 'edit')).toEqual([w.member.id]);
  });

  it('owners y admins siguen haciendo todo aunque tengan una fila', async () => {
    const { w, theirs } = await setup('ma-admin');
    await setMemberAccessOverride(w.owner.id, w.member.id, { visibility: 'mine', edit: 'none', delete: 'none' });
    const admin = sessionViewer(asMember(w.owner, w.member, 'admin'));
    expect(await ownerScopeFor(admin)).toBeNull();
    expect(await recordWriteAccess(admin, 'contact', theirs.id)).toEqual({ edit: true, delete: true });
  });

  it('ficha y API v1 cumplen la excepción', async () => {
    const { w, theirs } = await setup('ma-routes');
    await setMemberAccessOverride(w.owner.id, w.member.id, { edit: 'mine' });
    session.user = asMember(w.owner, w.member);
    const denied = await contactRoute.PATCH(json('http://x/api/crm/contacts/t', 'PATCH', { jobTitle: 'CEO' }), ctx(theirs.id));
    expect(denied.status).toBe(403);
    expect(await denied.json()).toEqual({ error: 'edit_not_allowed' });
    expect((await getContact(w.owner.id, theirs.id))?.contact.job_title).not.toBe('CEO');

    const key = (await createApiKey(w.owner.id, 'member', w.member.id)).key;
    const api = await v1Contact.PATCH(
      json('http://x/api/v1/crm/contacts/t', 'PATCH', { jobTitle: 'API' }, { authorization: `Bearer ${key}` }),
      ctx(theirs.id),
    );
    expect(api.status).toBe(403);

    // friend, sin excepción, edita como todos.
    session.user = asMember(w.owner, w.friend);
    expect((await contactRoute.PATCH(json('http://x/api/crm/contacts/t', 'PATCH', { jobTitle: 'Ok' }), ctx(theirs.id))).status).toBe(200);
  });
});

describe('ruta /api/crm/visibility/members', () => {
  it('solo admins: members reciben 403 y anónimos 401', async () => {
    const { w } = await setup('ma-guard');
    expect((await membersRoute.GET()).status).toBe(401);
    session.user = asMember(w.owner, w.member);
    expect((await membersRoute.GET()).status).toBe(403);
    expect((await membersRoute.PUT(json('http://x', 'PUT', { personId: w.member.id, edit: 'all' }))).status).toBe(403);
    expect((await membersRoute.DELETE(json(`http://x/api/crm/visibility/members?personId=${w.member.id}`, 'DELETE'))).status).toBe(403);
    expect(await listMemberAccessOverrides(w.owner.id)).toEqual([]);
  });

  it('guarda, lista, deja registro en auditoría y quita', async () => {
    const { w } = await setup('ma-route');
    session.user = asOwner(w.owner);
    const put = await membersRoute.PUT(json('http://x', 'PUT', { personId: w.member.id, visibility: 'team', delete: 'none' }));
    expect(put.status).toBe(200);
    expect(await put.json()).toEqual({ override: { personId: w.member.id, visibility: 'team', edit: null, delete: 'none' } });

    const got = await membersRoute.GET();
    expect(await got.json()).toEqual({ overrides: [{ personId: w.member.id, visibility: 'team', edit: null, delete: 'none' }] });

    const audit = (await getDb()
      .prepare("SELECT action, target, meta FROM crm_audit WHERE workspace_id = ? AND action = 'settings.member_access'")
      .all(w.owner.id)) as Array<{ action: string; target: string; meta: string }>;
    expect(audit).toHaveLength(1);
    expect(audit[0].target).not.toBe('');
    expect(JSON.parse(audit[0].meta)).toMatchObject({ person: w.member.id, view: 'team', delete: 'none' });

    const del = await membersRoute.DELETE(json(`http://x/api/crm/visibility/members?personId=${w.member.id}`, 'DELETE'));
    expect(await del.json()).toEqual({ ok: true, removed: true });
    expect(await listMemberAccessOverrides(w.owner.id)).toEqual([]);
  });

  it('no acepta al dueño ni a alguien de otro workspace', async () => {
    const { w } = await setup('ma-person');
    const other = await workspaceWithMember('ma-person-other');
    session.user = asOwner(w.owner);
    const self = await membersRoute.PUT(json('http://x', 'PUT', { personId: w.owner.id, edit: 'none' }));
    expect(self.status).toBe(400);
    const stranger = await membersRoute.PUT(json('http://x', 'PUT', { personId: other.member.id, edit: 'none' }));
    expect(stranger.status).toBe(400);
    expect(await listMemberAccessOverrides(w.owner.id)).toEqual([]);
    expect(await listMemberAccessOverrides(other.owner.id)).toEqual([]);
  });
});
