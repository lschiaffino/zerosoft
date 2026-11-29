/**
 * Lines e Inbox: quién puede votar en una encuesta y ver los votos. En Lines,
 * quien ve el chat (canSeeChat): anónimo 401, otro workspace 404, un miembro
 * sin la línea 404 (no vota ni gasta un envío), un miembro con la línea y un
 * admin sí, y quien no ve teléfonos ve los votantes con el nombre o el número
 * enmascarado. En Inbox, solo la dueña de la cuenta. Proveedor falso;
 * teléfonos inventados (54900…).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import { connectNumber, createNumber, getNumberRowById, ingestEvents, listChats, sendMessage } from '@/lib/groups';
import { groupsViewer, updatePlatformSettings } from '@/lib/groups-access';
import { handleRpc } from '@/lib/groups-mcp';
import { createApiKey } from '@/lib/api-auth';
import { setLineAccess } from '@/lib/groups-lines';
import { normalizePoll } from '@/lib/groups-polls';
import { fakeSent, resetFakeProvider } from '@/lib/groups-provider-fake';
import { listMessages as listInboxMessages, listThreads } from '@/lib/inbox/core';
import { connectWhatsapp, ingestWhatsappEvents } from '@/lib/inbox/whatsapp';
import type { SessionUser } from '@/lib/session';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({ ...((await orig()) as object), getCurrentUser: async () => session.user }));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

const linesMessage = await import('@/lib/routes/groups/messages/[id]/route');
const linesThread = await import('@/lib/routes/groups/chats/[id]/messages/route');
const inboxMessage = await import('@/lib/routes/inbox/messages/[id]/route');
const inboxThread = await import('@/lib/routes/inbox/threads/[id]/messages/route');

beforeEach(() => {
  session.user = null;
  vi.stubEnv('GROUPS_FAKE', '1');
  vi.stubEnv('RATE_LIMIT_DISABLED', 'true');
  resetFakeProvider();
});
afterEach(() => {
  vi.unstubAllEnvs();
});

const VOTER = '5490000000201';
// Un nombre de perfil que es un teléfono (inventado), escrito como lo pondría una persona.
const NAME_PHONE = '+54 9 0000 000299';
const NAME_PHONE_DIGITS = '5490000000299';
const GROUP = '120363000000000902@g.us';
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const json = (body: unknown) => ({ method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } });
const fakeState = (id: string) => (globalThis as unknown as { __groupsFake: Map<string, { connectedAt: number | null }> }).__groupsFake.get(id);

async function linesWorld(label: string) {
  const w = await workspaceWithMember(label);
  const ws = w.owner.id;
  const n = await createNumber(ws, ws, { provider: 'fake', name: `Línea ${label}` });
  await connectNumber(ws, n.id);
  const s = fakeState(n.id);
  if (s) s.connectedAt = Date.now() - 5000;
  await getDb().prepare("UPDATE groups_numbers SET status = 'connected', phone = '5490000000200' WHERE id = ?").run(n.id);
  const row = (await getNumberRowById(n.id))!;
  await ingestEvents(row, [{ type: 'message', chatId: GROUP, isGroup: true, chatName: `Grupo ${label}`, fromMe: false, senderPhone: VOTER, senderName: '', providerMessageId: `m-${label}`, body: 'hola' }]);
  const chat = (await listChats(ws, ws)).rows.find((c) => c.name === `Grupo ${label}`)!;
  const poll = await sendMessage(ws, ws, chat.id, { body: '', poll: normalizePoll({ question: '¿Qué día?', options: ['Lunes', 'Martes'] }) });
  const pid = ((await getDb().prepare('SELECT provider_message_id FROM groups_messages WHERE id = ?').get(poll.id)) as { provider_message_id: string }).provider_message_id;
  // Alguien del grupo votó sin nombre de perfil: lo que se ve de esa persona es su número.
  await ingestEvents(row, [{ type: 'poll_vote', chatId: GROUP, pollProviderMessageId: pid, voterPhone: VOTER, voterName: '', options: ['Martes'] }]);
  // Solo `friend` (y los admins) ve la línea; `member`, no.
  await setLineAccess(ws, n.id, { ownerId: ws, visibility: 'restricted', personIds: [w.friend.id], teamIds: [] });
  return { w, ws, row, chatId: chat.id, pollId: poll.id, pid };
}

const v1Thread = await import('@/lib/routes/v1/groups/chats/[id]/messages/route');

const linesVote = (id: string, options: string[]) => linesMessage.POST(new Request(`http://localhost/api/groups/messages/${id}`, json({ action: 'vote', options })), ctx(id));
const linesRead = (chatId: string) => linesThread.GET(new Request(`http://localhost/api/groups/chats/${chatId}/messages`), ctx(chatId));
const ownVotes = async (pollId: string) => ((await getDb().prepare("SELECT COUNT(*) AS n FROM groups_poll_votes WHERE message_id = ? AND voter = 'me'").get(pollId)) as { n: number }).n;

describe('Lines: votar y ver los votos sigue el acceso al chat', () => {
  it('anónimo 401 y otro workspace 404, sin votar ni mandar nada', async () => {
    const x = await linesWorld('pva-out');
    expect((await linesVote(x.pollId, ['Lunes'])).status).toBe(401);
    expect((await linesRead(x.chatId)).status).toBe(401);
    session.user = asOwner(x.w.stranger);
    expect((await linesVote(x.pollId, ['Lunes'])).status).toBe(404);
    expect((await linesRead(x.chatId)).status).toBe(404);
    expect(await ownVotes(x.pollId)).toBe(0);
    expect(fakeSent(x.row.id).some((s) => s.kind === 'vote')).toBe(false);
  });

  it('un miembro que no ve la línea: 404 al votar y al leer', async () => {
    const x = await linesWorld('pva-hidden');
    session.user = asMember(x.w.owner, x.w.member);
    expect((await linesVote(x.pollId, ['Lunes'])).status).toBe(404);
    expect((await linesRead(x.chatId)).status).toBe(404);
    expect(await ownVotes(x.pollId)).toBe(0);
    expect(fakeSent(x.row.id).some((s) => s.kind === 'vote')).toBe(false);
  });

  it('un miembro con la línea vota por ella; con los teléfonos ocultos ve los votantes enmascarados', async () => {
    const x = await linesWorld('pva-member');
    await updatePlatformSettings(x.ws, { maskRoles: ['member'] });
    session.user = asMember(x.w.owner, x.w.friend);
    const res = await linesVote(x.pollId, ['Lunes']);
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).not.toContain(VOTER);
    const body = JSON.parse(text) as { poll: { voters: number; mine: string[]; votes: Array<{ phone: string; me?: boolean }> } };
    expect(body.poll).toMatchObject({ voters: 2, mine: ['Lunes'] });
    expect(body.poll.votes.find((v) => !v.me)?.phone).toMatch(/•••/);
    expect(fakeSent(x.row.id).at(-1)).toMatchObject({ kind: 'vote', vote: { options: ['Lunes'] } });
    const read = await linesRead(x.chatId);
    expect(read.status).toBe(200);
    const thread = await read.text();
    expect(thread).not.toContain(VOTER);
    expect(thread).toContain('•••');
  });

  it('quien no ve teléfonos tampoco los ve en el nombre de quien votó: ni en la ruta, ni por MCP, ni por la API v1', async () => {
    const x = await linesWorld('pva-names');
    await updatePlatformSettings(x.ws, { maskRoles: ['member'] });
    // Un nombre de perfil que es un número (pasa: WhatsApp manda el que la persona puso).
    await ingestEvents(x.row, [{ type: 'poll_vote', chatId: GROUP, pollProviderMessageId: x.pid, voterPhone: NAME_PHONE_DIGITS, voterName: NAME_PHONE, options: ['Lunes'] }]);
    const leaks = (text: string) => {
      for (const d of [NAME_PHONE_DIGITS, NAME_PHONE, VOTER, '0000 000299']) expect(text).not.toContain(d);
    };
    session.user = asMember(x.w.owner, x.w.friend);
    const voted = await linesVote(x.pollId, ['Martes']);
    expect(voted.status).toBe(200);
    const votedText = await voted.text();
    leaks(votedText);
    expect(votedText).toContain('•••');
    const thread = await linesRead(x.chatId);
    leaks(await thread.text());
    // MCP (get_messages) con la mirada de esa persona.
    const viewer = await groupsViewer(x.ws, x.w.friend.id, 'member');
    const mcp = await handleRpc({ ws: x.ws, personId: x.w.friend.id, scopes: ['groups:read'], viewer }, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'get_messages', arguments: { chatId: x.chatId } } });
    const mcpText = JSON.stringify(mcp);
    expect(mcpText).toContain('voters');
    leaks(mcpText);
    // API v1 con una key de esa persona.
    const key = await createApiKey(x.ws, 'k', x.w.friend.id, ['groups:read']);
    const v1 = await v1Thread.GET(new Request(`http://localhost/api/v1/groups/chats/${x.chatId}/messages`, { headers: { authorization: `Bearer ${key.key}` } }), ctx(x.chatId));
    expect(v1.status).toBe(200);
    const v1Text = await v1.text();
    expect(v1Text).toContain('voters');
    leaks(v1Text);
    // El owner (sin máscara) los ve.
    session.user = asOwner(x.w.owner);
    expect(await (await linesRead(x.chatId)).text()).toContain(NAME_PHONE_DIGITS);
  });

  it('el voto queda a nombre de quien lo mandó y en el registro del chat', async () => {
    const x = await linesWorld('pva-actor');
    session.user = asMember(x.w.owner, x.w.friend);
    expect((await linesVote(x.pollId, ['Lunes'])).status).toBe(200);
    expect(await getDb().prepare("SELECT voted_by FROM groups_poll_votes WHERE message_id = ? AND voter = 'me'").get(x.pollId)).toEqual({ voted_by: x.w.friend.id });
    const audit = (await getDb().prepare("SELECT actor_id, actor_kind FROM groups_audit WHERE chat_id = ? AND action = 'poll_voted'").all(x.chatId)) as Array<{ actor_id: string; actor_kind: string }>;
    expect(audit).toEqual([{ actor_id: x.w.friend.id, actor_kind: 'person' }]);
  });

  it('un admin y el owner votan y ven el número de quien votó', async () => {
    const x = await linesWorld('pva-admin');
    session.user = asMember(x.w.owner, x.w.member, 'admin');
    expect((await linesVote(x.pollId, ['Lunes'])).status).toBe(200);
    session.user = asOwner(x.w.owner);
    const res = await linesVote(x.pollId, ['Martes']);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { poll: { voters: number; results: Array<{ votes: number }>; votes: Array<{ phone: string }> } };
    // La línea vota una sola vez: el voto del owner reemplaza al del admin.
    expect(body.poll.voters).toBe(2);
    expect(body.poll.results.map((r) => r.votes)).toEqual([0, 2]);
    expect(body.poll.votes.map((v) => v.phone)).toContain(VOTER);
    expect(await ownVotes(x.pollId)).toBe(1);
  });

  it('sin opciones en el pedido: 400', async () => {
    const x = await linesWorld('pva-bad');
    session.user = asOwner(x.w.owner);
    const res = await linesMessage.POST(new Request(`http://localhost/api/groups/messages/${x.pollId}`, json({ action: 'vote' })), ctx(x.pollId));
    expect(res.status).toBe(400);
  });
});

async function inboxWorld(label: string) {
  const w = await workspaceWithMember(label);
  let { account } = await connectWhatsapp(w.owner.id);
  await getDb().prepare("UPDATE inbox_accounts SET status = 'connected', address = '5490000000300' WHERE id = ?").run(account.id);
  account = { ...account, status: 'connected', address: '5490000000300' };
  const s = fakeState(`inbox-${account.id}`);
  if (s) s.connectedAt = Date.now() - 5000;
  const pid = `in-poll-${label}`;
  await ingestWhatsappEvents(account, [
    { type: 'message', chatId: GROUP, isGroup: true, chatName: `Grupo ${label}`, fromMe: false, senderPhone: VOTER, senderName: 'Vera Prueba', providerMessageId: pid, body: '', poll: { question: '¿Qué día?', options: ['Lunes', 'Martes'], multi: false }, timestamp: new Date().toISOString() },
    { type: 'poll_vote', chatId: GROUP, pollProviderMessageId: pid, voterPhone: VOTER, voterName: 'Vera Prueba', options: ['Martes'] },
  ]);
  const th = (await listThreads(w.owner.id, { view: 'whatsapp' })).find((t) => t.title === `Grupo ${label}`)!;
  const msg = (await listInboxMessages(w.owner.id, th.id)).messages.find((m) => m.meta?.poll)!;
  return { w, account, threadId: th.id, messageId: msg.id };
}

const inboxVote = (id: string, options: string[]) =>
  inboxMessage.PATCH(new Request(`http://localhost/api/inbox/messages/${id}`, { ...json({ action: 'vote', options }), method: 'PATCH' }), ctx(id));
const inboxRead = (threadId: string) => inboxThread.GET(new Request(`http://localhost/api/inbox/threads/${threadId}/messages`), ctx(threadId));

describe('Inbox: solo la dueña vota y ve los votos', () => {
  it('anónimo 401; otro workspace, un compañero y un admin del workspace 404', async () => {
    const x = await inboxWorld('ipva-out');
    expect((await inboxVote(x.messageId, ['Lunes'])).status).toBe(401);
    expect((await inboxRead(x.threadId)).status).toBe(401);
    for (const user of [asOwner(x.w.stranger), asMember(x.w.owner, x.w.member), asMember(x.w.owner, x.w.friend, 'admin')]) {
      session.user = user;
      expect((await inboxVote(x.messageId, ['Lunes'])).status).toBe(404);
      expect((await inboxRead(x.threadId)).status).toBe(404);
    }
    expect(fakeSent(`inbox-${x.account.id}`).some((s) => s.kind === 'vote')).toBe(false);
  });

  it('un voto cuenta en el tope de envíos (el mismo que mandar un mensaje) y, lleno, no sale', async () => {
    const x = await inboxWorld('ipva-gate');
    vi.stubEnv('RATE_LIMIT_DISABLED', 'false');
    vi.stubEnv('TRUST_PROXY', '0');
    session.user = asOwner(x.w.owner);
    const key = 'inbox-send:unknown';
    const windows = [0, 60_000].map((d) => Math.floor((Date.now() + d) / 60_000) * 60_000);
    const fill = async (count: number) => {
      for (const w of windows) {
        await getDb()
          .prepare('INSERT INTO rate_limits (key, window_start, count, expires_at) VALUES (?, ?, ?, ?) ON CONFLICT (key, window_start) DO UPDATE SET count = excluded.count')
          .run(key, w, count, w + 120_000);
      }
    };
    const used = async () => ((await getDb().prepare('SELECT MAX(count) AS n FROM rate_limits WHERE key = ?').get(key)) as { n: number }).n;
    await fill(10);
    expect((await inboxVote(x.messageId, ['Lunes'])).status).toBe(200);
    expect(await used()).toBe(11);
    await fill(120);
    const refused = await inboxVote(x.messageId, ['Martes']);
    expect(refused.status).toBe(429);
    expect(fakeSent(`inbox-${x.account.id}`).filter((s) => s.kind === 'vote')).toHaveLength(1);
    expect(await getDb().prepare("SELECT options FROM inbox_poll_votes WHERE message_id = ? AND voter = 'me'").get(x.messageId)).toEqual({ options: '["Lunes"]' });
    await getDb().prepare('DELETE FROM rate_limits WHERE key = ?').run(key);
  });

  it('la dueña vota y ve quién votó', async () => {
    const x = await inboxWorld('ipva-owner');
    session.user = asOwner(x.w.owner);
    const res = await inboxVote(x.messageId, ['Lunes']);
    expect(res.status).toBe(200);
    expect(((await res.json()) as { poll: { voters: number; mine: string[] } }).poll).toMatchObject({ voters: 2, mine: ['Lunes'] });
    const read = (await (await inboxRead(x.threadId)).json()) as { messages: Array<{ id: string; poll?: { votes?: Array<{ name: string }> } }> };
    expect(read.messages.find((m) => m.id === x.messageId)?.poll?.votes?.map((v) => v.name)).toContain('Vera Prueba');
    // Una opción que no es de la encuesta, o el pedido mal armado: 400.
    expect((await inboxVote(x.messageId, ['Otro'])).status).toBe(400);
    const bad = await inboxMessage.PATCH(new Request(`http://localhost/api/inbox/messages/${x.messageId}`, { ...json({ action: 'vote' }), method: 'PATCH' }), ctx(x.messageId));
    expect(bad.status).toBe(400);
  });
});
