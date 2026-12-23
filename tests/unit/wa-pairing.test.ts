/**
 * Vincular con el número de teléfono en vez del QR, en Lines y en Inbox: el pedido a Evolution (y al QR administrado,
 * que lo hereda) y a WAHA, el WhatsApp falso, y las rutas de cada app con quién puede pedirlo. Lo único simulado es
 * quién está logueado y el servidor de WhatsApp. Teléfonos inventados.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { connectNumber, createNumber } from '@/lib/groups';
import { evolutionProvider, wahaProvider } from '@/lib/groups-provider-bridge';
import { fakeProvider, resetFakeProvider } from '@/lib/groups-provider-fake';
import { PROVIDER_CAPS, type FetchLike } from '@/lib/groups-provider';
import { connectWhatsapp, pairWhatsapp } from '@/lib/inbox/whatsapp';
import { formatPairingCode } from '@/components/groups/wa/PairByPhone';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as unknown }));
vi.mock('@/lib/session', async (original) => ({ ...(await original<typeof import('@/lib/session')>()), getCurrentUser: async () => session.user }));

const linesRoute = await import('@/lib/routes/groups/numbers/[id]/connect/route');
const inboxRoute = await import('@/app/api/inbox/whatsapp/route');

beforeEach(() => {
  vi.stubEnv('GROUPS_FAKE', '1');
  vi.stubEnv('INBOX_FAKE', '1');
  vi.stubEnv('RATE_LIMIT_DISABLED', 'true');
  resetFakeProvider();
  session.user = null;
});
afterEach(() => vi.unstubAllEnvs());

const PHONE = '5491155550123';
const params = (id: string) => ({ params: Promise.resolve({ id }) });
const post = (url: string, body: unknown) => new Request(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
/** Deja la sesión falsa ya vinculada (el falso se vincula solo a los 1,5 s). */
const linkNow = (numberId: string) => {
  const s = (globalThis as unknown as { __groupsFake: Map<string, { connectedAt: number | null }> }).__groupsFake.get(numberId);
  if (s) s.connectedAt = Date.now() - 5000;
};

describe('el pedido del código', () => {
  it('se muestra como WhatsApp, en dos grupos de cuatro', () => {
    expect(formatPairingCode('abcd1234')).toBe('ABCD-1234');
    expect(formatPairingCode('ABCD-1234')).toBe('ABCD-1234');
    expect(formatPairingCode('XYZ')).toBe('XYZ');
  });

  it('los servidores con QR lo ofrecen; la API oficial no', () => {
    for (const k of ['waha', 'evolution', 'managed', 'fake'] as const) expect(PROVIDER_CAPS[k].pairing).toBe(true);
    expect(PROVIDER_CAPS.cloud.pairing).toBeFalsy();
  });

  it('Evolution: /instance/connect con el número; sin código, error', async () => {
    const calls: string[] = [];
    const ok: FetchLike = async (url) => {
      calls.push(url);
      return new Response(JSON.stringify({ pairingCode: 'WZYEH1YY', code: '2@abc', count: 1 }), { status: 200 });
    };
    const p = evolutionProvider({ baseUrl: 'https://evo.example.com', apiKey: 'k', session: 'acme' }, { fetch: ok });
    expect(await p.pairingCode!('+54 9 11 5555-0123')).toBe('WZYEH1YY');
    expect(calls).toEqual([`https://evo.example.com/instance/connect/acme?number=${PHONE}`]);
    const none = evolutionProvider({ baseUrl: 'https://evo.example.com', apiKey: 'k', session: 'acme' }, { fetch: async () => new Response(JSON.stringify({ count: 0 }), { status: 200 }) });
    await expect(none.pairingCode!(PHONE)).rejects.toMatchObject({ code: 'provider_error' });
  });

  it('WAHA: POST auth/request-code con phoneNumber', async () => {
    const calls: Array<{ url: string; method: string; body: unknown }> = [];
    const f: FetchLike = async (url, init) => {
      calls.push({ url, method: String(init?.method), body: JSON.parse(String(init?.body ?? 'null')) });
      return new Response(JSON.stringify({ code: 'ABCD-ABCD' }), { status: 200 });
    };
    const p = wahaProvider({ baseUrl: 'https://waha.example.com', apiKey: 'k', session: 'default' }, { fetch: f });
    expect(await p.pairingCode!(PHONE)).toBe('ABCD-ABCD');
    expect(calls).toEqual([{ url: 'https://waha.example.com/api/default/auth/request-code', method: 'POST', body: { phoneNumber: PHONE } }]);
  });

  it('el falso: 8 letras fijas por número, con la sesión arrancada y un número válido', async () => {
    const p = fakeProvider('pair-fake-1');
    await expect(p.pairingCode!(PHONE)).rejects.toMatchObject({ code: 'not_connected' });
    await p.connect('https://example.com/hook');
    const code = await p.pairingCode!(PHONE);
    expect(code).toMatch(/^[A-Z]{8}$/);
    expect(await p.pairingCode!(PHONE)).toBe(code);
    await expect(p.pairingCode!('123')).rejects.toMatchObject({ code: 'invalid_phone' });
    // Pedir el código vuelve a esperar al teléfono.
    expect((await p.state()).status).toBe('qr');
  });
});

describe('Lines: el código de una línea', () => {
  it('quien administra la línea lo pide; anónimo 401, otro workspace 404, un member sin permiso 403', async () => {
    const w = await workspaceWithMember('pair-lines');
    const n = await createNumber(w.owner.id, w.owner.id, { provider: 'fake', name: 'Ventas demo' });
    await connectNumber(w.owner.id, n.id);
    const req = (body: unknown) => linesRoute.POST(post('http://localhost/api', body), params(n.id));
    expect((await req({ action: 'pair', phone: PHONE })).status).toBe(401);
    session.user = asOwner(w.stranger);
    expect((await req({ action: 'pair', phone: PHONE })).status).toBe(404);
    session.user = asMember(w.owner, w.member);
    expect((await req({ action: 'pair', phone: PHONE })).status).toBe(403);
    session.user = asOwner(w.owner);
    const ok = await req({ action: 'pair', phone: `+${PHONE}` });
    expect(ok.status).toBe(200);
    expect(((await ok.json()) as { code: string }).code).toMatch(/^[A-Z]{8}$/);
    expect((await req({ action: 'pair', phone: '12' })).status).toBe(400);
    // Ya vinculada: no hace falta.
    linkNow(n.id);
    const done = await req({ action: 'pair', phone: PHONE });
    expect(done.status).toBe(409);
    expect(await done.json()).toMatchObject({ error: 'already_connected' });
  });
});

describe('Inbox: el código de un número', () => {
  it('después de vincular, la persona lo pide para su número; otro número suyo que no existe es 404', async () => {
    const w = await workspaceWithMember('pair-inbox');
    session.user = asOwner(w.owner);
    const call = (qs: string, body: unknown) => inboxRoute.POST(post(`http://localhost/api/inbox/whatsapp?${qs}`, body));
    // Sin vincular todavía: no hay cuenta.
    expect((await call('pair=1', { phone: PHONE })).status).toBe(409);
    const { account } = await connectWhatsapp(w.owner.id);
    const ok = await call(`pair=1&account=${account.id}`, { phone: PHONE });
    expect(ok.status).toBe(200);
    expect(((await ok.json()) as { code: string }).code).toMatch(/^[A-Z]{8}$/);
    expect((await call('pair=1&account=nope', { phone: PHONE })).status).toBe(404);
    expect((await call(`pair=1&account=${account.id}`, { phone: 'x' })).status).toBe(400);
    // La cuenta de otra persona no es suya.
    session.user = asOwner(w.stranger);
    expect((await call(`pair=1&account=${account.id}`, { phone: PHONE })).status).toBe(404);
    // Directo: ya vinculada, 409.
    linkNow(`inbox-${account.id}`);
    await expect(pairWhatsapp(account, PHONE)).rejects.toMatchObject({ code: 'already_connected' });
  });
});
