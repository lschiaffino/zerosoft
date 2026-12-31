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

describe('Inbox: responder por la API v1', () => {
  const sendRoute = () => import('@/lib/routes/v1/inbox/threads/[id]/messages/route');

  beforeEach(async () => {
    vi.stubEnv('GROUPS_FAKE', '1');
    vi.stubEnv('INBOX_FAKE', '1');
    const { resetFakeProvider } = await import('@/lib/groups-provider-fake');
    resetFakeProvider();
    vi.spyOn(console, 'info').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  /** Una bandeja con el WhatsApp falso conectado y un chat 1:1 con un mensaje entrante. */
  async function connected(tag: string) {
    const { getDb } = await import('@/lib/db');
    const { connectWhatsapp } = await import('@/lib/inbox/whatsapp');
    const owner = await makeUser(`inbox-v1-send-${tag}`);
    const stranger = await makeUser(`inbox-v1-send-${tag}-other`);
    const { account } = await connectWhatsapp(owner.id);
    await getDb().prepare("UPDATE inbox_accounts SET status = 'connected' WHERE id = ?").run(account.id);
    const fake = (globalThis as unknown as { __groupsFake?: Map<string, { connectedAt: number | null }> }).__groupsFake?.get(`inbox-${account.id}`);
    if (fake) fake.connectedAt = Date.now() - 5000;
    const jid = `549110007${Math.floor(1000 + Math.random() * 8999)}@s.whatsapp.net`;
    const thread = await upsertThread(account, { externalId: jid, kind: 'dm', title: 'Chat API' });
    await addMessage(thread, { externalId: `in-${thread.id}`, fromMe: false, body: 'hello?', sentAt: new Date(Date.now() - 60_000).toISOString() });
    const rw = (await createApiKey(owner.id, 'rw', owner.id, ['inbox:read', 'inbox:write'])).key;
    const ro = (await createApiKey(owner.id, 'ro', owner.id, ['inbox:read'])).key;
    const other = (await createApiKey(stranger.id, 'other', stranger.id, ['inbox:read', 'inbox:write'])).key;
    return { owner: owner.id, account, thread, jid, rw, ro, other };
  }

  it('manda ya por la cuenta del chat, una sola vez con el mismo clientId', async () => {
    const s = await connected('now');
    const { fakeSent } = await import('@/lib/groups-provider-fake');
    const { POST } = await sendRoute();
    const url = `/api/v1/inbox/threads/${s.thread.id}/messages`;
    const res = await POST(req('POST', url, s.rw, { body: 'On my way', clientId: 'api-send-0001' }), ctx(s.thread.id));
    expect(res.status).toBe(201);
    expect(((await res.json()) as { data: { body: string; fromMe: boolean } }).data).toMatchObject({ body: 'On my way', fromMe: true });
    expect(fakeSent(`inbox-${s.account.id}`).filter((m) => m.chatId === s.jid).map((m) => m.text)).toEqual(['On my way']);

    const again = await POST(req('POST', url, s.rw, { body: 'On my way', clientId: 'api-send-0001' }), ctx(s.thread.id));
    expect(again.status).toBe(201);
    expect(fakeSent(`inbox-${s.account.id}`).filter((m) => m.chatId === s.jid)).toHaveLength(1);

    const detail = ((await (await oneRoute.GET(req('GET', `/api/v1/inbox/threads/${s.thread.id}`, s.ro), ctx(s.thread.id))).json()) as { data: { messages: Array<{ body: string; fromMe: boolean }> } }).data;
    expect(detail.messages.at(-1)).toMatchObject({ body: 'On my way', fromMe: true });
  });

  it('programa con sendAt y deja el borrador con draft, sin mandar nada', async () => {
    const s = await connected('later');
    const { fakeSent } = await import('@/lib/groups-provider-fake');
    const { listScheduled } = await import('@/lib/inbox/core');
    const { POST } = await sendRoute();
    const url = `/api/v1/inbox/threads/${s.thread.id}/messages`;
    const sendAt = new Date(Date.now() + 3_600_000).toISOString();
    const res = await POST(req('POST', url, s.rw, { body: 'Reminder for later', sendAt }), ctx(s.thread.id));
    expect(res.status).toBe(201);
    const scheduled = ((await res.json()) as { data: { id: string; threadId: string; status: string; sendAt: string } }).data;
    expect(scheduled).toMatchObject({ threadId: s.thread.id, status: 'pending', sendAt });
    expect((await listScheduled(s.owner, s.thread.id)).map((q) => q.id)).toContain(scheduled.id);

    const draft = await POST(req('POST', url, s.rw, { body: 'Half written', draft: true }), ctx(s.thread.id));
    expect(draft.status).toBe(200);
    expect(((await draft.json()) as { data: { draft: string } }).data.draft).toBe('Half written');
    const detail = ((await (await oneRoute.GET(req('GET', `/api/v1/inbox/threads/${s.thread.id}`, s.ro), ctx(s.thread.id))).json()) as { data: { draft: string } }).data;
    expect(detail.draft).toBe('Half written');
    const drafts = (await (await listRoute.GET(req('GET', '/api/v1/inbox/threads?view=drafts', s.ro))).json()) as { data: Array<{ id: string }> };
    expect(drafts.data.map((t) => t.id)).toContain(s.thread.id);
    // Vacío lo borra.
    const cleared = await POST(req('POST', url, s.rw, { body: '', draft: true }), ctx(s.thread.id));
    expect(((await cleared.json()) as { data: { draft: string } }).data.draft).toBe('');
    expect(fakeSent(`inbox-${s.account.id}`).filter((m) => m.chatId === s.jid)).toHaveLength(0);
  });

  it('valida la entrada, respeta el scope y la bandeja de otra persona', async () => {
    const s = await connected('guard');
    const { fakeSent } = await import('@/lib/groups-provider-fake');
    const { POST } = await sendRoute();
    const post = (key: string, body: unknown) => POST(req('POST', `/api/v1/inbox/threads/${s.thread.id}/messages`, key, body), ctx(s.thread.id));
    const later = new Date(Date.now() + 3_600_000).toISOString();
    expect((await post(s.rw, { body: '   ' })).status).toBe(400);
    expect((await post(s.rw, {})).status).toBe(400);
    expect((await post(s.rw, { body: 'x', draft: true, sendAt: later })).status).toBe(400);
    expect((await post(s.rw, { body: 'x', sendAt: 'tomorrow' })).status).toBe(400);
    expect((await post(s.rw, { body: 'x', sendAt: '2001-01-01T00:00:00Z' })).status).toBe(400);
    expect((await post(s.rw, { body: 'x', to: 'someone else' })).status).toBe(400);
    expect((await post(s.rw, { body: 'x'.repeat(8001) })).status).toBe(400);
    expect((await post(s.ro, { body: 'x' })).status).toBe(403);
    expect((await post(s.other, { body: 'x' })).status).toBe(404);
    expect((await post(s.other, { body: 'x', draft: true })).status).toBe(404);
    expect(fakeSent(`inbox-${s.account.id}`).filter((m) => m.chatId === s.jid)).toHaveLength(0);
  });

  it('con la cuenta desconectada, 409 y no sale nada', async () => {
    const s = await connected('offline');
    const { getDb } = await import('@/lib/db');
    const { fakeSent } = await import('@/lib/groups-provider-fake');
    await getDb().prepare("UPDATE inbox_accounts SET status = 'disconnected' WHERE id = ?").run(s.account.id);
    const { POST } = await sendRoute();
    const res = await POST(req('POST', `/api/v1/inbox/threads/${s.thread.id}/messages`, s.rw, { body: 'hello' }), ctx(s.thread.id));
    expect(res.status).toBe(409);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe('not_connected');
    expect(fakeSent(`inbox-${s.account.id}`).filter((m) => m.chatId === s.jid)).toHaveLength(0);
  });

  it('un chat bloqueado con PIN no se lee, no se toca ni se responde por la API, aunque se sepa su id', async () => {
    const s = await setup('locked');
    const { setChatsLocked } = await import('@/lib/chat-lock');
    expect((await oneRoute.GET(req('GET', `/api/v1/inbox/threads/${s.thread.id}`, s.ro), ctx(s.thread.id))).status).toBe(200);
    const ownerId = (await (await import('@/lib/db')).getDb().prepare('SELECT owner_id FROM inbox_threads WHERE id = ?').get(s.thread.id)) as { owner_id: string };
    await setChatsLocked('inbox', ownerId.owner_id, ownerId.owner_id, [s.thread.id], true);

    const one = await oneRoute.GET(req('GET', `/api/v1/inbox/threads/${s.thread.id}`, s.ro), ctx(s.thread.id));
    expect(one.status).toBe(404);
    expect(JSON.stringify(await one.json())).not.toContain('first');
    const act = await actionRoute.POST(req('POST', `/api/v1/inbox/threads/${s.thread.id}/actions`, s.rw, { action: 'read' }), ctx(s.thread.id));
    expect(act.status).toBe(404);
    const send = await (await sendRoute()).POST(req('POST', `/api/v1/inbox/threads/${s.thread.id}/messages`, s.rw, { body: 'hola', draft: true }), ctx(s.thread.id));
    expect(send.status).toBe(404);
    const list = (await (await listRoute.GET(req('GET', '/api/v1/inbox/threads?view=inbox', s.ro))).json()) as { data: ThreadOut[] };
    expect(list.data.map((t) => t.id)).not.toContain(s.thread.id);

    // Desbloqueado vuelve a responder.
    await setChatsLocked('inbox', ownerId.owner_id, ownerId.owner_id, [s.thread.id], false);
    expect((await oneRoute.GET(req('GET', `/api/v1/inbox/threads/${s.thread.id}`, s.ro), ctx(s.thread.id))).status).toBe(200);
  });
});
