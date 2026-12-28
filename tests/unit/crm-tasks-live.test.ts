/**
 * CRM en vivo: el índice de Tareas. POST /api/crm/live con { tasks: true, ids } y las
 * miradas de acceso (anónimo, otro workspace, member que ve solo lo suyo, owner). La
 * firma nunca cambia por una tarea que la persona no ve (la de un contacto de otro);
 * sí cuando aparece una tarea que ve o cambia una de las que tiene en pantalla.
 * Datos inventados.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createActivity, createContact, updateActivity } from '@/lib/crm';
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

/** Visibilidad "solo los suyos": el member ve las tareas de su contacto, no las del contacto del compañero. */
async function setup(label: string) {
  const w = await workspaceWithMember(label);
  const ws = w.owner.id;
  await setMemberVisibility(ws, 'mine');
  const mine = await createContact(ws, { firstName: 'Mine', ownerId: w.member.id });
  const theirs = await createContact(ws, { firstName: 'Theirs', ownerId: w.friend.id });
  const task = await createActivity(ws, { type: 'task', subject: 'Call back', contactId: mine.id, ownerId: w.member.id });
  return { w, ws, mine, theirs, task };
}

describe('en vivo: el índice de Tareas', () => {
  it('anónimo 401; un cuerpo inválido 400', async () => {
    const s = await setup('tasks-live-access');
    expect((await post({ tasks: true })).status).toBe(401);
    session.user = asMember(s.w.owner, s.w.member);
    expect((await post({ tasks: 'yes' })).status).toBe(400);
    expect((await post({ tasks: true, ids: [s.task.id] })).status).toBe(200);
  });

  it('member: una tarea de un contacto que no ve no mueve la firma; una suya nueva o completar la de la pantalla, sí', async () => {
    const s = await setup('tasks-live-scope');
    session.user = asMember(s.w.owner, s.w.member);
    const body = { tasks: true, ids: [s.task.id] };
    const r0 = await sig(body);

    const hidden = await createActivity(s.ws, { type: 'task', subject: 'Not yours', contactId: s.theirs.id, ownerId: s.w.friend.id });
    await updateActivity(s.ws, hidden.id, { done: true });
    // Su id colado en la pantalla tampoco cuenta.
    expect(await sig(body)).toBe(r0);
    expect(await sig({ tasks: true, ids: [s.task.id, hidden.id] })).toBe(r0);

    await updateActivity(s.ws, s.task.id, { done: true });
    const r1 = await sig(body);
    expect(r1).not.toBe(r0);

    await createActivity(s.ws, { type: 'task', subject: 'Another', contactId: s.mine.id, ownerId: s.w.member.id });
    expect(await sig(body)).not.toBe(r1);
  });

  it('otro workspace: los cambios de este no mueven su firma; el owner ve todo', async () => {
    const s = await setup('tasks-live-ws');
    session.user = asOwner(s.w.stranger);
    const stranger0 = await sig({ tasks: true, ids: [s.task.id] });
    session.user = asOwner(s.w.owner);
    const owner0 = await sig({ tasks: true });
    await createActivity(s.ws, { type: 'task', subject: 'Theirs', contactId: s.theirs.id, ownerId: s.w.friend.id });
    expect(await sig({ tasks: true })).not.toBe(owner0);
    session.user = asOwner(s.w.stranger);
    expect(await sig({ tasks: true, ids: [s.task.id] })).toBe(stranger0);
  });
});
