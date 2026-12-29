/**
 * Inbox: los contactos bloqueados de un número de WhatsApp, como Ajustes › Privacidad › Contactos bloqueados
 * (lib/inbox/wa-blocked.ts y app/api/inbox/whatsapp/blocked). La lista, "Agregar" (buscar chats 1:1 sin bloquear),
 * bloquear y desbloquear desde ahí, y que nadie vea ni toque los números de otra persona. Proveedor falso y números
 * inventados.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import type { SessionUser } from '@/lib/session';
import type { AccountRow } from '@/lib/inbox/core';
import { connectWhatsapp, ingestWhatsappEvents } from '@/lib/inbox/whatsapp';
import { fakeSent, resetFakeProvider } from '@/lib/groups-provider-fake';
import { asOwner } from './access-helpers';
import { makeUser } from './helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({ ...((await orig()) as object), getCurrentUser: async () => session.user }));

const route = await import('@/app/api/inbox/whatsapp/blocked/route');

beforeEach(() => {
  vi.stubEnv('GROUPS_FAKE', '1');
  vi.stubEnv('INBOX_FAKE', '1');
  vi.stubEnv('RATE_LIMIT_DISABLED', 'true');
  resetFakeProvider();
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
});
afterEach(() => {
  session.user = null;
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const ANA = '5491177730031';
const BETO = '5491177730032';

const inbound = (phone: string, name: string, group = false) => ({
  type: 'message' as const,
  chatId: group ? '120363000000000992@g.us' : `${phone}@s.whatsapp.net`,
  isGroup: group,
  chatName: name,
  fromMe: false,
  senderPhone: phone,
  senderName: name,
  providerMessageId: `ib-${Math.random().toString(36).slice(2)}`,
  body: 'hola',
  timestamp: new Date().toISOString(),
});

async function account(label: string) {
  const u = await makeUser(label);
  const { account: acc } = await connectWhatsapp(u.id);
  await getDb().prepare("UPDATE inbox_accounts SET status = 'connected' WHERE id = ?").run(acc.id);
  const s = (globalThis as unknown as { __groupsFake: Map<string, { connectedAt: number | null }> }).__groupsFake.get(`inbox-${acc.id}`);
  if (s) s.connectedAt = Date.now() - 5000;
  const row: AccountRow = { ...acc, status: 'connected' };
  await ingestWhatsappEvents(row, [inbound(ANA, 'Ana Prueba'), inbound(BETO, 'Beto Prueba'), inbound(ANA, 'Compras', true)]);
  const id = async (phone: string) =>
    ((await getDb().prepare("SELECT id FROM inbox_threads WHERE owner_id = ? AND kind = 'dm' AND external_id = ?").get(u.id, `${phone}@s.whatsapp.net`)) as { id: string }).id;
  const group = ((await getDb().prepare("SELECT id FROM inbox_threads WHERE owner_id = ? AND kind = 'group'").get(u.id)) as { id: string }).id;
  return { user: u, account: row, ana: await id(ANA), beto: await id(BETO), group };
}

const url = (acc: string, extra = '') => `http://x/api/inbox/whatsapp/blocked?account=${encodeURIComponent(acc)}${extra}`;
const get = (acc: string, extra = '') => route.GET(new Request(url(acc, extra)));
const post = (acc: string, body: unknown) =>
  route.POST(new Request(url(acc), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }));

describe('Inbox: contactos bloqueados de un número', () => {
  it('lista vacía, Agregar busca chats 1:1, bloquear y desbloquear desde la lista', async () => {
    const a = await account('inbox-blocked');
    session.user = asOwner(a.user);

    let r = await get(a.account.id);
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ blocked: [], canBlock: true });

    let c = (await (await get(a.account.id, '&candidates=1')).json()) as { candidates: Array<{ id: string; name: string; phone: string }> };
    expect(c.candidates.map((x) => x.id).sort()).toEqual([a.ana, a.beto].sort());
    c = (await (await get(a.account.id, '&candidates=1&q=beto')).json()) as typeof c;
    expect(c.candidates.map((x) => x.id)).toEqual([a.beto]);
    c = (await (await get(a.account.id, `&candidates=1&q=${ANA.slice(-6)}`)).json()) as typeof c;
    expect(c.candidates.map((x) => x.id)).toEqual([a.ana]);
    expect(c.candidates[0].phone).toBe(ANA);

    r = await post(a.account.id, { chatId: a.ana, block: true });
    expect(r.status).toBe(200);
    expect(fakeSent(`inbox-${a.account.id}`).filter((s) => s.kind === 'block').at(-1)).toMatchObject({ text: 'block' });
    const list = (await (await get(a.account.id)).json()) as { blocked: Array<{ id: string; phone: string }> };
    expect(list.blocked.map((x) => x.id)).toEqual([a.ana]);
    expect(list.blocked[0].phone).toBe(ANA);
    c = (await (await get(a.account.id, '&candidates=1')).json()) as typeof c;
    expect(c.candidates.map((x) => x.id)).toEqual([a.beto]);

    r = await post(a.account.id, { chatId: a.ana, block: false });
    expect(r.status).toBe(200);
    expect(fakeSent(`inbox-${a.account.id}`).filter((s) => s.kind === 'block').at(-1)).toMatchObject({ text: 'unblock' });
    expect(((await (await get(a.account.id)).json()) as { blocked: unknown[] }).blocked).toEqual([]);
  });

  it('pedidos inválidos y números ajenos', async () => {
    const a = await account('inbox-blocked-bad');
    const b = await account('inbox-blocked-other');
    session.user = asOwner(a.user);
    expect((await post(a.account.id, { block: true })).status).toBe(400);
    expect((await post(a.account.id, { chatId: a.ana, block: 1 })).status).toBe(400);
    // Un grupo no se bloquea desde la lista.
    expect((await post(a.account.id, { chatId: a.group, block: true })).status).toBe(404);
    // El número y los chats de otra persona: 404, sin tocar nada.
    expect((await get(b.account.id)).status).toBe(404);
    expect((await post(b.account.id, { chatId: b.ana, block: true })).status).toBe(404);
    expect((await post(a.account.id, { chatId: b.ana, block: true })).status).toBe(404);
    expect(fakeSent(`inbox-${b.account.id}`).filter((s) => s.kind === 'block')).toEqual([]);

    session.user = null;
    expect((await get(a.account.id)).status).toBe(401);
  });
});
