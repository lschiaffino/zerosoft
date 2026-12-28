import { describe, expect, it, vi } from 'vitest';
import { createIssue, createProject, listStatuses, updateIssue } from '@/lib/track-data';
import { dueNoticeKind, dueNoticeSlot, runDueDateNotices } from '@/lib/track-due-notices';
import { describeItem, getNotifyPrefs, setNotifyPrefs, type TrackMailItem } from '@/lib/track-notify';
import { listNotifications } from '@/lib/notifications';
import { notificationTitle, type NotificationTextLabels } from '@/lib/notification-text';
import { inboxReason, inboxTab } from '@/lib/notification-inbox-filter';
import { notifyPrefsSchema } from '@/lib/track-schema';
import { getDb } from '@/lib/db';
import { makeUser } from './helpers';

vi.mock('@/lib/events', () => ({ emitEvent: async () => {} }));

async function setup(label: string) {
  const owner = await makeUser(label);
  const project = await createProject(owner.id, null, { name: `P ${crypto.randomUUID().slice(0, 6)}` });
  return { owner, project };
}

async function dueRows(userId: string) {
  const rows = await listNotifications(userId, { type: 'track_reminder' });
  return rows.map((r) => JSON.parse(r.meta) as { kind: string; issueIdentifier: string; dueDate: string });
}

describe('Track: qué aviso de vencimiento toca', () => {
  it('víspera y mismo día desde las 8; vencido desde el día siguiente y hasta una semana', () => {
    expect(dueNoticeKind('2031-03-11', '2031-03-10', 7)).toBeNull();
    expect(dueNoticeKind('2031-03-11', '2031-03-10', 8)).toBe('due_tomorrow');
    expect(dueNoticeKind('2031-03-11', '2031-03-11', 9)).toBe('due_today');
    expect(dueNoticeKind('2031-03-11', '2031-03-11', 3)).toBeNull();
    expect(dueNoticeKind('2031-03-11', '2031-03-09', 12)).toBeNull();
    expect(dueNoticeKind('2031-03-11', '2031-03-12', 0)).toBe('overdue');
    expect(dueNoticeKind('2031-03-11', '2031-03-18', 10)).toBe('overdue');
    expect(dueNoticeKind('2031-03-11', '2031-03-19', 10)).toBeNull();
    // Con hora en la fecha (importados) se mira solo el día; basura no avisa.
    expect(dueNoticeKind('2031-03-11T00:00:00.000Z', '2031-03-10', 9)).toBe('due_tomorrow');
    expect(dueNoticeKind('nope', '2031-03-10', 9)).toBeNull();
    expect(dueNoticeSlot('due_tomorrow')).toBe('due');
    expect(dueNoticeSlot('due_today')).toBe('due');
    expect(dueNoticeSlot('overdue')).toBe('overdue');
  });
});

describe('Track: avisos de vencimiento (tick)', () => {
  it('avisa una vez "vence mañana", no repite el mismo día ni al otro, y una vez "vencido"', async () => {
    const { owner, project } = await setup('due');
    const issue = await createIssue(project.id, owner.id, { title: 'Ship', assigneeId: owner.id, dueDate: '2031-03-11' });
    const eve = new Date('2031-03-10T09:00:00Z');
    const [a, b] = await Promise.all([runDueDateNotices({ now: eve }), runDueDateNotices({ now: eve })]);
    expect(a + b).toBe(1);
    expect(await dueRows(owner.id)).toEqual([expect.objectContaining({ kind: 'due_tomorrow', issueIdentifier: issue.identifier, dueDate: '2031-03-11' })]);
    await runDueDateNotices({ now: new Date('2031-03-10T15:00:00Z') });
    await runDueDateNotices({ now: new Date('2031-03-11T09:00:00Z') });
    expect(await dueRows(owner.id)).toHaveLength(1);
    await runDueDateNotices({ now: new Date('2031-03-12T01:00:00Z') });
    await runDueDateNotices({ now: new Date('2031-03-13T01:00:00Z') });
    const kinds = (await dueRows(owner.id)).map((r) => r.kind).sort();
    expect(kinds).toEqual(['due_tomorrow', 'overdue']);
    const [row] = await listNotifications(owner.id, { type: 'track_reminder' });
    expect(row.href).toBe(`/app/track/issues/${issue.id}`);
    expect(row.source_type).toBe('track_issue');
  });

  it('si la fecha se puso el mismo día avisa "vence hoy"; si cambia, hay aviso para la nueva', async () => {
    const { owner, project } = await setup('today');
    const issue = await createIssue(project.id, owner.id, { title: 'Late', assigneeId: owner.id, dueDate: '2031-04-02' });
    await runDueDateNotices({ now: new Date('2031-04-02T10:00:00Z') });
    expect((await dueRows(owner.id)).map((r) => r.kind)).toEqual(['due_today']);
    await updateIssue(issue.id, { dueDate: '2031-04-09' }, owner.id);
    await runDueDateNotices({ now: new Date('2031-04-08T10:00:00Z') });
    expect((await dueRows(owner.id)).map((r) => r.dueDate).sort()).toEqual(['2031-04-02', '2031-04-09']);
  });

  it('sin persona asignada, terminado, archivado o con el aviso apagado: nada', async () => {
    const { owner, project } = await setup('none');
    await createIssue(project.id, owner.id, { title: 'Nobody', dueDate: '2031-05-02' });
    const done = (await listStatuses(project.id)).find((s) => s.category === 'done')!;
    await createIssue(project.id, owner.id, { title: 'Done', assigneeId: owner.id, dueDate: '2031-05-02', statusId: done.id });
    const archived = await createIssue(project.id, owner.id, { title: 'Archived', assigneeId: owner.id, dueDate: '2031-05-02' });
    await getDb().prepare('UPDATE track_issues SET archived_at = ? WHERE id = ?').run('2031-05-01T00:00:00Z', archived.id);
    await runDueDateNotices({ now: new Date('2031-05-01T10:00:00Z') });
    expect(await dueRows(owner.id)).toEqual([]);

    const other = await setup('off');
    await setNotifyPrefs(other.owner.id, { emailMode: 'off', dueNotices: false });
    expect((await getNotifyPrefs(other.owner.id)).dueNotices).toBe(false);
    await createIssue(other.project.id, other.owner.id, { title: 'Quiet', assigneeId: other.owner.id, dueDate: '2031-05-02' });
    await runDueDateNotices({ now: new Date('2031-05-01T10:00:00Z') });
    expect(await dueRows(other.owner.id)).toEqual([]);
    // Guardar sin el campo no lo vuelve a prender.
    await setNotifyPrefs(other.owner.id, { emailMode: 'digest' });
    expect((await getNotifyPrefs(other.owner.id)).dueNotices).toBe(false);
    await setNotifyPrefs(other.owner.id, { emailMode: 'digest', dueNotices: true });
    expect((await getNotifyPrefs(other.owner.id)).dueNotices).toBe(true);
  });

  it('usa la zona horaria de la persona: a las 2 de la mañana suya todavía no avisa "vence mañana"', async () => {
    const { owner, project } = await setup('tz');
    expect((await getNotifyPrefs(owner.id)).dueNotices).toBe(true);
    await setNotifyPrefs(owner.id, { emailMode: 'off', timezone: 'America/Los_Angeles' });
    await createIssue(project.id, owner.id, { title: 'West', assigneeId: owner.id, dueDate: '2031-06-11' });
    // 10:00 UTC = 03:00 en Los Ángeles (horario de verano): mismo día allá, pero antes de las 8.
    await runDueDateNotices({ now: new Date('2031-06-10T10:00:00Z') });
    expect(await dueRows(owner.id)).toEqual([]);
    // 16:00 UTC = 09:00 allá.
    await runDueDateNotices({ now: new Date('2031-06-10T16:00:00Z') });
    expect((await dueRows(owner.id)).map((r) => r.kind)).toEqual(['due_tomorrow']);
  });

  it('el schema de preferencias acepta dueNotices opcional', () => {
    expect(notifyPrefsSchema.safeParse({ emailMode: 'off', dueNotices: false }).success).toBe(true);
    expect(notifyPrefsSchema.safeParse({ emailMode: 'off', dueNotices: 'no' }).success).toBe(false);
  });
});

describe('Track: texto de los avisos de vencimiento', () => {
  const L: NotificationTextLabels = {
    someone: 'Alguien',
    untitled: 'Sin título',
    mentionedYou: '',
    assignedYou: '',
    commentedOn: '',
    changedStatus: '',
    updatedIssue: '',
    reminderFor: 'Recordatorio de {identifier}',
    docMention: '',
    docCommentMention: '',
    docCommentReply: '',
    docShared: '',
    boardMention: '',
    boardReply: '',
    trackKinds: { due_tomorrow: '{identifier} vence mañana', due_today: '{identifier} vence hoy', overdue: '{identifier} ya venció' },
  };
  const n = (kind?: string) => ({ type: 'track_reminder', title: 'x', source_type: 'track_issue', meta: { issueIdentifier: 'WEB-4', ...(kind ? { kind } : {}) } });

  it('bandeja: título, motivo y pestaña Priority', () => {
    expect(notificationTitle(n('due_tomorrow'), L)).toBe('WEB-4 vence mañana');
    expect(notificationTitle(n('due_today'), L)).toBe('WEB-4 vence hoy');
    expect(notificationTitle(n('overdue'), L)).toBe('WEB-4 ya venció');
    expect(notificationTitle(n(), L)).toBe('Recordatorio de WEB-4');
    expect(inboxReason(n('due_tomorrow'))).toBe('due_soon');
    expect(inboxReason(n('due_today'))).toBe('due_soon');
    expect(inboxReason(n('overdue'))).toBe('overdue');
    expect(inboxReason(n())).toBe('reminder');
    expect(inboxTab(n('overdue'))).toBe('priority');
  });

  it('email y Slack en el idioma de la persona', () => {
    const item = (kind: string): TrackMailItem => ({
      id: 'n1',
      type: 'track_reminder',
      source_type: 'track_issue',
      source_id: 'i1',
      title: 'Overdue: WEB-4',
      body: 'Ship',
      href: '/app/track/issues/i1',
      meta: JSON.stringify({ issueIdentifier: 'WEB-4', kind }),
      created_at: '2031-03-10T09:00:00.000Z',
    });
    expect(describeItem(item('due_tomorrow'), 'en')).toBe('WEB-4 is due tomorrow');
    expect(describeItem(item('due_today'), 'pt')).toBe('WEB-4 vence hoje');
    expect(describeItem(item('overdue'), 'es')).toBe('WEB-4 ya venció');
  });
});
