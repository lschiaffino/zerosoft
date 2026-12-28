/**
 * Lines › Ajustes › Acceso › IA sobre los chats: todos, solo dueño y admins, o nadie. Lo guarda solo un admin; con la
 * IA apagada para quien pide, la pestaña IA, Ayudame a escribir, el resumen, la traducción y el asistente con los chats
 * de Lines se niegan (403 ai_blocked) sin llamar a ningún modelo. Las rutas corren de verdad contra el modelo falso de
 * e2e; lo único simulado es quién está logueado. Nombres, teléfonos y textos inventados.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import { resetFakeProvider } from '@/lib/groups-provider-fake';
import { connectNumber, createNumber, getNumberRowById, ingestEvents } from '@/lib/groups';
import { DEFAULT_PLATFORM, getPlatformSettings, linesAiAllowedFor, normalizePlatform, updatePlatformSettings, viewerFrom } from '@/lib/groups-access';
import type { InboundEvent } from '@/lib/groups-provider';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as unknown }));
vi.mock('@/lib/session', async (original) => ({ ...(await original<typeof import('@/lib/session')>()), getCurrentUser: async () => session.user }));

const accessRoute = await import('@/app/api/groups/access/route');
const summaryRoute = await import('@/app/api/groups/chats/[id]/summary/route');
const draftRoute = await import('@/app/api/groups/chats/[id]/draft/route');
const translateRoute = await import('@/app/api/groups/chats/[id]/translate/route');
const translateTextRoute = await import('@/app/api/groups/translate/route');
const chatRoute = await import('@/lib/routes/groups/chats/[id]/route');
const { toolsForSession } = await import('@/lib/assistant/tools');

beforeEach(() => {
  vi.stubEnv('GROUPS_FAKE', '1');
  vi.stubEnv('GROUPS_AI_FAKE', '1');
  vi.stubEnv('RATE_LIMIT_DISABLED', 'true');
  resetFakeProvider();
  session.user = null;
});
afterEach(() => {
  vi.unstubAllEnvs();
});

let seq = 0;
const uniq = () => `${Date.now().toString(36)}${(seq++).toString(36)}`;
const phone = () => `54911${Math.floor(10_000_000 + Math.random() * 89_999_999)}`;
const params = (id: string) => ({ params: Promise.resolve({ id }) });
const req = (method: string, body: unknown) => new Request('http://localhost/api', { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const aiState = async (id: string) => (await (await chatRoute.GET(new Request(`http://localhost/api/groups/chats/${id}?part=ai`), params(id))).json()) as { ai: string };

async function setup(label: string) {
  const w = await workspaceWithMember(label);
  const ws = w.owner.id;
  const n = await createNumber(ws, ws, { provider: 'fake', name: 'Ventas demo' });
  await connectNumber(ws, n.id);
  const p = phone();
  const event: InboundEvent = { type: 'message', chatId: `${p}@c.us`, isGroup: false, fromMe: false, senderPhone: p, senderName: 'Contacto Demo', providerMessageId: `m-${uniq()}`, body: '¿Me pasan el presupuesto?', timestamp: new Date().toISOString() };
  await ingestEvents((await getNumberRowById(n.id))!, [event]);
  const chat = (await getDb().prepare('SELECT id FROM groups_chats WHERE user_id = ? AND phone = ?').get(ws, p)) as { id: string };
  return { w, ws, chatId: chat.id };
}

/** Lo que una sesión puede pedir de IA sobre el chat: estado y cada ruta (el código de cada respuesta). */
async function aiCalls(chatId: string) {
  return {
    state: (await aiState(chatId)).ai,
    insights: (await summaryRoute.POST(req('POST', { kind: 'insights', range: { kind: 'days', days: 7 }, locale: 'en' }), params(chatId))).status,
    ask: (await summaryRoute.POST(req('POST', { kind: 'ask', question: '¿Qué pidió?', locale: 'en' }), params(chatId))).status,
    summary: (await summaryRoute.POST(req('POST', { days: 7, locale: 'en' }), params(chatId))).status,
    draft: (await draftRoute.POST(req('POST', { mode: 'draft' }), params(chatId))).status,
    translate: (await translateRoute.POST(req('POST', { messageIds: [], to: 'en' }), params(chatId))).status,
    translateText: (await translateTextRoute.POST(req('POST', { text: 'hola', to: 'en' }))).status,
  };
}

describe('lo puro', () => {
  it('el ajuste se lee con un valor por defecto y cada rol según la opción', () => {
    expect(DEFAULT_PLATFORM.ai).toBe('everyone');
    expect(normalizePlatform({}).ai).toBe('everyone');
    expect(normalizePlatform({ ai: 'admins' }).ai).toBe('admins');
    expect(normalizePlatform({ ai: 'whatever' }).ai).toBe('everyone');
    for (const role of ['owner', 'admin', 'member', 'guest'] as const) {
      expect(linesAiAllowedFor('everyone', role)).toBe(true);
      expect(linesAiAllowedFor('off', role)).toBe(false);
    }
    expect(linesAiAllowedFor('admins', 'owner')).toBe(true);
    expect(linesAiAllowedFor('admins', 'admin')).toBe(true);
    expect(linesAiAllowedFor('admins', 'member')).toBe(false);
    expect(linesAiAllowedFor('admins', 'guest')).toBe(false);
    // Un ajuste guardado antes de este campo deja usarla.
    expect(viewerFrom('w', 'm', 'member', { labelAccess: false, maskRoles: [] }).noAi).toBe(false);
    expect(viewerFrom('w', 'm', 'member', { ...DEFAULT_PLATFORM, ai: 'admins' }).noAi).toBe(true);
  });
});

describe('Lines: quién usa la IA sobre los chats', () => {
  it('solo un admin lo cambia; un valor desconocido es 400', async () => {
    const { w, ws } = await setup('lai-save');
    session.user = null;
    expect((await accessRoute.PATCH(req('PATCH', { ai: 'off' }))).status).toBe(401);
    session.user = asMember(w.owner, w.member);
    expect((await accessRoute.PATCH(req('PATCH', { ai: 'off' }))).status).toBe(403);
    session.user = asOwner(w.stranger);
    expect((await accessRoute.PATCH(req('PATCH', { ai: 'off' }))).status).toBe(200);
    // Lo del otro workspace no toca este.
    expect((await getPlatformSettings(ws)).ai).toBe('everyone');
    session.user = asOwner(w.owner);
    expect((await accessRoute.PATCH(req('PATCH', { ai: 'nope' }))).status).toBe(400);
    const saved = await accessRoute.PATCH(req('PATCH', { ai: 'admins' }));
    expect(saved.status).toBe(200);
    expect(((await saved.json()) as { settings: { ai: string } }).settings.ai).toBe('admins');
    // Lo demás del acceso queda como estaba.
    expect(await getPlatformSettings(ws)).toEqual({ ...DEFAULT_PLATFORM, ai: 'admins' });
  });

  it('solo admins: el member recibe 403 ai_blocked en todo y el admin sigue usándola', async () => {
    const { w, ws, chatId } = await setup('lai-admins');
    session.user = asMember(w.owner, w.member);
    const before = await aiCalls(chatId);
    expect(before.state).toBe('ready');
    expect(before.insights).toBe(200);
    await updatePlatformSettings(ws, { ai: 'admins' });
    const blocked = await aiCalls(chatId);
    expect(blocked).toEqual({ state: 'blocked', insights: 403, ask: 403, summary: 403, draft: 403, translate: 403, translateText: 403 });
    const res = await draftRoute.POST(req('POST', { mode: 'draft' }), params(chatId));
    expect(await res.json()).toEqual({ error: 'ai_blocked' });
    // El admin y el dueño, sí.
    session.user = asMember(w.owner, w.friend, 'admin');
    expect((await aiCalls(chatId)).insights).toBe(200);
    session.user = asOwner(w.owner);
    const owner = await aiCalls(chatId);
    expect(owner.state).toBe('ready');
    expect(owner.draft).toBe(200);
  });

  it('nadie: tampoco el dueño; el chat se sigue viendo', async () => {
    const { w, ws, chatId } = await setup('lai-off');
    await updatePlatformSettings(ws, { ai: 'off' });
    session.user = asOwner(w.owner);
    expect((await aiCalls(chatId)).insights).toBe(403);
    expect((await aiState(chatId)).ai).toBe('blocked');
    expect((await chatRoute.GET(new Request(`http://localhost/api/groups/chats/${chatId}`), params(chatId))).status).toBe(200);
  });

  it('el asistente pierde las herramientas de Lines para quien no puede usar la IA', async () => {
    const { w, ws } = await setup('lai-assistant');
    const member = asMember(w.owner, w.member);
    const lines = (tools: Awaited<ReturnType<typeof toolsForSession>>) => tools.filter((t) => t.app === 'groups').length;
    expect(lines(await toolsForSession(member))).toBeGreaterThan(0);
    await updatePlatformSettings(ws, { ai: 'admins' });
    expect(lines(await toolsForSession(member))).toBe(0);
    // Las de otras apps siguen.
    expect((await toolsForSession(member)).length).toBeGreaterThan(0);
    expect(lines(await toolsForSession(asOwner(w.owner)))).toBeGreaterThan(0);
  });
});
