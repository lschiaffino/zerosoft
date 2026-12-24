/**
 * Lines, la vista Enviados (lib/groups-sent.ts; la contraparte de Enviados de Inbox): los chats donde quien mira
 * escribió desde zerosoft, por su último mensaje, y si esperan respuesta. Sin lo de otra persona del equipo, los envíos
 * masivos, los chats eliminados ni los de líneas que no ve. La ruta corre de verdad; lo único simulado es la sesión.
 * Nombres, teléfonos y textos inventados.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import { resetFakeProvider } from '@/lib/groups-provider-fake';
import { connectNumber, createNumber, getNumberRowById, ingestEvents, sendMessage } from '@/lib/groups';
import { groupsViewer, updatePlatformSettings } from '@/lib/groups-access';
import { setLineAccess } from '@/lib/groups-lines';
import { sentChats } from '@/lib/groups-sent';
import type { InboundEvent } from '@/lib/groups-provider';
import { asMember, workspaceWithMember } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as unknown }));
vi.mock('@/lib/session', async (original) => ({ ...(await original<typeof import('@/lib/session')>()), getCurrentUser: async () => session.user }));

const route = await import('@/app/api/groups/sent/route');

beforeEach(() => {
  vi.stubEnv('GROUPS_FAKE', '1');
  vi.stubEnv('RATE_LIMIT_DISABLED', 'true');
  resetFakeProvider();
  session.user = null;
});
afterEach(() => vi.unstubAllEnvs());

let seq = 0;
const uniq = () => `${Date.now().toString(36)}${(seq++).toString(36)}`;
const phone = () => `54911${Math.floor(10_000_000 + Math.random() * 89_999_999)}`;
const at = (min: number) => new Date(Date.now() - min * 60_000).toISOString();

function ev(chatId: string, body: string, when: string): InboundEvent {
  return { type: 'message', chatId, isGroup: false, fromMe: false, senderPhone: chatId.split('@')[0], senderName: 'Contacto Demo', providerMessageId: `m-${uniq()}`, body, timestamp: when } as InboundEvent;
}

async function line(ws: string, name: string) {
  const n = await createNumber(ws, ws, { provider: 'fake', name });
  await connectNumber(ws, n.id);
  const s = (globalThis as unknown as { __groupsFake: Map<string, { connectedAt: number | null }> }).__groupsFake.get(n.id);
  if (s) s.connectedAt = Date.now() - 5000;
  return (await getNumberRowById(n.id))!;
}

async function chatOf(ws: string, p: string): Promise<string> {
  const row = (await getDb().prepare('SELECT id FROM groups_chats WHERE user_id = ? AND phone = ?').get(ws, p)) as { id: string } | undefined;
  if (row) return row.id;
  const byProvider = (await getDb().prepare('SELECT id FROM groups_chats WHERE user_id = ? AND provider_chat_id LIKE ?').get(ws, `${p}@%`)) as { id: string };
  return byProvider.id;
}

/** Manda desde zerosoft y deja el mensaje a la hora pedida. */
async function send(ws: string, actor: string, chatId: string, body: string, when: string, authorKind?: string) {
  const m = await sendMessage(ws, actor, chatId, { body, ...(authorKind ? { authorKind } : {}) } as Parameters<typeof sendMessage>[3]);
  await getDb().prepare('UPDATE groups_messages SET created_at = ? WHERE id = ?').run(when, m.id);
}

describe('Lines: vista Enviados', () => {
  it('los chats donde escribiste, por tu último mensaje, con espera respuesta; nada ajeno, masivo, eliminado ni restringido', async () => {
    const w = await workspaceWithMember('lines-sent');
    const ws = w.owner.id;
    const me = w.member.id;
    const pub = await line(ws, 'Pública demo');
    const priv = await line(ws, 'Privada demo');
    const [pa, pb, pc, pd, pe, pf] = [phone(), phone(), phone(), phone(), phone(), phone()];
    await ingestEvents(pub, [ev(`${pa}@c.us`, 'Hola A', at(200)), ev(`${pb}@c.us`, 'Hola B', at(200)), ev(`${pc}@c.us`, 'Hola C', at(200)), ev(`${pe}@c.us`, 'Hola E', at(200)), ev(`${pf}@c.us`, 'Hola F', at(200))]);
    await ingestEvents(priv, [ev(`${pd}@c.us`, 'Hola D', at(200))]);
    const [a, b, c, d, e, f] = await Promise.all([pa, pb, pc, pd, pe, pf].map((p) => chatOf(ws, p)));

    await send(ws, me, a, 'Respuesta A', at(60)); // espera respuesta
    await send(ws, me, b, 'Respuesta B', at(30));
    await ingestEvents(pub, [ev(`${pb}@c.us`, 'Gracias B', at(10))]); // ya contestaron
    await send(ws, ws, c, 'Del dueño', at(20)); // otra persona del equipo
    await send(ws, me, d, 'En la privada', at(15));
    await send(ws, me, e, 'Masivo', at(5), 'broadcast');
    await send(ws, me, f, 'Eliminado', at(5));
    await getDb().prepare('UPDATE groups_chats SET hidden_at = ? WHERE id = ?').run(at(1), f);
    await setLineAccess(ws, priv.id, { visibility: 'restricted' });

    const mine = await sentChats(await groupsViewer(ws, me, 'member'));
    expect(mine.map((x) => x.chatId)).toEqual([b, a]);
    expect(mine[0]).toMatchObject({ awaitingReply: false, lastSentText: 'Respuesta B', group: false });
    expect(mine[1]).toMatchObject({ awaitingReply: true, lastSentText: 'Respuesta A' });
    expect(Date.parse(mine[0].lastSentAt)).toBeGreaterThan(Date.parse(mine[1].lastSentAt));

    // El dueño ve solo lo suyo.
    expect((await sentChats(await groupsViewer(ws, ws, 'owner'))).map((x) => x.chatId)).toEqual([c]);

    // La ruta, con la sesión de la persona; sin sesión, 401.
    session.user = asMember(w.owner, w.member);
    const res = await route.GET();
    expect(res.status).toBe(200);
    expect(((await res.json()) as { chats: Array<{ chatId: string }> }).chats.map((x) => x.chatId)).toEqual([b, a]);
    session.user = null;
    expect((await route.GET()).status).toBe(401);
  });

  it('con los teléfonos ocultos, ni el nombre ni el texto los muestran', async () => {
    const w = await workspaceWithMember('lines-sent-mask');
    const ws = w.owner.id;
    const pub = await line(ws, 'Máscara demo');
    const p = phone();
    await ingestEvents(pub, [{ ...ev(`${p}@c.us`, 'Hola', at(30)), senderName: '' } as InboundEvent]);
    const chat = await chatOf(ws, p);
    await send(ws, w.member.id, chat, `Te llamo al +${p}`, at(5));
    await updatePlatformSettings(ws, { labelAccess: false, maskRoles: ['member'] });
    const viewer = await groupsViewer(ws, w.member.id, 'member');
    expect(viewer.mask).toBe(true);
    const list = await sentChats(viewer);
    expect(list).toHaveLength(1);
    expect(JSON.stringify(list)).not.toContain(p);
  });
});
