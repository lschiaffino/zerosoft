/**
 * Inbox en la API pública v1 (/api/v1/inbox/threads): listar, leer un hilo con sus mensajes y aplicarle acciones con
 * una key. El Inbox es personal: la key de otra persona (aunque sea del mismo workspace) no ve ni toca la bandeja,
 * una key sin el scope recibe 403 y una de solo lectura no escribe. Datos inventados.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addMessage, createAccount, upsertThread } from '@/lib/inbox/core';
import { createApiKey } from '@/lib/api-auth';
import { makeUser } from './helpers';

vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

const listRoute = await import('@/app/api/v1/inbox/threads/route');
const oneRoute = await import('@/lib/routes/v1/inbox/threads/[id]/route');
const actionRoute = await import('@/lib/routes/v1/inbox/threads/[id]/actions/route');

beforeEach(() => {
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

type ThreadOut = { id: string; title: string; unread: number; done: boolean; archived: boolean; pinned: boolean; snoozedUntil: string | null };

async function setup(tag: string) {
  const owner = await makeUser(`inbox-v1-${tag}`);
  const stranger = await makeUser(`inbox-v1-${tag}-other`);
  const acc = await createAccount(owner.id, { kind: 'whatsapp', provider: 'fake', label: 'WhatsApp' });
  const thread = await upsertThread(acc, { externalId: `${Math.floor(Math.random() * 1e12)}@s.whatsapp.net`, kind: 'dm', title: 'Chat 1' });
  await addMessage(thread, { externalId: `m1-${thread.id}`, fromMe: false, body: 'first', sentAt: new Date(Date.now() - 60_000).toISOString() });
  await addMessage(thread, { externalId: `m2-${thread.id}`, fromMe: true, body: 'second', sentAt: new Date().toISOString() });
  const rw = (await createApiKey(owner.id, 'rw', owner.id, ['inbox:read', 'inbox:write'])).key;
  const ro = (await createApiKey(owner.id, 'ro', owner.id, ['inbox:read'])).key;
  const noScope = (await createApiKey(owner.id, 'crm', owner.id, ['crm:read'])).key;
  // Una key de "todos" (como las de siempre, '*'): el Inbox no entra salvo que se tilde a propósito.
  const all = (await createApiKey(owner.id, 'all', owner.id)).key;
  const other = (await createApiKey(stranger.id, 'other', stranger.id, ['inbox:read', 'inbox:write'])).key;
  return { thread, rw, ro, noScope, all, other };
}

describe('Inbox: API v1', () => {
  it('lista, lee un hilo con sus mensajes y aplica acciones', async () => {
    const s = await setup('flow');
    const list = await listRoute.GET(req('GET', '/api/v1/inbox/threads?view=inbox', s.ro));
    expect(list.status).toBe(200);
    const listed = (await list.json()) as { data: ThreadOut[]; next: string | null };
    expect(listed.data.map((t) => t.id)).toContain(s.thread.id);

    const one = await oneRoute.GET(req('GET', `/api/v1/inbox/threads/${s.thread.id}`, s.ro), ctx(s.thread.id));
    expect(one.status).toBe(200);
    const detail = ((await one.json()) as { data: ThreadOut & { messages: Array<{ body: string; fromMe: boolean }> } }).data;
    expect(detail.title).toBe('Chat 1');
    expect(detail.messages.map((m) => m.body)).toEqual(['first', 'second']);

    const done = await actionRoute.POST(req('POST', `/api/v1/inbox/threads/${s.thread.id}/actions`, s.rw, { action: 'done' }), ctx(s.thread.id));
    expect(done.status).toBe(200);
    expect(((await done.json()) as { data: ThreadOut }).data.done).toBe(true);
    const doneList = (await (await listRoute.GET(req('GET', '/api/v1/inbox/threads?view=done', s.ro))).json()) as { data: ThreadOut[] };
    expect(doneList.data.map((t) => t.id)).toContain(s.thread.id);

    const until = new Date(Date.now() + 86_400_000).toISOString();
    const snoozed = await actionRoute.POST(req('POST', `/api/v1/inbox/threads/${s.thread.id}/actions`, s.rw, { action: 'snooze', until }), ctx(s.thread.id));
    expect(snoozed.status).toBe(200);
    expect(((await snoozed.json()) as { data: ThreadOut }).data.snoozedUntil).not.toBeNull();

    const archived = await actionRoute.POST(req('POST', `/api/v1/inbox/threads/${s.thread.id}/actions`, s.rw, { action: 'archive' }), ctx(s.thread.id));
    expect(((await archived.json()) as { data: ThreadOut }).data.archived).toBe(true);
  });

  it('valida la entrada', async () => {
    const s = await setup('input');
    const post = (body: unknown) => actionRoute.POST(req('POST', `/api/v1/inbox/threads/${s.thread.id}/actions`, s.rw, body), ctx(s.thread.id));
    expect((await post({ action: 'explode' })).status).toBe(400);
    expect((await post({ action: 'snooze' })).status).toBe(400);
    expect((await post({ action: 'snooze', until: '2001-01-01T00:00:00Z' })).status).toBe(400);
    expect((await post({ action: 'vip' })).status).toBe(400);
    expect((await listRoute.GET(req('GET', '/api/v1/inbox/threads?view=removed', s.ro))).status).toBe(400);
    expect((await listRoute.GET(req('GET', '/api/v1/inbox/threads?view=nope', s.ro))).status).toBe(400);
  });

  it('respeta los scopes', async () => {
    const s = await setup('scopes');
    expect((await listRoute.GET(req('GET', '/api/v1/inbox/threads', s.noScope))).status).toBe(403);
    expect((await listRoute.GET(req('GET', '/api/v1/inbox/threads', s.all))).status).toBe(403);
    expect((await oneRoute.GET(req('GET', `/api/v1/inbox/threads/${s.thread.id}`, s.all), ctx(s.thread.id))).status).toBe(403);
    expect((await actionRoute.POST(req('POST', `/api/v1/inbox/threads/${s.thread.id}/actions`, s.ro, { action: 'done' }), ctx(s.thread.id))).status).toBe(403);
    expect((await listRoute.GET(req('GET', '/api/v1/inbox/threads', 'zs_not_a_key'))).status).toBe(401);
  });

  it('la key de otra persona no ve ni toca la bandeja', async () => {
    const s = await setup('stranger');
    const list = (await (await listRoute.GET(req('GET', '/api/v1/inbox/threads', s.other))).json()) as { data: ThreadOut[] };
    expect(list.data.map((t) => t.id)).not.toContain(s.thread.id);
    expect((await oneRoute.GET(req('GET', `/api/v1/inbox/threads/${s.thread.id}`, s.other), ctx(s.thread.id))).status).toBe(404);
    expect((await actionRoute.POST(req('POST', `/api/v1/inbox/threads/${s.thread.id}/actions`, s.other, { action: 'done' }), ctx(s.thread.id))).status).toBe(404);
    const mine = ((await (await oneRoute.GET(req('GET', `/api/v1/inbox/threads/${s.thread.id}`, s.ro), ctx(s.thread.id))).json()) as { data: ThreadOut }).data;
    expect(mine.done).toBe(false);
  });
});
