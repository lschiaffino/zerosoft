import { beforeAll, describe, expect, it } from 'vitest';
import { getDb, upsertUser } from '@/lib/db';
import { addMember } from '@/lib/teams';
import { ensureWorkspace } from '@/lib/workspace';
import { listEmployees, peopleContext, updateEmployee, type PeopleCtx } from '@/lib/people';
import { createTemplate, remindChecklist, setTaskDone, startChecklist, taskReminderSlot, taskRemindersTick } from '@/lib/people-onboarding';

const uid = () => Math.random().toString(36).slice(2, 10);

describe('taskReminderSlot', () => {
  it('el día antes, el día y el día después, desde las 9', () => {
    expect(taskReminderSlot('2026-03-10', '2026-03-09', 9)).toBe('d1');
    expect(taskReminderSlot('2026-03-10', '2026-03-10', 14)).toBe('d0');
    expect(taskReminderSlot('2026-03-10', '2026-03-11', 9)).toBe('late');
  });

  it('nada antes de las 9, lejos del vencimiento o sin fecha', () => {
    expect(taskReminderSlot('2026-03-10', '2026-03-10', 8)).toBeNull();
    expect(taskReminderSlot('2026-03-10', '2026-03-07', 10)).toBeNull();
    expect(taskReminderSlot('2026-03-10', '2026-03-12', 10)).toBeNull();
    expect(taskReminderSlot(null, '2026-03-10', 10)).toBeNull();
    expect(taskReminderSlot('mañana', '2026-03-10', 10)).toBeNull();
  });
});

describe('recordatorios de tareas de onboarding', () => {
  let owner: string;
  let hr: PeopleCtx;
  let users: Record<string, string>;
  let ids: Record<string, string>;
  const notes = async (userId: string, sourceId: string) =>
    Number(((await getDb().prepare("SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND source_id = ? AND type = 'people'").get(userId, sourceId)) as { n: number }).n);

  beforeAll(async () => {
    const o = await upsertUser({ email: `tr-owner-${uid()}@example.com`, name: 'Olga Owner', image: null });
    owner = o.id;
    const team = await ensureWorkspace(owner);
    users = {};
    for (const name of ['nina', 'max']) {
      const u = await upsertUser({ email: `tr-${name}-${uid()}@example.com`, name: name[0].toUpperCase() + name.slice(1), image: null });
      await addMember(team.id, u.id, 'member');
      users[name] = u.id;
    }
    hr = await peopleContext(owner, owner, 'owner');
    const all = await listEmployees(hr);
    const byUser = (u: string) => all.find((e) => e.userId === u)!.id;
    ids = { nina: byUser(users.nina), max: byUser(users.max) };
    // Max es el manager de Nina.
    await updateEmployee(hr, ids.nina, { managerId: ids.max });
  });

  async function checklist(anchor: string) {
    const tpl = await createTemplate(hr, {
      name: `Ingreso ${uid()}`,
      kind: 'onboarding',
      tasks: [
        { title: 'Firmar el contrato', assignee: 'new_hire', offsetDays: 0 },
        { title: 'Primer 1:1', assignee: 'manager', offsetDays: 1 },
        { title: 'Revisión de 30 días', assignee: 'manager', offsetDays: 30 },
      ],
    });
    return startChecklist(hr, ids.nina, tpl.id, anchor);
  }

  it('el cron avisa el día que vence, una sola vez por turno, y no por tareas hechas', async () => {
    // Nina ingresa el 2026-04-01: su tarea vence ese día, la del manager el 2.
    const c = await checklist('2026-04-01');
    const at = new Date('2026-04-01T15:00:00Z');
    const ninaBefore = await notes(users.nina, c.id);
    const maxBefore = await notes(users.max, c.id);
    expect(await taskRemindersTick(at)).toBeGreaterThanOrEqual(2);
    // Nina: su tarea vence hoy. Max: la suya vence mañana (d1). Un aviso a cada uno.
    expect(await notes(users.nina, c.id)).toBe(ninaBefore + 1);
    expect(await notes(users.max, c.id)).toBe(maxBefore + 1);
    // Otra corrida la misma hora: nada nuevo.
    await taskRemindersTick(new Date('2026-04-01T16:00:00Z'));
    expect(await notes(users.nina, c.id)).toBe(ninaBefore + 1);
    expect(await notes(users.max, c.id)).toBe(maxBefore + 1);
    // Max termina la suya: al día siguiente no le llega el del día que vence.
    const mgrTask = c.tasks.find((t) => t.assignee === 'manager' && t.dueDate === '2026-04-02')!;
    await setTaskDone(hr, mgrTask.id, true);
    await taskRemindersTick(new Date('2026-04-02T15:00:00Z'));
    expect(await notes(users.max, c.id)).toBe(maxBefore + 1);
    // Nina sigue sin firmar: le llega el del día después.
    expect(await notes(users.nina, c.id)).toBe(ninaBefore + 2);
  });

  it('HR lo manda a mano una vez por día, sin avisarse a sí mismo, y solo HR puede', async () => {
    const c = await checklist('2026-06-01');
    const day = new Date('2026-05-20T12:00:00Z');
    const ninaBefore = await notes(users.nina, c.id);
    const ownerBefore = await notes(owner, c.id);
    const res = await remindChecklist(hr, c.id, day);
    expect(res.reminded).toBe(2);
    expect(await notes(users.nina, c.id)).toBe(ninaBefore + 1);
    expect(await notes(owner, c.id)).toBe(ownerBefore);
    await expect(remindChecklist(hr, c.id, day)).rejects.toMatchObject({ code: 'already_reminded_today' });
    expect((await remindChecklist(hr, c.id, new Date('2026-05-21T12:00:00Z'))).reminded).toBe(2);
    const nina = await peopleContext(owner, users.nina, 'member');
    await expect(remindChecklist(nina, c.id, day)).rejects.toMatchObject({ code: 'forbidden' });
    await expect(remindChecklist(hr, 'chk_nope', day)).rejects.toMatchObject({ code: 'not_found' });
  });

  it('sin tareas abiertas no manda nada', async () => {
    const c = await checklist('2026-08-01');
    for (const t of c.tasks) await setTaskDone(hr, t.id, true);
    await expect(remindChecklist(hr, c.id, new Date('2026-07-20T12:00:00Z'))).rejects.toMatchObject({ code: 'nothing_open' });
  });
});
