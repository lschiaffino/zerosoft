/**
 * Un grupo del que la línea ya salió no se renombra ni se le cambia la descripción, por ninguna vía: la app, la API v1
 * y el MCP responden 409 group_left con un mensaje claro y no tocan WhatsApp, el chat ni el historial. Un grupo del
 * que no salió sigue igual. En Inbox, lo mismo. WhatsApp falso; nombres y números inventados.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import type { SessionUser } from '@/lib/session';
import { addMember, createTeam } from '@/lib/teams';
import { createApiKey } from '@/lib/api-auth';
import { resetFakeProvider } from '@/lib/groups-provider-fake';
import { connectNumber, createNumber, getNumberRowById, ingestEvents, listChats } from '@/lib/groups';
import { getOperation, type Operation } from '@/lib/mcp/catalog';
import { invokeOperation } from '@/lib/mcp/invoke';
import type { McpCaller } from '@/lib/mcp/caller';
import { connectWhatsapp } from '@/lib/inbox/whatsapp';
import { createWhatsappGroup } from '@/lib/inbox/new-chat';
import { asOwner } from './access-helpers';
import { makeUser } from './helpers';

// `real: true` deja pasar a la sesión de verdad (la identidad delegada del MCP); si no, la sesión es `user`.
const session = vi.hoisted(() => ({ user: null as SessionUser | null, real: false }));
vi.mock('@/lib/session', async (orig) => {
  const mod = (await orig()) as { getCurrentUser: () => Promise<SessionUser | null> };
  return { ...mod, getCurrentUser: async () => (session.real ? mod.getCurrentUser() : session.user) };
});
vi.mock('next-auth', async (orig) => ({ ...(await orig<object>()), getServerSession: async () => null }));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

const linesChat = await import('@/lib/routes/groups/chats/[id]/route');
const v1Chat = await import('@/lib/routes/v1/groups/chats/[id]/route');
const inboxWa = await import('@/lib/routes/inbox/threads/[id]/wa/route');

beforeEach(() => {
  vi.stubEnv('GROUPS_FAKE', '1');
  vi.stubEnv('INBOX_FAKE', '1');
  vi.stubEnv('RATE_LIMIT_DISABLED', 'true');
  resetFakeProvider();
  session.user = null;
  session.real = false;
});

type FakeState = { connectedAt: number | null; groups: Map<string, { name: string }> };
const fake = (id: string) => (globalThis as unknown as { __groupsFake: Map<string, FakeState> }).__groupsFake.get(id);
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const json = (method: string, body: unknown, headers: Record<string, string> = {}) => ({ method, headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });

/** Un workspace con una línea falsa y dos grupos: uno del que la línea salió y otro en el que sigue. */
async function world(label: string) {
  const owner = await makeUser(`${label}-ws`);
  const ana = await makeUser(`${label}-ana`);
  const team = await createTeam(owner.id, 'Workspace');
  await addMember(team.id, ana.id, 'member');
  const ws = owner.id;
  const n = await createNumber(ws, ws, { provider: 'fake', name: `Línea ${label}` });
  await connectNumber(ws, n.id);
  const s = fake(n.id);
  if (s) s.connectedAt = Date.now() - 5000;
  const row = (await getNumberRowById(n.id))!;
  const left = '120363000000000981@g.us';
  const still = '120363000000000982@g.us';
  await ingestEvents(row, [
    { type: 'message', chatId: left, isGroup: true, chatName: `Fuera ${label}`, fromMe: false, senderPhone: '5490000000981', senderName: '', providerMessageId: `l-${label}`, body: 'hola' },
    { type: 'message', chatId: still, isGroup: true, chatName: `Dentro ${label}`, fromMe: false, senderPhone: '5490000000982', senderName: '', providerMessageId: `s-${label}`, body: 'hola' },
  ]);
  const rows = (await listChats(ws, ws)).rows;
  const leftId = rows.find((c) => c.name === `Fuera ${label}`)!.id;
  const stillId = rows.find((c) => c.name === `Dentro ${label}`)!.id;
  await getDb().prepare('UPDATE groups_chats SET left_at = ? WHERE id = ?').run(new Date().toISOString(), leftId);
  return { owner, ana, team, ws, row, left, leftId, stillId };
}

const chatName = async (id: string) => ((await getDb().prepare('SELECT name, description FROM groups_chats WHERE id = ?').get(id)) as { name: string; description: string });
const renamedAudit = async (id: string) => ((await getDb().prepare("SELECT COUNT(*) AS n FROM groups_audit WHERE chat_id = ? AND action = 'renamed'").get(id)) as { n: number }).n;

describe('Lines: un grupo del que la línea salió no se renombra', () => {
  it('la app: 409 group_left para el nombre y la descripción, sin tocar WhatsApp ni el chat; el otro grupo sí', async () => {
    const x = await world('lgr-app');
    session.user = asOwner(x.owner);
    const before = await chatName(x.leftId);
    const fakeBefore = fake(x.row.id)?.groups.get(x.left)?.name;
    for (const body of [{ name: 'Nuevo nombre' }, { description: 'Otra descripción' }]) {
      const res = await linesChat.PATCH(new Request(`http://localhost/api/groups/chats/${x.leftId}`, json('PATCH', body)), ctx(x.leftId));
      expect(res.status).toBe(409);
      expect(((await res.json()) as { error: string }).error).toBe('group_left');
    }
    expect(await chatName(x.leftId)).toEqual(before);
    expect(fake(x.row.id)?.groups.get(x.left)?.name).toBe(fakeBefore);
    expect(await renamedAudit(x.leftId)).toBe(0);
    // Lo demás del chat (asignar, cerrar) sigue andando en un grupo del que salió, también con el mismo nombre de siempre
    // en el pedido (un cliente que devuelve el chat entero).
    expect((await linesChat.PATCH(new Request(`http://localhost/api/groups/chats/${x.leftId}`, json('PATCH', { status: 'closed' })), ctx(x.leftId))).status).toBe(200);
    const same = await linesChat.PATCH(new Request(`http://localhost/api/groups/chats/${x.leftId}`, json('PATCH', { name: before.name, status: 'open' })), ctx(x.leftId));
    expect(same.status).toBe(200);
    expect(((await same.json()) as { status: string }).status).toBe('open');
    // Un grupo en el que sigue: se renombra.
    expect((await linesChat.PATCH(new Request(`http://localhost/api/groups/chats/${x.stillId}`, json('PATCH', { name: 'Sigue' })), ctx(x.stillId))).status).toBe(200);
    expect((await chatName(x.stillId)).name).toBe('Sigue');
  });

  it('la API v1: 409 con el código y un mensaje claro', async () => {
    const x = await world('lgr-v1');
    const key = await createApiKey(x.ws, 'k', x.owner.id, ['groups:write']);
    for (const body of [{ name: 'Por la API' }, { description: 'Por la API' }]) {
      const res = await v1Chat.PATCH(new Request(`http://localhost/api/v1/groups/chats/${x.leftId}`, json('PATCH', body, { authorization: `Bearer ${key.key}` })), ctx(x.leftId));
      expect(res.status).toBe(409);
      const text = JSON.stringify(await res.json());
      expect(text).toContain('group_left');
      expect(text).toContain('already left the group');
    }
    expect((await chatName(x.leftId)).name).toBe('Fuera lgr-v1');
  });

  it('el MCP: la misma respuesta, sin cambiar nada', async () => {
    const x = await world('lgr-mcp');
    session.real = true;
    const caller = { kind: 'oauth', personId: x.owner.id, teamId: x.team.id, canWrite: true, clientId: 'c', clientName: 'Test', grantId: `g-${x.owner.id}`, apiKeyId: null, rateKey: `mcp:${x.owner.id}` } as McpCaller;
    for (const body of [{ name: 'Por el MCP' }, { description: 'Por el MCP' }]) {
      const r = await invokeOperation(new Request('http://localhost/api/mcp'), caller, getOperation('groups.chats.update') as Operation, { path: { id: x.leftId }, body }, { confirm: true });
      expect(r).toMatchObject({ ok: false, status: 409, data: { error: 'group_left' } });
    }
    expect((await chatName(x.leftId)).name).toBe('Fuera lgr-mcp');
  });
});

describe('Inbox: un grupo del que la cuenta salió no se renombra', () => {
  it('409 group_left, sin tocar el título', async () => {
    const owner = await makeUser('lgr-inbox');
    const { account } = await connectWhatsapp(owner.id);
    await getDb().prepare("UPDATE inbox_accounts SET status = 'connected', address = '15550000001' WHERE id = ?").run(account.id);
    const s = fake(`inbox-${account.id}`);
    if (s) s.connectedAt = Date.now() - 5000;
    const thread = await createWhatsappGroup(owner.id, { name: 'Club viejo', phones: ['15550101981'] });
    await getDb().prepare('UPDATE inbox_threads SET left_at = ? WHERE id = ?').run(new Date().toISOString(), thread.id);
    session.user = asOwner(owner);
    const res = await inboxWa.POST(new Request('http://x/api', json('POST', { action: 'groupInfo', name: 'Club nuevo' })), ctx(thread.id));
    expect(res.status).toBe(409);
    expect(((await res.json()) as { error: string }).error).toBe('group_left');
    // Con la cuenta desconectada, el motivo sigue siendo que salió del grupo (no "sin conexión").
    await getDb().prepare("UPDATE inbox_accounts SET status = 'disconnected' WHERE id = ?").run(account.id);
    const off = await inboxWa.POST(new Request('http://x/api', json('POST', { action: 'groupInfo', name: 'Club nuevo' })), ctx(thread.id));
    expect(((await off.json()) as { error: string }).error).toBe('group_left');
    expect(((await getDb().prepare('SELECT title FROM inbox_threads WHERE id = ?').get(thread.id)) as { title: string }).title).toBe('Club viejo');
  });
});
