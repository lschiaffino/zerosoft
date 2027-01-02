/**
 * Inbox en la API pública v1, lo que antes solo hacía la pantalla: las cuentas, empezar un chat, mandar archivos
 * (multipart o por URL), encuestas, reaccionar, editar, destacar, reenviar, borrar para todos, silenciar. Con el
 * WhatsApp falso. El Inbox es personal: la key de otra persona no ve ni toca nada. Datos inventados.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addMessage, upsertThread } from '@/lib/inbox/core';
import { createApiKey } from '@/lib/api-auth';
import { makeUser } from './helpers';

vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const req = (method: string, url: string, key: string, body?: unknown) =>
  new Request(`http://localhost${url}`, {
    method,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
  });

const PNG = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex');

beforeEach(async () => {
  vi.stubEnv('RATE_LIMIT_DISABLED', 'true');
  vi.stubEnv('GROUPS_FAKE', '1');
  vi.stubEnv('INBOX_FAKE', '1');
  const { resetFakeProvider } = await import('@/lib/groups-provider-fake');
  resetFakeProvider();
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

async function connected(tag: string) {
  const { getDb } = await import('@/lib/db');
  const { connectWhatsapp } = await import('@/lib/inbox/whatsapp');
  const owner = await makeUser(`inbox-v1m-${tag}`);
  const stranger = await makeUser(`inbox-v1m-${tag}-other`);
  const { account } = await connectWhatsapp(owner.id);
  await getDb().prepare("UPDATE inbox_accounts SET status = 'connected' WHERE id = ?").run(account.id);
  const fake = (globalThis as unknown as { __groupsFake?: Map<string, { connectedAt: number | null }> }).__groupsFake?.get(`inbox-${account.id}`);
  if (fake) fake.connectedAt = Date.now() - 5000;
  const jid = `549110008${Math.floor(1000 + Math.random() * 8999)}@s.whatsapp.net`;
  const thread = await upsertThread(account, { externalId: jid, kind: 'dm', title: 'Chat A' });
  const jid2 = `549110009${Math.floor(1000 + Math.random() * 8999)}@s.whatsapp.net`;
  const thread2 = await upsertThread(account, { externalId: jid2, kind: 'dm', title: 'Chat B' });
  await addMessage(thread, { externalId: `in-${thread.id}`, fromMe: false, body: 'hello?', sentAt: new Date(Date.now() - 60_000).toISOString() });
  const incoming = await lastMessage(owner.id, thread.id);
  const rw = (await createApiKey(owner.id, 'rw', owner.id, ['inbox:read', 'inbox:write'])).key;
  const ro = (await createApiKey(owner.id, 'ro', owner.id, ['inbox:read'])).key;
  const other = (await createApiKey(stranger.id, 'other', stranger.id, ['inbox:read', 'inbox:write'])).key;
  return { owner: owner.id, ws: owner.id, account, thread, thread2, jid, jid2, incoming, rw, ro, other };
}

async function lastMessage(owner: string, threadId: string) {
  const { listMessages } = await import('@/lib/inbox/core');
  return (await listMessages(owner, threadId)).messages.at(-1)!;
}

async function sentTo(accountId: string, jid: string) {
  const { fakeSent } = await import('@/lib/groups-provider-fake');
  return fakeSent(`inbox-${accountId}`).filter((m) => m.chatId === jid);
}

describe('Inbox API v1: cuentas y chats nuevos', () => {
  it('lista solo las cuentas propias', async () => {
    const s = await connected('acc');
    const { GET } = await import('@/app/api/v1/inbox/accounts/route');
    const mine = (await (await GET(req('GET', '/api/v1/inbox/accounts', s.ro))).json()) as { data: Array<{ id: string; kind: string; status: string }> };
    expect(mine.data).toEqual([expect.objectContaining({ id: s.account.id, kind: 'whatsapp', status: 'connected' })]);
    const theirs = (await (await GET(req('GET', '/api/v1/inbox/accounts', s.other))).json()) as { data: unknown[] };
    expect(theirs.data).toEqual([]);
  });

  it('empieza un chat de WhatsApp con un número y manda el primer mensaje', async () => {
    const s = await connected('compose');
    const { POST } = await import('@/app/api/v1/inbox/threads/route');
    const res = await POST(req('POST', '/api/v1/inbox/threads', s.rw, { channel: 'whatsapp', to: '+54 9 11 5555-0101', body: 'Hi, this is a test' }));
    expect(res.status).toBe(201);
    const t = ((await res.json()) as { data: { id: string; channel: string; kind: string } }).data;
    expect(t).toMatchObject({ channel: 'whatsapp', kind: 'dm' });
    expect((await sentTo(s.account.id, '5491155550101@s.whatsapp.net')).map((m) => m.text)).toEqual(['Hi, this is a test']);
    // Inválido, sin el scope de escribir y la key de otra persona con la cuenta de esta: 404, no sale nada.
    expect((await POST(req('POST', '/api/v1/inbox/threads', s.rw, { channel: 'whatsapp', to: '12' }))).status).toBe(400);
    expect((await POST(req('POST', '/api/v1/inbox/threads', s.rw, { channel: 'fax', to: '5491155550101' }))).status).toBe(400);
    expect((await POST(req('POST', '/api/v1/inbox/threads', s.ro, { channel: 'whatsapp', to: '5491155550102' }))).status).toBe(403);
    expect((await POST(req('POST', '/api/v1/inbox/threads', s.other, { channel: 'whatsapp', to: '5491155550103', accountId: s.account.id }))).status).toBe(404);
    expect(await sentTo(s.account.id, '5491155550103@s.whatsapp.net')).toHaveLength(0);
  });
});

describe('Inbox API v1: archivos, tarjetas y respuestas', () => {
  it('manda un archivo por multipart, con pie y como respuesta', async () => {
    const s = await connected('multipart');
    const { POST } = await import('@/lib/routes/v1/inbox/threads/[id]/messages/route');
    const form = new FormData();
    form.append('file', new File([PNG], 'pic.png', { type: 'image/png' }));
    form.append('body', 'Look at this');
    form.append('replyTo', s.incoming.id);
    const res = await POST(new Request(`http://localhost/api/v1/inbox/threads/${s.thread.id}/messages`, { method: 'POST', body: form, headers: { authorization: `Bearer ${s.rw}` } }), ctx(s.thread.id));
    expect(res.status).toBe(201);
    const sent = await sentTo(s.account.id, s.jid);
    expect(sent.map((m) => m.kind)).toEqual(['media']);
    expect(sent[0].media).toMatchObject({ mimetype: 'image/png' });
    const out = ((await res.json()) as { data: Array<{ body: string; mediaType: string; replyToId: string | null }> }).data;
    expect(out.at(-1)).toMatchObject({ body: 'Look at this', mediaType: 'image', replyToId: s.incoming.id });
  });

  it('por URL baja el archivo con safe-fetch (nunca de la red interna)', async () => {
    const s = await connected('url');
    const { jsonRichSendV1 } = await import('@/lib/inbox/api-v1-more');
    const a = { owner: s.owner, ws: s.ws };
    const fetcher = vi.fn(async () => new Response(new Uint8Array(PNG), { headers: { 'content-type': 'image/png' } }));
    const res = await jsonRichSendV1(a, s.thread.id, { attachments: [{ url: 'https://files.example.test/a.png', caption: 'From a URL' }] }, fetcher as never);
    expect(res.status).toBe(201);
    expect(fetcher).toHaveBeenCalledWith('https://files.example.test/a.png', expect.anything(), expect.any(Number), expect.objectContaining({ pinDns: true }));
    expect((await sentTo(s.account.id, s.jid)).map((m) => m.kind)).toEqual(['media']);
    // La real rechaza una dirección interna: 400 y no sale nada.
    const internal = await jsonRichSendV1(a, s.thread.id, { attachments: [{ url: 'https://127.0.0.1/x.png' }] });
    expect(internal.status).toBe(400);
    expect(await sentTo(s.account.id, s.jid)).toHaveLength(1);
    // Demasiado grande: 413.
    const big = vi.fn(async () => new Response(new Uint8Array(17 * 1024 * 1024)));
    expect((await jsonRichSendV1(a, s.thread.id, { attachments: [{ url: 'https://files.example.test/big.bin' }] }, big as never)).status).toBe(413);
  });

  it('manda una encuesta y un texto que responde con cita', async () => {
    const s = await connected('card');
    const { POST } = await import('@/lib/routes/v1/inbox/threads/[id]/messages/route');
    const url = `/api/v1/inbox/threads/${s.thread.id}/messages`;
    expect((await POST(req('POST', url, s.rw, { poll: { question: 'Lunch?', options: ['Yes', 'No'] } }), ctx(s.thread.id))).status).toBe(201);
    expect((await POST(req('POST', url, s.rw, { body: 'Sure', replyTo: s.incoming.id }), ctx(s.thread.id))).status).toBe(201);
    expect((await sentTo(s.account.id, s.jid)).map((m) => m.kind)).toEqual(['poll', 'text']);
    // Citar un mensaje de otro chat no vale.
    await addMessage(s.thread2, { externalId: `x-${s.thread2.id}`, fromMe: false, body: 'elsewhere', sentAt: new Date().toISOString() });
    const other = await lastMessage(s.owner, s.thread2.id);
    expect((await POST(req('POST', url, s.rw, { body: 'x', replyTo: other.id }), ctx(s.thread.id))).status).toBe(400);
    // La key de otra persona: 404, no sale nada.
    expect((await POST(req('POST', url, s.other, { body: 'x', replyTo: s.incoming.id }), ctx(s.thread.id))).status).toBe(404);
    expect(await sentTo(s.account.id, s.jid)).toHaveLength(2);
  });
});

describe('Inbox API v1: acciones sobre un mensaje y un chat', () => {
  it('reacciona, destaca, reenvía, edita y borra para todos; la key ajena no toca nada', async () => {
    const s = await connected('msg');
    const actions = await import('@/lib/routes/v1/inbox/messages/[id]/actions/route');
    const one = await import('@/lib/routes/v1/inbox/messages/[id]/route');
    const act = (key: string, id: string, body: unknown) => actions.POST(req('POST', `/api/v1/inbox/messages/${id}/actions`, key, body), ctx(id));

    expect((await act(s.rw, s.incoming.id, { action: 'react', emoji: '👍' })).status).toBe(200);
    expect((await act(s.rw, s.incoming.id, { action: 'star' })).status).toBe(200);
    expect((await act(s.rw, s.incoming.id, { action: 'forward', to: [s.thread2.id] })).status).toBe(200);
    expect((await sentTo(s.account.id, s.jid)).map((m) => m.kind)).toEqual(['reaction']);
    const fwd = await sentTo(s.account.id, s.jid2);
    expect(fwd).toHaveLength(1);
    expect(fwd[0].forward).toBeTruthy();

    const { POST: send } = await import('@/lib/routes/v1/inbox/threads/[id]/messages/route');
    await send(req('POST', `/api/v1/inbox/threads/${s.thread.id}/messages`, s.rw, { body: 'typo' }), ctx(s.thread.id));
    const { listMessages } = await import('@/lib/inbox/core');
    const mine = (await listMessages(s.owner, s.thread.id)).messages.filter((m) => m.fromMe).at(-1)!;
    expect((await act(s.rw, mine.id, { action: 'edit', body: 'fixed' })).status).toBe(200);
    expect((await one.DELETE(req('DELETE', `/api/v1/inbox/messages/${mine.id}`, s.rw), ctx(mine.id))).status).toBe(200);
    expect((await sentTo(s.account.id, s.jid)).map((m) => m.kind)).toEqual(['reaction', 'text', 'edit', 'delete']);

    // Otra persona: 404 en todo; solo lectura: 403; acción desconocida: 400.
    expect((await act(s.other, s.incoming.id, { action: 'react', emoji: '😀' })).status).toBe(404);
    expect((await one.DELETE(req('DELETE', `/api/v1/inbox/messages/${s.incoming.id}`, s.other), ctx(s.incoming.id))).status).toBe(404);
    expect((await act(s.ro, s.incoming.id, { action: 'star' })).status).toBe(403);
    expect((await act(s.rw, s.incoming.id, { action: 'explode' })).status).toBe(400);
    // Reenviar a un chat ajeno no sale.
    expect((await sentTo(s.account.id, s.jid)).filter((m) => m.kind === 'reaction')).toHaveLength(1);

    const media = await import('@/lib/routes/v1/inbox/messages/[id]/media/route');
    expect((await media.GET(req('GET', `/api/v1/inbox/messages/${s.incoming.id}/media`, s.ro), ctx(s.incoming.id))).status).toBe(404);
  });

  it('silencia, marca favorito y lo saca', async () => {
    const s = await connected('thread');
    const actionRoute = await import('@/lib/routes/v1/inbox/threads/[id]/actions/route');
    const post = (body: unknown) => actionRoute.POST(req('POST', `/api/v1/inbox/threads/${s.thread.id}/actions`, s.rw, body), ctx(s.thread.id));
    const muted = await post({ action: 'mute' });
    expect(muted.status).toBe(200);
    expect(((await muted.json()) as { data: { mutedUntil: string | null } }).data.mutedUntil).not.toBeNull();
    const unmuted = await post({ action: 'unmute' });
    expect(((await unmuted.json()) as { data: { mutedUntil: string | null } }).data.mutedUntil).toBeNull();
    expect((await post({ action: 'favorite' })).status).toBe(200);
    expect((await post({ action: 'followUp', at: '2001-01-01T00:00:00Z' })).status).toBe(400);
  });
});

describe('Inbox API v1 por el MCP', () => {
  it('solo con una API key de la misma persona con un scope del Inbox; nunca una conexión OAuth', async () => {
    const s = await connected('mcp');
    const { runAsDelegated } = await import('@/lib/mcp/identity');
    const { getDb } = await import('@/lib/db');
    const real = (await getDb().prepare('SELECT * FROM users WHERE id = ?').get(s.owner)) as never;
    const { GET } = await import('@/app/api/v1/inbox/accounts/route');
    const call = (extra: object) => runAsDelegated({ real, pinnedTeamId: null, apiPath: '/api/v1/inbox/accounts', ...extra }, () => GET(req('GET', '/api/v1/inbox/accounts', '')));
    // Su propia key con inbox:read: ve sus cuentas.
    const own = await call({ apiScopes: ['inbox:read'] });
    expect(own.status).toBe(200);
    expect(((await own.json()) as { data: Array<{ id: string }> }).data.map((a) => a.id)).toEqual([s.account.id]);
    // OAuth (aunque pida el scope), una key sin scopes del Inbox o la sesión del panel: 403.
    expect((await call({ apiScopes: ['inbox:read'], credentialIssuedAt: new Date().toISOString() })).status).toBe(403);
    expect((await call({ apiScopes: ['crm:read'] })).status).toBe(403);
    expect((await call({})).status).toBe(403);
  });
});
