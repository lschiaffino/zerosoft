/**
 * CRM en vivo: la página de una lista. POST /api/crm/live con { crmList } y las miradas de
 * acceso (anónimo, otro workspace, member que ve solo lo suyo, owner). La firma nunca cambia
 * por un registro que la persona no ve (sumarlo a la lista o editarlo) ni por un registro
 * fuera de la lista; sí cuando entra o cambia un miembro que ve, o cuando un registro pasa a
 * cumplir el filtro de una lista dinámica. Datos inventados.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { addListMembers, createContact, createList, updateContact } from '@/lib/crm';
import { setMemberVisibility } from '@/lib/crm-visibility';
import type { SessionUser } from '@/lib/session';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({
  ...((await orig()) as object),
  getCurrentUser: async () => session.user,
}));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

const route = await import('@/app/api/crm/live/route');

beforeEach(() => {
  session.user = null;
});

const post = (body: unknown) =>
  route.POST(new NextRequest('http://x/api/crm/live', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }));

async function sig(body: unknown): Promise<string> {
  const res = await post(body);
  expect(res.status).toBe(200);
  return ((await res.json()) as { sig: string }).sig;
}

async function setup(label: string) {
  const w = await workspaceWithMember(label);
  const ws = w.owner.id;
  await setMemberVisibility(ws, 'mine');
  const mine = await createContact(ws, { firstName: 'Mine', ownerId: w.member.id });
  const theirs = await createContact(ws, { firstName: 'Theirs', ownerId: w.friend.id });
  const list = await createList(ws, { name: 'Static', entity: 'contacts', kind: 'static' });
  await addListMembers(ws, list.id, [mine.id]);
  return { w, ws, mine, theirs, list };
}

describe('en vivo: la página de una lista', () => {
  it('anónimo 401; otro workspace y una lista que no existe, 404', async () => {
    const s = await setup('list-live-access');
    expect((await post({ crmList: s.list.id })).status).toBe(401);
    session.user = asOwner(s.w.stranger);
    expect((await post({ crmList: s.list.id })).status).toBe(404);
    session.user = asMember(s.w.owner, s.w.member);
    expect((await post({ crmList: 'nope' })).status).toBe(404);
    expect((await post({ crmList: s.list.id })).status).toBe(200);
  });

  it('member: sumar o editar un contacto que no ve, o uno fuera de la lista, no la mueve; editar un miembro que ve, sí', async () => {
    const s = await setup('list-live-scope');
    session.user = asMember(s.w.owner, s.w.member);
    const body = { crmList: s.list.id };
    const r0 = await sig(body);
    await addListMembers(s.ws, s.list.id, [s.theirs.id]);
    await updateContact(s.ws, s.theirs.id, { jobTitle: 'Changed' });
    await createContact(s.ws, { firstName: 'Outside', ownerId: s.w.member.id });
    expect(await sig(body)).toBe(r0);
    await updateContact(s.ws, s.mine.id, { jobTitle: 'Changed' });
    expect(await sig(body)).not.toBe(r0);

    // El owner ve al contacto del compañero en la lista.
    session.user = asOwner(s.w.owner);
    const o0 = await sig(body);
    await updateContact(s.ws, s.theirs.id, { jobTitle: 'Again' });
    expect(await sig(body)).not.toBe(o0);
  });

  it('una lista dinámica cambia cuando un registro pasa a cumplir su filtro', async () => {
    const s = await setup('list-live-dynamic');
    const tag = Math.random().toString(36).slice(2, 8);
    const dyn = await createList(s.ws, { name: 'Dynamic', entity: 'contacts', kind: 'dynamic', filter: { q: tag } });
    session.user = asOwner(s.w.owner);
    const r0 = await sig({ crmList: dyn.id });
    await updateContact(s.ws, s.mine.id, { lastName: tag });
    expect(await sig({ crmList: dyn.id })).not.toBe(r0);
  });
});
