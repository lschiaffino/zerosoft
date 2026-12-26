/**
 * Lines: tareas en la API pública v1 (/api/v1/groups/tasks). Crear, listar,
 * editar, completar y borrar con una key; una key de solo lectura no escribe;
 * otro workspace no ve ni toca las tareas. Datos inventados.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createNumber, upsertChat } from '@/lib/groups';
import { createApiKey } from '@/lib/api-auth';
import { makeUser } from './helpers';

vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

const listRoute = await import('@/app/api/v1/groups/tasks/route');
const oneRoute = await import('@/lib/routes/v1/groups/tasks/[id]/route');

beforeEach(() => {
  vi.stubEnv('GROUPS_FAKE', '1');
  vi.stubEnv('RATE_LIMIT_DISABLED', 'true');
});
afterEach(() => {
  vi.unstubAllEnvs();
});

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const req = (method: string, url: string, key: string, body?: unknown) =>
  new Request(`http://localhost${url}`, {
    method,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
  });

type TaskOut = { id: string; chatId: string; title: string; done: boolean; priority: string; dueAt: string | null };

async function setup(label: string) {
  const owner = await makeUser(`${label}-owner`);
  const stranger = await makeUser(`${label}-stranger`);
  const n = await createNumber(owner.id, owner.id, { provider: 'fake' });
  const stamp = `${Date.now()}${Math.floor(Math.random() * 1000)}`;
  const chat = await upsertChat({ id: n.id, user_id: owner.id }, { providerChatId: `12036311${stamp}@g.us`, kind: 'group', name: 'Clients' }, { silent: true });
  const rw = await createApiKey(owner.id, 'rw', owner.id, ['groups:read', 'groups:write']);
  const ro = await createApiKey(owner.id, 'ro', owner.id, ['groups:read']);
  const other = await createApiKey(stranger.id, 'other', stranger.id, ['groups:read', 'groups:write']);
  return { owner, chat, rw: rw.key, ro: ro.key, other: other.key };
}

describe('Lines: tareas en la API v1', () => {
  it('crea, lista, edita, completa y borra', async () => {
    const s = await setup('v1task');
    const due = new Date(Date.now() + 86_400_000).toISOString();
    const created = await listRoute.POST(req('POST', '/api/v1/groups/tasks', s.rw, { chatId: s.chat.id, title: 'Call back', dueAt: due, priority: 'high' }));
    expect(created.status).toBe(201);
    const task = ((await created.json()) as { data: TaskOut }).data;
    expect(task).toMatchObject({ chatId: s.chat.id, title: 'Call back', done: false, priority: 'high' });
    expect(task.dueAt).not.toBeNull();

    const open = (await (await listRoute.GET(req('GET', `/api/v1/groups/tasks?chat=${s.chat.id}`, s.ro))).json()) as { data: TaskOut[] };
    expect(open.data.map((t) => t.id)).toEqual([task.id]);

    const patched = await oneRoute.PATCH(req('PATCH', `/api/v1/groups/tasks/${task.id}`, s.rw, { title: 'Call back today', done: true }), ctx(task.id));
    expect(patched.status).toBe(200);
    expect(((await patched.json()) as { data: TaskOut }).data).toMatchObject({ title: 'Call back today', done: true });

    const stillOpen = (await (await listRoute.GET(req('GET', '/api/v1/groups/tasks', s.ro))).json()) as { data: TaskOut[] };
    expect(stillOpen.data).toEqual([]);
    const done = (await (await listRoute.GET(req('GET', '/api/v1/groups/tasks?status=done', s.ro))).json()) as { data: TaskOut[] };
    expect(done.data.map((t) => t.id)).toEqual([task.id]);

    expect((await oneRoute.DELETE(req('DELETE', `/api/v1/groups/tasks/${task.id}`, s.rw), ctx(task.id))).status).toBe(200);
    expect((await oneRoute.GET(req('GET', `/api/v1/groups/tasks/${task.id}`, s.ro), ctx(task.id))).status).toBe(404);
  });

  it('valida la entrada y respeta los scopes', async () => {
    const s = await setup('v1task-in');
    expect((await listRoute.POST(req('POST', '/api/v1/groups/tasks', s.rw, { title: 'No chat' }))).status).toBe(400);
    expect((await listRoute.POST(req('POST', '/api/v1/groups/tasks', s.rw, { chatId: s.chat.id }))).status).toBe(400);
    expect((await listRoute.POST(req('POST', '/api/v1/groups/tasks', s.rw, { chatId: s.chat.id, title: 'Old', dueAt: '2001-01-01T00:00:00Z' }))).status).toBe(400);
    expect((await listRoute.POST(req('POST', '/api/v1/groups/tasks', s.ro, { chatId: s.chat.id, title: 'Nope' }))).status).toBe(403);
  });

  it('otro workspace no ve ni toca las tareas', async () => {
    const s = await setup('v1task-ws');
    const task = ((await (await listRoute.POST(req('POST', '/api/v1/groups/tasks', s.rw, { chatId: s.chat.id, title: 'Mine' }))).json()) as { data: TaskOut }).data;
    const theirs = (await (await listRoute.GET(req('GET', '/api/v1/groups/tasks?status=all', s.other))).json()) as { data: TaskOut[] };
    expect(theirs.data).toEqual([]);
    expect((await oneRoute.PATCH(req('PATCH', `/api/v1/groups/tasks/${task.id}`, s.other, { done: true }), ctx(task.id))).status).toBe(404);
    expect((await oneRoute.DELETE(req('DELETE', `/api/v1/groups/tasks/${task.id}`, s.other), ctx(task.id))).status).toBe(404);
    expect((await listRoute.POST(req('POST', '/api/v1/groups/tasks', s.other, { chatId: s.chat.id, title: 'Sneaky' }))).status).toBe(404);
  });
});
