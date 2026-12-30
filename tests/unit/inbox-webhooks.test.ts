/**
 * Webhooks personales de Inbox (/api/v1/inbox/webhooks): cada persona crea los suyos con su key y recibe solo los
 * mensajes que entran a SU bandeja. Otro miembro, ni con su key, los ve ni los borra; la lista del workspace
 * (Ajustes › API de los admins) no los muestra; sus mensajes nunca llegan al webhook de otra persona; los chats con
 * PIN, lo propio y el historial no avisan. Datos inventados.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addMessage, createAccount, upsertThread } from '@/lib/inbox/core';
import { createApiKey } from '@/lib/api-auth';
import { getDb } from '@/lib/db';
import { listWebhooks } from '@/lib/webhooks';
import { emitInboxMessage } from '@/lib/inbox/webhooks';
import { setChatsLocked } from '@/lib/chat-lock';
import { makeUser } from './helpers';

vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

const listRoute = await import('@/app/api/v1/inbox/webhooks/route');
const oneRoute = await import('@/lib/routes/v1/inbox/webhooks/[id]/route');

beforeEach(() => {
  vi.stubEnv('RATE_LIMIT_DISABLED', 'true');
  vi.stubEnv('ALLOW_PRIVATE_WEBHOOKS', 'true');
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

async function deliveries(hookId: string): Promise<Array<{ event: string; payload: string }>> {
  return (await getDb().prepare('SELECT event, payload FROM webhook_deliveries WHERE webhook_id = ?').all(hookId)) as Array<{ event: string; payload: string }>;
}

async function setup(tag: string) {
  const owner = await makeUser(`ibhook-${tag}`);
  const other = await makeUser(`ibhook-${tag}-other`);
  const acc = await createAccount(owner.id, { kind: 'whatsapp', provider: 'fake', label: 'WhatsApp' });
  const thread = await upsertThread(acc, { externalId: `${Math.floor(Math.random() * 1e12)}@s.whatsapp.net`, kind: 'dm', title: 'Chat 1' });
  const key = (await createApiKey(owner.id, 'agent', owner.id, ['inbox:read'])).key;
  const otherKey = (await createApiKey(other.id, 'other', other.id, ['inbox:read'])).key;
  return { owner, other, acc, thread, key, otherKey };
}

describe('Inbox: webhooks personales', () => {
  it('crea, lista y borra con la key propia; otra persona ni los ve ni los borra; no salen en el workspace', async () => {
    const s = await setup('crud');
    const created = await listRoute.POST(req('POST', '/api/v1/inbox/webhooks', s.key, { url: 'http://127.0.0.1:9/agent' }));
    expect(created.status).toBe(201);
    const hook = ((await created.json()) as { data: { id: string; secret: string; events: string[] } }).data;
    expect(hook.secret).toMatch(/^whsec_/);
    expect(hook.events).toEqual(['inbox.message.received']);

    const mine = (await (await listRoute.GET(req('GET', '/api/v1/inbox/webhooks', s.key))).json()) as { data: Array<{ id: string }> };
    expect(mine.data.map((h) => h.id)).toEqual([hook.id]);
    expect(JSON.stringify(mine)).not.toContain('whsec_');

    const theirs = (await (await listRoute.GET(req('GET', '/api/v1/inbox/webhooks', s.otherKey))).json()) as { data: unknown[] };
    expect(theirs.data).toEqual([]);
    expect((await oneRoute.DELETE(req('DELETE', `/api/v1/inbox/webhooks/${hook.id}`, s.otherKey), ctx(hook.id))).status).toBe(404);
    expect((await oneRoute.PATCH(req('PATCH', `/api/v1/inbox/webhooks/${hook.id}`, s.otherKey, { active: false }), ctx(hook.id))).status).toBe(404);

    // Ajustes › API del workspace no lo lista.
    expect((await listWebhooks(s.owner.id)).map((h) => h.id)).not.toContain(hook.id);

    expect((await oneRoute.DELETE(req('DELETE', `/api/v1/inbox/webhooks/${hook.id}`, s.key), ctx(hook.id))).status).toBe(204);
    const after = (await (await listRoute.GET(req('GET', '/api/v1/inbox/webhooks', s.key))).json()) as { data: unknown[] };
    expect(after.data).toEqual([]);
  });

  it('un mensaje que entra avisa solo al webhook de la dueña; lo propio, el historial y los chats con PIN no', async () => {
    const s = await setup('emit');
    const mine = ((await (await listRoute.POST(req('POST', '/api/v1/inbox/webhooks', s.key, { url: 'http://127.0.0.1:9/mine' }))).json()) as { data: { id: string } }).data.id;
    const theirs = ((await (await listRoute.POST(req('POST', '/api/v1/inbox/webhooks', s.otherKey, { url: 'http://127.0.0.1:9/theirs' }))).json()) as { data: { id: string } }).data.id;

    const sentAt = new Date().toISOString();
    await emitInboxMessage(s.thread, 'ibm_1', { externalId: 'x1', fromMe: false, body: 'hola', senderName: 'Ana' }, sentAt);
    const got = await deliveries(mine);
    expect(got).toHaveLength(1);
    expect(got[0].event).toBe('inbox.message.received');
    const body = JSON.parse(got[0].payload) as { data: { thread: { id: string }; message: { id: string; body: string } } };
    expect(body.data.thread.id).toBe(s.thread.id);
    expect(body.data.message).toMatchObject({ id: 'ibm_1', body: 'hola' });
    expect(await deliveries(theirs)).toHaveLength(0);

    await emitInboxMessage(s.thread, 'ibm_2', { externalId: 'x2', fromMe: true, body: 'mío' }, sentAt);
    await emitInboxMessage(s.thread, 'ibm_3', { externalId: 'x3', fromMe: false, body: 'viejo', history: true }, sentAt);
    await emitInboxMessage(s.thread, 'ibm_4', { externalId: 'x4', fromMe: false, body: 'atrasado' }, new Date(Date.now() - 3_600_000).toISOString());
    expect(await deliveries(mine)).toHaveLength(1);

    await setChatsLocked('inbox', s.owner.id, s.owner.id, [s.thread.id], true);
    await emitInboxMessage(s.thread, 'ibm_5', { externalId: 'x5', fromMe: false, body: 'secreto' }, sentAt);
    expect(await deliveries(mine)).toHaveLength(1);
  });

  it('pausado no avisa; la ingesta real (addMessage) dispara el aviso', async () => {
    const s = await setup('ingest');
    const id = ((await (await listRoute.POST(req('POST', '/api/v1/inbox/webhooks', s.key, { url: 'http://127.0.0.1:9/a' }))).json()) as { data: { id: string } }).data.id;
    await addMessage(s.thread, { externalId: `live-${s.thread.id}`, fromMe: false, body: 'en vivo', sentAt: new Date().toISOString() });
    await vi.waitFor(async () => expect(await deliveries(id)).toHaveLength(1), { timeout: 3000 });

    expect((await oneRoute.PATCH(req('PATCH', `/api/v1/inbox/webhooks/${id}`, s.key, { active: false }), ctx(id))).status).toBe(200);
    await emitInboxMessage(s.thread, 'ibm_9', { externalId: 'x9', fromMe: false, body: 'pausado' }, new Date().toISOString());
    expect(await deliveries(id)).toHaveLength(1);
  });
});
