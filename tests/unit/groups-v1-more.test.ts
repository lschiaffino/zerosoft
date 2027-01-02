/**
 * Lines en la API pública v1, lo que antes solo hacía la pantalla: subir archivos (multipart o por URL, con
 * safe-fetch), reaccionar, destacar, editar, fijar, reenviar, borrar para todos y bajar el archivo de un mensaje.
 * Con el acceso de la pantalla: un miembro sin la línea (restringida) recibe 404 y no manda nada; otro workspace, 404;
 * una key de solo lectura no escribe. Proveedor falso; teléfonos inventados (54900…).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import { connectNumber, createNumber, getNumberRowById, ingestEvents, listChats, listMessages } from '@/lib/groups';
import { createApiKey } from '@/lib/api-auth';
import { setLineAccess } from '@/lib/groups-lines';
import { fakeSent, resetFakeProvider } from '@/lib/groups-provider-fake';
import { workspaceWithMember } from './access-helpers';

vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

const actions = await import('@/lib/routes/v1/groups/messages/[id]/actions/route');
const one = await import('@/lib/routes/v1/groups/messages/[id]/route');
const media = await import('@/lib/routes/v1/groups/messages/[id]/media/route');
const uploads = await import('@/app/api/v1/groups/uploads/route');
const thread = await import('@/lib/routes/v1/groups/chats/[id]/messages/route');

beforeEach(() => {
  vi.stubEnv('GROUPS_FAKE', '1');
  vi.stubEnv('RATE_LIMIT_DISABLED', 'true');
  resetFakeProvider();
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const PNG = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex');
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const req = (method: string, url: string, key: string, body?: unknown) =>
  new Request(`http://localhost${url}`, {
    method,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
  });
const fakeState = (id: string) => (globalThis as unknown as { __groupsFake: Map<string, { connectedAt: number | null }> }).__groupsFake.get(id);

async function world(label: string) {
  const w = await workspaceWithMember(label);
  const ws = w.owner.id;
  const n = await createNumber(ws, ws, { provider: 'fake', name: `Line ${label}` });
  await connectNumber(ws, n.id);
  const st = fakeState(n.id);
  if (st) st.connectedAt = Date.now() - 5000;
  await getDb().prepare("UPDATE groups_numbers SET status = 'connected', phone = '5490000000300' WHERE id = ?").run(n.id);
  const row = (await getNumberRowById(n.id))!;
  const stamp = `${Date.now()}${Math.floor(Math.random() * 1000)}`;
  const a = `1203630${stamp}1@g.us`;
  const b = `1203630${stamp}2@g.us`;
  await ingestEvents(row, [
    { type: 'message', chatId: a, isGroup: true, chatName: `A ${label}`, fromMe: false, senderPhone: '5490000000301', senderName: '', providerMessageId: `a-${stamp}`, body: 'hello' },
    { type: 'message', chatId: b, isGroup: true, chatName: `B ${label}`, fromMe: false, senderPhone: '5490000000302', senderName: '', providerMessageId: `b-${stamp}`, body: 'hi' },
  ]);
  const chats = (await listChats(ws, ws)).rows;
  const chatA = chats.find((c) => c.name === `A ${label}`)!;
  const chatB = chats.find((c) => c.name === `B ${label}`)!;
  const incoming = (await listMessages(ws, chatA.id, {})).at(-1)!;
  // Solo `friend` (y los admins) ve la línea; `member`, no.
  await setLineAccess(ws, n.id, { ownerId: ws, visibility: 'restricted', personIds: [w.friend.id], teamIds: [] });
  const rw = (await createApiKey(ws, 'rw', w.friend.id, ['groups:read', 'groups:write'])).key;
  const ro = (await createApiKey(ws, 'ro', w.friend.id, ['groups:read'])).key;
  const member = (await createApiKey(ws, 'member', w.member.id, ['groups:read', 'groups:write'])).key;
  const stranger = (await createApiKey(w.stranger.id, 'x', w.stranger.id, ['groups:read', 'groups:write'])).key;
  return { ws, n, a, b, chatA, chatB, incoming, rw, ro, member, stranger, friendId: w.friend.id, memberId: w.member.id };
}

describe('Lines API v1: acciones sobre un mensaje', () => {
  it('reacciona, destaca, reenvía, edita y borra para todos', async () => {
    const x = await world('v1m-act');
    const act = (key: string, id: string, body: unknown) => actions.POST(req('POST', `/api/v1/groups/messages/${id}/actions`, key, body), ctx(id));
    expect((await act(x.rw, x.incoming.id, { action: 'react', emoji: '👍' })).status).toBe(200);
    expect((await act(x.rw, x.incoming.id, { action: 'star' })).status).toBe(200);
    const fwd = await act(x.rw, x.incoming.id, { action: 'forward', chatIds: [x.chatB.id] });
    expect(fwd.status).toBe(200);
    expect(fakeSent(x.n.id).filter((m) => m.chatId === x.a).map((m) => m.kind)).toEqual(['reaction']);
    expect(fakeSent(x.n.id).filter((m) => m.chatId === x.b)).toHaveLength(1);

    const sent = await thread.POST(req('POST', `/api/v1/groups/chats/${x.chatA.id}/messages`, x.rw, { body: 'typo' }), ctx(x.chatA.id));
    const mine = ((await sent.json()) as { data: { id: string } }).data;
    const edited = await act(x.rw, mine.id, { action: 'edit', body: 'fixed' });
    expect(edited.status).toBe(200);
    expect(((await edited.json()) as { data: { body: string } }).data.body).toBe('fixed');
    expect((await one.DELETE(req('DELETE', `/api/v1/groups/messages/${mine.id}`, x.rw), ctx(mine.id))).status).toBe(200);
    expect(fakeSent(x.n.id).filter((m) => m.chatId === x.a).map((m) => m.kind)).toEqual(['reaction', 'text', 'edit', 'delete']);
  });

  it('un miembro sin la línea, otro workspace y una key de solo lectura no tocan nada', async () => {
    const x = await world('v1m-deny');
    const act = (key: string, body: unknown) => actions.POST(req('POST', `/api/v1/groups/messages/${x.incoming.id}/actions`, key, body), ctx(x.incoming.id));
    expect((await act(x.member, { action: 'react', emoji: '👍' })).status).toBe(404);
    expect((await act(x.stranger, { action: 'react', emoji: '👍' })).status).toBe(404);
    expect((await act(x.ro, { action: 'react', emoji: '👍' })).status).toBe(403);
    expect((await act(x.rw, { action: 'retry' })).status).toBe(400);
    expect((await one.DELETE(req('DELETE', `/api/v1/groups/messages/${x.incoming.id}`, x.member), ctx(x.incoming.id))).status).toBe(404);
    expect((await media.GET(req('GET', `/api/v1/groups/messages/${x.incoming.id}/media`, x.member), ctx(x.incoming.id))).status).toBe(404);
    // Reenviar a un chat que la key no ve: no sale.
    const other = await world('v1m-deny2');
    await actions.POST(req('POST', `/api/v1/groups/messages/${x.incoming.id}/actions`, x.rw, { action: 'forward', chatIds: [other.chatA.id] }), ctx(x.incoming.id));
    expect(fakeSent(other.n.id)).toHaveLength(0);
    expect(fakeSent(x.n.id)).toHaveLength(0);
  });
});

describe('Lines API v1: archivos', () => {
  it('sube por multipart, manda el archivo y lo baja', async () => {
    const x = await world('v1m-up');
    const form = new FormData();
    form.append('file', new File([PNG], 'pic.png', { type: 'image/png' }));
    const up = await uploads.POST(new Request('http://localhost/api/v1/groups/uploads', { method: 'POST', body: form, headers: { authorization: `Bearer ${x.rw}` } }));
    expect(up.status).toBe(201);
    const file = ((await up.json()) as { data: { url: string; mimetype: string; filename: string } }).data;
    expect(file).toMatchObject({ mimetype: 'image/png', filename: 'pic.png' });
    expect(file.url).toMatch(/^\/api\/files\//);

    const sent = await thread.POST(req('POST', `/api/v1/groups/chats/${x.chatA.id}/messages`, x.rw, { body: 'Look', media: file }), ctx(x.chatA.id));
    expect(sent.status).toBe(201);
    const msg = ((await sent.json()) as { data: { id: string } }).data;
    expect(fakeSent(x.n.id).filter((m) => m.chatId === x.a).map((m) => m.kind)).toEqual(['media']);
    const got = await media.GET(req('GET', `/api/v1/groups/messages/${msg.id}/media`, x.ro), ctx(msg.id));
    expect(got.status).toBe(200);
    expect(Buffer.from(await got.arrayBuffer()).equals(PNG)).toBe(true);
  });

  it('por URL baja con safe-fetch: nada de la red interna, con tope de tamaño', async () => {
    const x = await world('v1m-url');
    const { groupsUploadV1 } = await import('@/lib/groups-v1-more');
    const { requireApiUser } = await import('@/lib/api-auth');
    const post = (body: unknown) => req('POST', '/api/v1/groups/uploads', x.rw, body);
    const auth = await requireApiUser(post({}), 'groups:write');
    if ('res' in auth) throw new Error('auth');
    const okFetch = vi.fn(async () => new Response(new Uint8Array(PNG), { headers: { 'content-type': 'image/png' } }));
    const ok = await groupsUploadV1(post({ url: 'https://files.example.test/a.png' }), auth, okFetch as never);
    expect(ok.status).toBe(201);
    expect(okFetch).toHaveBeenCalledWith('https://files.example.test/a.png', expect.anything(), expect.any(Number), expect.objectContaining({ pinDns: true }));
    expect((await uploads.POST(post({ url: 'https://127.0.0.1/a.png' }))).status).toBe(400);
    expect((await uploads.POST(post({ url: 'http://files.example.test/a.png' }))).status).toBe(400);
    const big = vi.fn(async () => new Response(new Uint8Array(17 * 1024 * 1024)));
    expect((await groupsUploadV1(post({ url: 'https://files.example.test/big.bin' }), auth, big as never)).status).toBe(413);
    expect((await uploads.POST(req('POST', '/api/v1/groups/uploads', x.ro, { url: 'https://files.example.test/a.png' }))).status).toBe(403);
  });
});

describe('Lines MCP (/api/v1/groups/mcp): acciones sobre mensajes', () => {
  it('reacciona y borra con el acceso de la key; un miembro sin la línea recibe not_found', async () => {
    const x = await world('v1m-mcp');
    const { handleRpc } = await import('@/lib/groups-mcp');
    const { groupsViewer } = await import('@/lib/groups-access');
    const friend = x.friendId;
    const member = x.memberId;
    const call = async (personId: string, name: string, args: object) =>
      handleRpc({ ws: x.ws, personId, scopes: ['groups:read', 'groups:write'], viewer: await groupsViewer(x.ws, personId, 'member') }, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } });
    const denied = (await call(member, 'message_action', { messageId: x.incoming.id, action: 'react', emoji: '👍' })) as { result: { isError: boolean } };
    expect(denied.result.isError).toBe(true);
    expect(fakeSent(x.n.id)).toHaveLength(0);
    const ok = (await call(friend, 'message_action', { messageId: x.incoming.id, action: 'react', emoji: '👍' })) as { result: { isError: boolean } };
    expect(ok.result.isError).toBe(false);
    expect(fakeSent(x.n.id).map((m) => m.kind)).toEqual(['reaction']);
    const bad = (await call(friend, 'message_action', { messageId: x.incoming.id, action: 'report' })) as { result: { isError: boolean } };
    expect(bad.result.isError).toBe(true);
  });
});
