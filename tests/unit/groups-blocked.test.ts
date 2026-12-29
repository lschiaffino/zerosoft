/**
 * Lines: los contactos bloqueados de una línea, como Ajustes › Privacidad › Contactos bloqueados de WhatsApp
 * (lib/groups-blocked.ts y app/api/groups/blocked). La lista, "Agregar" (buscar chats 1:1 sin bloquear), bloquear y
 * desbloquear desde ahí, los teléfonos ocultos y quién puede usar la ruta. Proveedor falso y números inventados.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import type { SessionUser } from '@/lib/session';
import { connectNumber, createNumber, getNumberRowById, ingestEvents } from '@/lib/groups';
import { systemViewer } from '@/lib/groups-access';
import { blockCandidates, listBlocked } from '@/lib/groups-blocked';
import { fakeSent, resetFakeProvider } from '@/lib/groups-provider-fake';
import type { InboundEvent } from '@/lib/groups-provider';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';
import { makeUser } from './helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({ ...((await orig()) as object), getCurrentUser: async () => session.user }));

const route = await import('@/app/api/groups/blocked/route');

beforeEach(() => {
  vi.stubEnv('GROUPS_FAKE', '1');
  vi.stubEnv('RATE_LIMIT_DISABLED', 'true');
  resetFakeProvider();
});
afterEach(() => {
  session.user = null;
  vi.unstubAllEnvs();
});

const ME = '15550000191';
const ANA = '5491177730021';
const BETO = '5491177730022';

async function line(ws: string) {
  const n = await createNumber(ws, ws, { provider: 'fake', name: 'Ventas' });
  await connectNumber(ws, n.id);
  const fake = (globalThis as unknown as { __groupsFake: Map<string, { connectedAt: number | null }> }).__groupsFake.get(n.id);
  if (fake) fake.connectedAt = Date.now() - 5000;
  await getDb().prepare("UPDATE groups_numbers SET status = 'connected', phone = ? WHERE id = ?").run(ME, n.id);
  return (await getNumberRowById(n.id))!;
}

const dm = (phone: string, name: string): InboundEvent =>
  ({
    type: 'message',
    chatId: `${phone}@s.whatsapp.net`,
    isGroup: false,
    chatName: name,
    fromMe: false,
    senderPhone: phone,
    senderName: name,
    providerMessageId: `bl-${Math.random().toString(36).slice(2)}`,
    body: 'hola',
    timestamp: new Date().toISOString(),
  }) as InboundEvent;

const group = (): InboundEvent =>
  ({
    type: 'message',
    chatId: '120363000000000991@g.us',
    isGroup: true,
    chatName: 'Compras',
    fromMe: false,
    senderPhone: ANA,
    senderName: 'Ana Prueba',
    providerMessageId: `bl-${Math.random().toString(36).slice(2)}`,
    body: 'hola',
    timestamp: new Date().toISOString(),
  }) as InboundEvent;

async function chatId(ws: string, phone: string): Promise<string> {
  const row = (await getDb().prepare("SELECT id FROM groups_chats WHERE user_id = ? AND phone = ? AND kind = 'dm'").get(ws, phone)) as { id: string };
  return row.id;
}

const get = (number: string, extra = '') => route.GET(new Request(`http://x/api/groups/blocked?number=${number}${extra}`));
const post = (number: string, body: unknown) =>
  route.POST(new Request(`http://x/api/groups/blocked?number=${number}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }));

describe('Lines: contactos bloqueados de una línea', () => {
  it('lista vacía, Agregar busca chats 1:1, bloquear y desbloquear desde la lista', async () => {
    const owner = await makeUser('lines-blocked');
    session.user = asOwner(owner);
    const row = await line(owner.id);
    await ingestEvents(row, [dm(ANA, 'Ana Prueba'), dm(BETO, 'Beto Prueba'), group()]);
    const ana = await chatId(owner.id, ANA);

    let r = await get(row.id);
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ blocked: [], canBlock: true });

    // Candidatos: solo chats 1:1 (el grupo no), por nombre y por número.
    let c = (await (await get(row.id, '&candidates=1')).json()) as { candidates: Array<{ id: string; name: string }> };
    expect(c.candidates.map((x) => x.name).sort()).toEqual(['Ana Prueba', 'Beto Prueba']);
    c = (await (await get(row.id, '&candidates=1&q=ana')).json()) as typeof c;
    expect(c.candidates.map((x) => x.name)).toEqual(['Ana Prueba']);
    c = (await (await get(row.id, `&candidates=1&q=${BETO.slice(-6)}`)).json()) as typeof c;
    expect(c.candidates.map((x) => x.name)).toEqual(['Beto Prueba']);
    // % y _ se buscan tal cual.
    c = (await (await get(row.id, '&candidates=1&q=%25')).json()) as typeof c;
    expect(c.candidates).toEqual([]);

    // Bloquear: va por el adaptador y aparece en la lista; deja de ser candidato.
    r = await post(row.id, { chatId: ana, block: true });
    expect(r.status).toBe(200);
    expect(fakeSent(row.id).filter((s) => s.kind === 'block').at(-1)).toMatchObject({ text: 'block' });
    const list = (await (await get(row.id)).json()) as { blocked: Array<{ id: string; name: string; phone: string; blockedAt: string }> };
    expect(list.blocked).toHaveLength(1);
    expect(list.blocked[0]).toMatchObject({ id: ana, name: 'Ana Prueba', phone: ANA });
    expect(list.blocked[0].blockedAt).toBeTruthy();
    c = (await (await get(row.id, '&candidates=1')).json()) as typeof c;
    expect(c.candidates.map((x) => x.name)).toEqual(['Beto Prueba']);

    // Desbloquear.
    r = await post(row.id, { chatId: ana, block: false });
    expect(r.status).toBe(200);
    expect(fakeSent(row.id).filter((s) => s.kind === 'block').at(-1)).toMatchObject({ text: 'unblock' });
    expect(((await (await get(row.id)).json()) as { blocked: unknown[] }).blocked).toEqual([]);
  });

  it('pedidos inválidos: sin chat, un grupo, el chat de otra línea', async () => {
    const owner = await makeUser('lines-blocked-bad');
    session.user = asOwner(owner);
    const row = await line(owner.id);
    const other = await line(owner.id);
    await ingestEvents(row, [dm(ANA, 'Ana Prueba'), group()]);
    const ana = await chatId(owner.id, ANA);
    const groupId = ((await getDb().prepare("SELECT id FROM groups_chats WHERE user_id = ? AND kind = 'group'").get(owner.id)) as { id: string }).id;

    expect((await post(row.id, { block: true })).status).toBe(400);
    expect((await post(row.id, { chatId: ana, block: 'yes' })).status).toBe(400);
    expect((await post(row.id, { chatId: groupId, block: true })).status).toBe(404);
    expect((await post(other.id, { chatId: ana, block: true })).status).toBe(404);
    expect(fakeSent(row.id).filter((s) => s.kind === 'block')).toEqual([]);
  });

  it('con los teléfonos ocultos: el número va oculto y no se busca por número', async () => {
    const owner = await makeUser('lines-blocked-mask');
    const row = await line(owner.id);
    await ingestEvents(row, [dm(ANA, ''), dm(BETO, 'Beto Prueba')]);
    await getDb().prepare("UPDATE groups_chats SET blocked_at = ? WHERE user_id = ? AND kind = 'dm'").run(new Date().toISOString(), owner.id);
    const viewer = { ...systemViewer(owner.id), mask: true };
    const list = await listBlocked(viewer, row.id);
    expect(list).toHaveLength(2);
    for (const c of list) {
      expect(c.phone).not.toContain(ANA.slice(4, -2));
      expect(c.phone).not.toContain(BETO.slice(4, -2));
      expect(c.name).not.toContain(ANA.slice(4, -2));
    }
    await getDb().prepare("UPDATE groups_chats SET blocked_at = NULL WHERE user_id = ?").run(owner.id);
    expect(await blockCandidates(viewer, row.id, BETO.slice(-6))).toEqual([]);
    expect((await blockCandidates(viewer, row.id, 'beto')).map((c) => c.name)).toEqual(['Beto Prueba']);
  });

  it('quién puede: anónimo, otro workspace y alguien del equipo sin permiso sobre la línea', async () => {
    const w = await workspaceWithMember('lines-blocked-acc');
    const row = await line(w.owner.id);

    session.user = null;
    expect((await get(row.id)).status).toBe(401);

    session.user = asOwner(w.stranger);
    expect([403, 404]).toContain((await get(row.id)).status);

    session.user = asMember(w.owner, w.member);
    const r = await get(row.id);
    expect([403, 404]).toContain(r.status);
    expect((await post(row.id, { chatId: 'x', block: true })).status).not.toBe(200);
  });
});
