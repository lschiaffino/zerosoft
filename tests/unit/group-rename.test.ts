/**
 * Cambiar el nombre de un grupo de WhatsApp, en Lines y en Inbox, con el WhatsApp falso.
 *
 * Lines: quien ve el chat lo cambia (anónimo 401, otro workspace 404, un miembro sin la línea 404, un miembro con la
 * línea y el owner sí); va a WhatsApp, queda en el historial (renamed) y como aviso en el chat. Si el grupo solo deja
 * editar la info a los admins y la línea es miembro: 403 not_group_admin, sin tocar nada. El aviso de WhatsApp de otro
 * que cambió el nombre (subject) lo pone en Lines.
 *
 * Inbox: solo la dueña de la cuenta (anónimo 401, otro workspace, otra persona del equipo y el owner del workspace
 * 404); not_group_admin igual. Números y nombres inventados.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import { connectNumber, createNumber, getNumberRowById, ingestEvents, listChats } from '@/lib/groups';
import { setLineAccess } from '@/lib/groups-lines';
import { resetFakeProvider } from '@/lib/groups-provider-fake';
import { connectWhatsapp } from '@/lib/inbox/whatsapp';
import { createWhatsappGroup } from '@/lib/inbox/new-chat';
import type { SessionUser } from '@/lib/session';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({ ...((await orig()) as object), getCurrentUser: async () => session.user }));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

const linesChat = await import('@/lib/routes/groups/chats/[id]/route');
const inboxWa = await import('@/lib/routes/inbox/threads/[id]/wa/route');

beforeEach(() => {
  session.user = null;
  vi.stubEnv('GROUPS_FAKE', '1');
  vi.stubEnv('INBOX_FAKE', '1');
  vi.stubEnv('RATE_LIMIT_DISABLED', 'true');
  resetFakeProvider();
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

type FakeGroup = { name: string; locked?: boolean; participants: Array<{ phone: string; role: string }> };
type FakeState = { connectedAt: number | null; groups: Map<string, FakeGroup> };
const fake = (id: string) => (globalThis as unknown as { __groupsFake: Map<string, FakeState> }).__groupsFake.get(id);
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const GROUP = '120363000000000977@g.us';
const SOMEONE = '5490000000977';

/** La línea no es admin y el grupo solo deja editar la info a los admins. */
function notAdmin(state: FakeState | undefined, groupId: string) {
  const g = state!.groups.get(groupId)!;
  g.locked = true;
  g.participants = g.participants.map((p) => (p.phone === '15550000001' ? { ...p, role: 'member' } : p));
}

async function linesWorld(label: string) {
  const w = await workspaceWithMember(label);
  const ws = w.owner.id;
  const n = await createNumber(ws, ws, { provider: 'fake', name: `Línea ${label}` });
  await connectNumber(ws, n.id);
  const s = fake(n.id);
  if (s) s.connectedAt = Date.now() - 5000;
  await getDb().prepare("UPDATE groups_numbers SET status = 'connected', phone = '15550000001' WHERE id = ?").run(n.id);
  const row = (await getNumberRowById(n.id))!;
  await ingestEvents(row, [{ type: 'message', chatId: GROUP, isGroup: true, chatName: `Grupo ${label}`, fromMe: false, senderPhone: SOMEONE, senderName: '', providerMessageId: `m-${label}`, body: 'hola' }]);
  const chat = (await listChats(ws, ws)).rows.find((c) => c.name === `Grupo ${label}`)!;
  // Solo `friend` (y los admins) ve la línea; `member`, no.
  await setLineAccess(ws, n.id, { ownerId: ws, visibility: 'restricted', personIds: [w.friend.id], teamIds: [] });
  return { w, ws, row, chatId: chat.id };
}

const linesRename = async (chatId: string, name: string) => {
  const res = await linesChat.PATCH(new Request(`http://localhost/api/groups/chats/${chatId}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name }) }), ctx(chatId));
  return { status: res.status, data: (await res.json()) as { name?: string; error?: string } };
};
const chatName = async (id: string) => ((await getDb().prepare('SELECT name FROM groups_chats WHERE id = ?').get(id)) as { name: string }).name;
const subjectLines = async (chatId: string) =>
  ((await getDb().prepare("SELECT meta FROM groups_messages WHERE chat_id = ? AND direction = 'system'").all(chatId)) as Array<{ meta: string }>)
    .map((r) => (JSON.parse(r.meta) as { sys?: { t: string; subject?: string; by?: { p: string } } }).sys)
    .filter((e) => e?.t === 'subject');

describe('Lines: cambiar el nombre del grupo', () => {
  it('anónimo 401, otro workspace 404 y un miembro sin la línea 404, sin tocar WhatsApp', async () => {
    const x = await linesWorld('grn-out');
    expect((await linesRename(x.chatId, 'Nada')).status).toBe(401);
    session.user = asOwner(x.w.stranger);
    expect((await linesRename(x.chatId, 'Nada')).status).toBe(404);
    session.user = asMember(x.w.owner, x.w.member);
    expect((await linesRename(x.chatId, 'Nada')).status).toBe(404);
    expect(await chatName(x.chatId)).toBe('Grupo grn-out');
    expect(fake(x.row.id)!.groups.get(GROUP)?.name ?? '').not.toBe('Nada');
    expect(await subjectLines(x.chatId)).toEqual([]);
  });

  it('un miembro con la línea lo cambia: WhatsApp, el chat, el historial y el aviso', async () => {
    const x = await linesWorld('grn-member');
    session.user = asMember(x.w.owner, x.w.friend);
    const res = await linesRename(x.chatId, '  Proveedores   2027 ');
    expect(res.status).toBe(200);
    expect(res.data.name).toBe('Proveedores 2027');
    expect(fake(x.row.id)!.groups.get(GROUP)!.name).toBe('Proveedores 2027');
    expect(await chatName(x.chatId)).toBe('Proveedores 2027');
    const audit = (await getDb().prepare("SELECT actor_id, detail FROM groups_audit WHERE chat_id = ? AND action = 'renamed'").all(x.chatId)) as Array<{ actor_id: string; detail: string }>;
    expect(audit).toHaveLength(1);
    expect(audit[0].actor_id).toBe(x.w.friend.id);
    expect(JSON.parse(audit[0].detail)).toEqual({ from: 'Grupo grn-member', to: 'Proveedores 2027' });
    expect(await subjectLines(x.chatId)).toEqual([expect.objectContaining({ t: 'subject', subject: 'Proveedores 2027', by: { p: 'me' } })]);
  });

  it('el owner lo cambia; un nombre vacío es 400 invalid_name', async () => {
    const x = await linesWorld('grn-owner');
    session.user = asOwner(x.w.owner);
    expect((await linesRename(x.chatId, '   ')).data.error).toBe('invalid_name');
    expect((await linesRename(x.chatId, 'Equipo')).status).toBe(200);
    expect(await chatName(x.chatId)).toBe('Equipo');
  });

  it('la línea no es admin de un grupo que solo deja editar a los admins: 403 not_group_admin, sin tocar nada', async () => {
    const x = await linesWorld('grn-admin');
    session.user = asOwner(x.w.owner);
    // El grupo ya está en el WhatsApp falso (lo creó el primer pedido): se marca como cerrado a los admins.
    await linesRename(x.chatId, 'Primero');
    notAdmin(fake(x.row.id), GROUP);
    const res = await linesRename(x.chatId, 'Segundo');
    expect(res.status).toBe(403);
    expect(res.data.error).toBe('not_group_admin');
    expect(await chatName(x.chatId)).toBe('Primero');
    expect(fake(x.row.id)!.groups.get(GROUP)!.name).toBe('Primero');
    expect((await subjectLines(x.chatId)).map((e) => e?.subject)).toEqual(['Primero']);
  });

  it('si ya se sabe que el grupo es solo de admins y la línea es miembro, 403 sin ir a WhatsApp', async () => {
    const x = await linesWorld('grn-known');
    session.user = asOwner(x.w.owner);
    const db = getDb();
    await db.prepare('UPDATE groups_chats SET locked = 1 WHERE id = ?').run(x.chatId);
    await db.prepare("INSERT INTO groups_members (chat_id, phone, name, role, created_at) VALUES (?, '15550000001', '', 'member', ?) ON CONFLICT (chat_id, phone) DO UPDATE SET role = 'member'").run(x.chatId, new Date().toISOString());
    const before = fake(x.row.id)?.groups.get(GROUP)?.name;
    const res = await linesRename(x.chatId, 'No sale');
    expect(res.status).toBe(403);
    expect(res.data.error).toBe('not_group_admin');
    expect(await chatName(x.chatId)).toBe('Grupo grn-known');
    expect(fake(x.row.id)?.groups.get(GROUP)?.name).toBe(before);
  });

  it('otro cambia el nombre en WhatsApp: el chat lo toma y queda el aviso', async () => {
    const x = await linesWorld('grn-in');
    await ingestEvents(x.row, [{ type: 'group', chatId: GROUP, event: 'subject', subject: 'Asado del sábado', author: `${SOMEONE}@s.whatsapp.net` }]);
    expect(await chatName(x.chatId)).toBe('Asado del sábado');
    expect(await subjectLines(x.chatId)).toEqual([expect.objectContaining({ t: 'subject', subject: 'Asado del sábado' })]);
  });
});

async function inboxWorld(label: string) {
  const w = await workspaceWithMember(label);
  const { account } = await connectWhatsapp(w.owner.id);
  await getDb().prepare("UPDATE inbox_accounts SET status = 'connected', address = '15550000001' WHERE id = ?").run(account.id);
  const s = fake(`inbox-${account.id}`);
  if (s) s.connectedAt = Date.now() - 5000;
  const thread = await createWhatsappGroup(w.owner.id, { name: `Grupo ${label}`, phones: ['15550101977'] });
  return { w, accountId: account.id, thread };
}

const inboxRename = async (threadId: string, name: string) => {
  const res = await inboxWa.POST(new Request('http://x/api', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'groupInfo', name }) }), ctx(threadId));
  return { status: res.status, data: (await res.json()) as { title?: string; error?: string } };
};
const threadTitle = async (id: string) => ((await getDb().prepare('SELECT title FROM inbox_threads WHERE id = ?').get(id)) as { title: string }).title;

describe('Inbox: cambiar el nombre del grupo, solo la dueña de la cuenta', () => {
  it('anónimo 401; otro workspace, otra persona del equipo y un admin del workspace 404', async () => {
    const x = await inboxWorld('igrn-out');
    expect((await inboxRename(x.thread.id, 'Nada')).status).toBe(401);
    session.user = asOwner(x.w.stranger);
    expect((await inboxRename(x.thread.id, 'Nada')).status).toBe(404);
    session.user = asMember(x.w.owner, x.w.member);
    expect((await inboxRename(x.thread.id, 'Nada')).status).toBe(404);
    session.user = asMember(x.w.owner, x.w.friend, 'admin');
    expect((await inboxRename(x.thread.id, 'Nada')).status).toBe(404);
    expect(await threadTitle(x.thread.id)).toBe('Grupo igrn-out');
  });

  it('la dueña lo cambia; si la línea no es admin de un grupo cerrado, 403 not_group_admin sin tocar nada', async () => {
    const x = await inboxWorld('igrn-own');
    session.user = asOwner(x.w.owner);
    const ok = await inboxRename(x.thread.id, 'Club 2027');
    expect(ok.status).toBe(200);
    expect(ok.data.title).toBe('Club 2027');
    notAdmin(fake(`inbox-${x.accountId}`), x.thread.external_id);
    const no = await inboxRename(x.thread.id, 'Otro nombre');
    expect(no.status).toBe(403);
    expect(no.data.error).toBe('not_group_admin');
    expect(await threadTitle(x.thread.id)).toBe('Club 2027');
  });
});
