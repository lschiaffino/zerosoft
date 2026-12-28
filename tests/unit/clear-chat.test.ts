/**
 * "Vaciar chat" en Lines (lib/groups-clear.ts, POST /api/groups/chats/[id] { action: 'clear' }) y en Inbox
 * (lib/inbox/clear.ts, PATCH /api/inbox/threads/[id] { clear: true }), como WhatsApp: los mensajes se van, el chat
 * queda en la lista sin leídos, los destacados se pueden conservar y las notas del equipo se quedan. En Lines es de
 * admins; nadie vacía un chat de otro workspace. Datos inventados.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createNumber, insertMessage, upsertChat } from '@/lib/groups';
import { getDb } from '@/lib/db';
import type { SessionUser } from '@/lib/session';
import { clearThreads } from '@/lib/inbox/clear';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';
import { makeUser } from './helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({
  ...((await orig()) as object),
  getCurrentUser: async () => session.user,
}));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

const chatRoute = await import('@/lib/routes/groups/chats/[id]/route');

beforeEach(() => {
  session.user = null;
  vi.stubEnv('GROUPS_FAKE', '1');
  vi.stubEnv('RATE_LIMIT_DISABLED', 'true');
});
afterEach(() => vi.unstubAllEnvs());

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const clearReq = (body: Record<string, unknown>) => new Request('http://localhost/api/groups/chats/x', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } });

async function linesChat(label: string) {
  const w = await workspaceWithMember(label);
  const ws = w.owner.id;
  const n = await createNumber(ws, ws, { provider: 'fake' });
  const stamp = `${Date.now()}${Math.floor(Math.random() * 1000)}`;
  const chat = await upsertChat({ id: n.id, user_id: ws }, { providerChatId: `5491100${stamp}@s.whatsapp.net`, kind: 'dm', name: 'Ana Test' }, { silent: true });
  const at = (i: number) => new Date(Date.now() - (10 - i) * 60_000).toISOString();
  const base = { ws, chatId: chat.id, numberId: n.id, status: 'delivered' };
  await insertMessage({ ...base, providerMessageId: `p1-${stamp}`, direction: 'in', body: 'first', createdAt: at(1) });
  await insertMessage({ ...base, providerMessageId: `p2-${stamp}`, direction: 'out', body: 'starred one', createdAt: at(2), meta: { starred: true } });
  await insertMessage({ ...base, providerMessageId: null, direction: 'note', body: 'team note', createdAt: at(3) });
  await insertMessage({ ...base, providerMessageId: `p4-${stamp}`, direction: 'in', body: 'last', createdAt: at(4) });
  await getDb().prepare('UPDATE groups_chats SET unread_count = 2, last_message_preview = ? WHERE id = ?').run('last', chat.id);
  return { w, ws, chat };
}

const bodies = async (chatId: string) =>
  ((await getDb().prepare('SELECT body FROM groups_messages WHERE chat_id = ? ORDER BY created_at').all(chatId)) as Array<{ body: string }>).map((r) => r.body);

describe('Vaciar chat en Lines', () => {
  it('borra los mensajes, conserva destacados y notas, y deja el chat leído en la lista', async () => {
    const { w, chat } = await linesChat('clear-keep');
    session.user = asOwner(w.owner);
    const res = await chatRoute.POST(clearReq({ action: 'clear', keepStarred: true }), ctx(chat.id));
    expect(res.status).toBe(200);
    expect(((await res.json()) as { removed: number }).removed).toBe(2);
    expect(await bodies(chat.id)).toEqual(['starred one', 'team note']);
    const row = (await getDb().prepare('SELECT unread_count, last_message_preview FROM groups_chats WHERE id = ?').get(chat.id)) as { unread_count: number; last_message_preview: string };
    expect(Number(row.unread_count)).toBe(0);
    expect(row.last_message_preview).toBe('starred one');
    const audit = (await getDb().prepare("SELECT detail FROM groups_audit WHERE chat_id = ? AND action = 'cleared'").get(chat.id)) as { detail: string } | undefined;
    expect(JSON.parse(audit!.detail)).toMatchObject({ count: 2, keepStarred: true });
  });

  it('sin conservar destacados se va todo lo de WhatsApp; las notas del equipo se quedan', async () => {
    const { w, chat } = await linesChat('clear-all');
    session.user = asOwner(w.owner);
    expect((await chatRoute.POST(clearReq({ action: 'clear' }), ctx(chat.id))).status).toBe(200);
    expect(await bodies(chat.id)).toEqual(['team note']);
    const row = (await getDb().prepare('SELECT last_message_preview FROM groups_chats WHERE id = ?').get(chat.id)) as { last_message_preview: string };
    expect(row.last_message_preview).toBe('');
  });

  it('un miembro no puede (es de admins) y otro workspace no lo encuentra', async () => {
    const { w, chat } = await linesChat('clear-access');
    session.user = asMember(w.owner, w.member);
    expect((await chatRoute.POST(clearReq({ action: 'clear' }), ctx(chat.id))).status).toBe(403);
    const other = await makeUser('clear-other');
    session.user = asOwner(other);
    expect((await chatRoute.POST(clearReq({ action: 'clear' }), ctx(chat.id))).status).toBe(404);
    session.user = null;
    expect((await chatRoute.POST(clearReq({ action: 'clear' }), ctx(chat.id))).status).toBe(401);
    expect(await bodies(chat.id)).toHaveLength(4);
  });
});

describe('Vaciar chat en Inbox', () => {
  async function inboxThread(label: string, channel = 'whatsapp') {
    const u = await makeUser(label);
    const db = getDb();
    const now = new Date().toISOString();
    const acc = `acc-${crypto.randomUUID()}`;
    const th = `th-${crypto.randomUUID()}`;
    await db.prepare('INSERT INTO inbox_accounts (id, owner_id, kind, created_at, updated_at) VALUES (?, ?, ?, ?, ?)').run(acc, u.id, channel, now, now);
    await db
      .prepare("INSERT INTO inbox_threads (id, owner_id, account_id, channel, kind, external_id, preview, unread, created_at, updated_at) VALUES (?, ?, ?, ?, 'chat', ?, 'last', 2, ?, ?)")
      .run(th, u.id, acc, channel, `x-${th}`, now, now);
    const msg = (i: number, body: string, starred: boolean) =>
      db
        .prepare('INSERT INTO inbox_messages (id, owner_id, thread_id, external_id, body, sent_at, created_at, starred_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .run(`${th}-m${i}`, u.id, th, `e${i}`, body, new Date(Date.now() - (10 - i) * 60_000).toISOString(), now, starred ? now : null);
    await msg(1, 'first', false);
    await msg(2, 'starred one', true);
    await msg(3, 'last', false);
    return { u, th };
  }
  const left = async (th: string) => ((await getDb().prepare('SELECT body FROM inbox_messages WHERE thread_id = ? ORDER BY sent_at').all(th)) as Array<{ body: string }>).map((r) => r.body);

  it('borra los mensajes, conserva los destacados si se pide y deja el chat leído', async () => {
    const { u, th } = await inboxThread('ib-clear');
    expect(await clearThreads(u.id, [th], { keepStarred: true })).toEqual({ removed: 2 });
    expect(await left(th)).toEqual(['starred one']);
    const row = (await getDb().prepare('SELECT preview, unread FROM inbox_threads WHERE id = ?').get(th)) as { preview: string; unread: number };
    expect(row.preview).toBe('starred one');
    expect(Number(row.unread)).toBe(0);
    expect(await clearThreads(u.id, [th])).toEqual({ removed: 1 });
    expect(await left(th)).toEqual([]);
  });

  it('un chat de otra persona o un correo no se vacían', async () => {
    const { th } = await inboxThread('ib-clear-own');
    const other = await makeUser('ib-clear-other');
    await expect(clearThreads(other.id, [th])).rejects.toMatchObject({ code: 'not_found' });
    expect(await left(th)).toHaveLength(3);
    const mail = await inboxThread('ib-clear-mail', 'gmail');
    await expect(clearThreads(mail.u.id, [mail.th])).rejects.toMatchObject({ code: 'not_found' });
  });
});
