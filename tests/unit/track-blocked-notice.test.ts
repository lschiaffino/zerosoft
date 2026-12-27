import { describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { getDb } from '@/lib/db';
import { addMember, createTeam } from '@/lib/teams';
import { createIssue, createProject, listStatuses, updateIssue } from '@/lib/track-data';
import { listNotifications } from '@/lib/notifications';
import { notificationTitle, type NotificationTextLabels } from '@/lib/notification-text';
import { inboxReason, inboxTab } from '@/lib/notification-inbox-filter';
import { describeItem, type TrackMailItem } from '@/lib/track-notify';
import enCopy from '@/messages/en/notificationCopy.json';
import esCopy from '@/messages/es/notificationCopy.json';
import ptCopy from '@/messages/pt/notificationCopy.json';
import { makeUser } from './helpers';

vi.mock('@/lib/events', () => ({ emitEvent: async () => {} }));

/**
 * Bloqueos tocados a mano (como Linear): marcar que un issue abierto bloquea a otro avisa "quedó bloqueado" a
 * quien sigue el bloqueado, y quitar ese bloqueo avisa "ya no está bloqueado" si no queda otro abierto. Quien
 * lo hace no recibe su propio aviso, y un bloqueante de un team privado no se le nombra a quien no lo ve.
 */

const session = vi.hoisted(() => ({ user: null as null | Record<string, unknown> }));
vi.mock('@/lib/session', () => ({
  getCurrentUser: async () => session.user,
  realUserId: (u: { id: string; actingUser?: { id: string } }) => u.actingUser?.id ?? u.id,
  isWorkspaceAdmin: (u: { role?: string }) => u.role === 'owner' || u.role === 'admin',
}));

const route = await import('@/lib/routes/track/issues/[id]/relations/route');
const props = (id: string) => ({ params: Promise.resolve({ id }) });
const uid = () => crypto.randomUUID().slice(0, 6);

type Relation = { id: string; type: string; issue_id: string; related_issue_id: string };
async function relate(issueId: string, relatedIssueId: string, type: 'blocks' | 'related' = 'blocks'): Promise<string> {
  const res = await route.POST(new NextRequest(`http://x/api/track/issues/${issueId}/relations`, { method: 'POST', body: JSON.stringify({ relatedIssueId, type }) }), props(issueId));
  expect(res.status).toBe(200);
  const rows = ((await res.json()) as { rows: Relation[] }).rows;
  const made = rows.find((r) => r.issue_id === issueId && r.related_issue_id === relatedIssueId);
  if (!made) throw new Error('sin relación');
  return made.id;
}
async function relationId(blockerId: string, blockedId: string): Promise<string> {
  const row = (await getDb().prepare('SELECT id FROM track_issue_relations WHERE issue_id = ? AND related_issue_id = ?').get(blockerId, blockedId)) as { id: string };
  return row.id;
}
const unrelate = (issueId: string, id: string) =>
  route.DELETE(new NextRequest(`http://x/api/track/issues/${issueId}/relations?relationId=${id}`, { method: 'DELETE' }), props(issueId));

async function setup() {
  const owner = await makeUser('blk-own');
  const member = await makeUser('blk-mem');
  const team = await createTeam(owner.id, 'Blocked');
  await addMember(team.id, member.id);
  const open = await createProject(owner.id, team.id, { name: 'Open', slug: `bo-${uid()}` });
  const secret = await createProject(owner.id, team.id, { name: 'Secret', slug: `bs-${uid()}` });
  const db = getDb();
  await db.prepare("UPDATE track_projects SET visibility = 'private' WHERE id = ?").run(secret.id);
  await db.prepare('INSERT OR IGNORE INTO track_project_access (project_id, user_id) VALUES (?, ?)').run(secret.id, owner.id);
  const status = async (projectId: string, category: string) => {
    const s = (await listStatuses(projectId)).find((x) => x.category === category);
    if (!s) throw new Error(`sin status ${category}`);
    return s.id;
  };
  session.user = { ...owner, team, role: 'owner' };
  return { owner, member, team, open, secret, status };
}

type Meta = { kind?: string; issueIdentifier?: string; blockerIdentifier?: string; actorName?: string; actorId?: string };
async function notices(userId: string, kind: 'blocked' | 'unblocked') {
  const rows = await listNotifications(userId, { type: 'status_change' });
  return rows.map((r) => ({ ...r, m: JSON.parse(r.meta) as Meta })).filter((r) => r.m.kind === kind);
}

describe('Track: aviso al marcar o quitar un bloqueo', () => {
  it('marcar un bloqueo avisa a quien sigue el bloqueado, con quién lo hizo; no a quien lo marcó', async () => {
    const s = await setup();
    const blocker = await createIssue(s.open.id, s.owner.id, { title: `Blocker ${uid()}` }, { source: 'app' });
    const blocked = await createIssue(s.open.id, s.member.id, { title: 'Waiting', assigneeId: s.owner.id }, { source: 'app' });
    await relate(blocker.id, blocked.id);
    const got = await notices(s.member.id, 'blocked');
    expect(got).toHaveLength(1);
    expect(got[0].source_id).toBe(blocked.id);
    expect(got[0].body).toBe(`Blocked by ${blocker.identifier} ${blocker.title}`);
    expect(got[0].m).toMatchObject({ issueIdentifier: blocked.identifier, blockerIdentifier: blocker.identifier, actorId: s.owner.id });
    expect(got[0].m.actorName).toBeTruthy();
    expect(await notices(s.owner.id, 'blocked')).toHaveLength(0);
  });

  it('"relacionado" no avisa, ni un bloqueante ya cerrado, ni un bloqueado ya cerrado', async () => {
    const s = await setup();
    const a = await createIssue(s.open.id, s.owner.id, { title: 'A' }, { source: 'app' });
    const b = await createIssue(s.open.id, s.member.id, { title: 'B' }, { source: 'app' });
    await relate(a.id, b.id, 'related');
    const closedBlocker = await createIssue(s.open.id, s.owner.id, { title: 'Done already' }, { source: 'app' });
    await updateIssue(closedBlocker.id, { statusId: await s.status(s.open.id, 'done') }, s.owner.id);
    const c = await createIssue(s.open.id, s.member.id, { title: 'C' }, { source: 'app' });
    await relate(closedBlocker.id, c.id);
    const closedBlocked = await createIssue(s.open.id, s.member.id, { title: 'D' }, { source: 'app' });
    await updateIssue(closedBlocked.id, { statusId: await s.status(s.open.id, 'cancelled') }, s.member.id);
    await relate(a.id, closedBlocked.id);
    expect(await notices(s.member.id, 'blocked')).toHaveLength(0);
  });

  it('quitar el bloqueo avisa "ya no está bloqueado" solo si no queda otro abierto y el bloqueante seguía abierto', async () => {
    const s = await setup();
    const first = await createIssue(s.open.id, s.owner.id, { title: `First ${uid()}` }, { source: 'app' });
    const second = await createIssue(s.open.id, s.owner.id, { title: `Second ${uid()}` }, { source: 'app' });
    const blocked = await createIssue(s.open.id, s.member.id, { title: 'Waits' }, { source: 'app' });
    await relate(first.id, blocked.id);
    await relate(second.id, blocked.id);
    // Queda el segundo: todavía bloqueado.
    expect((await unrelate(blocked.id, await relationId(first.id, blocked.id))).status).toBe(200);
    expect(await notices(s.member.id, 'unblocked')).toHaveLength(0);
    expect((await unrelate(second.id, await relationId(second.id, blocked.id))).status).toBe(200);
    const got = await notices(s.member.id, 'unblocked');
    expect(got).toHaveLength(1);
    expect(got[0].source_id).toBe(blocked.id);
    expect(got[0].body).toBe(`No longer blocked: ${second.identifier} ${second.title} no longer blocks it`);
    expect(await notices(s.owner.id, 'unblocked')).toHaveLength(0);

    // Un bloqueante que ya se cerró avisó al cerrarse: quitar la relación después no repite.
    const third = await createIssue(s.open.id, s.owner.id, { title: 'Third' }, { source: 'app' });
    await relate(third.id, blocked.id);
    await updateIssue(third.id, { statusId: await s.status(s.open.id, 'done') }, s.owner.id);
    expect(await notices(s.member.id, 'unblocked')).toHaveLength(2);
    expect((await unrelate(third.id, await relationId(third.id, blocked.id))).status).toBe(200);
    expect(await notices(s.member.id, 'unblocked')).toHaveLength(2);
    // Una relación que no es de ese issue no se borra ni avisa.
    const other = await createIssue(s.open.id, s.owner.id, { title: 'Other' }, { source: 'app' });
    const stray = await relate(first.id, other.id);
    expect((await unrelate(blocked.id, stray)).status).toBe(404);
  });

  it('team privado: a quien no ve el team del bloqueante no se le nombra, ni al marcar ni al quitar', async () => {
    const s = await setup();
    const hidden = await createIssue(s.secret.id, s.owner.id, { title: `Hidden plan ${uid()}` }, { source: 'app' });
    const blocked = await createIssue(s.open.id, s.member.id, { title: 'Public work' }, { source: 'app' });
    const rel = await relate(hidden.id, blocked.id);
    const marked = await notices(s.member.id, 'blocked');
    expect(marked).toHaveLength(1);
    expect(marked[0].body).toBe("Blocked by an issue in a team you can't see");
    expect(marked[0].m.blockerIdentifier).toBeUndefined();
    expect((await unrelate(hidden.id, rel)).status).toBe(200);
    const removed = await notices(s.member.id, 'unblocked');
    expect(removed).toHaveLength(1);
    expect(removed[0].body).toBe('No longer blocked: the issue that blocked it no longer does');
    const all = JSON.stringify(await listNotifications(s.member.id, {}));
    expect(all).not.toContain(hidden.title);
    expect(all).not.toContain(hidden.identifier);
  });
});

describe('Track: "quedó bloqueado" en cada canal', () => {
  const L: NotificationTextLabels = {
    someone: 'Alguien',
    untitled: '',
    mentionedYou: '',
    assignedYou: '',
    commentedOn: '',
    changedStatus: '{actor} cambió el estado de {identifier}',
    updatedIssue: '',
    reminderFor: '',
    docMention: '',
    docCommentMention: '',
    docCommentReply: '',
    docShared: '',
    boardMention: '',
    boardReply: '',
    trackKinds: { blocked: '{identifier} quedó bloqueado' },
  };
  const n = { type: 'status_change', title: 'x', source_type: 'track_issue', meta: { issueIdentifier: 'WEB-4', kind: 'blocked' } };

  it('bandeja: título, motivo y pestaña Priority; email y Slack en el idioma de la persona', () => {
    expect(notificationTitle(n, L)).toBe('WEB-4 quedó bloqueado');
    expect(inboxReason(n)).toBe('blocked');
    expect(inboxTab(n)).toBe('priority');
    const item: TrackMailItem = {
      id: 'n1',
      type: 'status_change',
      source_type: 'track_issue',
      source_id: 'i1',
      title: 'WEB-4 is now blocked',
      body: 'Blocked by WEB-3 Fix login',
      href: '/app/track/issues/i1',
      meta: JSON.stringify(n.meta),
      created_at: '2031-03-10T09:00:00.000Z',
    };
    expect(describeItem(item, 'en')).toBe('WEB-4 is now blocked');
    expect(describeItem(item, 'es')).toBe('WEB-4 quedó bloqueado');
    expect(describeItem(item, 'pt')).toBe('WEB-4 ficou bloqueado');
  });

  it('los textos están en los tres idiomas', () => {
    for (const copy of [enCopy, esCopy, ptCopy]) {
      for (const key of ['blockedBody', 'unblockedRemovedBody'] as const) {
        expect(copy[key]).toContain('{identifier}');
        expect(copy[key]).toContain('{title}');
      }
      for (const key of ['blockedBodyHidden', 'unblockedRemovedBodyHidden'] as const) expect(copy[key]).not.toContain('{');
    }
  });
});
