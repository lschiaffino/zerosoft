/**
 * Relay: ejemplos de código, permisos y el pedido que manda a un teléfono.
 * Sin acceso no hay nada: guest, otro workspace, persona sin Lines y números que la persona no ve.
 * Datos inventados (teléfonos de prueba 5550xxx).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import type { SessionUser } from '@/lib/session';
import { createApiKey } from '@/lib/api-auth';
import { connectNumber, createNumber } from '@/lib/groups';
import { setLineAccess } from '@/lib/groups-lines';
import { updatePlatformSettings } from '@/lib/groups-access';
import { resetFakeProvider } from '@/lib/groups-provider-fake';
import { createWebhook } from '@/lib/webhooks';
import { listRelayMessages, listRelayNumbers, relayActorOf, relaySend, relayViewer, searchRelay } from '@/lib/relay/core';
import { RELAY_KEY_PLACEHOLDER, curlSnippet, nodeSnippet, pythonSnippet, rawRequest, sendBody, shellQuote } from '@/lib/relay/snippets';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';

vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));
const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({ ...((await orig()) as object), getCurrentUser: async () => session.user }));

const v1Route = await import('@/app/api/v1/groups/messages/route');
const sendRoute = await import('@/app/api/relay/send/route');
const logRoute = await import('@/app/api/relay/messages/route');

beforeEach(() => {
  vi.stubEnv('GROUPS_FAKE', '1');
  vi.stubEnv('GROUPS_PUSH_FAKE', '1');
  vi.stubEnv('RATE_LIMIT_DISABLED', 'true');
  resetFakeProvider();
  session.user = null;
});
afterEach(() => {
  vi.unstubAllEnvs();
});

/** Un número de prueba conectado. */
async function line(ws: string, name: string) {
  const n = await createNumber(ws, ws, { provider: 'fake', name });
  await connectNumber(ws, n.id);
  const s = (globalThis as unknown as { __groupsFake: Map<string, { connectedAt: number | null }> }).__groupsFake.get(n.id);
  if (s) s.connectedAt = Date.now() - 5000;
  await getDb().prepare("UPDATE groups_numbers SET status = 'connected' WHERE id = ?").run(n.id);
  return n;
}

/** Workspace con un número abierto al equipo y otro restringido que el member no ve. */
async function setup(label: string) {
  const w = await workspaceWithMember(label);
  const open = await line(w.owner.id, 'Relay open [test]');
  const closed = await line(w.owner.id, 'Relay closed [test]');
  await setLineAccess(w.owner.id, closed.id, { visibility: 'restricted' });
  const owner = relayActorOf(asOwner(w.owner))!;
  const member = relayActorOf(asMember(w.owner, w.member))!;
  const stranger = relayActorOf(asOwner(w.stranger))!;
  return { w, open, closed, owner, member, stranger };
}

const post = (url: string, body: unknown, key?: string) =>
  new Request(`http://localhost${url}`, {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'content-type': 'application/json', ...(key ? { authorization: `Bearer ${key}` } : {}) },
  });

describe('ejemplos de código', () => {
  const input = { origin: 'https://example.test', from: 'num_1', to: '+15555550100', body: "It's here" };

  it('el cuerpo lleva from, to y body', () => {
    expect(sendBody(input)).toEqual({ from: 'num_1', to: '+15555550100', body: "It's here" });
  });

  it('curl escapa las comillas simples y usa el marcador de la key', () => {
    expect(shellQuote("a'b")).toBe(`'a'\\''b'`);
    const curl = curlSnippet(input);
    expect(curl).toContain('https://example.test/api/v1/groups/messages');
    expect(curl).toContain(`Authorization: Bearer ${RELAY_KEY_PLACEHOLDER}`);
    expect(curl).toContain(`It'\\''s here`);
  });

  it('Node y Python mandan al mismo endpoint, y ninguno trae una key real', () => {
    for (const s of [nodeSnippet(input), pythonSnippet(input), rawRequest(input)]) {
      expect(s).toContain('/api/v1/groups/messages');
      expect(s).toContain('num_1');
      expect(s).not.toMatch(/zs_[a-f0-9]{16,}/);
    }
  });
});

describe('quién entra', () => {
  it('un guest no tiene actor; dueño y admin manejan keys y webhooks, un member no', async () => {
    const w = await workspaceWithMember('ry-actor');
    expect(relayActorOf(asMember(w.owner, w.member, 'guest'))).toBeNull();
    expect(relayActorOf(asOwner(w.owner))).toMatchObject({ admin: true, lines: true, ws: w.owner.id, person: w.owner.id });
    expect(relayActorOf(asMember(w.owner, w.member, 'admin'))).toMatchObject({ admin: true, person: w.member.id });
    expect(relayActorOf(asMember(w.owner, w.member))).toMatchObject({ admin: false, ws: w.owner.id, person: w.member.id });
    expect(relayActorOf(asMember(w.owner, w.member, 'member', ['docs']))).toMatchObject({ lines: false });
  });
});

describe('números', () => {
  it('el dueño ve todos; el member, solo los que ve en Lines; otro workspace, ninguno', async () => {
    const s = await setup('ry-num');
    expect((await listRelayNumbers(s.owner)).map((n) => n.id).sort()).toEqual([s.open.id, s.closed.id].sort());
    expect((await listRelayNumbers(s.member)).map((n) => n.id)).toEqual([s.open.id]);
    expect(await listRelayNumbers(s.stranger)).toEqual([]);
  });

  it('sin Lines no hay números ni mensajes', async () => {
    const s = await setup('ry-nolines');
    const noLines = relayActorOf(asMember(s.w.owner, s.w.member, 'member', ['docs']))!;
    await relaySend(await relayViewer(s.owner), s.owner.person, { from: s.open.id, to: '+15555550101', body: 'hola [test]' });
    expect(await listRelayNumbers(noLines)).toEqual([]);
    expect(await listRelayMessages(noLines)).toEqual([]);
  });
});

describe('mandar a un teléfono', () => {
  it('manda, crea el chat y marca el mensaje como de la API', async () => {
    const s = await setup('ry-send');
    const res = await relaySend(await relayViewer(s.owner), s.owner.person, { from: s.open.id, to: '+1 555 555 0102', body: 'pedido en camino [test]' });
    expect(res.status).toBe(201);
    const log = await listRelayMessages(s.owner);
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ direction: 'out', source: 'api', numberId: s.open.id, preview: 'pedido en camino [test]' });
    // Repetir no duplica el chat.
    await relaySend(await relayViewer(s.owner), s.owner.person, { from: s.open.id, to: '+15555550102', body: 'segundo [test]' });
    const chats = (await getDb().prepare('SELECT COUNT(*) AS n FROM groups_chats WHERE number_id = ?').get(s.open.id)) as { n: number };
    expect(Number(chats.n)).toBe(1);
  });

  it('pide from, to y body, y un teléfono válido', async () => {
    const s = await setup('ry-invalid');
    const v = await relayViewer(s.owner);
    for (const input of [{}, { from: s.open.id, to: '+15555550103' }, { from: s.open.id, body: 'x' }, { to: '+15555550103', body: 'x' }, { from: s.open.id, to: '+15555550103', body: '   ' }, { from: 1, to: 2, body: 3 }]) {
      const res = await relaySend(v, s.owner.person, input);
      expect(res.status).toBe(400);
      expect(res.json).toMatchObject({ error: { code: 'invalid_input' } });
    }
    const bad = await relaySend(v, s.owner.person, { from: s.open.id, to: 'abc', body: 'x' });
    expect(bad.status).toBe(400);
    expect(await listRelayMessages(s.owner)).toEqual([]);
  });

  it('un número que la persona no ve responde como uno que no existe, y no manda nada', async () => {
    const s = await setup('ry-unseen');
    const asMemberViewer = await relayViewer(s.member);
    const hidden = await relaySend(asMemberViewer, s.member.person, { from: s.closed.id, to: '+15555550104', body: 'no [test]' });
    const missing = await relaySend(asMemberViewer, s.member.person, { from: 'no-existe', to: '+15555550104', body: 'no [test]' });
    expect(hidden).toEqual(missing);
    expect(hidden.status).toBe(404);
    // Otro workspace tampoco manda desde un número ajeno.
    const foreign = await relaySend(await relayViewer(s.stranger), s.stranger.person, { from: s.open.id, to: '+15555550104', body: 'no [test]' });
    expect(foreign.status).toBe(404);
    expect(await listRelayMessages(s.owner)).toEqual([]);
  });
});

describe('registro de mensajes', () => {
  it('el member ve solo lo de los números que ve; otro workspace, nada', async () => {
    const s = await setup('ry-log');
    const v = await relayViewer(s.owner);
    await relaySend(v, s.owner.person, { from: s.open.id, to: '+15555550105', body: 'abierto [test]' });
    await relaySend(v, s.owner.person, { from: s.closed.id, to: '+15555550106', body: 'cerrado [test]' });
    expect((await listRelayMessages(s.owner)).map((m) => m.preview).sort()).toEqual(['abierto [test]', 'cerrado [test]']);
    expect((await listRelayMessages(s.member)).map((m) => m.preview)).toEqual(['abierto [test]']);
    expect(await listRelayMessages(s.member, { numberId: s.closed.id })).toEqual([]);
    expect(await listRelayMessages(s.stranger)).toEqual([]);
    expect(await listRelayMessages(s.stranger, { numberId: s.open.id })).toEqual([]);
  });

  it('filtra por número y dirección, y deja afuera lo de más de 7 días', async () => {
    const s = await setup('ry-filter');
    const v = await relayViewer(s.owner);
    await relaySend(v, s.owner.person, { from: s.open.id, to: '+15555550107', body: 'uno [test]' });
    await relaySend(v, s.owner.person, { from: s.closed.id, to: '+15555550108', body: 'dos [test]' });
    expect((await listRelayMessages(s.owner, { numberId: s.closed.id })).map((m) => m.preview)).toEqual(['dos [test]']);
    expect(await listRelayMessages(s.owner, { direction: 'in' })).toEqual([]);
    expect(await listRelayMessages(s.owner, { direction: 'out' })).toHaveLength(2);
    expect(await listRelayMessages(s.owner, { now: new Date(Date.now() + 8 * 86_400_000) })).toEqual([]);
  });
});

describe('Cmd+K', () => {
  it('keys y webhooks solo para dueños y admins del workspace', async () => {
    const s = await setup('ry-search');
    await createApiKey(s.w.owner.id, 'Relay searchable [test]', s.w.owner.id, ['groups:write']);
    vi.stubEnv('ALLOW_PRIVATE_WEBHOOKS', 'true');
    await createWebhook(s.w.owner.id, { url: 'http://127.0.0.1:9/relay-searchable', events: ['groups.message.received'] });
    const found = await searchRelay(s.owner, 'searchable');
    expect(found.map((h) => h.href).sort()).toEqual(['/app/relay/keys', '/app/relay/webhooks']);
    expect(await searchRelay(s.member, 'searchable')).toEqual([]);
    expect(await searchRelay(s.stranger, 'searchable')).toEqual([]);
    expect(await searchRelay(s.owner, 's')).toEqual([]);
  });
});

describe('teléfonos ocultos y keys sin acceso', () => {
  it('con los teléfonos ocultos para members, Relay no muestra ningún teléfono entero: ni el del número, ni el del chat, ni el de la respuesta', async () => {
    const s = await setup('ry-mask');
    await getDb().prepare('UPDATE groups_numbers SET phone = ? WHERE id = ?').run('15555550190', s.open.id);
    const to = '+15555550191';
    // El chat queda con el teléfono como nombre, como uno que todavía no tiene contacto.
    await relaySend(await relayViewer(s.owner), s.owner.person, { from: s.open.id, to, body: 'hola [test]' });
    await getDb().prepare('UPDATE groups_chats SET name = ? WHERE number_id = ?').run('+15555550191', s.open.id);
    await updatePlatformSettings(s.w.owner.id, { maskRoles: ['member'] });

    const digits = /5555550(190|191)/;
    const numbers = await listRelayNumbers(s.member);
    expect(numbers).toHaveLength(1);
    expect(numbers[0].phone).not.toMatch(digits);
    expect(numbers[0].phone).toContain('•••');
    const log = await listRelayMessages(s.member);
    expect(log).toHaveLength(1);
    expect(JSON.stringify(log)).not.toMatch(digits);
    // El dueño los sigue viendo.
    expect((await listRelayNumbers(s.owner))[0].phone).toBe('+15555550190');

    const key = await createApiKey(s.w.owner.id, 'member masked', s.w.member.id, ['groups:read', 'groups:write']);
    const res = await v1Route.POST(post('/api/v1/groups/messages', { from: s.open.id, to, body: 'otra [test]' }, key.key));
    expect(res.status).toBe(201);
    expect(await res.text()).not.toMatch(digits);
  });

  it('la key de un member sin Lines, o de alguien que pasó a guest, no manda', async () => {
    const s = await setup('ry-keys');
    const body = { from: s.open.id, to: '+15555550192', body: 'no [test]' };
    const key = await createApiKey(s.w.owner.id, 'member', s.w.member.id, ['groups:read', 'groups:write']);
    await getDb().prepare('UPDATE team_members SET apps = ? WHERE team_id = ? AND user_id = ?').run('["docs"]', s.w.team.id, s.w.member.id);
    expect((await v1Route.POST(post('/api/v1/groups/messages', body, key.key))).status).toBe(403);
    await getDb().prepare("UPDATE team_members SET apps = '*', role = 'guest' WHERE team_id = ? AND user_id = ?").run(s.w.team.id, s.w.member.id);
    expect([401, 403]).toContain((await v1Route.POST(post('/api/v1/groups/messages', body, key.key))).status);
    expect(await listRelayMessages(s.owner)).toEqual([]);
  });
});

describe('rutas', () => {
  it('POST /api/v1/groups/messages: sin key 401, solo lectura 403, otra cuenta 404, con permiso 201', async () => {
    const s = await setup('ry-v1');
    const body = { from: s.open.id, to: '+15555550109', body: 'por la API [test]' };
    const rw = await createApiKey(s.w.owner.id, 'rw', s.w.owner.id, ['groups:read', 'groups:write']);
    const ro = await createApiKey(s.w.owner.id, 'ro', s.w.owner.id, ['groups:read']);
    const other = await createApiKey(s.w.stranger.id, 'other', s.w.stranger.id, ['groups:read', 'groups:write']);
    const mine = await createApiKey(s.w.owner.id, 'member', s.w.member.id, ['groups:read', 'groups:write']);

    expect((await v1Route.POST(post('/api/v1/groups/messages', body))).status).toBe(401);
    expect((await v1Route.POST(post('/api/v1/groups/messages', body, ro.key))).status).toBe(403);
    expect((await v1Route.POST(post('/api/v1/groups/messages', body, other.key))).status).toBe(404);
    // La key de un member no manda desde un número que esa persona no ve.
    expect((await v1Route.POST(post('/api/v1/groups/messages', { ...body, from: s.closed.id }, mine.key))).status).toBe(404);
    expect(await listRelayMessages(s.owner)).toEqual([]);

    const ok = await v1Route.POST(post('/api/v1/groups/messages', body, rw.key));
    expect(ok.status).toBe(201);
    const data = ((await ok.json()) as { data: { id: string; body: string } }).data;
    expect(data.body).toBe('por la API [test]');
    expect((await v1Route.POST(post('/api/v1/groups/messages', body, mine.key))).status).toBe(201);
  });

  it('el playground y el registro: anónimo y guest 401; sin Lines no manda', async () => {
    const s = await setup('ry-routes');
    const body = { from: s.open.id, to: '+15555550110', body: 'playground [test]' };
    for (const user of [null, asMember(s.w.owner, s.w.member, 'guest')]) {
      session.user = user;
      expect((await sendRoute.POST(post('/api/relay/send', body))).status).toBe(401);
      expect((await logRoute.GET(new Request('http://localhost/api/relay/messages'))).status).toBe(401);
    }
    session.user = asMember(s.w.owner, s.w.member, 'member', ['docs', 'relay']);
    expect((await sendRoute.POST(post('/api/relay/send', body))).status).toBe(403);
    expect(await listRelayMessages(s.owner)).toEqual([]);

    // Otro workspace: el pedido corre, y la respuesta es el 404 de la API.
    session.user = asOwner(s.w.stranger);
    expect(await (await sendRoute.POST(post('/api/relay/send', body))).json()).toMatchObject({ status: 404 });
    // Un member, desde el número que no ve: también 404.
    session.user = asMember(s.w.owner, s.w.member);
    expect(await (await sendRoute.POST(post('/api/relay/send', { ...body, from: s.closed.id }))).json()).toMatchObject({ status: 404 });
    expect(await listRelayMessages(s.owner)).toEqual([]);

    expect(await (await sendRoute.POST(post('/api/relay/send', body))).json()).toMatchObject({ status: 201, response: { data: { body: 'playground [test]' } } });
    const log = (await (await logRoute.GET(new Request(`http://localhost/api/relay/messages?number=${s.closed.id}`))).json()) as { messages: unknown[] };
    expect(log.messages).toEqual([]);
    const mine = (await (await logRoute.GET(new Request('http://localhost/api/relay/messages?direction=out'))).json()) as { messages: Array<{ preview: string }> };
    expect(mine.messages.map((m) => m.preview)).toEqual(['playground [test]']);
  });
});
