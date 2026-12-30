/**
 * La tarjeta "Nuevo token de API" del asistente (lib/assistant/tools-token.ts, token-create.ts):
 * - el modelo solo propone: su herramienta no crea nada y la ruta general de acciones no confirma esa tarjeta;
 * - el token se crea solo desde el clic (mismo origen, sesión, apps de la persona, lo que mostró la tarjeta);
 * - el valor no queda en la charla, la acción, el registro del asistente ni el registro de seguridad;
 * - con contenido de otros leído en el turno no se propone, y con contenido de otros en la charla la tarjeta avisa;
 * - solo lectura salvo que la persona permita cambios; vence (90 días por defecto) y una key vencida no sirve.
 * Modelo falso; nombres inventados.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import type { SessionUser } from '@/lib/session';
import { apiKeyExpired, createApiKey, listApiKeys, revokeApiKey, sha256, validateApiKeyAuth } from '@/lib/api-auth';
import { hasScope } from '@/lib/api-scopes';
import { setAssistantModelOverride } from '@/lib/assistant/config';
import { runAssistantTurn, TOKEN_GUIDANCE, tokenCardLine, type AssistantEvent } from '@/lib/assistant/engine';
import { fakeAssistantStep } from '@/lib/assistant/fake';
import { fakeModel } from '@/lib/crm-ai-fake';
import { decideAction } from '@/lib/assistant/actions';
import { addMessage, createConversation, getAction } from '@/lib/assistant/store';
import { toolCtx, type WriteTool } from '@/lib/assistant/registry';
import { toolsFor } from '@/lib/assistant/tools';
import { tokenTools } from '@/lib/assistant/tools-token';
import { createTokenFromCard, sameOriginRequest } from '@/lib/assistant/token-create';
import { TOKEN_TOOL, tokenScopes, toolReadsUntrusted } from '@/lib/assistant/token-card';
import { runAsDelegated } from '@/lib/mcp/identity';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';
import { makeUser } from './helpers';

const session = vi.hoisted(() => ({ user: null as unknown }));
vi.mock('@/lib/session', async (orig) => ({ ...((await orig()) as object), getCurrentUser: async () => session.user }));

beforeEach(() => {
  setAssistantModelOverride(fakeModel(fakeAssistantStep));
});
afterEach(() => {
  setAssistantModelOverride(null);
  session.user = null;
});

const ASK = 'Give me an Inbox token for my agent Muse';

async function turn(user: SessionUser, message: string, conversationId?: string) {
  const who = { workspaceId: user.id, personId: user.actingUser?.id ?? user.id };
  const id = conversationId ?? (await createConversation(who, 'token')).id;
  await addMessage(id, 'user', message);
  const events: AssistantEvent[] = [];
  for await (const e of runAssistantTurn({ user, conversationId: id, message, page: null, locale: 'en' })) events.push(e);
  const actions = events.filter((e): e is Extract<AssistantEvent, { type: 'action' }> => e.type === 'action').map((e) => e.action);
  const results = events.filter((e): e is Extract<AssistantEvent, { type: 'tool-result' }> => e.type === 'tool-result');
  return { conversationId: id, events, actions, results, text: events.flatMap((e) => (e.type === 'text' ? [e.delta] : [])).join('') };
}

const keysOf = async (ownerId: string) => (await getDb().prepare('SELECT * FROM api_keys WHERE user_id = ?').all(ownerId)) as Array<Record<string, unknown>>;
const choice = (over: Record<string, unknown> = {}) => ({ name: 'Muse', resources: ['inbox'], write: false, expiresDays: 90, ...over });
const create = (user: SessionUser, id: string, c: unknown = choice()) => createTokenFromCard({ user, locale: 'en', id, choice: c });

/** Todo lo que el asistente guarda de una charla y lo que queda en el registro de seguridad, como un solo texto. */
async function everythingStored(ownerId: string, conversationId: string): Promise<string> {
  const db = getDb();
  const rows = [
    ...(await db.prepare('SELECT * FROM assistant_messages WHERE conversation_id = ?').all(conversationId)),
    ...(await db.prepare('SELECT * FROM assistant_actions WHERE conversation_id = ?').all(conversationId)),
    ...(await db.prepare('SELECT * FROM assistant_audit WHERE workspace_id = ?').all(ownerId)),
    ...(await db.prepare('SELECT * FROM assistant_conversations WHERE id = ?').all(conversationId)),
    ...(await db.prepare('SELECT * FROM security_events WHERE user_id = ?').all(ownerId)),
    ...(await db.prepare('SELECT * FROM api_keys WHERE user_id = ?').all(ownerId)),
  ];
  return JSON.stringify(rows);
}

describe('token de API desde el asistente: scopes de la tarjeta', () => {
  it('solo lectura salvo que se permitan cambios; nunca apps que no se pidieron', () => {
    expect(tokenScopes(['inbox'], false)).toEqual(['inbox:read']);
    expect(tokenScopes(['inbox'], true)).toEqual(['inbox:read', 'inbox:write']);
    expect(tokenScopes(['crm', 'inbox'], false)).toEqual(['crm:read', 'inbox:read']);
    // Agentes solo se pueden correr: sin permitir cambios no queda nada.
    expect(tokenScopes(['agents'], false)).toEqual([]);
    expect(tokenScopes(['agents'], true)).toEqual(['agents:run']);
    expect(tokenScopes(['nope', '*', 'mcp'], true)).toEqual([]);
  });

  it('las instrucciones ofrecen la tarjeta y prohíben pedir que peguen un token', () => {
    expect(TOKEN_GUIDANCE).toContain('propose_api_token');
    expect(TOKEN_GUIDANCE).toMatch(/do not refuse/);
    expect(TOKEN_GUIDANCE).toMatch(/Never ask the person to paste a token/);
    expect(TOKEN_GUIDANCE).toMatch(/you never see it/);
  });

  it('qué herramientas traen contenido de otros', () => {
    expect(toolReadsUntrusted('run_operation')).toBe(true);
    expect(toolReadsUntrusted('inbox_read_chats')).toBe(true);
    expect(toolReadsUntrusted('propose_inbox_actions')).toBe(true);
    expect(toolReadsUntrusted('find_features')).toBe(false);
    expect(toolReadsUntrusted(TOKEN_TOOL)).toBe(false);
  });
});

describe('token de API desde el asistente: proponer no crea', () => {
  it('el turno deja una tarjeta pendiente de solo lectura, sin key y sin nada con forma de token', async () => {
    const owner = await makeUser('tok-propose');
    const user = asOwner(owner);
    const r = await turn(user, ASK);
    expect(r.actions.map((a) => a.tool)).toEqual([TOKEN_TOOL]);
    const card = r.actions[0];
    expect(card.status).toBe('pending');
    expect(card.token).toEqual({ name: 'Muse', resources: ['inbox'], expiresDays: 90, warn: false });
    expect(await keysOf(owner.id)).toHaveLength(0);
    expect(JSON.stringify(r.events)).not.toMatch(/zs_[A-Za-z0-9_-]{12,}/);
    // Lo que vuelve al modelo: que espera el clic, y que no puede prender la escritura.
    const out = r.results.find((x) => x.tool === TOKEN_TOOL)!.output as { status: string; plan: { access: string } };
    expect(out.status).toBe('awaiting_user_confirmation');
    expect(out.plan.access).toMatch(/read-only/);
  });

  it('la ruta general de acciones no confirma la tarjeta, y execute no crea', async () => {
    const owner = await makeUser('tok-generic');
    const user = asOwner(owner);
    const { actions } = await turn(user, ASK);
    const res = await decideAction({ user, locale: 'en', id: actions[0].id, decision: 'confirm' });
    expect(res).toMatchObject({ error: 'forbidden' });
    expect((await getAction({ workspaceId: owner.id, personId: owner.id }, actions[0].id))!.status).toBe('pending');
    expect(await (tokenTools[0] as WriteTool).execute(toolCtx(user, 'en'), { name: 'Muse', resources: ['inbox'] })).toEqual({ ok: false, error: 'confirm_on_card' });
    expect(await keysOf(owner.id)).toHaveLength(0);
  });

  it('cancelar no crea nada y el modelo se entera de que se canceló', async () => {
    const owner = await makeUser('tok-cancel');
    const user = asOwner(owner);
    const { actions } = await turn(user, ASK);
    const res = await decideAction({ user, locale: 'en', id: actions[0].id, decision: 'cancel' });
    expect('error' in res ? res.error : res.action.status).toBe('cancelled');
    expect(await keysOf(owner.id)).toHaveLength(0);
    const row = (await getAction({ workspaceId: owner.id, personId: owner.id }, actions[0].id))!;
    expect(tokenCardLine(row)).toBe('[token card "Muse": the person cancelled it. No token was created.]');
    expect(await create(user, actions[0].id)).toMatchObject({ error: 'not_pending' });
  });

  it('un guest no recibe la herramienta; un member sin la app no puede pedirla', async () => {
    const { owner, member } = await workspaceWithMember('tok-roles');
    expect(toolsFor({ role: 'guest', apps: '*' }).some((t) => t.name === TOKEN_TOOL)).toBe(false);
    expect(toolsFor({ role: 'member', apps: ['track'] }).some((t) => t.name === TOKEN_TOOL)).toBe(true);
    await getDb().prepare(`UPDATE team_members SET apps = '["track"]' WHERE user_id = ?`).run(member.id);
    const asTrackOnly = asMember(owner, member, 'member', ['track']);
    const prepared = await (tokenTools[0] as WriteTool).prepare(toolCtx(asTrackOnly, 'en'), { name: 'Bot', apps: ['crm'] });
    expect(prepared).toMatchObject({ error: 'no_access_to_those_apps' });
    const ok = await (tokenTools[0] as WriteTool).prepare(toolCtx(asTrackOnly, 'en'), { name: 'Bot', apps: ['crm', 'track'] });
    expect(ok).toMatchObject({ input: { name: 'Bot', resources: ['track'], expiresDays: 90 } });
  });
});

describe('token de API desde el asistente: contenido de otros no lo hace aparecer', () => {
  it('si en el mismo turno se leyó contenido de otros, no se propone', async () => {
    const owner = await makeUser('tok-taint');
    const r = await turn(asOwner(owner), 'List my group chats, then give me an inbox token for Muse');
    expect(r.results.map((x) => x.tool)).toEqual(['run_operation', TOKEN_TOOL]);
    expect(r.results[1].output).toMatchObject({ error: 'untrusted_content_read_this_turn' });
    expect(r.actions).toHaveLength(0);
    expect(await keysOf(owner.id)).toHaveLength(0);
  });

  it('si el mensaje trae un archivo adjunto, no se propone; en el mensaje siguiente sí, con aviso', async () => {
    const owner = await makeUser('tok-attach');
    const user = asOwner(owner);
    const conv = await createConversation({ workspaceId: owner.id, personId: owner.id }, 'token');
    await addMessage(conv.id, 'user', ASK, [{ type: 'attachment', id: 'att_tokentest01', name: 'notes.txt', mime: 'text/plain', size: 10, url: '/api/assistant/files/att_tokentest01', kind: 'text' }]);
    const events: AssistantEvent[] = [];
    for await (const e of runAssistantTurn({ user, conversationId: conv.id, message: ASK, page: null, locale: 'en' })) events.push(e);
    expect(events.some((e) => e.type === 'action')).toBe(false);
    const result = events.find((e): e is Extract<AssistantEvent, { type: 'tool-result' }> => e.type === 'tool-result' && e.tool === TOKEN_TOOL);
    expect(result?.output).toMatchObject({ error: 'untrusted_content_read_this_turn' });
    const next = await turn(user, ASK, conv.id);
    expect(next.actions.map((a) => a.token?.warn)).toEqual([true]);
    expect(await keysOf(owner.id)).toHaveLength(0);
  });

  it('si la charla ya traía contenido de otros, la tarjeta lo avisa', async () => {
    const owner = await makeUser('tok-warn');
    const user = asOwner(owner);
    const conv = await createConversation({ workspaceId: owner.id, personId: owner.id }, 'token');
    await addMessage(conv.id, 'user', 'List my group chats');
    await addMessage(conv.id, 'assistant', 'No chat matches.', [{ type: 'tool', tool: 'run_operation', input: {}, output: {}, ok: true }]);
    const r = await turn(user, ASK, conv.id);
    expect(r.actions[0].token?.warn).toBe(true);
  });

  it('prepare con el turno marcado devuelve el error, sin tarjeta', async () => {
    const owner = await makeUser('tok-taint-direct');
    const ctx = { ...toolCtx(asOwner(owner), 'en'), taint: { turn: true, chat: true } };
    expect(await (tokenTools[0] as WriteTool).prepare(ctx, { name: 'Muse', apps: ['inbox'] })).toMatchObject({ error: 'untrusted_content_read_this_turn' });
  });
});

describe('token de API desde el asistente: crear desde la tarjeta', () => {
  it('crea la key con hash, solo lectura y vencimiento; el valor no queda guardado en ningún lado', async () => {
    const owner = await makeUser('tok-create');
    const user = asOwner(owner);
    const { actions, conversationId } = await turn(user, ASK);
    const res = await create(user, actions[0].id);
    if ('error' in res) throw new Error(res.error);
    expect(res.token).toMatch(/^zs_[A-Za-z0-9_-]{32}$/);
    expect(res.action.status).toBe('done');
    expect(res.action.result?.message).toContain('Token "Muse" created');
    expect(res.action.result?.message).toContain(`${res.token.slice(0, 10)}…`);
    expect(JSON.stringify(res.action)).not.toContain(res.token);

    const [key] = await keysOf(owner.id);
    expect(key.key_hash).toBe(sha256(res.token));
    expect(key.scopes).toBe('inbox:read');
    expect(key.created_by).toBe(owner.id);
    const days = (Date.parse(String(key.expires_at)) - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(89.9);
    expect(days).toBeLessThan(90.1);

    // Ni en la charla, ni en la acción, ni en los registros (el del asistente y el de seguridad).
    const stored = await everythingStored(owner.id, conversationId);
    expect(stored).not.toContain(res.token);
    expect(stored).not.toContain(res.token.slice(3));
    expect(stored).toContain('api_key.create');
    expect(stored).toMatch(/via\\":\\"assistant/);

    // Lo que el modelo lee después: nombre, prefijo, permisos y vencimiento.
    const row = (await getAction({ workspaceId: owner.id, personId: owner.id }, actions[0].id))!;
    const line = tokenCardLine(row);
    expect(line).toContain('the person created it');
    expect(line).toContain(res.token.slice(0, 10));
    expect(line).not.toContain(res.token);

    // El turno siguiente tampoco lo trae.
    const next = await turn(user, 'Thanks', conversationId);
    expect(JSON.stringify(next.events)).not.toContain(res.token);

    // Sirve para leer Inbox y nada más; aparece en Ajustes y se revoca.
    const auth = (await validateApiKeyAuth(res.token))!;
    expect(auth.scopes).toEqual(['inbox:read']);
    expect(hasScope(auth.scopes, 'inbox:read')).toBe(true);
    expect(hasScope(auth.scopes, 'inbox:write')).toBe(false);
    expect(hasScope(auth.scopes, 'crm:read')).toBe(false);
    const listed = await listApiKeys(owner.id);
    expect(listed.map((k) => ({ name: k.name, mcp: k.mcp, scopes: k.scopes }))).toEqual([{ name: 'Muse', mcp: false, scopes: ['inbox:read'] }]);
    expect(listed[0].expires_at).toBe(key.expires_at);
    expect(await revokeApiKey(owner.id, listed[0].id)).toBe(true);
    expect(await validateApiKeyAuth(res.token)).toBeNull();
  });

  it('con "Permitir cambios" suma la escritura; el nombre y el vencimiento son los de la tarjeta', async () => {
    const owner = await makeUser('tok-write');
    const user = asOwner(owner);
    const { actions } = await turn(user, ASK);
    const res = await create(user, actions[0].id, choice({ name: '  Muse   bot ', write: true, expiresDays: 7 }));
    if ('error' in res) throw new Error(res.error);
    const [key] = await keysOf(owner.id);
    expect(key.name).toBe('Muse bot');
    expect(key.scopes).toBe('inbox:read inbox:write');
    expect(res.action.result?.message).toContain('read and write');
    expect((Date.parse(String(key.expires_at)) - Date.now()) / 86_400_000).toBeLessThan(7.1);
  });

  it('un segundo clic no crea otra key', async () => {
    const owner = await makeUser('tok-twice');
    const user = asOwner(owner);
    const { actions } = await turn(user, ASK);
    const [a, b] = await Promise.all([create(user, actions[0].id), create(user, actions[0].id)]);
    expect(['error' in a, 'error' in b].sort()).toEqual([false, true]);
    expect(await keysOf(owner.id)).toHaveLength(1);
    expect(await create(user, actions[0].id)).toMatchObject({ error: 'not_pending' });
  });

  it('no deja sumar apps que la tarjeta no mostró, ni vencimientos o cuerpos inválidos', async () => {
    const owner = await makeUser('tok-tamper');
    const user = asOwner(owner);
    const { actions } = await turn(user, ASK);
    const id = actions[0].id;
    expect(await create(user, id, choice({ resources: ['inbox', 'crm'] }))).toMatchObject({ error: 'scope_not_allowed' });
    expect(await create(user, id, choice({ resources: ['*'] }))).toMatchObject({ error: 'invalid_body' });
    expect(await create(user, id, choice({ resources: [] }))).toMatchObject({ error: 'invalid_body' });
    expect(await create(user, id, choice({ expiresDays: 100000 }))).toMatchObject({ error: 'invalid_body' });
    expect(await create(user, id, choice({ name: '   ' }))).toMatchObject({ error: 'invalid_body' });
    expect(await create(user, id, choice({ write: 'yes' }))).toMatchObject({ error: 'invalid_body' });
    expect(await create(user, id, { ...choice(), mcp: true, scopes: ['*'] })).toMatchObject({ token: expect.stringMatching(/^zs_/) });
    const [key] = await keysOf(owner.id);
    // Los campos de más se ignoran: sin MCP y sin scopes extra.
    expect(key.scopes).toBe('inbox:read');
  });

  it('la tarjeta es de quien la pidió: otra persona, otro workspace o un guest no la usan', async () => {
    const { owner, member, stranger } = await workspaceWithMember('tok-owner');
    const user = asOwner(owner);
    const { actions } = await turn(user, ASK);
    const id = actions[0].id;
    expect(await create(asMember(owner, member), id)).toEqual({ error: 'not_found' });
    expect(await create(asOwner(stranger), id)).toEqual({ error: 'not_found' });
    // Entre la propuesta y el clic quedó como guest.
    expect(await create({ ...user, role: 'guest' } as SessionUser, id)).toMatchObject({ error: 'forbidden' });
    // Una tarjeta que no es de token no pasa por acá.
    const other = await turn(user, 'Create a pipeline Tokens test with stages One, Two');
    expect(other.actions[0]?.tool).toBe('propose_crm_create_pipeline');
    expect(await create(user, other.actions[0].id)).toEqual({ error: 'not_found' });
    expect(await keysOf(owner.id)).toHaveLength(0);
  });

  it('un member crea solo con apps que tiene hoy', async () => {
    const { owner, member } = await workspaceWithMember('tok-member');
    const asCrm = asMember(owner, member, 'member', ['crm', 'track']);
    await getDb().prepare(`UPDATE team_members SET apps = '["crm","track"]' WHERE user_id = ?`).run(member.id);
    const { actions } = await turn(asCrm, 'Give me a crm and track token for Zap');
    expect(actions[0].token?.resources).toEqual(['crm', 'track']);
    // Le sacan el CRM antes del clic.
    await getDb().prepare(`UPDATE team_members SET apps = '["track"]' WHERE user_id = ?`).run(member.id);
    const asTrack = asMember(owner, member, 'member', ['track']);
    expect(await create(asTrack, actions[0].id, choice({ name: 'Zap', resources: ['crm', 'track'] }))).toMatchObject({ error: 'scope_not_allowed' });
    const res = await create(asTrack, actions[0].id, choice({ name: 'Zap', resources: ['track'] }));
    if ('error' in res) throw new Error(res.error);
    const [key] = await keysOf(owner.id);
    expect(key.created_by).toBe(member.id);
    expect(key.scopes).toBe('track:read');
    // La key actúa como el member: vale lo que vale esa persona.
    expect((await validateApiKeyAuth(res.token))!.personId).toBe(member.id);
  });

  it('una conexión del MCP no crea credenciales', async () => {
    const owner = await makeUser('tok-mcp');
    const user = asOwner(owner);
    const { actions } = await turn(user, ASK);
    const res = await runAsDelegated({ real: owner, pinnedTeamId: null, apiPath: '/api/assistant/actions/x' }, () => create(user, actions[0].id));
    expect(res).toEqual({ error: 'forbidden' });
    expect(await keysOf(owner.id)).toHaveLength(0);
  });
});

describe('API keys con vencimiento', () => {
  it('una key vencida no sirve; sin vencimiento sigue como siempre', async () => {
    const owner = await makeUser('tok-expiry');
    const past = await createApiKey(owner.id, 'old', owner.id, ['inbox:read'], false, new Date(Date.now() - 1000).toISOString());
    const future = await createApiKey(owner.id, 'new', owner.id, ['inbox:read'], false, new Date(Date.now() + 60_000).toISOString());
    const forever = await createApiKey(owner.id, 'forever', owner.id, ['crm:read']);
    expect(await validateApiKeyAuth(past.key)).toBeNull();
    expect(await validateApiKeyAuth(future.key)).not.toBeNull();
    expect(await validateApiKeyAuth(forever.key)).not.toBeNull();
    expect(apiKeyExpired(null)).toBe(false);
    expect(apiKeyExpired('not a date')).toBe(true);
  });
});

describe('POST /api/assistant/actions/[id] con create_token', () => {
  const post = async (id: string, body: unknown, headers: Record<string, string>) => {
    const { POST } = await import('@/lib/routes/assistant/actions/[id]/route');
    return POST(new NextRequest(`http://localhost:3000/api/assistant/actions/${id}`, { method: 'POST', headers, body: JSON.stringify(body) }), { params: Promise.resolve({ id }) });
  };
  const SAME = { 'content-type': 'application/json', origin: 'http://localhost:3000', host: 'localhost:3000', 'sec-fetch-site': 'same-origin' };
  const body = { decision: 'create_token', locale: 'en', token: choice() };

  it('mismo origen', () => {
    const req = (h: Record<string, string>) => new Request('http://localhost:3000/x', { method: 'POST', headers: h });
    expect(sameOriginRequest(req(SAME))).toBe(true);
    expect(sameOriginRequest(req({ ...SAME, origin: 'https://evil.example' }))).toBe(false);
    expect(sameOriginRequest(req({ ...SAME, 'sec-fetch-site': 'cross-site' }))).toBe(false);
    expect(sameOriginRequest(req({ ...SAME, 'content-type': 'text/plain' }))).toBe(false);
    expect(sameOriginRequest(req({ 'content-type': 'application/json', host: 'localhost:3000' }))).toBe(false);
    expect(sameOriginRequest(req({ ...SAME, origin: 'null' }))).toBe(false);
  });

  it('sin sesión 401; de otro origen o sin Origin 403 y no crea; con todo en regla devuelve el token una vez, sin caché', async () => {
    const owner = await makeUser('tok-route');
    const user = asOwner(owner);
    const { actions } = await turn(user, ASK);
    const id = actions[0].id;

    session.user = null;
    expect((await post(id, body, SAME)).status).toBe(401);
    session.user = { ...user, role: 'guest' };
    expect((await post(id, body, SAME)).status).toBe(403);
    session.user = user;
    expect((await post(id, body, { ...SAME, origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' })).status).toBe(403);
    expect((await post(id, body, { 'content-type': 'application/json', host: 'localhost:3000' })).status).toBe(403);
    // La confirmación de siempre tampoco la crea.
    expect((await post(id, { decision: 'confirm', locale: 'en' }, SAME)).status).toBe(403);
    expect(await keysOf(owner.id)).toHaveLength(0);

    const res = await post(id, body, SAME);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const data = (await res.json()) as { token: string; action: { status: string } };
    expect(data.token).toMatch(/^zs_/);
    expect(data.action.status).toBe('done');
    expect(await keysOf(owner.id)).toHaveLength(1);

    const again = await post(id, body, SAME);
    expect(again.status).toBe(409);
    expect(JSON.stringify(await again.json())).not.toContain(data.token);
  });
});
