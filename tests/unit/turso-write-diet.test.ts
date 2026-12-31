/**
 * Menos filas escritas en Turso: lo que llega muchas veces por minuto (presencia
 * y tildes de WhatsApp en Inbox y Lines, el límite de los webhooks), el cron de
 * estado y la sincronización de Fleet no escriben cuando nada cambió, y cuando
 * algo cambia escriben y avisan a las pantallas como siempre. Las filas se
 * cuentan con total_changes() (incluye lo que escriben los triggers).
 * Proveedores falsos; números y nombres inventados.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import { connectNumber, createNumber, getNumberRowById, ingestEvents, type NumberRow } from '@/lib/groups';
import { connectWhatsapp, ingestWhatsappEvents } from '@/lib/inbox/whatsapp';
import type { AccountRow } from '@/lib/inbox/core';
import { storePresence } from '@/lib/inbox/wa-meta';
import { resetFakeProvider } from '@/lib/groups-provider-fake';
import type { InboundEvent } from '@/lib/groups-provider';
import { limitWebhookByIp, memoryRateLimit } from '@/lib/rate-limit';
import { makeUser } from './helpers';
import { recording, scansOf } from './read-probe';

beforeEach(() => {
  vi.stubEnv('GROUPS_FAKE', '1');
  vi.stubEnv('INBOX_FAKE', '1');
  vi.stubEnv('RATE_LIMIT_DISABLED', 'true');
  resetFakeProvider();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

/** Filas escritas por `fn` (sentencias y triggers), en la conexión de la app. */
async function rowsWritten(fn: () => Promise<unknown>): Promise<number> {
  const total = async () => Number(((await getDb().prepare('SELECT total_changes() AS n').get()) as { n: number }).n);
  const before = await total();
  await fn();
  return (await total()) - before;
}

const liveEvents = async (chatId: string) => Number(((await getDb().prepare('SELECT COUNT(*) AS n FROM wa_live_events WHERE chat_id = ?').get(chatId)) as { n: number }).n);
const isWrite = (sql: string) => /^\s*(INSERT|UPDATE|DELETE|REPLACE)\b/i.test(sql);

const fakeState = (id: string) => (globalThis as unknown as { __groupsFake: Map<string, { connectedAt: number | null }> }).__groupsFake.get(id);

async function linesSetup(label: string): Promise<{ ws: string; number: NumberRow }> {
  const u = await makeUser(label);
  const n = await createNumber(u.id, u.id, { provider: 'fake' });
  await connectNumber(u.id, n.id);
  const s = fakeState(n.id);
  if (s) s.connectedAt = Date.now() - 5000;
  await getDb().prepare("UPDATE groups_numbers SET status = 'connected' WHERE id = ?").run(n.id);
  return { ws: u.id, number: (await getNumberRowById(n.id))! };
}

async function inboxSetup(label: string): Promise<{ owner: string; account: AccountRow }> {
  const u = await makeUser(label);
  const { account } = await connectWhatsapp(u.id);
  await getDb().prepare("UPDATE inbox_accounts SET status = 'connected' WHERE id = ?").run(account.id);
  const s = fakeState(`inbox-${account.id}`);
  if (s) s.connectedAt = Date.now() - 5000;
  return { owner: u.id, account: { ...account, status: 'connected' } };
}

function message(chatId: string, id: string, over: Record<string, unknown> = {}): InboundEvent {
  return {
    type: 'message',
    chatId,
    isGroup: false,
    fromMe: false,
    senderPhone: chatId.replace(/@.*/, ''),
    senderName: 'Vera Prueba',
    providerMessageId: id,
    body: 'hola',
    timestamp: new Date().toISOString(),
    ...over,
  } as InboundEvent;
}

const presence = (chatId: string, state: 'composing' | 'available' | 'unavailable' | 'paused' | 'recording'): InboundEvent =>
  ({ type: 'presence', chatId, who: '', state }) as InboundEvent;

describe('Inbox: presencia', () => {
  it('el mismo aviso repetido no escribe; otro estado sí, con su aviso en vivo; la misma "escribiendo" se renueva a los 10 s', async () => {
    const { account } = await inboxSetup('diet-inbox-presence');
    const dm = '5491100094101@s.whatsapp.net';
    await ingestWhatsappEvents(account, [message(dm, 'dp-1')]);
    const thread = (await getDb().prepare('SELECT id FROM inbox_threads WHERE account_id = ? AND external_id = ?').get(account.id, dm)) as { id: string };
    const t0 = new Date('2031-03-01T12:00:00.000Z');
    const at = (ms: number) => new Date(t0.getTime() + ms);
    const e = presence(dm, 'composing') as Extract<InboundEvent, { type: 'presence' }>;

    const live0 = await liveEvents(thread.id);
    expect(await rowsWritten(() => storePresence(account, e, t0))).toBeGreaterThan(0);
    expect(await liveEvents(thread.id)).toBeGreaterThan(live0);

    // Repetido a los 2 y a los 9 s: nada.
    const live1 = await liveEvents(thread.id);
    expect(await rowsWritten(() => storePresence(account, e, at(2_000)))).toBe(0);
    expect(await rowsWritten(() => storePresence(account, e, at(9_000)))).toBe(0);
    expect(await liveEvents(thread.id)).toBe(live1);

    // A los 11 s se renueva (la pantalla lo sigue mostrando) y avisa.
    expect(await rowsWritten(() => storePresence(account, e, at(11_000)))).toBeGreaterThan(0);
    expect(await liveEvents(thread.id)).toBeGreaterThan(live1);

    // Otro estado: escribe enseguida y avisa.
    const live2 = await liveEvents(thread.id);
    const gone = presence(dm, 'unavailable') as Extract<InboundEvent, { type: 'presence' }>;
    expect(await rowsWritten(() => storePresence(account, gone, at(12_000)))).toBeGreaterThan(0);
    expect(await liveEvents(thread.id)).toBeGreaterThan(live2);
    const row = (await getDb().prepare('SELECT presence, last_seen_at FROM inbox_threads WHERE id = ?').get(thread.id)) as { presence: string; last_seen_at: string };
    expect(row).toEqual({ presence: 'unavailable', last_seen_at: at(12_000).toISOString() });
    // "Se fue" repetido dentro del minuto: nada.
    expect(await rowsWritten(() => storePresence(account, gone, at(40_000)))).toBe(0);
  });

  it('por el webhook: la presencia repetida no toca la base más allá de leer', async () => {
    const { account } = await inboxSetup('diet-inbox-presence-hook');
    const dm = '5491100094102@s.whatsapp.net';
    await ingestWhatsappEvents(account, [message(dm, 'dp-2')]);
    await ingestWhatsappEvents(account, [presence(dm, 'available')]);
    expect(await rowsWritten(() => ingestWhatsappEvents(account, [presence(dm, 'available')]))).toBe(0);
  });
});

describe('Lines: presencia', () => {
  it('el mismo aviso repetido no escribe; otro estado sí, con su aviso en vivo', async () => {
    const { number } = await linesSetup('diet-lines-presence');
    const dm = '5491100094201@s.whatsapp.net';
    await ingestEvents(number, [message(dm, 'lp-1')]);
    const chat = (await getDb().prepare('SELECT id FROM groups_chats WHERE number_id = ? AND provider_chat_id = ?').get(number.id, dm)) as { id: string };

    const live0 = await liveEvents(chat.id);
    expect(await rowsWritten(() => ingestEvents(number, [presence(dm, 'composing')]))).toBeGreaterThan(0);
    expect(await liveEvents(chat.id)).toBeGreaterThan(live0);
    expect(((await getDb().prepare('SELECT presence FROM groups_chats WHERE id = ?').get(chat.id)) as { presence: string }).presence).toBe('composing');

    const live1 = await liveEvents(chat.id);
    expect(await rowsWritten(() => ingestEvents(number, [presence(dm, 'composing')]))).toBe(0);
    expect(await liveEvents(chat.id)).toBe(live1);

    // Dejó de escribir: escribe y avisa. Y "pausado" otra vez (se guarda como nada): no escribe.
    expect(await rowsWritten(() => ingestEvents(number, [presence(dm, 'paused')]))).toBeGreaterThan(0);
    expect(await liveEvents(chat.id)).toBeGreaterThan(live1);
    expect(((await getDb().prepare('SELECT presence FROM groups_chats WHERE id = ?').get(chat.id)) as { presence: string | null }).presence).toBeNull();
    // Se fue: la primera vez guarda la hora de "últ. vez"; el mismo aviso dentro del minuto ya no escribe.
    expect(await rowsWritten(() => ingestEvents(number, [presence(dm, 'unavailable')]))).toBeGreaterThan(0);
    expect(((await getDb().prepare('SELECT last_seen_at FROM groups_chats WHERE id = ?').get(chat.id)) as { last_seen_at: string | null }).last_seen_at).not.toBeNull();
    expect(await rowsWritten(() => ingestEvents(number, [presence(dm, 'unavailable')]))).toBe(0);
  });
});

describe('tildes (entregado / leído)', () => {
  it('Inbox: la misma tilde otra vez no escribe nada; una nueva mueve el mensaje y la fila de la lista, con aviso', async () => {
    const { account } = await inboxSetup('diet-inbox-ack');
    const dm = '5491100094301@s.whatsapp.net';
    await ingestWhatsappEvents(account, [message(dm, 'da-1', { fromMe: true })]);
    const thread = (await getDb().prepare('SELECT id FROM inbox_threads WHERE account_id = ? AND external_id = ?').get(account.id, dm)) as { id: string };
    const ack = (status: 'delivered' | 'read'): InboundEvent => ({ type: 'status', providerMessageId: 'da-1', status }) as InboundEvent;

    const live0 = await liveEvents(thread.id);
    expect(await rowsWritten(() => ingestWhatsappEvents(account, [ack('delivered')]))).toBeGreaterThan(0);
    expect(await liveEvents(thread.id)).toBeGreaterThan(live0);
    const row = async () => (await getDb().prepare('SELECT t.last_status AS t, m.status AS m FROM inbox_threads t JOIN inbox_messages m ON m.thread_id = t.id WHERE t.id = ? AND m.external_id = ?').get(thread.id, 'da-1')) as { t: string; m: string };
    expect(await row()).toEqual({ t: 'delivered', m: 'delivered' });

    // Repetida, o una vieja que llega tarde: cero filas.
    const live1 = await liveEvents(thread.id);
    expect(await rowsWritten(() => ingestWhatsappEvents(account, [ack('delivered')]))).toBe(0);
    expect(await liveEvents(thread.id)).toBe(live1);

    expect(await rowsWritten(() => ingestWhatsappEvents(account, [ack('read')]))).toBeGreaterThan(0);
    expect(await row()).toEqual({ t: 'read', m: 'read' });
    expect(await rowsWritten(() => ingestWhatsappEvents(account, [ack('delivered')]))).toBe(0);
    expect(await rowsWritten(() => ingestWhatsappEvents(account, [ack('read')]))).toBe(0);
  });

  it('Inbox: una tilde no recorre los mensajes (con muchos chats frenaba la base entera)', async () => {
    const { account } = await inboxSetup('diet-inbox-ack-plan');
    const dm = '5491100094302@s.whatsapp.net';
    await ingestWhatsappEvents(account, [message(dm, 'dq-1', { fromMe: true })]);
    const played = { type: 'status', providerMessageId: 'dq-1', status: 'read', played: true } as InboundEvent;
    const ticks = (await recording(() => ingestWhatsappEvents(account, [played]))).filter((s) => /UPDATE inbox_(messages SET (status|meta)|threads SET last_status)/.test(s.sql));
    expect(ticks).toHaveLength(3);
    expect(await scansOf(ticks)).toEqual([]);
  });

  it('Lines: la misma tilde otra vez no escribe nada; una nueva sí, con aviso', async () => {
    const { number } = await linesSetup('diet-lines-ack');
    const dm = '5491100094401@s.whatsapp.net';
    await ingestEvents(number, [message(dm, 'la-1', { fromMe: true })]);
    const msg = (await getDb().prepare('SELECT id, chat_id FROM groups_messages WHERE number_id = ? AND provider_message_id = ?').get(number.id, 'la-1')) as { id: string; chat_id: string };
    const ack = (status: 'delivered' | 'read'): InboundEvent => ({ type: 'status', providerMessageId: 'la-1', status }) as InboundEvent;

    const live0 = await liveEvents(msg.chat_id);
    expect(await rowsWritten(() => ingestEvents(number, [ack('read')]))).toBeGreaterThan(0);
    expect(await liveEvents(msg.chat_id)).toBeGreaterThan(live0);
    expect(await rowsWritten(() => ingestEvents(number, [ack('read')]))).toBe(0);
    expect(await rowsWritten(() => ingestEvents(number, [ack('delivered')]))).toBe(0);
  });
});

describe('límite de los webhooks firmados', () => {
  it('cuenta en memoria: no escribe en rate_limits y corta al pasar el límite', async () => {
    vi.stubEnv('RATE_LIMIT_DISABLED', '');
    const key = `t:${crypto.randomUUID()}`;
    const now = Date.UTC(2031, 0, 1, 0, 0, 30);
    expect([1, 2, 3, 4].map(() => memoryRateLimit(key, 3, 60, now).ok)).toEqual([true, true, true, false]);
    // Ventana nueva: vuelve a dejar.
    expect(memoryRateLimit(key, 3, 60, now + 60_000).ok).toBe(true);

    const req = new Request('http://x/api/inbox/webhook/a', { headers: { 'x-forwarded-for': '10.9.8.7' } });
    const bucket = `hook-${crypto.randomUUID()}`;
    const seen = await recording(async () => {
      for (let i = 0; i < 2; i++) expect(limitWebhookByIp(req, bucket, 2, 60)).toBeNull();
    });
    expect(seen).toEqual([]);
    expect(limitWebhookByIp(req, bucket, 2, 60)?.status).toBe(429);
  });

  it('los webhooks de Inbox y Lines ya no escriben en rate_limits', async () => {
    vi.stubEnv('RATE_LIMIT_DISABLED', '');
    const { number } = await linesSetup('diet-hook-lines');
    const { account } = await inboxSetup('diet-hook-inbox');
    const { POST: linesPost } = await import('@/app/api/groups/webhook/[id]/[secret]/route');
    const { POST: inboxPost } = await import('@/app/api/inbox/webhook/[id]/[secret]/route');
    const before = Number(((await getDb().prepare('SELECT COUNT(*) AS n FROM rate_limits').get()) as { n: number }).n);
    const seen = await recording(async () => {
      await linesPost(new Request('http://zerosoft.test/api/groups/webhook/x/y', { method: 'POST', body: JSON.stringify({ events: [] }) }), {
        params: Promise.resolve({ id: number.id, secret: number.webhook_secret }),
      });
      await inboxPost(new Request('http://zerosoft.test/api/inbox/webhook/x/y', { method: 'POST', body: JSON.stringify({ events: [] }) }), {
        params: Promise.resolve({ id: account.id, secret: account.webhook_secret }),
      });
    });
    expect(seen.filter((s) => /rate_limits/.test(s.sql))).toEqual([]);
    expect(Number(((await getDb().prepare('SELECT COUNT(*) AS n FROM rate_limits').get()) as { n: number }).n)).toBe(before);
  });
});

describe('cron de estado', () => {
  it('con todo estable, un minuto común solo reclama el minuto; un cambio escribe enseguida', async () => {
    const { runStatusCron, publicStatus } = await import('@/lib/status/store');
    const db = getDb();
    for (const t of ['status_components', 'status_public', 'status_minutes', 'status_hours', 'status_incidents', 'status_incident_notes']) await db.prepare(`DELETE FROM ${t}`).run();
    await db.prepare('UPDATE status_meta SET last_minute = 0, notify_hour = 0, notify_count = 0 WHERE id = 1').run();
    const MIN = 60_000;
    const base = Date.UTC(2032, 5, 1, 10, 0);
    const ok = { status: 'up' as const, ms: 1, detail: 'build abc' };
    const cron = (m: number, over: Record<string, unknown> = {}) =>
      runStatusCron({ now: base + m * MIN, runChecks: async () => ({ web: ok, database: ok, whatsapp: ok, email: ok, ...over }) as never });
    // Arranque: hasta completar la cuenta de pasadas se escribe todo.
    for (const m of [0, 1, 2, 3]) await cron(m);

    const writesOf = async (m: number, over: Record<string, unknown> = {}) => (await recording(() => cron(m, over))).filter((s) => isWrite(s.sql)).map((s) => s.sql.trim().replace(/\s+/g, ' '));
    // Minuto 4 (no es múltiplo de 10, la fila se escribió hace 1 minuto): solo el reclamo.
    expect((await writesOf(4)).map((x) => x.split(' ').slice(0, 3).join(' '))).toEqual(['UPDATE status_meta SET']);
    // Minuto 8: la fila se escribió hace 5 minutos, se refresca (sigue vigente para la página).
    expect((await writesOf(8)).filter((w) => /status_components/.test(w)).length).toBe(4);
    // Minuto 10: suma los minutos up de las barras públicas.
    expect((await writesOf(10)).some((w) => /status_public/.test(w))).toBe(true);

    // Una falla: se escribe en el momento (componente y minuto con problemas).
    const down = { email: { status: 'down', error: 'Resend API HTTP 503', ms: 1 } };
    const w = await writesOf(11, down);
    expect(w.some((x) => /status_components/.test(x))).toBe(true);
    expect(w.some((x) => /status_minutes/.test(x))).toBe(true);
    await cron(12, down);
    const pub = await publicStatus(base + 12 * MIN);
    const email = pub.components.find((c) => c.id === 'email')!;
    expect(email.status).toBe('down');
    const today = Math.floor((base + 12 * MIN) / 86_400_000);
    // Dos flushes de 10 minutos up (0 y 10) y el minuto 12 caído.
    expect(email.days).toEqual([[today, 20, 0, 1]]);
    expect(pub.components.find((c) => c.id === 'website')!.status).toBe('up');
  });
});

describe('Fleet: sincronización sin cambios', () => {
  it('la segunda sincronización igual no escribe items ni anota en el feed', async () => {
    vi.stubEnv('FLEET_FAKE', '1');
    const { createConnection, listPulls, syncNow } = await import('@/lib/fleet/core');
    const u = await makeUser('diet-fleet');
    const actor = { ws: u.id, person: u.id, email: u.email, name: 'diet' };
    const { connection } = await createConnection(actor, { kind: 'github', token: 'fake-gh-token-diet', repos: ['acme/web'] });
    // El GitHub falso fecha todo relativo al reloj: con el reloj quieto, la segunda vuelta trae exactamente lo mismo.
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() });
    await syncNow(actor, connection.id);
    const prs = await listPulls(actor);
    expect(prs.length).toBeGreaterThan(0);
    await getDb().prepare('UPDATE fleet_connections SET sync_claimed_at = NULL WHERE id = ?').run(connection.id);
    const stamps = async () => (await getDb().prepare('SELECT id, seen_at FROM fleet_items WHERE connection_id = ? ORDER BY id').all(connection.id)) as unknown[];
    const before = await stamps();
    let seen: Awaited<ReturnType<typeof recording>> = [];
    // Solo la cuenta: el reclamo y el resultado de la sincronización (2 filas); ningún item.
    const n = await rowsWritten(async () => (seen = await recording(() => syncNow(actor, connection.id))));
    expect(n).toBe(2);
    expect(seen.filter((s) => isWrite(s.sql) && /fleet_feed/.test(s.sql))).toEqual([]);
    expect(await stamps()).toEqual(before);
    expect(await listPulls(actor)).toEqual(prs);
    vi.useRealTimers();
  });
});
