import { describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import { addMember, createTeam } from '@/lib/teams';
import { createIssue, createIssueRelation, createProject, listStatuses, updateIssue } from '@/lib/track-data';
import { listUnblockedBy } from '@/lib/track-unblocked';
import { listNotifications } from '@/lib/notifications';
import { notificationTitle, type NotificationTextLabels } from '@/lib/notification-text';
import { inboxReason, inboxTab } from '@/lib/notification-inbox-filter';
import { describeItem, type TrackMailItem } from '@/lib/track-notify';
import { pushMessage } from '@/lib/track-push';
import enCopy from '@/messages/en/notificationCopy.json';
import esCopy from '@/messages/es/notificationCopy.json';
import ptCopy from '@/messages/pt/notificationCopy.json';
import enTriage from '@/messages/en/trackTriage.json';
import esTriage from '@/messages/es/trackTriage.json';
import ptTriage from '@/messages/pt/trackTriage.json';
import { makeUser } from './helpers';

vi.mock('@/lib/events', () => ({ emitEvent: async () => {} }));

/**
 * "Ya no está bloqueado" (como Linear): al cerrar un issue que bloqueaba a otros, los suscriptos de cada issue
 * que quedó sin bloqueos abiertos reciben un aviso. No se avisa a quien lo cerró, ni mientras quede otro
 * bloqueo, ni por un issue ya cerrado. El aviso no nombra un bloqueante de un team privado a quien no lo ve,
 * y no le llega a quien no ve el issue desbloqueado.
 */

const uid = () => crypto.randomUUID().slice(0, 6);

async function setup() {
  const owner = await makeUser('unb-own');
  const member = await makeUser('unb-mem');
  const team = await createTeam(owner.id, 'Unblocked');
  await addMember(team.id, member.id);
  const open = await createProject(owner.id, team.id, { name: 'Open', slug: `uo-${uid()}` });
  const secret = await createProject(owner.id, team.id, { name: 'Secret', slug: `us-${uid()}` });
  const db = getDb();
  await db.prepare("UPDATE track_projects SET visibility = 'private' WHERE id = ?").run(secret.id);
  await db.prepare('INSERT OR IGNORE INTO track_project_access (project_id, user_id) VALUES (?, ?)').run(secret.id, owner.id);
  const status = async (projectId: string, category: string) => {
    const s = (await listStatuses(projectId)).find((x) => x.category === category);
    if (!s) throw new Error(`sin status ${category}`);
    return s.id;
  };
  return { owner, member, team, open, secret, status };
}

type Meta = { kind?: string; issueIdentifier?: string; blockerIdentifier?: string };
async function unblockedFor(userId: string) {
  const rows = await listNotifications(userId, { type: 'status_change' });
  return rows.map((r) => ({ ...r, m: JSON.parse(r.meta) as Meta })).filter((r) => r.m.kind === 'unblocked');
}

describe('Track: aviso "ya no está bloqueado"', () => {
  it('cerrar el bloqueante avisa a los suscriptos del bloqueado, no a quien lo cerró, y nombra al bloqueante', async () => {
    const s = await setup();
    const blocker = await createIssue(s.open.id, s.owner.id, { title: `Blocker ${uid()}` }, { source: 'app' });
    const blocked = await createIssue(s.open.id, s.member.id, { title: `Blocked ${uid()}`, assigneeId: s.owner.id }, { source: 'app' });
    await createIssueRelation(blocker.id, s.owner.id, blocked.id, 'blocks');
    expect((await listUnblockedBy(blocker.id)).map((i) => i.id)).toEqual([blocked.id]);

    await updateIssue(blocker.id, { statusId: await s.status(s.open.id, 'done') }, s.owner.id);
    const got = await unblockedFor(s.member.id);
    expect(got).toHaveLength(1);
    expect(got[0].source_id).toBe(blocked.id);
    expect(got[0].href).toBe(`/app/track/issues/${blocked.id}`);
    expect(got[0].m).toMatchObject({ issueIdentifier: blocked.identifier, blockerIdentifier: blocker.identifier });
    expect(got[0].body).toBe(`No longer blocked: ${blocker.identifier} ${blocker.title} was closed`);
    // Quien lo cerró está suscripto al bloqueado (es su asignado) y no recibe su propio aviso.
    expect(await unblockedFor(s.owner.id)).toHaveLength(0);

    // Otro cambio de estado sobre un bloqueante ya cerrado no avisa de nuevo.
    await updateIssue(blocker.id, { statusId: await s.status(s.open.id, 'cancelled') }, s.owner.id);
    expect(await unblockedFor(s.member.id)).toHaveLength(1);
  });

  it('con otro bloqueo abierto espera al último; cancelar también desbloquea; un bloqueado ya cerrado no avisa', async () => {
    const s = await setup();
    const first = await createIssue(s.open.id, s.owner.id, { title: 'First blocker' }, { source: 'app' });
    const second = await createIssue(s.open.id, s.owner.id, { title: 'Second blocker' }, { source: 'app' });
    const blocked = await createIssue(s.open.id, s.member.id, { title: 'Waits for two' }, { source: 'app' });
    const closed = await createIssue(s.open.id, s.member.id, { title: 'Already done' }, { source: 'app' });
    await updateIssue(closed.id, { statusId: await s.status(s.open.id, 'done') }, s.member.id);
    await createIssueRelation(first.id, s.owner.id, blocked.id, 'blocks');
    await createIssueRelation(second.id, s.owner.id, blocked.id, 'blocks');
    await createIssueRelation(second.id, s.owner.id, closed.id, 'blocks');
    // "Relacionado" no es un bloqueo.
    const related = await createIssue(s.open.id, s.member.id, { title: 'Only related' }, { source: 'app' });
    await createIssueRelation(second.id, s.owner.id, related.id, 'related');

    await updateIssue(first.id, { statusId: await s.status(s.open.id, 'done') }, s.owner.id);
    expect(await unblockedFor(s.member.id)).toHaveLength(0);
    await updateIssue(second.id, { statusId: await s.status(s.open.id, 'cancelled') }, s.owner.id);
    const got = await unblockedFor(s.member.id);
    expect(got.map((r) => r.source_id)).toEqual([blocked.id]);
    expect(got[0].m.blockerIdentifier).toBe(second.identifier);
  });

  it('un cierre automático (GitHub) avisa también a quien figura como autor del cambio', async () => {
    const s = await setup();
    const blocker = await createIssue(s.open.id, s.owner.id, { title: 'Merged by a pull request' }, { source: 'app' });
    const blocked = await createIssue(s.open.id, s.owner.id, { title: 'Mine' }, { source: 'app' });
    await createIssueRelation(blocker.id, s.owner.id, blocked.id, 'blocks');
    await updateIssue(blocker.id, { statusId: await s.status(s.open.id, 'done') }, s.owner.id, { via: { source: 'github', author: 'octo' } });
    expect((await unblockedFor(s.owner.id)).map((r) => r.source_id)).toEqual([blocked.id]);
  });

  it('team privado: no nombra al bloqueante a quien no ve su team, y no avisa a quien no ve el issue desbloqueado', async () => {
    const s = await setup();
    const hiddenBlocker = await createIssue(s.secret.id, s.owner.id, { title: `Hidden plan ${uid()}` }, { source: 'app' });
    const blocked = await createIssue(s.open.id, s.member.id, { title: 'Public work' }, { source: 'app' });
    await createIssueRelation(hiddenBlocker.id, s.owner.id, blocked.id, 'blocks');
    // Un issue del team privado al que el miembro quedó suscripto (por una fila vieja) y bloqueado por lo mismo.
    const hiddenBlocked = await createIssue(s.secret.id, s.owner.id, { title: `Hidden follow-up ${uid()}` }, { source: 'app' });
    await getDb().prepare('INSERT OR REPLACE INTO track_issue_subscriptions (issue_id, user_id, subscribed) VALUES (?, ?, 1)').run(hiddenBlocked.id, s.member.id);
    await createIssueRelation(hiddenBlocker.id, s.owner.id, hiddenBlocked.id, 'blocks');
    // Un tercero del team privado cierra el bloqueante: así el dueño también recibe los suyos.
    const insider = await makeUser('unb-in');
    await addMember(s.team.id, insider.id);
    await getDb().prepare('INSERT OR IGNORE INTO track_project_access (project_id, user_id) VALUES (?, ?)').run(s.secret.id, insider.id);

    await updateIssue(hiddenBlocker.id, { statusId: await s.status(s.secret.id, 'done') }, insider.id);

    const forMember = await unblockedFor(s.member.id);
    // Solo el del team abierto, y sin el identificador ni el título del bloqueante privado.
    expect(forMember.map((r) => r.source_id)).toEqual([blocked.id]);
    expect(forMember[0].m.blockerIdentifier).toBeUndefined();
    expect(forMember[0].body).toBe('No longer blocked: the issue that blocked it was closed');
    const all = JSON.stringify(await listNotifications(s.member.id, {}));
    expect(all).not.toContain(hiddenBlocker.title);
    expect(all).not.toContain(hiddenBlocker.identifier);
    expect(all).not.toContain(hiddenBlocked.title);
    // El dueño ve el team privado: recibe el del issue privado, con el bloqueante nombrado.
    const forOwner = await unblockedFor(s.owner.id);
    expect(forOwner.map((r) => r.source_id)).toEqual([hiddenBlocked.id]);
    expect(forOwner[0].m.blockerIdentifier).toBe(hiddenBlocker.identifier);
  });
});

describe('Track: "ya no está bloqueado" en cada canal', () => {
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
    trackKinds: { unblocked: '{identifier} ya no está bloqueado' },
  };
  const n = (kind?: string) => ({ type: 'status_change', title: 'x', source_type: 'track_issue', meta: { issueIdentifier: 'WEB-4', ...(kind ? { kind } : {}) } });

  it('bandeja: título propio, motivo propio y pestaña Priority; un cambio de estado común sigue igual', () => {
    expect(notificationTitle(n('unblocked'), L)).toBe('WEB-4 ya no está bloqueado');
    expect(notificationTitle(n(), L)).toBe('Alguien cambió el estado de WEB-4');
    expect(inboxReason(n('unblocked'))).toBe('unblocked');
    expect(inboxReason(n())).toBe('status');
    expect(inboxTab(n('unblocked'))).toBe('priority');
  });

  it('email, push y Slack en el idioma de la persona', () => {
    const item: TrackMailItem = {
      id: 'n1',
      type: 'status_change',
      source_type: 'track_issue',
      source_id: 'i1',
      title: 'WEB-4 is no longer blocked',
      body: 'No longer blocked: WEB-3 Fix login was closed',
      href: '/app/track/issues/i1',
      meta: JSON.stringify({ issueIdentifier: 'WEB-4', kind: 'unblocked' }),
      created_at: '2031-03-10T09:00:00.000Z',
    };
    expect(describeItem(item, 'en')).toBe('WEB-4 is no longer blocked');
    expect(describeItem(item, 'es')).toBe('WEB-4 ya no está bloqueado');
    expect(describeItem(item, 'pt')).toBe('WEB-4 não está mais bloqueado');
    expect(pushMessage(item, 'es', { title: 'Otro título' })).toEqual({ title: 'WEB-4 ya no está bloqueado', body: 'No longer blocked: WEB-3 Fix login was closed' });
  });

  it('los textos están en los tres idiomas', () => {
    for (const copy of [enCopy, esCopy, ptCopy]) {
      expect(copy.unblockedBody).toContain('{identifier}');
      expect(copy.unblockedBody).toContain('{title}');
      expect(copy.unblockedBodyHidden).toBeTruthy();
      expect(copy.unblockedBodyHidden).not.toContain('{');
    }
    for (const triage of [enTriage, esTriage, ptTriage]) expect(triage.notifications.unblocked).toContain('{identifier}');
  });
});
