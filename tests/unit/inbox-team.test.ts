/**
 * Inbox, compartir y comentar con el equipo (lib/inbox/team.ts, app/api/inbox/team): la dueña comparte un hilo con
 * personas de su workspace, que lo ven y lo comentan con @menciones; dejar de compartir lo saca; los comentarios
 * nunca entran en los mensajes del hilo. Datos inventados.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import { addMessage, createAccount, listMessages, upsertThread } from '@/lib/inbox/core';
import { addComment, canSeeThread, deleteComment, shareThread, sharedThreadView, sharedWithMe, threadTeam, unshareThread } from '@/lib/inbox/team';
import { isAppSection, sectionTakesId } from '@/lib/app-sections';
import { asMember, asOwner, workspaceWithMember, type AccessWorkspace } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as unknown }));
vi.mock('@/lib/session', async (original) => ({
  ...(await original<typeof import('@/lib/session')>()),
  getCurrentUser: async () => session.user,
}));

let w: AccessWorkspace;
let threadId = '';
let waThreadId = '';

async function notes(userId: string) {
  return (await getDb().prepare("SELECT type, href, body, meta FROM notifications WHERE user_id = ? AND source_type = 'inbox_thread' ORDER BY created_at").all(userId)) as Array<{
    type: string;
    href: string;
    body: string | null;
    meta: string;
  }>;
}

beforeAll(async () => {
  w = await workspaceWithMember('ib-team');
  await getDb().prepare('UPDATE users SET name = ? WHERE id = ?').run('Ana Owner', w.owner.id);
  await getDb().prepare('UPDATE users SET name = ? WHERE id = ?').run('Beto Member', w.member.id);
  await getDb().prepare('UPDATE users SET name = ? WHERE id = ?').run('Caro Friend', w.friend.id);
  const gmail = await createAccount(w.owner.id, { kind: 'gmail', provider: 'fake', address: 'ana@example.test' });
  const t = await upsertThread(gmail, { externalId: 'team-t1', kind: 'email', title: 'Contract renewal', handle: 'client@example.test' });
  threadId = t.id;
  await addMessage(t, { externalId: 'm1', fromMe: false, senderName: 'Client', subject: 'Contract renewal', body: 'Can we renew for a year?' });
  await addMessage(t, { externalId: 'm2', fromMe: true, body: 'Let me check with the team.' });
  const wa = await createAccount(w.owner.id, { kind: 'whatsapp', provider: 'fake' });
  const c = await upsertThread(wa, { externalId: '5491100000000@s.whatsapp.net', kind: 'dm', title: 'Client chat', handle: '5491100000000' });
  waThreadId = c.id;
  await addMessage(c, { externalId: 'w1', fromMe: false, body: 'Hola' });
});

afterEach(() => {
  session.user = null;
});

describe('compartir', () => {
  it('nadie más lo ve hasta que la dueña lo comparte', async () => {
    expect(await canSeeThread(w.owner.id, threadId)).toBe(true);
    expect(await canSeeThread(w.member.id, threadId)).toBe(false);
    await expect(threadTeam(w.member.id, w.owner.id, threadId)).rejects.toMatchObject({ status: 404 });
    await expect(sharedThreadView(w.member.id, threadId)).rejects.toMatchObject({ status: 404 });
    expect(await sharedWithMe(w.member.id)).toEqual([]);
    const team = await threadTeam(w.owner.id, w.owner.id, threadId);
    expect(team.role).toBe('owner');
    expect(team.shares).toEqual([]);
    expect(team.candidates.map((p) => p.id).sort()).toEqual([w.member.id, w.friend.id].sort());
  });

  it('solo con personas del workspace, y solo la dueña', async () => {
    await expect(shareThread(w.owner.id, w.owner.id, threadId, [w.stranger.id])).rejects.toMatchObject({ code: 'not_in_workspace' });
    await expect(shareThread(w.member.id, w.owner.id, threadId, [w.friend.id])).rejects.toMatchObject({ status: 404 });
    await expect(shareThread(w.owner.id, w.owner.id, threadId, [])).rejects.toMatchObject({ code: 'invalid_input' });
  });

  it('compartido, la persona lo ve en su lista, lo lee y recibe un aviso', async () => {
    const team = await shareThread(w.owner.id, w.owner.id, threadId, [w.member.id]);
    expect(team.shares.map((s) => s.id)).toEqual([w.member.id]);
    expect(team.candidates.map((p) => p.id)).toEqual([w.friend.id]);
    expect(await canSeeThread(w.member.id, threadId)).toBe(true);
    expect(await canSeeThread(w.friend.id, threadId)).toBe(false);
    const list = await sharedWithMe(w.member.id);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ threadId, title: 'Contract renewal', channel: 'gmail', owner: { id: w.owner.id } });
    const view = await sharedThreadView(w.member.id, threadId);
    expect(view.messages.map((m) => m.body)).toEqual(['Can we renew for a year?', 'Let me check with the team.']);
    const theirs = await threadTeam(w.member.id, w.owner.id, threadId);
    expect(theirs.role).toBe('shared');
    expect(theirs.candidates).toEqual([]);
    expect(theirs.mentionable.map((p) => p.id)).toEqual([w.owner.id]);
    const n = await notes(w.member.id);
    expect(n).toHaveLength(1);
    expect(n[0].href).toBe(`/app/inbox/shared/${threadId}`);
    // Compartir de nuevo no duplica ni vuelve a avisar.
    await shareThread(w.owner.id, w.owner.id, threadId, [w.member.id]);
    expect(await notes(w.member.id)).toHaveLength(1);
  });

  it('un chat de WhatsApp se comparte igual', async () => {
    await shareThread(w.owner.id, w.owner.id, waThreadId, [w.friend.id]);
    const view = await sharedThreadView(w.friend.id, waThreadId);
    expect(view.thread.channel).toBe('whatsapp');
    expect(view.messages.map((m) => m.body)).toEqual(['Hola']);
    await unshareThread(w.owner.id, waThreadId, w.friend.id);
    expect(await canSeeThread(w.friend.id, waThreadId)).toBe(false);
  });
});

describe('comentarios', () => {
  it('menciona a quien tiene acceso, avisa y nunca entra en los mensajes', async () => {
    const before = (await listMessages(w.owner.id, threadId)).messages.length;
    const c = await addComment(w.owner.id, threadId, '@Beto Member can you check the price? @Caro Friend');
    // Caro no tiene el hilo: no se la menciona.
    expect(c.mentions).toEqual([w.member.id]);
    const mention = (await notes(w.member.id)).find((x) => x.type === 'mention');
    expect(mention?.body).toContain('check the price');
    expect(await notes(w.friend.id)).toEqual([]);
    expect((await listMessages(w.owner.id, threadId)).messages.length).toBe(before);
    const raw = (await getDb().prepare('SELECT COUNT(*) AS n FROM inbox_messages WHERE thread_id = ? AND body LIKE ?').get(threadId, '%check the price%')) as { n: number };
    expect(Number(raw.n)).toBe(0);
  });

  it('quien recibió comenta y a la dueña le llega aviso', async () => {
    const c = await addComment(w.member.id, threadId, 'Price is fine');
    expect(c.canDelete).toBe(true);
    const owner = await notes(w.owner.id);
    expect(owner.some((x) => x.type === 'comment' && x.href === `/app/inbox?t=${threadId}`)).toBe(true);
    const team = await threadTeam(w.owner.id, w.owner.id, threadId);
    expect(team.comments.map((x) => x.body)).toEqual(['@Beto Member can you check the price? @Caro Friend', 'Price is fine']);
    // La dueña puede borrar cualquiera; quien recibió, solo los suyos.
    expect(team.comments.every((x) => x.canDelete)).toBe(true);
    const theirs = await threadTeam(w.member.id, w.owner.id, threadId);
    expect(theirs.comments.map((x) => x.canDelete)).toEqual([false, true]);
    await expect(deleteComment(w.member.id, theirs.comments[0].id)).rejects.toMatchObject({ status: 403 });
    await expect(addComment(w.friend.id, threadId, 'hi')).rejects.toMatchObject({ status: 404 });
    await expect(addComment(w.member.id, threadId, '   ')).rejects.toMatchObject({ code: 'empty_comment' });
  });

  it('borrar un comentario borra sus avisos', async () => {
    const c = await addComment(w.owner.id, threadId, '@Beto Member ping');
    expect((await notes(w.member.id)).some((x) => JSON.parse(x.meta).commentId === c.id)).toBe(true);
    await deleteComment(w.owner.id, c.id);
    expect((await notes(w.member.id)).some((x) => JSON.parse(x.meta).commentId === c.id)).toBe(false);
  });
});

describe('dejar de compartir', () => {
  it('lo saca de la lista, del acceso y de los avisos', async () => {
    await unshareThread(w.owner.id, threadId, w.member.id);
    expect(await canSeeThread(w.member.id, threadId)).toBe(false);
    expect(await sharedWithMe(w.member.id)).toEqual([]);
    expect(await notes(w.member.id)).toEqual([]);
    await expect(sharedThreadView(w.member.id, threadId)).rejects.toMatchObject({ status: 404 });
  });

  it('la persona se puede sacar sola; otra no puede sacar a nadie', async () => {
    await shareThread(w.owner.id, w.owner.id, threadId, [w.member.id, w.friend.id]);
    await expect(unshareThread(w.member.id, threadId, w.friend.id)).rejects.toMatchObject({ status: 404 });
    await unshareThread(w.friend.id, threadId, w.friend.id);
    expect(await canSeeThread(w.friend.id, threadId)).toBe(false);
    expect(await canSeeThread(w.member.id, threadId)).toBe(true);
  });

  it('quien deja el workspace pierde el acceso', async () => {
    const { removeMember } = await import('@/lib/teams');
    await removeMember(w.team.id, w.member.id);
    expect(await canSeeThread(w.member.id, threadId)).toBe(false);
    expect(await sharedWithMe(w.member.id)).toEqual([]);
  });
});

describe('ruta /api/inbox/team', () => {
  const route = () => import('@/app/api/inbox/team/route');
  const get = (qs = '') => new Request(`http://localhost/api/inbox/team${qs}`);
  const post = (body: unknown) => new Request('http://localhost/api/inbox/team', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } });

  it('sin sesión, 401; de otro workspace, 404', async () => {
    const r = await route();
    expect((await r.GET(get())).status).toBe(401);
    expect((await r.POST(post({ op: 'comment', thread: threadId, body: 'x' }))).status).toBe(401);
    session.user = asOwner(w.stranger);
    expect((await r.GET(get(`?thread=${threadId}`))).status).toBe(404);
    expect((await r.GET(get(`?view=${threadId}`))).status).toBe(404);
    expect((await r.POST(post({ op: 'comment', thread: threadId, body: 'x' }))).status).toBe(404);
  });

  it('la dueña comparte y la persona lee y comenta', async () => {
    const r = await route();
    session.user = asMember(w.owner, w.friend);
    expect((await r.GET(get(`?view=${threadId}`))).status).toBe(404);
    session.user = asOwner(w.owner);
    const shared = await r.POST(post({ op: 'share', thread: threadId, userIds: [w.friend.id] }));
    expect(shared.status).toBe(200);
    expect(((await shared.json()) as { team: { shares: Array<{ id: string }> } }).team.shares.map((s) => s.id)).toContain(w.friend.id);
    expect((await r.POST(post({ op: 'share', thread: threadId, userIds: [w.stranger.id] }))).status).toBe(400);
    expect((await r.POST(post({ op: 'nope' }))).status).toBe(400);
    session.user = asMember(w.owner, w.friend);
    const list = (await (await r.GET(get())).json()) as { shared: Array<{ threadId: string }> };
    expect(list.shared.map((s) => s.threadId)).toContain(threadId);
    const view = await r.GET(get(`?view=${threadId}`));
    expect(view.status).toBe(200);
    const data = (await view.json()) as { messages: unknown[]; team: { role: string } };
    expect(data.team.role).toBe('shared');
    expect(data.messages.length).toBeGreaterThan(0);
    expect((await r.POST(post({ op: 'comment', thread: threadId, body: 'Looks good' }))).status).toBe(201);
  });
});

describe('ruta de Compartidos conmigo', () => {
  it('/app/inbox/shared y /app/inbox/shared/<hilo> son secciones válidas (el layout no responde 404)', () => {
    expect(isAppSection('inbox', 'shared')).toBe(true);
    expect(sectionTakesId('inbox', 'shared', 'ibt_x')).toBe(true);
  });
});
