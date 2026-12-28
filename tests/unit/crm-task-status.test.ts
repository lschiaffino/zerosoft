/**
 * CRM: estado de la tarea como el hs_task_status de HubSpot (No empezada, En
 * curso, Esperando, Postergada, Hecha). Hecha sigue siendo el check; los demás
 * estados dejan la tarea abierta. Se elige desde la ficha, la lista (también en
 * masa), el timeline y la cola; se filtra y se ordena; la API v1 lo lee y lo
 * escribe; el importador de HubSpot lo trae. Con las miradas de siempre: owner,
 * miembro con "mine", otro workspace y sin sesión. Datos inventados.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createActivity, createContact, taskEventPayload, updateActivity, withTaskStatus } from '@/lib/crm';
import { ownerScopeFor, setMemberVisibility } from '@/lib/crm-visibility';
import { listTaskIndex, type TaskIndexContext } from '@/lib/crm-tasks-index';
import { parseTaskIndexFilter, queueParamsFor } from '@/lib/crm-tasks-shared';
import { listQueueTasks } from '@/lib/crm-work-queue';
import { pickViewState } from '@/lib/crm-views-shared';
import { mapActivity, emptyPlan, INBOUND_FIELDS } from '@/lib/crm-hubspot-sync/inbound-map';
import {
  TASK_STATUSES,
  isTaskStatus,
  storeTaskStatus,
  taskStatusFromHubspot,
  taskStatusOf,
  taskStatusToHubspot,
} from '@/lib/tasks-shared';
import { createApiKey } from '@/lib/api-auth';
import { getDb } from '@/lib/db';
import type { SessionUser } from '@/lib/session';
import type { TeamRole } from '@/lib/teams';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({
  ...((await orig()) as object),
  getCurrentUser: async () => session.user,
}));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

const activityRoute = await import('@/lib/routes/crm/activities/[id]/route');
const activitiesRoute = await import('@/app/api/crm/activities/route');
const bulkRoute = await import('@/app/api/crm/tasks/bulk/route');
const v1Tasks = await import('@/app/api/v1/crm/tasks/route');
const v1Task = await import('@/lib/routes/v1/crm/tasks/[id]/route');

beforeEach(() => {
  session.user = null;
});

const ctxId = (id: string) => ({ params: Promise.resolve({ id }) });
const send = (method: string, body?: unknown, url = 'http://x', headers: Record<string, string> = {}) =>
  new NextRequest(url, { method, headers: { 'content-type': 'application/json', ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
const json = async <T,>(res: Response) => (await res.json()) as T;

async function row(id: string) {
  return (await getDb().prepare('SELECT done, done_at, task_status FROM crm_activities WHERE id = ?').get(id)) as {
    done: number;
    done_at: string | null;
    task_status: string;
  };
}

async function setup(label: string) {
  const w = await workspaceWithMember(label);
  const ws = w.owner.id;
  await setMemberVisibility(ws, 'mine');
  const ownerContact = await createContact(ws, { firstName: 'Hidden', lastName: 'Person', ownerId: ws });
  const memberContact = await createContact(ws, { firstName: 'Zeta', lastName: 'Member', ownerId: w.member.id });
  const tOwner = await createActivity(ws, { type: 'task', subject: 'Owner task', dueAt: '2020-01-01 10:00', contactId: ownerContact.id, ownerId: ws });
  const tMember = await createActivity(ws, { type: 'task', subject: 'Member task', dueAt: '2020-01-02 10:00', contactId: memberContact.id, ownerId: w.member.id });
  return { w, ws, tOwner, tMember };
}

type Setup = Awaited<ReturnType<typeof setup>>;
const owner = (s: Setup) => asOwner(s.w.owner);
const member = (s: Setup) => asMember(s.w.owner, s.w.member);
const stranger = (s: Setup) => asOwner(s.w.stranger);

async function ctxOf(u: SessionUser): Promise<TaskIndexContext> {
  const personId = u.actingUser?.id ?? u.id;
  const role = u.role as TeamRole;
  return {
    workspaceId: u.id,
    viewer: { workspaceId: u.id, personId, role },
    ownerScope: await ownerScopeFor({ workspaceId: u.id, personId, role }),
    timeZone: 'UTC',
  };
}

async function subjects(u: SessionUser, state: Record<string, string>) {
  const { rows } = await listTaskIndex(parseTaskIndexFilter(state), await ctxOf(u));
  return rows.map((r) => r.subject);
}

describe('estado de la tarea: reglas puras', () => {
  it('hecha sale de done; el resto, del estado guardado', () => {
    expect(taskStatusOf({ done: 1, task_status: 'waiting' })).toBe('completed');
    expect(taskStatusOf({ done: true })).toBe('completed');
    expect(taskStatusOf({ done: 0, task_status: '' })).toBe('not_started');
    expect(taskStatusOf({ done: 0, task_status: 'in_progress' })).toBe('in_progress');
    expect(taskStatusOf({ done: 0, task_status: 'whatever' })).toBe('not_started');
    expect(taskStatusOf({ done: 0 })).toBe('not_started');
  });

  it('elegir un estado: hecha completa, los demás dejan la tarea abierta', () => {
    expect(storeTaskStatus('completed')).toEqual({ done: true, stored: '' });
    expect(storeTaskStatus('not_started')).toEqual({ done: false, stored: '' });
    expect(storeTaskStatus('deferred')).toEqual({ done: false, stored: 'deferred' });
    // Si llegan los dos, manda el estado; fuera de una tarea, el estado no cuenta.
    expect(withTaskStatus({ status: 'waiting', done: true }, true)).toEqual({ done: false, taskStatus: 'waiting' });
    expect(withTaskStatus({ status: 'completed' }, false)).toEqual({});
    expect(withTaskStatus({ done: true }, true)).toEqual({ done: true });
  });

  it('el mapeo con HubSpot va y vuelve', () => {
    for (const s of TASK_STATUSES) expect(taskStatusFromHubspot(taskStatusToHubspot(s))).toBe(s);
    expect(taskStatusToHubspot('in_progress')).toBe('IN_PROGRESS');
    expect(taskStatusFromHubspot('completed')).toBe('completed');
    expect(taskStatusFromHubspot('')).toBe('not_started');
    expect(taskStatusFromHubspot('SOMETHING_NEW')).toBe('not_started');
    expect(isTaskStatus('waiting')).toBe(true);
    expect(isTaskStatus('done')).toBe(false);
  });

  it('el filtro y la vista guardada conservan el estado; la cola no hereda "hecha"', () => {
    expect(parseTaskIndexFilter({ status: 'waiting' }).status).toBe('waiting');
    expect(parseTaskIndexFilter({ status: 'nope' }).status).toBeUndefined();
    expect(parseTaskIndexFilter({ sort: '-status' }).sort).toBe('-status');
    expect(queueParamsFor(parseTaskIndexFilter({ status: 'in_progress' })).status).toBe('in_progress');
    expect(queueParamsFor(parseTaskIndexFilter({ status: 'completed' })).status).toBeUndefined();
    expect(pickViewState('tasks', { status: 'deferred', foo: 'x' })).toMatchObject({ status: 'deferred' });
  });

  it('la sincronización de HubSpot lee el estado de cada tarea', () => {
    expect(INBOUND_FIELDS.tasks).toContain('task_status');
    expect(INBOUND_FIELDS.notes).not.toContain('task_status');
    const at = '2026-12-01 10:00:00';
    const open = mapActivity('tasks', { hs_task_subject: 'x', hs_task_status: 'WAITING' }, emptyPlan(), at);
    expect(open.values).toMatchObject({ done: '0', task_status: 'waiting' });
    const done = mapActivity('tasks', { hs_task_subject: 'x', hs_task_status: 'COMPLETED' }, emptyPlan(), at);
    expect(done.values).toMatchObject({ done: '1', task_status: '' });
    const fresh = mapActivity('tasks', { hs_task_subject: 'x', hs_task_status: 'NOT_STARTED' }, emptyPlan(), at);
    expect(fresh.values).toMatchObject({ done: '0', task_status: '' });
  });
});

describe('estado de la tarea: guardar', () => {
  it('createActivity y updateActivity mantienen done y el estado de acuerdo', async () => {
    const s = await setup('ts-store');
    const born = await createActivity(s.ws, { type: 'task', subject: 'Born waiting', status: 'waiting' });
    expect(await row(born.id)).toMatchObject({ done: 0, task_status: 'waiting' });
    const bornDone = await createActivity(s.ws, { type: 'task', subject: 'Born done', status: 'completed' });
    expect((await row(bornDone.id)).done).toBe(1);
    expect((await row(bornDone.id)).done_at).toBeTruthy();
    // Una nota no tiene estado.
    const note = await createActivity(s.ws, { type: 'note', body: 'n', status: 'waiting' });
    expect(await row(note.id)).toMatchObject({ done: 0, task_status: '' });

    await updateActivity(s.ws, s.tOwner.id, { status: 'in_progress' });
    expect(await row(s.tOwner.id)).toMatchObject({ done: 0, task_status: 'in_progress' });
    // El check completa en un clic y el estado vuelve a vacío.
    await updateActivity(s.ws, s.tOwner.id, { done: true });
    expect(await row(s.tOwner.id)).toMatchObject({ done: 1, task_status: '' });
    // Elegir otro estado sobre una hecha la reabre.
    await updateActivity(s.ws, s.tOwner.id, { status: 'deferred' });
    expect(await row(s.tOwner.id)).toMatchObject({ done: 0, done_at: null, task_status: 'deferred' });
    // Reabrir con el check desde hecha: no empezada. Un done:false sobre una abierta no borra su estado.
    await updateActivity(s.ws, s.tOwner.id, { done: false });
    expect((await row(s.tOwner.id)).task_status).toBe('deferred');
    await updateActivity(s.ws, s.tOwner.id, { status: 'completed' });
    await updateActivity(s.ws, s.tOwner.id, { done: false });
    expect(await row(s.tOwner.id)).toMatchObject({ done: 0, task_status: '' });
  });

  it('los eventos de Flow llevan el estado', async () => {
    const s = await setup('ts-event');
    const updated = await updateActivity(s.ws, s.tOwner.id, { status: 'waiting' });
    expect(taskEventPayload(updated!).task.status).toBe('waiting');
    const done = await updateActivity(s.ws, s.tOwner.id, { status: 'completed' });
    expect(taskEventPayload(done!).task).toMatchObject({ status: 'completed', done: true });
  });
});

describe('estado de la tarea: rutas y permisos', () => {
  it('PATCH: el owner y quien ve la tarea la cambian; quien no la ve, no', async () => {
    const s = await setup('ts-routes');
    session.user = owner(s);
    const res = await activityRoute.PATCH(send('PATCH', { status: 'waiting' }), ctxId(s.tOwner.id));
    expect(res.status).toBe(200);
    expect(await row(s.tOwner.id)).toMatchObject({ done: 0, task_status: 'waiting' });
    expect((await activityRoute.PATCH(send('PATCH', { status: 'paused' }), ctxId(s.tOwner.id))).status).toBe(400);

    // Miembro con "mine": la suya sí, la del owner no existe para él.
    session.user = member(s);
    expect((await activityRoute.PATCH(send('PATCH', { status: 'in_progress' }), ctxId(s.tMember.id))).status).toBe(200);
    expect((await row(s.tMember.id)).task_status).toBe('in_progress');
    expect((await activityRoute.PATCH(send('PATCH', { status: 'deferred' }), ctxId(s.tOwner.id))).status).toBe(404);
    expect((await row(s.tOwner.id)).task_status).toBe('waiting');

    // Otro workspace y sin sesión: nada.
    session.user = stranger(s);
    expect((await activityRoute.PATCH(send('PATCH', { status: 'completed' }), ctxId(s.tOwner.id))).status).toBe(404);
    session.user = null;
    expect((await activityRoute.PATCH(send('PATCH', { status: 'completed' }), ctxId(s.tOwner.id))).status).toBe(401);
    expect((await row(s.tOwner.id)).done).toBe(0);

    // Crear con estado desde la API de actividades.
    session.user = owner(s);
    const created = await json<{ id: string }>(await activitiesRoute.POST(send('POST', { type: 'task', subject: 'From API', status: 'in_progress' })));
    expect((await row(created.id)).task_status).toBe('in_progress');
  });

  it('en masa: fija el estado en las que la persona ve y cuenta las otras como fallidas', async () => {
    const s = await setup('ts-bulk');
    session.user = member(s);
    const res = await json<{ count: number; failed: number }>(
      await bulkRoute.POST(send('POST', { action: 'set_property', field: 'status', value: 'deferred', ids: [s.tMember.id, s.tOwner.id] })),
    );
    expect(res).toEqual({ count: 1, failed: 1 });
    expect((await row(s.tMember.id)).task_status).toBe('deferred');
    expect((await row(s.tOwner.id)).task_status).toBe('');
    expect((await bulkRoute.POST(send('POST', { action: 'set_property', field: 'status', value: 'later', ids: [s.tMember.id] }))).status).toBe(400);
    // Hecha en masa: completa. Sin valor: no empezada (y abierta).
    session.user = owner(s);
    await bulkRoute.POST(send('POST', { action: 'set_property', field: 'status', value: 'completed', ids: [s.tOwner.id] }));
    expect((await row(s.tOwner.id)).done).toBe(1);
    await bulkRoute.POST(send('POST', { action: 'set_property', field: 'status', value: null, ids: [s.tOwner.id] }));
    expect(await row(s.tOwner.id)).toMatchObject({ done: 0, task_status: '' });
    // Otro workspace: ninguna.
    session.user = stranger(s);
    const foreign = await json<{ count: number; failed: number }>(
      await bulkRoute.POST(send('POST', { action: 'set_property', field: 'status', value: 'waiting', ids: [s.tOwner.id] })),
    );
    expect(foreign).toEqual({ count: 0, failed: 1 });
  });

  it('API v1: lee, filtra y escribe el estado con la key del workspace', async () => {
    const s = await setup('ts-v1');
    await updateActivity(s.ws, s.tMember.id, { status: 'waiting' });
    const { key } = await createApiKey(s.ws, 'k');
    const auth = { authorization: `Bearer ${key}` };
    const list = await json<{ tasks: Array<{ id: string; status: string }> }>(
      await v1Tasks.GET(send('GET', undefined, 'http://x/api/v1/crm/tasks?status=waiting', auth)),
    );
    expect(list.tasks.map((t) => t.id)).toEqual([s.tMember.id]);
    expect(list.tasks[0].status).toBe('waiting');
    expect((await v1Tasks.GET(send('GET', undefined, 'http://x/api/v1/crm/tasks?status=later', auth))).status).toBe(400);
    const patched = await json<{ status: string; done: number }>(await v1Task.PATCH(send('PATCH', { status: 'completed' }, 'http://x', auth), ctxId(s.tOwner.id)));
    expect(patched).toMatchObject({ status: 'completed', done: 1 });
    const created = await json<{ status: string }>(await v1Tasks.POST(send('POST', { subject: 'v1 task', status: 'deferred' }, 'http://x', auth)));
    expect(created.status).toBe('deferred');
    // La key de otro workspace no la encuentra.
    const other = await createApiKey(s.w.stranger.id, 'k2');
    expect((await v1Task.PATCH(send('PATCH', { status: 'waiting' }, 'http://x', { authorization: `Bearer ${other.key}` }), ctxId(s.tOwner.id))).status).toBe(404);
  });
});

describe('estado de la tarea: listado y cola', () => {
  it('filtra y ordena por estado, con el alcance de cada mirada', async () => {
    const s = await setup('ts-list');
    const extra = await createActivity(s.ws, { type: 'task', subject: 'Owner deferred', dueAt: '2020-01-03 10:00', ownerId: s.ws, status: 'deferred' });
    await updateActivity(s.ws, s.tMember.id, { status: 'in_progress' });
    expect(await subjects(owner(s), { status: 'in_progress' })).toEqual(['Member task']);
    expect(await subjects(owner(s), { status: 'deferred' })).toEqual(['Owner deferred']);
    expect(await subjects(owner(s), { status: 'not_started' })).toEqual(['Owner task']);
    // Por estado: no empezada, en curso, esperando, postergada.
    expect(await subjects(owner(s), { sort: 'status' })).toEqual(['Owner task', 'Member task', 'Owner deferred']);
    expect(await subjects(owner(s), { sort: '-status' })).toEqual(['Owner deferred', 'Member task', 'Owner task']);
    // Hecha: solo con el filtro (o la vista de completadas).
    await updateActivity(s.ws, extra.id, { done: true });
    expect(await subjects(owner(s), { status: 'completed' })).toEqual([]);
    expect(await subjects(owner(s), { bucket: 'done', status: 'completed' })).toEqual(['Owner deferred']);
    // El miembro solo ve la suya, filtre por lo que filtre.
    expect(await subjects(member(s), { status: 'not_started' })).toEqual([]);
    expect(await subjects(member(s), { status: 'in_progress' })).toEqual(['Member task']);
  });

  it('la cola de trabajo trae el estado de cada tarea abierta', async () => {
    const s = await setup('ts-queue');
    await updateActivity(s.ws, s.tOwner.id, { status: 'waiting' });
    const tasks = await listQueueTasks(s.ws, { ownerId: null, scope: 'all', timeZone: 'UTC' });
    const byId = new Map(tasks.map((t) => [t.id, t.status]));
    expect(byId.get(s.tOwner.id)).toBe('waiting');
    expect(byId.get(s.tMember.id)).toBe('not_started');
  });
});
