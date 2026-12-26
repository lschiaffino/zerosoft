/**
 * Mensajes destacados de todos los chats ("Mensajes destacados" de WhatsApp Web), en Lines (lib/groups-starred.ts) e
 * Inbox (lib/inbox/starred.ts): solo lo que quien mira ve (líneas restringidas, teléfonos ocultos), sin borrados ni
 * lo que se dejó de destacar, lo más nuevo primero. Las rutas corren de verdad; lo único simulado es la sesión.
 * Nombres, teléfonos y textos inventados.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import { resetFakeProvider } from '@/lib/groups-provider-fake';
import { connectNumber, createNumber, getNumberRowById, ingestEvents } from '@/lib/groups';
import { groupsViewer, updatePlatformSettings } from '@/lib/groups-access';
import { setLineAccess } from '@/lib/groups-lines';
import { starMessage } from '@/lib/groups-inbox';
import { starredMessages } from '@/lib/groups-starred';
import { addMessage, createAccount, upsertThread } from '@/lib/inbox/core';
import { inboxStarred } from '@/lib/inbox/starred';
import { starredMatches, starredMediaKind } from '@/lib/wa-starred';
import type { InboundEvent } from '@/lib/groups-provider';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as unknown }));
vi.mock('@/lib/session', async (original) => ({ ...(await original<typeof import('@/lib/session')>()), getCurrentUser: async () => session.user }));

const linesRoute = await import('@/app/api/groups/starred/route');
const inboxRoute = await import('@/app/api/inbox/starred/route');

beforeEach(() => {
  vi.stubEnv('GROUPS_FAKE', '1');
  vi.stubEnv('INBOX_FAKE', '1');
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

function ev(chatId: string, body: string, at: Date, over: Partial<Extract<InboundEvent, { type: 'message' }>> = {}): InboundEvent {
  return { type: 'message', chatId, isGroup: false, fromMe: false, senderPhone: chatId.split('@')[0], senderName: 'Contacto Demo', providerMessageId: `m-${uniq()}`, body, timestamp: at.toISOString(), ...over } as InboundEvent;
}

async function line(ws: string, name: string) {
  const n = await createNumber(ws, ws, { provider: 'fake', name });
  await connectNumber(ws, n.id);
  const s = (globalThis as unknown as { __groupsFake: Map<string, { connectedAt: number | null }> }).__groupsFake.get(n.id);
  if (s) s.connectedAt = Date.now() - 5000;
  return (await getNumberRowById(n.id))!;
}

const msgId = async (ws: string, body: string) => ((await getDb().prepare('SELECT id FROM groups_messages WHERE user_id = ? AND body = ?').get(ws, body)) as { id: string }).id;

describe('lo puro', () => {
  it('la clase de adjunto, con tipo MIME o corto', () => {
    expect(starredMediaKind('')).toBe('');
    expect(starredMediaKind('image/jpeg')).toBe('image');
    expect(starredMediaKind('image')).toBe('image');
    expect(starredMediaKind('image/webp')).toBe('sticker');
    expect(starredMediaKind('video/mp4')).toBe('video');
    expect(starredMediaKind('audio/ogg')).toBe('audio');
    expect(starredMediaKind('application/pdf')).toBe('document');
  });

  it('el filtro busca en el texto, el chat y quien lo mandó, sin acentos ni mayúsculas', () => {
    const item = { body: 'Presupuesto final', chatName: 'Ñandú Demo', senderName: 'Ana', mediaName: '' };
    expect(starredMatches(item, '')).toBe(true);
    expect(starredMatches(item, 'presu')).toBe(true);
    expect(starredMatches(item, 'nandu')).toBe(true);
    expect(starredMatches(item, 'ANA')).toBe(true);
    expect(starredMatches(item, 'factura')).toBe(false);
  });
});

describe('Lines: destacados de todos los chats', () => {
  it('lo más nuevo primero, sin borrados ni lo que se dejó de destacar, y solo de las líneas que se ven', async () => {
    const w = await workspaceWithMember('starred-lines');
    const ws = w.owner.id;
    const pub = await line(ws, 'Pública demo');
    const priv = await line(ws, 'Privada demo');
    const a = phone();
    const b = phone();
    const t0 = Date.now() - 60 * 60_000;
    await ingestEvents(pub, [ev(`${a}@c.us`, 'Viejo destacado', new Date(t0)), ev(`${a}@c.us`, 'Nuevo destacado', new Date(t0 + 60_000)), ev(`${a}@c.us`, 'Sin destacar', new Date(t0 + 120_000))]);
    await ingestEvents(pub, [ev(`${b}@c.us`, 'Destacado y borrado', new Date(t0 + 180_000)), ev(`${b}@c.us`, 'Destacado y quitado', new Date(t0 + 240_000))]);
    await ingestEvents(priv, [ev(`${a}@c.us`, 'Destacado en la privada', new Date(t0 + 300_000))]);
    for (const body of ['Viejo destacado', 'Nuevo destacado', 'Destacado y borrado', 'Destacado y quitado', 'Destacado en la privada']) await starMessage(ws, await msgId(ws, body), true);
    await starMessage(ws, await msgId(ws, 'Destacado y quitado'), false);
    await getDb().prepare('UPDATE groups_messages SET deleted_at = ? WHERE id = ?').run(new Date().toISOString(), await msgId(ws, 'Destacado y borrado'));
    await setLineAccess(ws, priv.id, { visibility: 'restricted' });

    // El dueño ve todo lo destacado, lo más nuevo primero.
    const owner = await starredMessages(await groupsViewer(ws, ws, 'owner'));
    expect(owner.map((i) => i.body)).toEqual(['Destacado en la privada', 'Nuevo destacado', 'Viejo destacado']);
    expect(owner[1]).toMatchObject({ fromMe: false, group: false, senderName: 'Contacto Demo' });
    expect(owner[1].chatId).toBe(owner[2].chatId);

    // Un member sin acceso a la línea privada no ve su destacado (la ruta, con su sesión).
    session.user = asMember(w.owner, w.member);
    const res = await linesRoute.GET();
    expect(res.status).toBe(200);
    const { items } = (await res.json()) as { items: Array<{ body: string }> };
    expect(items.map((i) => i.body)).toEqual(['Nuevo destacado', 'Viejo destacado']);

    // Sin sesión, nada; otro workspace no ve los de este.
    session.user = null;
    expect((await linesRoute.GET()).status).toBe(401);
    session.user = asOwner(w.stranger);
    const stranger = await linesRoute.GET();
    expect(((await stranger.json()) as { items: unknown[] }).items ?? []).toEqual([]);
  });

  it('con los teléfonos ocultos, el texto no los muestra', async () => {
    const w = await workspaceWithMember('starred-mask');
    const ws = w.owner.id;
    const pub = await line(ws, 'Máscara demo');
    const p = phone();
    await ingestEvents(pub, [ev(`${p}@c.us`, `Mi otro número es +${p}`, new Date(), { senderName: '' })]);
    await starMessage(ws, await msgId(ws, `Mi otro número es +${p}`), true);
    await updatePlatformSettings(ws, { labelAccess: false, maskRoles: ['member'] });
    const viewer = await groupsViewer(ws, w.member.id, 'member');
    expect(viewer.mask).toBe(true);
    const text = JSON.stringify(await starredMessages(viewer));
    expect(text).not.toContain(p);
    expect(JSON.stringify(await starredMessages(await groupsViewer(ws, ws, 'owner')))).toContain(p);
  });
});

describe('Inbox: destacados de todos los chats', () => {
  it('solo los de la persona, lo último destacado primero, sin ocultos ni chats sacados', async () => {
    const w = await workspaceWithMember('starred-inbox');
    const acc = await createAccount(w.member.id, { kind: 'whatsapp', provider: 'fake', label: 'WhatsApp' });
    const t1 = await upsertThread(acc, { externalId: `${phone()}@s.whatsapp.net`, kind: 'dm', title: 'Caro Demo' });
    const t2 = await upsertThread(acc, { externalId: `${phone()}@g.us`, kind: 'group', title: 'Grupo Demo' });
    const now = new Date().toISOString();
    await addMessage(t1, { externalId: `a-${uniq()}`, fromMe: false, senderName: 'Caro Demo', body: 'Primero', sentAt: now });
    await addMessage(t2, { externalId: `b-${uniq()}`, fromMe: true, senderName: '', body: 'Segundo', sentAt: now });
    await addMessage(t1, { externalId: `c-${uniq()}`, fromMe: false, senderName: 'Caro Demo', body: 'Oculto', sentAt: now });
    const db = getDb();
    const star = (body: string, at: string, hidden = false) =>
      db.prepare(`UPDATE inbox_messages SET starred_at = ?${hidden ? ', hidden_at = ?' : ''} WHERE owner_id = ? AND body = ?`).run(...(hidden ? [at, now] : [at]), w.member.id, body);
    await star('Primero', '2026-12-01T10:00:00.000Z');
    await star('Segundo', '2026-12-02T10:00:00.000Z');
    await star('Oculto', '2026-12-03T10:00:00.000Z', true);

    const list = await inboxStarred(w.member.id);
    expect(list.map((i) => i.body)).toEqual(['Segundo', 'Primero']);
    expect(list[0]).toMatchObject({ chatName: 'Grupo Demo', group: true, fromMe: true });
    expect(list[1]).toMatchObject({ chatName: 'Caro Demo', group: false, fromMe: false, senderName: 'Caro Demo' });

    // La ruta, con la sesión de la persona; el dueño del workspace no ve el Inbox de otro.
    session.user = asMember(w.owner, w.member);
    expect(((await (await inboxRoute.GET()).json()) as { items: Array<{ body: string }> }).items.map((i) => i.body)).toEqual(['Segundo', 'Primero']);
    session.user = asOwner(w.owner);
    expect(((await (await inboxRoute.GET()).json()) as { items: unknown[] }).items).toEqual([]);

    // Un chat sacado de Inbox deja de listar sus destacados.
    await db.prepare('UPDATE inbox_threads SET removed_at = ? WHERE id = ?').run(now, t2.id);
    expect((await inboxStarred(w.member.id)).map((i) => i.body)).toEqual(['Primero']);
  });
});
