/**
 * Chats bloqueados en Lines e Inbox (lib/chat-lock.ts), como "Bloquear chat" de WhatsApp: el PIN con hash, el chat
 * fuera de la lista y de la búsqueda de quien lo bloqueó (el resto del equipo lo sigue viendo), la carpeta que pide el
 * PIN (cookie del navegador), el chat que no se abre con la carpeta cerrada y el aviso push sin remitente ni texto.
 * Datos inventados.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createNumber, upsertChat } from '@/lib/groups';
import { getDb } from '@/lib/db';
import type { SessionUser } from '@/lib/session';
import { LOCKED_PUSH, setChatsLocked, setPin, verifyPin, isUnlocked, openUnlock, closeUnlock, resetPin, lockedCount } from '@/lib/chat-lock';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';
import { makeUser } from './helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
const jar = vi.hoisted(() => new Map<string, string>());
vi.mock('@/lib/session', async (orig) => ({
  ...((await orig()) as object),
  getCurrentUser: async () => session.user,
}));
vi.mock('next/headers', async (orig) => ({
  ...((await orig()) as object),
  cookies: async () => ({ get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)! } : undefined) }),
}));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

const lockRoute = await import('@/app/api/groups/chat-lock/route');
const chatsRoute = await import('@/app/api/groups/chats/route');
const chatRoute = await import('@/lib/routes/groups/chats/[id]/route');

beforeEach(() => {
  session.user = null;
  jar.clear();
  vi.stubEnv('GROUPS_FAKE', '1');
  vi.stubEnv('GROUPS_PUSH_FAKE', '1');
  vi.stubEnv('RATE_LIMIT_DISABLED', 'true');
});
afterEach(() => vi.unstubAllEnvs());

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const req = (method: string, url: string, body?: unknown) =>
  new Request(`http://localhost${url}`, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }), headers: { 'content-type': 'application/json' } });

async function setup(label: string) {
  const w = await workspaceWithMember(label);
  const ws = w.owner.id;
  const n = await createNumber(ws, ws, { provider: 'fake' });
  const stamp = `${Date.now()}${Math.floor(Math.random() * 1000)}`;
  const secret = await upsertChat({ id: n.id, user_id: ws }, { providerChatId: `12036311${stamp}@g.us`, kind: 'group', name: 'Secret plans' }, { silent: true });
  const open = await upsertChat({ id: n.id, user_id: ws }, { providerChatId: `12036312${stamp}@g.us`, kind: 'group', name: 'Open chat' }, { silent: true });
  return { w, ws, n, secret, open };
}

async function post(body: Record<string, unknown>) {
  const res = await lockRoute.POST(req('POST', '/api/groups/chat-lock', body));
  // La cookie que dejaría el navegador.
  const set = res.headers.get('set-cookie') ?? '';
  const m = /zs_chat_unlock=([^;]*)/.exec(set);
  if (m) {
    if (m[1]) jar.set('zs_chat_unlock', m[1]);
    else jar.delete('zs_chat_unlock');
  }
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

async function listIds(url = '/api/groups/chats?filter=all'): Promise<{ status: number; ids: string[]; locked?: number }> {
  const res = await chatsRoute.GET(req('GET', url) as never);
  if (res.status !== 200) return { status: res.status, ids: [] };
  const data = (await res.json()) as { rows: Array<{ id: string }>; locked?: number };
  return { status: 200, ids: data.rows.map((r) => r.id), locked: data.locked };
}

describe('el PIN', () => {
  it('se guarda con hash, valida 4 a 12 dígitos y para cambiarlo pide el actual', async () => {
    const u = await makeUser('lock-pin');
    await expect(setPin(u.id, '12')).rejects.toMatchObject({ code: 'invalid_pin' });
    await expect(setPin(u.id, 'abcd')).rejects.toMatchObject({ code: 'invalid_pin' });
    await setPin(u.id, '4821');
    const row = (await getDb().prepare('SELECT pin_hash FROM chat_lock_pins WHERE user_id = ?').get(u.id)) as { pin_hash: string };
    expect(row.pin_hash).toMatch(/^scrypt\$/);
    expect(row.pin_hash).not.toContain('4821');
    await expect(verifyPin(u.id, '0000')).rejects.toMatchObject({ code: 'wrong_pin' });
    await expect(verifyPin(u.id, '4821')).resolves.toBeUndefined();
    await expect(setPin(u.id, '9999')).rejects.toMatchObject({ code: 'pin_exists' });
    await expect(setPin(u.id, '9999', '1111')).rejects.toMatchObject({ code: 'wrong_pin' });
    await setPin(u.id, '9999', '4821');
    await expect(verifyPin(u.id, '9999')).resolves.toBeUndefined();
  });

  it('solo los PIN mal cuentan para trabar: el bueno muchas veces no traba, el sexto mal sí', async () => {
    const u = await makeUser('lock-tries');
    await setPin(u.id, '2580');
    for (let i = 0; i < 8; i++) await expect(verifyPin(u.id, '2580')).resolves.toBeUndefined();
    for (let i = 0; i < 4; i++) await expect(verifyPin(u.id, '0000')).rejects.toMatchObject({ code: 'wrong_pin' });
    // El bueno entre medio no suma ni resta.
    await expect(verifyPin(u.id, '2580')).resolves.toBeUndefined();
    await expect(verifyPin(u.id, '0000')).rejects.toMatchObject({ code: 'wrong_pin' });
    await expect(verifyPin(u.id, '0000')).rejects.toMatchObject({ code: 'rate_limited' });
    // Trabado, ni el bueno pasa.
    await expect(verifyPin(u.id, '2580')).rejects.toMatchObject({ code: 'rate_limited' });
  });

  it('la apertura vale para el token de ese navegador y se cierra', async () => {
    const u = await makeUser('lock-open');
    const { token } = await openUnlock(u.id);
    expect(await isUnlocked(u.id, token)).toBe(true);
    expect(await isUnlocked(u.id, 'otro')).toBe(false);
    const other = await makeUser('lock-open-2');
    expect(await isUnlocked(other.id, token)).toBe(false);
    expect(await isUnlocked(u.id, token, Date.now() + 60 * 60_000)).toBe(false);
    await closeUnlock(u.id, token);
    expect(await isUnlocked(u.id, token)).toBe(false);
  });
});

describe('Lines: chats bloqueados', () => {
  it('bloquear pide PIN; el chat sale de la lista y de la búsqueda de quien lo bloqueó, no de la del equipo', async () => {
    const s = await setup('lock-lines-a');
    session.user = asOwner(s.w.owner);
    expect((await post({ action: 'lock', ids: [s.secret.id] })).body.error).toBe('no_pin');
    expect((await post({ action: 'setPin', pin: '2468' })).status).toBe(200);
    jar.clear();
    expect((await post({ action: 'lock', ids: [s.secret.id] })).status).toBe(200);
    const mine = await listIds();
    expect(mine.ids).toContain(s.open.id);
    expect(mine.ids).not.toContain(s.secret.id);
    expect(mine.locked).toBe(1);
    expect((await listIds('/api/groups/chats?filter=all&q=Secret')).ids).not.toContain(s.secret.id);
    // Un compañero lo sigue viendo: el bloqueo es de cada persona.
    session.user = asMember(s.w.owner, s.w.member);
    expect((await listIds()).ids).toContain(s.secret.id);
  });

  it('"Chats bloqueados" y el chat piden el PIN; con la carpeta abierta se ven; cerrarla los vuelve a esconder', async () => {
    const s = await setup('lock-lines-b');
    session.user = asOwner(s.w.owner);
    await post({ action: 'setPin', pin: '1357' });
    await post({ action: 'lock', ids: [s.secret.id] });
    await post({ action: 'relock' });
    expect((await listIds('/api/groups/chats?filter=all&locked=1')).status).toBe(423);
    expect((await chatRoute.GET(req('GET', `/api/groups/chats/${s.secret.id}`), ctx(s.secret.id))).status).toBe(423);
    expect((await post({ action: 'unlock', pin: '0000' })).body.error).toBe('wrong_pin');
    expect((await post({ action: 'unlock', pin: '1357' })).status).toBe(200);
    const locked = await listIds('/api/groups/chats?filter=all&locked=1');
    expect(locked.ids).toEqual([s.secret.id]);
    expect((await chatRoute.GET(req('GET', `/api/groups/chats/${s.secret.id}`), ctx(s.secret.id))).status).toBe(200);
    // Desbloquear lo devuelve a la lista.
    expect((await post({ action: 'unlockChats', ids: [s.secret.id] })).status).toBe(200);
    expect((await listIds()).ids).toContain(s.secret.id);
    // Desbloquear con la carpeta cerrada no se puede.
    await post({ action: 'lock', ids: [s.secret.id] });
    await post({ action: 'relock' });
    expect((await post({ action: 'unlockChats', ids: [s.secret.id] })).status).toBe(423);
  });

  it('no bloquea chats de otro workspace', async () => {
    const s = await setup('lock-lines-c');
    session.user = asOwner(s.w.stranger);
    await post({ action: 'setPin', pin: '1234' });
    const r = await post({ action: 'lock', ids: [s.secret.id] });
    expect(r.body.updated).toBe(0);
    expect(await lockedCount('lines', s.w.stranger.id, s.ws)).toBe(0);
  });

  it('el aviso push de un chat bloqueado no dice quién ni qué', async () => {
    const s = await setup('lock-lines-d');
    const db = getDb();
    await db
      .prepare('INSERT INTO groups_push_subscriptions (id, user_id, person_id, endpoint, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(`sub-${s.secret.id}`, s.ws, s.ws, `https://push.example.test/${s.secret.id}`, new Date().toISOString());
    await setChatsLocked('lines', s.ws, s.ws, [s.secret.id], true);
    const { notifyPerson } = await import('@/lib/groups-push');
    await notifyPerson(s.ws, s.ws, { chatId: s.secret.id, title: 'Secret plans', body: 'meet at noon' });
    const row = (await db.prepare('SELECT title, body FROM groups_notifications WHERE chat_id = ? ORDER BY created_at DESC LIMIT 1').get(s.secret.id)) as { title: string; body: string };
    expect(row).toEqual({ title: LOCKED_PUSH.title, body: LOCKED_PUSH.body });
  });

  it('"Olvidé el PIN" desbloquea todo y borra el PIN', async () => {
    const s = await setup('lock-lines-e');
    await setPin(s.ws, '8642');
    await setChatsLocked('lines', s.ws, s.ws, [s.secret.id, s.open.id], true);
    expect(await resetPin(s.ws)).toBe(2);
    expect(await lockedCount('lines', s.ws, s.ws)).toBe(0);
    await expect(verifyPin(s.ws, '8642')).rejects.toMatchObject({ code: 'no_pin' });
  });
});

describe('Inbox: chats bloqueados', () => {
  it('el chat sale de la bandeja, de la búsqueda y de las vistas; está en "locked" y en el contador', async () => {
    vi.stubEnv('INBOX_FAKE', '1');
    const { resetFakeProvider } = await import('@/lib/groups-provider-fake');
    resetFakeProvider();
    const { connectWhatsapp, ingestWhatsappEvents } = await import('@/lib/inbox/whatsapp');
    const { inboxCounts, listThreads } = await import('@/lib/inbox/core');
    const u = await makeUser('lock-inbox');
    const { account } = await connectWhatsapp(u.id);
    const msg = (chatId: string, name: string) => ({
      type: 'message' as const,
      chatId,
      isGroup: false,
      fromMe: false,
      senderPhone: chatId.replace(/@.*/, ''),
      senderName: name,
      providerMessageId: `m-${Math.random().toString(36).slice(2)}`,
      body: 'hola',
      timestamp: new Date().toISOString(),
    });
    await ingestWhatsappEvents(account, [msg('5491100000901@s.whatsapp.net', 'Vero'), msg('5491100000902@s.whatsapp.net', 'Beto')]);
    const a = (await listThreads(u.id)).find((t) => t.handle === '5491100000901')!;
    await setChatsLocked('inbox', u.id, u.id, [a.id], true);
    expect((await listThreads(u.id)).map((t) => t.handle)).toEqual(['5491100000902']);
    expect((await listThreads(u.id, { view: 'whatsapp' })).map((t) => t.handle)).toEqual(['5491100000902']);
    expect((await listThreads(u.id, { q: 'Vero' })).map((t) => t.handle)).not.toContain('5491100000901');
    expect((await listThreads(u.id, { view: 'locked' })).map((t) => t.id)).toEqual([a.id]);
    expect((await inboxCounts(u.id)).locked).toBe(1);
    await setChatsLocked('inbox', u.id, u.id, [a.id], false);
    expect((await listThreads(u.id)).map((t) => t.handle).sort()).toEqual(['5491100000901', '5491100000902']);
  });
});
