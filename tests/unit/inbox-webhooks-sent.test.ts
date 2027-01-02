/**
 * Webhooks de Inbox para lo propio (inbox.message.sent) y las reacciones (inbox.reaction.*): son opcionales (el de
 * siempre sigue siendo solo lo que entra), avisan una sola vez aunque llegue el eco del teléfono, dicen desde dónde
 * salió (app, api, mcp, assistant, scheduled, phone, device) y con qué key, y `excludeOwnApiKey` saltea lo que mandó
 * la misma key del webhook. Siempre solo a los webhooks de la dueña. Datos inventados.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addMessage, addMessageToChat, createAccount, upsertThread, type ThreadRow } from '@/lib/inbox/core';
import { createApiKey, requireApiUser } from '@/lib/api-auth';
import { getDb } from '@/lib/db';
import { emitInboxSent, INBOX_WEBHOOK_EVENTS } from '@/lib/inbox/webhooks';
import { storeReaction } from '@/lib/inbox/wa-meta';
import { currentSendOrigin, runWithSendOrigin } from '@/lib/send-origin';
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

const ALL = [...INBOX_WEBHOOK_EVENTS];
const noWait = () => Promise.resolve();
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
/** Cada llamada a la API en su propio contexto, como un request: su origen "api" no queda en el del test. */
const own = <T>(fn: () => Promise<T>) => runWithSendOrigin({ via: 'api' }, fn);
const req = (method: string, url: string, key: string, body?: unknown) =>
  new Request(`http://localhost${url}`, {
    method,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
  });

type Delivery = { event: string; data: Record<string, unknown> & { message?: { id: string }; reaction?: { emoji: string; removed: boolean } } };

async function deliveries(hookId: string, event?: string): Promise<Delivery[]> {
  const rows = (await getDb().prepare('SELECT event, payload FROM webhook_deliveries WHERE webhook_id = ? ORDER BY created_at').all(hookId)) as Array<{ event: string; payload: string }>;
  return rows.filter((r) => !event || r.event === event).map((r) => ({ event: r.event, data: (JSON.parse(r.payload) as { data: Delivery['data'] }).data }));
}

async function createHook(key: string, body: Record<string, unknown>): Promise<string> {
  const res = await own(() => listRoute.POST(req('POST', '/api/v1/inbox/webhooks', key, { url: 'http://127.0.0.1:9/agent', ...body })));
  expect(res.status).toBe(201);
  return ((await res.json()) as { data: { id: string } }).data.id;
}

let seq = 0;
async function setup(tag: string) {
  const owner = await makeUser(`ibsent-${tag}`);
  const other = await makeUser(`ibsent-${tag}-other`);
  const acc = await createAccount(owner.id, { kind: 'whatsapp', provider: 'fake', label: 'WhatsApp' });
  const jid = `${Math.floor(Math.random() * 1e12)}@s.whatsapp.net`;
  const thread = await upsertThread(acc, { externalId: jid, kind: 'dm', title: 'Chat 1' });
  const created = await createApiKey(owner.id, 'agent', owner.id, ['inbox:read']);
  const otherKey = (await createApiKey(other.id, 'other', other.id, ['inbox:read'])).key;
  return { owner, other, acc, jid, thread, key: created.key, keyId: created.id, otherKey };
}
const ext = () => `wamid-${Date.now()}-${seq++}`;

describe('Inbox: webhooks de lo propio y de reacciones', () => {
  it('el de siempre sigue siendo solo lo que entra: lo propio no le llega', async () => {
    const s = await setup('default');
    const hook = await createHook(s.key, {});
    const list = (await (await own(() => listRoute.GET(req('GET', '/api/v1/inbox/webhooks', s.key)))).json()) as { data: Array<{ events: string[]; excludeOwnApiKey: boolean }>; events: string[] };
    expect(list.data[0]).toMatchObject({ events: ['inbox.message.received'], excludeOwnApiKey: false });
    expect(list.events).toEqual(ALL);

    await addMessage(s.thread, { externalId: ext(), fromMe: true, body: 'mío', sentAt: new Date().toISOString() });
    await emitInboxSent(s.thread, 'ibm_x', { externalId: ext(), fromMe: true, body: 'mío' }, new Date().toISOString(), { via: 'app' }, noWait);
    await new Promise((r) => setTimeout(r, 200));
    expect(await deliveries(hook)).toHaveLength(0);
  });

  it('lo mandado desde acá avisa una vez, con desde dónde salió; el eco del teléfono no repite', async () => {
    const s = await setup('app');
    const hook = await createHook(s.key, { events: ['inbox.message.sent'] });
    const id = ext();
    const sentAt = new Date().toISOString();
    await addMessage(s.thread, { externalId: id, fromMe: true, body: 'hola', sentAt });
    await vi.waitFor(async () => expect(await deliveries(hook)).toHaveLength(1), { timeout: 3000 });
    const [d] = await deliveries(hook);
    expect(d.event).toBe('inbox.message.sent');
    expect(d.data).toMatchObject({ direction: 'out', sentVia: 'app', apiKeyId: null });

    // Llega el eco por el webhook de WhatsApp: mismo id, no entra ni avisa.
    const echo = await addMessageToChat(s.acc, { externalId: s.jid, kind: 'dm', title: 'Chat 1' }, { externalId: id, fromMe: true, body: 'hola', sentAt });
    expect(echo.added).toBe(false);
    await new Promise((r) => setTimeout(r, 200));
    expect(await deliveries(hook)).toHaveLength(1);
  });

  it('si el eco del teléfono gana, su aviso sale con el origen de acá, una sola vez', async () => {
    const s = await setup('echo-first');
    const hook = await createHook(s.key, { events: ['inbox.message.sent'] });
    const id = ext();
    const sentAt = new Date().toISOString();
    const echo = await addMessageToChat(s.acc, { externalId: s.jid, kind: 'dm', title: 'Chat 1' }, { externalId: id, fromMe: true, body: 'hola', sentAt });
    expect(echo.added).toBe(true);
    // El envío por la API termina después: su fila no entra (ya está el eco) y le deja el origen.
    const added = await runWithSendOrigin({ via: 'api', key: s.keyId }, () => addMessage(s.thread, { externalId: id, fromMe: true, body: 'hola', sentAt }));
    expect(added).toBe(false);
    await emitInboxSent(echo.thread, echo.id, { externalId: id, fromMe: true, body: 'hola' }, sentAt, 'echo', noWait);
    const got = await deliveries(hook);
    expect(got).toHaveLength(1);
    expect(got[0].data).toMatchObject({ sentVia: 'api', apiKeyId: s.keyId });
  });

  it('lo que se manda desde el teléfono avisa como phone', async () => {
    const s = await setup('phone');
    const hook = await createHook(s.key, { events: ['inbox.message.sent'] });
    const id = ext();
    const sentAt = new Date().toISOString();
    const echo = await addMessageToChat(s.acc, { externalId: s.jid, kind: 'dm', title: 'Chat 1' }, { externalId: id, fromMe: true, body: 'desde el celu', sentAt });
    await emitInboxSent(echo.thread, echo.id, { externalId: id, fromMe: true, body: 'desde el celu' }, sentAt, 'echo', noWait);
    const got = await deliveries(hook);
    expect(got).toHaveLength(1);
    expect(got[0].data).toMatchObject({ direction: 'out', sentVia: 'phone', apiKeyId: null });
  });

  it('cada origen llega con su nombre: api, mcp, assistant, scheduled, device', async () => {
    const s = await setup('sources');
    const hook = await createHook(s.key, { events: ['inbox.message.sent'] });
    const at = () => new Date().toISOString();
    await runWithSendOrigin({ via: 'mcp', key: 'grant:g1', client: 'Agent' }, () => addMessage(s.thread, { externalId: ext(), fromMe: true, body: 'a', sentAt: at() }));
    await runWithSendOrigin({ via: 'assistant' }, () => addMessage(s.thread, { externalId: ext(), fromMe: true, body: 'b', sentAt: at() }));
    await runWithSendOrigin({ via: 'scheduled' }, () => addMessage(s.thread, { externalId: ext(), fromMe: true, body: 'c', sentAt: at() }));
    await addMessage(s.thread, { externalId: ext(), fromMe: true, body: 'd', sentAt: at(), viaDevice: true });
    await vi.waitFor(async () => expect(await deliveries(hook)).toHaveLength(4), { timeout: 3000 });
    const vias = (await deliveries(hook)).map((d) => d.data.sentVia).sort();
    expect(vias).toEqual(['assistant', 'device', 'mcp', 'scheduled']);
    const mcp = (await deliveries(hook)).find((d) => d.data.sentVia === 'mcp');
    expect(mcp?.data).toMatchObject({ apiKeyId: 'grant:g1', client: 'Agent' });
  });

  it('una ruta de la API marca lo que manda con su key', async () => {
    const s = await setup('api-route');
    const origin = await new Promise<ReturnType<typeof currentSendOrigin>>((resolve, reject) => {
      // Un contexto limpio, como el de un request.
      setImmediate(() => {
        void (async () => {
          const auth = await requireApiUser(req('GET', '/api/v1/inbox/threads', s.key), 'inbox:read');
          if ('res' in auth) throw new Error('auth');
          return currentSendOrigin();
        })().then(resolve, reject);
      });
    });
    expect(origin).toMatchObject({ via: 'api', key: s.keyId });
  });

  it('excludeOwnApiKey saltea lo que mandó la misma key; lo de otra key o el teléfono sí llega', async () => {
    const s = await setup('loop');
    const guarded = await createHook(s.key, { events: ['inbox.message.sent'], excludeOwnApiKey: true });
    const open = await createHook(s.key, { events: ['inbox.message.sent'] });
    const list = (await (await own(() => listRoute.GET(req('GET', '/api/v1/inbox/webhooks', s.key)))).json()) as { data: Array<{ id: string; excludeOwnApiKey: boolean }> };
    expect(list.data.find((h) => h.id === guarded)?.excludeOwnApiKey).toBe(true);
    expect(list.data.find((h) => h.id === open)?.excludeOwnApiKey).toBe(false);

    const at = new Date().toISOString();
    await emitInboxSent(s.thread, 'ibm_own', { externalId: ext(), fromMe: true, body: 'bot' }, at, { via: 'api', key: s.keyId }, noWait);
    expect(await deliveries(guarded)).toHaveLength(0);
    expect(await deliveries(open)).toHaveLength(1);

    await emitInboxSent(s.thread, 'ibm_other', { externalId: ext(), fromMe: true, body: 'otra key' }, at, { via: 'api', key: 'otra' }, noWait);
    await emitInboxSent(s.thread, 'ibm_app', { externalId: ext(), fromMe: true, body: 'app' }, at, { via: 'app' }, noWait);
    expect(await deliveries(guarded)).toHaveLength(2);
  });

  it('solo a los webhooks de la dueña; PATCH de eventos solo sobre los propios', async () => {
    const s = await setup('scope');
    const mine = await createHook(s.key, { events: ['inbox.message.received'] });
    const theirs = await createHook(s.otherKey, { events: ALL });
    expect((await own(() => oneRoute.PATCH(req('PATCH', `/api/v1/inbox/webhooks/${mine}`, s.otherKey, { events: ALL }), ctx(mine)))).status).toBe(404);
    const patched = await own(() => oneRoute.PATCH(req('PATCH', `/api/v1/inbox/webhooks/${mine}`, s.key, { events: ['inbox.message.received', 'inbox.message.sent'] }), ctx(mine)));
    expect(patched.status).toBe(200);
    expect((await own(() => oneRoute.PATCH(req('PATCH', `/api/v1/inbox/webhooks/${mine}`, s.key, { events: ['nope'] }), ctx(mine)))).status).toBe(400);

    await emitInboxSent(s.thread, 'ibm_s', { externalId: ext(), fromMe: true, body: 'mío' }, new Date().toISOString(), { via: 'app' }, noWait);
    expect(await deliveries(mine)).toHaveLength(1);
    expect(await deliveries(theirs)).toHaveLength(0);
  });

  it('reacciones: recibida, propia (una vez aunque llegue el eco), cambiada y sacada', async () => {
    const s = await setup('react');
    const hook = await createHook(s.key, { events: ['inbox.reaction.received', 'inbox.reaction.sent'] });
    const plain = await createHook(s.key, {});
    const target = ext();
    await addMessage(s.thread as ThreadRow, { externalId: target, fromMe: false, body: 'hola', senderName: 'Ana', sentAt: new Date().toISOString() });
    const who = { owner: s.owner.id, fromMe: false };
    const at = () => new Date().toISOString();

    await storeReaction(s.acc, s.jid, target, { emoji: '👍', by: '5490000000001', name: 'Ana', at: at() }, who);
    await vi.waitFor(async () => expect(await deliveries(hook, 'inbox.reaction.received')).toHaveLength(1), { timeout: 3000 });
    // Un reintento del mismo evento no repite.
    await storeReaction(s.acc, s.jid, target, { emoji: '👍', by: '5490000000001', name: 'Ana', at: at() }, who);

    const mine = { owner: s.owner.id, fromMe: true };
    await runWithSendOrigin({ via: 'api', key: s.keyId }, () => storeReaction(s.acc, s.jid, target, { emoji: '❤️', by: 'me', name: '', at: at() }, { ...mine, origin: currentSendOrigin() }));
    // El eco del teléfono de esa misma reacción.
    await storeReaction(s.acc, s.jid, target, { emoji: '❤️', by: 'me', name: '', at: at() }, { ...mine, origin: { via: 'phone' } });
    await storeReaction(s.acc, s.jid, target, { emoji: '', by: 'me', name: '', at: at() }, { ...mine, origin: { via: 'phone' } });
    await vi.waitFor(async () => expect(await deliveries(hook, 'inbox.reaction.sent')).toHaveLength(2), { timeout: 3000 });
    await new Promise((r) => setTimeout(r, 200));
    expect(await deliveries(hook, 'inbox.reaction.received')).toHaveLength(1);
    const sent = await deliveries(hook, 'inbox.reaction.sent');
    expect(sent).toHaveLength(2);
    sent.sort((a, b) => (a.data.reaction?.emoji ? 0 : 1) - (b.data.reaction?.emoji ? 0 : 1));
    expect(sent[0].data).toMatchObject({ direction: 'out', sentVia: 'api', apiKeyId: s.keyId, reaction: { emoji: '❤️', removed: false } });
    expect(sent[1].data).toMatchObject({ sentVia: 'phone', reaction: { emoji: '', removed: true } });
    expect((await deliveries(plain)).filter((d) => d.event.startsWith('inbox.reaction.'))).toHaveLength(0);
  });
});
