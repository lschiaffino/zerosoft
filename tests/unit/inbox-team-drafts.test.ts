/**
 * Inbox, borradores del equipo en un hilo compartido (lib/inbox/team-drafts.ts, app/api/inbox/team): quien recibe el
 * hilo deja un borrador, la dueña lo ve, lo edita y lo manda desde su cuenta (Gmail falso). Quien recibe ve solo el
 * suyo; nadie más ve nada; dejar de compartir corta el acceso; mandar dos veces no sale dos veces. Datos inventados.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import { addMessage, createAccount, getThreadRow, listMessages, saveDraft, setAccountState, upsertThread } from '@/lib/inbox/core';
import { fakeGmailSent } from '@/lib/inbox/gmail';
import { setShareReply, shareThread, threadTeam, unshareThread } from '@/lib/inbox/team';
import { discardTeamDraft, saveTeamDraft, sendTeamDraft, teamReply } from '@/lib/inbox/team-drafts';
import { asMember, asOwner, workspaceWithMember, type AccessWorkspace } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as unknown }));
vi.mock('@/lib/session', async (original) => ({
  ...(await original<typeof import('@/lib/session')>()),
  getCurrentUser: async () => session.user,
}));

let w: AccessWorkspace;
let threadId = '';
let accountId = '';

async function notes(userId: string) {
  return (await getDb().prepare("SELECT type, href, meta FROM notifications WHERE user_id = ? AND source_type = 'inbox_thread' AND source_id = ? ORDER BY created_at").all(userId, threadId)) as Array<{
    type: string;
    href: string;
    meta: string;
  }>;
}

const sentTexts = () => fakeGmailSent().map((x) => x.text);

beforeAll(async () => {
  w = await workspaceWithMember('ib-drafts');
  await getDb().prepare('UPDATE users SET name = ? WHERE id = ?').run('Ana Owner', w.owner.id);
  await getDb().prepare('UPDATE users SET name = ? WHERE id = ?').run('Beto Member', w.member.id);
  await getDb().prepare('UPDATE users SET name = ? WHERE id = ?').run('Caro Friend', w.friend.id);
  const gmail = await createAccount(w.owner.id, { kind: 'gmail', provider: 'fake', address: 'ana-drafts@example.test' });
  await setAccountState(gmail.id, { status: 'connected' });
  accountId = gmail.id;
  const t = await upsertThread(gmail, { externalId: 'drafts-t1', kind: 'email', title: 'Quote request', handle: 'client-drafts@example.test' });
  threadId = t.id;
  await addMessage(t, { externalId: 'd1', fromMe: false, senderName: 'Client', senderHandle: 'client-drafts@example.test', subject: 'Quote request', body: 'Can you send a quote?' });
  await shareThread(w.owner.id, w.owner.id, threadId, [w.member.id, w.friend.id]);
});

afterEach(() => {
  session.user = null;
});

describe('borradores del equipo', () => {
  it('quien recibió deja un borrador; la dueña lo ve y le llega un aviso; el resto no lo ve', async () => {
    const id = await saveTeamDraft(w.member.id, threadId, 'Sure, the quote is attached.');
    expect(id).toBeTruthy();
    const owner = await threadTeam(w.owner.id, w.owner.id, threadId);
    expect(owner.drafts).toHaveLength(1);
    expect(owner.drafts[0]).toMatchObject({ id, authorId: w.member.id, authorName: 'Beto Member', body: 'Sure, the quote is attached.', mine: false });
    const mine = await threadTeam(w.member.id, w.owner.id, threadId);
    expect(mine.drafts.map((d) => d.id)).toEqual([id]);
    expect(mine.drafts[0].mine).toBe(true);
    // Otra persona con el hilo no ve el borrador ajeno.
    expect((await threadTeam(w.friend.id, w.owner.id, threadId)).drafts).toEqual([]);
    const n = await notes(w.owner.id);
    expect(n.filter((x) => JSON.parse(x.meta).draftId === id)).toHaveLength(1);
    expect(n[0].href).toBe(`/app/inbox?t=${threadId}`);
    // Editarlo actualiza el mismo borrador y no vuelve a avisar.
    expect(await saveTeamDraft(w.member.id, threadId, 'Sure, the quote is attached. Thanks!')).toBe(id);
    expect((await threadTeam(w.owner.id, w.owner.id, threadId)).drafts.map((d) => d.body)).toEqual(['Sure, the quote is attached. Thanks!']);
    expect((await notes(w.owner.id)).filter((x) => JSON.parse(x.meta).draftId === id)).toHaveLength(1);
  });

  it('nada sale al cliente ni entra en los mensajes hasta que la dueña lo manda', async () => {
    expect(sentTexts().some((x) => x.includes('quote is attached'))).toBe(false);
    const raw = (await getDb().prepare('SELECT COUNT(*) AS n FROM inbox_messages WHERE thread_id = ? AND body LIKE ?').get(threadId, '%quote is attached%')) as { n: number };
    expect(Number(raw.n)).toBe(0);
  });

  it('la dueña no deja borradores del equipo, y nadie de afuera puede', async () => {
    await expect(saveTeamDraft(w.owner.id, threadId, 'x')).rejects.toMatchObject({ status: 403 });
    await expect(saveTeamDraft(w.stranger.id, threadId, 'x')).rejects.toMatchObject({ status: 404 });
  });

  it('quien recibió no puede mandar; otra persona no puede descartar uno ajeno', async () => {
    const { drafts } = await threadTeam(w.owner.id, w.owner.id, threadId);
    await expect(sendTeamDraft(w.member.id, drafts[0].id)).rejects.toMatchObject({ status: 404 });
    await expect(sendTeamDraft(w.friend.id, drafts[0].id)).rejects.toMatchObject({ status: 404 });
    await expect(discardTeamDraft(w.friend.id, drafts[0].id)).rejects.toMatchObject({ status: 404 });
    await expect(discardTeamDraft(w.stranger.id, drafts[0].id)).rejects.toMatchObject({ status: 404 });
  });

  it('la dueña lo edita y lo manda desde su cuenta; su propio borrador queda; avisa a quien lo escribió', async () => {
    await saveDraft(w.owner.id, threadId, 'my own half-written reply');
    const { drafts } = await threadTeam(w.owner.id, w.owner.id, threadId);
    const before = (await listMessages(w.owner.id, threadId)).messages.length;
    await sendTeamDraft(w.owner.id, drafts[0].id, 'Sure, the quote is attached. Best, Ana', 'cid-draft-1');
    expect(sentTexts().some((x) => x.includes('Best, Ana'))).toBe(true);
    expect((await listMessages(w.owner.id, threadId)).messages.length).toBe(before + 1);
    expect((await getThreadRow(w.owner.id, threadId)).draft).toBe('my own half-written reply');
    const team = await threadTeam(w.owner.id, w.owner.id, threadId);
    expect(team.drafts).toEqual([]);
    expect(team.sent).toHaveLength(1);
    expect(team.sent[0]).toMatchObject({ authorId: w.member.id, sentById: w.owner.id, body: 'Sure, the quote is attached. Best, Ana' });
    // El aviso "dejó un borrador" se va; a quien lo escribió le llega "mandó tu borrador".
    expect((await notes(w.owner.id)).some((x) => JSON.parse(x.meta).draftId === drafts[0].id)).toBe(false);
    expect((await notes(w.member.id)).some((x) => JSON.parse(x.meta).draftSentId === drafts[0].id)).toBe(true);
    // Mandarlo de nuevo no sale otra vez.
    const count = sentTexts().length;
    await expect(sendTeamDraft(w.owner.id, drafts[0].id)).rejects.toMatchObject({ status: 404 });
    expect(sentTexts().length).toBe(count);
  });

  it('dos envíos a la vez del mismo borrador salen una sola vez', async () => {
    const id = (await saveTeamDraft(w.friend.id, threadId, 'Race reply'))!;
    const count = sentTexts().length;
    const results = await Promise.allSettled([sendTeamDraft(w.owner.id, id), sendTeamDraft(w.owner.id, id)]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(sentTexts().length).toBe(count + 1);
  });

  it('si el envío falla, el borrador vuelve a quedar pendiente', async () => {
    const id = (await saveTeamDraft(w.member.id, threadId, 'Reply while offline'))!;
    await setAccountState(accountId, { status: 'disconnected' });
    await expect(sendTeamDraft(w.owner.id, id)).rejects.toMatchObject({ code: 'not_connected' });
    expect((await threadTeam(w.owner.id, w.owner.id, threadId)).drafts.map((d) => d.id)).toEqual([id]);
    await setAccountState(accountId, { status: 'connected' });
  });

  it('descartar: quien lo escribió o la dueña; vacío también lo descarta', async () => {
    const { drafts } = await threadTeam(w.member.id, w.owner.id, threadId);
    await discardTeamDraft(w.member.id, drafts[0].id);
    expect((await threadTeam(w.owner.id, w.owner.id, threadId)).drafts).toEqual([]);
    expect((await notes(w.owner.id)).some((x) => JSON.parse(x.meta).draftId === drafts[0].id)).toBe(false);
    const again = (await saveTeamDraft(w.member.id, threadId, 'One more'))!;
    expect(await saveTeamDraft(w.member.id, threadId, '   ')).toBeNull();
    expect((await threadTeam(w.owner.id, w.owner.id, threadId)).drafts.some((d) => d.id === again)).toBe(false);
    const third = (await saveTeamDraft(w.member.id, threadId, 'Third'))!;
    await discardTeamDraft(w.owner.id, third);
    expect((await threadTeam(w.member.id, w.owner.id, threadId)).drafts).toEqual([]);
  });

  it('dejar de compartir corta el acceso a su borrador; la dueña lo sigue viendo', async () => {
    const id = (await saveTeamDraft(w.member.id, threadId, 'Left behind'))!;
    await unshareThread(w.owner.id, threadId, w.member.id);
    await expect(saveTeamDraft(w.member.id, threadId, 'edit after revoke')).rejects.toMatchObject({ status: 404 });
    await expect(discardTeamDraft(w.member.id, id)).rejects.toMatchObject({ status: 404 });
    expect((await threadTeam(w.owner.id, w.owner.id, threadId)).drafts.map((d) => d.body)).toContain('Left behind');
    await discardTeamDraft(w.owner.id, id);
    await shareThread(w.owner.id, w.owner.id, threadId, [w.member.id]);
  });
});

describe('puede responder', () => {
  it('sin el permiso no sale nada; la dueña lo da y la persona responde desde su cuenta', async () => {
    const count = sentTexts().length;
    await expect(teamReply(w.member.id, threadId, 'Direct reply without permission')).rejects.toMatchObject({ code: 'reply_not_allowed', status: 403 });
    await expect(teamReply(w.stranger.id, threadId, 'x')).rejects.toMatchObject({ status: 404 });
    await expect(teamReply(w.owner.id, threadId, 'x')).rejects.toMatchObject({ status: 403 });
    expect(sentTexts().length).toBe(count);
    expect((await threadTeam(w.member.id, w.owner.id, threadId)).canReply).toBe(false);

    // Solo la dueña da el permiso, y solo a quien tiene el hilo.
    await expect(setShareReply(w.member.id, w.owner.id, threadId, w.member.id, true)).rejects.toMatchObject({ status: 404 });
    await expect(setShareReply(w.owner.id, w.owner.id, threadId, w.stranger.id, true)).rejects.toMatchObject({ status: 404 });
    const team = await setShareReply(w.owner.id, w.owner.id, threadId, w.member.id, true);
    expect(team.shares.find((s) => s.id === w.member.id)?.canReply).toBe(true);
    expect(team.shares.find((s) => s.id === w.friend.id)?.canReply).toBe(false);
    expect((await threadTeam(w.member.id, w.owner.id, threadId)).canReply).toBe(true);
    expect((await threadTeam(w.friend.id, w.owner.id, threadId)).canReply).toBe(false);

    // Tenía un borrador: al responder, se va (es lo que mandó).
    await saveTeamDraft(w.member.id, threadId, 'Draft before replying');
    await teamReply(w.member.id, threadId, 'Direct reply from Beto', 'cid-team-reply-1');
    expect(sentTexts().some((x) => x.includes('Direct reply from Beto'))).toBe(true);
    const msgs = (await listMessages(w.owner.id, threadId)).messages;
    expect(msgs.some((m) => m.fromMe && m.body.includes('Direct reply from Beto'))).toBe(true);
    const after = await threadTeam(w.owner.id, w.owner.id, threadId);
    expect(after.drafts).toEqual([]);
    expect(after.sent.at(-1)).toMatchObject({ authorId: w.member.id, sentById: w.member.id, body: 'Direct reply from Beto' });
    // La dueña se entera.
    expect((await notes(w.owner.id)).some((x) => JSON.parse(x.meta).teamReplyId)).toBe(true);
    // Otra persona con el hilo, sin permiso, sigue sin poder.
    await expect(teamReply(w.friend.id, threadId, 'x')).rejects.toMatchObject({ code: 'reply_not_allowed' });
  });

  it('apagarlo o dejar de compartir lo corta en el próximo envío; volver a compartir no lo devuelve solo', async () => {
    await setShareReply(w.owner.id, w.owner.id, threadId, w.member.id, false);
    await expect(teamReply(w.member.id, threadId, 'After switch off')).rejects.toMatchObject({ code: 'reply_not_allowed' });
    await setShareReply(w.owner.id, w.owner.id, threadId, w.member.id, true);
    await unshareThread(w.owner.id, threadId, w.member.id);
    await expect(teamReply(w.member.id, threadId, 'After revoke')).rejects.toMatchObject({ status: 404 });
    await shareThread(w.owner.id, w.owner.id, threadId, [w.member.id]);
    await expect(teamReply(w.member.id, threadId, 'After reshare')).rejects.toMatchObject({ code: 'reply_not_allowed' });
    expect(sentTexts().some((x) => /After (switch off|revoke|reshare)/.test(x))).toBe(false);
    // Compartir con el permiso desde el principio.
    await unshareThread(w.owner.id, threadId, w.member.id);
    const team = await shareThread(w.owner.id, w.owner.id, threadId, [w.member.id], { canReply: true });
    expect(team.shares.find((s) => s.id === w.member.id)?.canReply).toBe(true);
  });

  it('solo en ese hilo: el permiso no sirve para otro hilo de la misma cuenta', async () => {
    const acc = (await getDb().prepare('SELECT * FROM inbox_accounts WHERE id = ?').get(accountId)) as Parameters<typeof upsertThread>[0];
    const other = await upsertThread(acc, { externalId: 'drafts-t2', kind: 'email', title: 'Private thread', handle: 'other-drafts@example.test' });
    await addMessage(other, { externalId: 'd2', fromMe: false, senderHandle: 'other-drafts@example.test', body: 'Private' });
    await expect(teamReply(w.member.id, other.id, 'Should not go')).rejects.toMatchObject({ status: 404 });
    expect(sentTexts().some((x) => x.includes('Should not go'))).toBe(false);
  });
});

describe('ruta /api/inbox/team (borradores)', () => {
  const route = () => import('@/app/api/inbox/team/route');
  const post = (body: unknown) => new Request('http://localhost/api/inbox/team', { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } });
  type TeamRes = { team: { drafts: Array<{ id: string; body: string }>; sent: unknown[] } };

  it('quien recibió guarda, la dueña manda; de otro workspace, 404', async () => {
    const r = await route();
    session.user = asOwner(w.stranger);
    expect((await r.POST(post({ op: 'draft', thread: threadId, body: 'x' }))).status).toBe(404);
    session.user = asMember(w.owner, w.member);
    const saved = await r.POST(post({ op: 'draft', thread: threadId, body: 'Route draft' }));
    expect(saved.status).toBe(200);
    const draft = ((await saved.json()) as TeamRes).team.drafts[0];
    expect(draft.body).toBe('Route draft');
    expect((await r.POST(post({ op: 'sendDraft', id: draft.id }))).status).toBe(404);
    session.user = asOwner(w.owner);
    const sent = await r.POST(post({ op: 'sendDraft', id: draft.id, clientId: 'cid-route-1' }));
    expect(sent.status).toBe(200);
    expect(((await sent.json()) as TeamRes).team.drafts).toEqual([]);
    expect(sentTexts().some((x) => x.includes('Route draft'))).toBe(true);
    expect((await r.POST(post({ op: 'sendDraft', id: 'itd_nope' }))).status).toBe(404);
  });

  it('puede responder por la ruta: la dueña lo da y lo saca; la persona responde solo con el permiso', async () => {
    const r = await route();
    session.user = asOwner(w.owner);
    const off = await r.POST(post({ op: 'setReply', thread: threadId, userId: w.member.id, canReply: false }));
    expect(off.status).toBe(200);
    session.user = asMember(w.owner, w.member);
    expect((await r.POST(post({ op: 'setReply', thread: threadId, userId: w.member.id, canReply: true }))).status).toBe(404);
    expect((await r.POST(post({ op: 'reply', thread: threadId, body: 'Route reply blocked' }))).status).toBe(403);
    session.user = asOwner(w.owner);
    expect((await r.POST(post({ op: 'setReply', thread: threadId, userId: w.member.id, canReply: true }))).status).toBe(200);
    session.user = asMember(w.owner, w.member);
    const ok = await r.POST(post({ op: 'reply', thread: threadId, body: 'Route reply ok', clientId: 'cid-route-reply' }));
    expect(ok.status).toBe(200);
    expect(((await ok.json()) as { team: { canReply: boolean } }).team.canReply).toBe(true);
    expect(sentTexts().some((x) => x.includes('Route reply ok'))).toBe(true);
    expect(sentTexts().some((x) => x.includes('Route reply blocked'))).toBe(false);
    session.user = asOwner(w.stranger);
    expect((await r.POST(post({ op: 'reply', thread: threadId, body: 'x' }))).status).toBe(404);
  });
});
