import { beforeAll, describe, expect, it } from 'vitest';
import { getDb, upsertUser } from '@/lib/db';
import { addMember } from '@/lib/teams';
import { ensureWorkspace } from '@/lib/workspace';
import { listEmployees, peopleContext, updateEmployee, type PeopleCtx } from '@/lib/people';
import { createCycle, deleteCycle, launchCycle, listReviews, remindCycle, reviewReminderSlot, reviewRemindersTick, submitReview, updateCycle } from '@/lib/people-perf';
import { addDays } from '@/lib/people-time';

const uid = () => Math.random().toString(36).slice(2, 10);

describe('reviewReminderSlot', () => {
  it('sale 7, 3 y 1 días antes y el día que vence, desde las 9 locales', () => {
    expect(reviewReminderSlot('2026-12-21', '2026-12-14', 9)).toBe('d7');
    expect(reviewReminderSlot('2026-12-17', '2026-12-14', 10)).toBe('d3');
    expect(reviewReminderSlot('2026-12-15', '2026-12-14', 23)).toBe('d1');
    expect(reviewReminderSlot('2026-12-14', '2026-12-14', 9)).toBe('d0');
  });
  it('nada antes de las 9, en otros días, vencido o sin fecha', () => {
    expect(reviewReminderSlot('2026-12-21', '2026-12-14', 8)).toBeNull();
    expect(reviewReminderSlot('2026-12-19', '2026-12-14', 12)).toBeNull();
    expect(reviewReminderSlot('2026-12-13', '2026-12-14', 12)).toBeNull();
    expect(reviewReminderSlot(null, '2026-12-14', 12)).toBeNull();
    expect(reviewReminderSlot('mañana', '2026-12-14', 12)).toBeNull();
  });
});

interface World {
  owner: string;
  hr: PeopleCtx;
  users: Record<string, string>;
  ids: Record<string, string>;
}

async function world(): Promise<World> {
  const owner = await upsertUser({ email: `rr-owner-${uid()}@example.com`, name: 'Olga', image: null });
  const team = await ensureWorkspace(owner.id);
  const users: Record<string, string> = {};
  for (const name of ['boss', 'emp', 'peer']) {
    const u = await upsertUser({ email: `rr-${name}-${uid()}@example.com`, name, image: null });
    await addMember(team.id, u.id, 'member');
    users[name] = u.id;
  }
  const hr = await peopleContext(owner.id, owner.id, 'owner');
  const all = await listEmployees(hr);
  const ids = Object.fromEntries(Object.entries(users).map(([k, v]) => [k, all.find((e) => e.userId === v)!.id]));
  await updateEmployee(hr, ids.emp, { managerId: ids.boss });
  await updateEmployee(hr, ids.peer, { managerId: ids.boss });
  return { owner: owner.id, hr, users, ids };
}

const reminders = async (cycleId: string, userId: string) =>
  Number(
    ((await getDb().prepare("SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND source_id = ? AND type = 'people'").get(userId, cycleId)) as { n: number }).n,
  );
const claims = async (cycleId: string) => (await getDb().prepare('SELECT employee_id, slot FROM people_review_reminders WHERE cycle_id = ? ORDER BY slot, employee_id').all(cycleId)) as Array<{ employee_id: string; slot: string }>;

describe('People: recordatorios de evaluaciones', () => {
  let w: World;
  beforeAll(async () => {
    w = await world();
  }, 60_000);

  it('a mano: solo HR, solo un ciclo abierto, una vez por día y a quien tiene pendientes', async () => {
    const cycle = await createCycle(w.hr, { name: `R ${uid()}`, selfReview: true, managerReview: true });
    await expect(remindCycle(w.hr, cycle.id)).rejects.toMatchObject({ code: 'not_active' });
    await launchCycle(w.hr, cycle.id);
    const emp = await peopleContext(w.owner, w.users.emp, 'member');
    await expect(remindCycle(emp, cycle.id)).rejects.toMatchObject({ status: 403 });

    // emp ya mandó su autoevaluación: no recibe el recordatorio.
    const own = (await listReviews(emp, { cycleId: cycle.id, mineToWrite: true }))[0];
    await submitReview(emp, own.id, { answers: Object.fromEntries(own.questions.map((q) => [q.id, q.kind === 'rating' ? 3 : 'ok'])), submit: true });
    const before = { emp: await reminders(cycle.id, w.users.emp), boss: await reminders(cycle.id, w.users.boss) };

    const now = new Date('2026-12-14T15:00:00Z');
    const res = await remindCycle(w.hr, cycle.id, now);
    // Pendientes: owner y peer (su autoevaluación) y boss (la suya y dos de manager). emp ya terminó.
    expect(res.reminded).toBe(3);
    expect(await reminders(cycle.id, w.users.boss)).toBe(before.boss + 1);
    expect(await reminders(cycle.id, w.users.emp)).toBe(before.emp);
    await expect(remindCycle(w.hr, cycle.id, now)).rejects.toMatchObject({ code: 'already_reminded' });
    expect((await remindCycle(w.hr, cycle.id, new Date('2026-12-15T08:00:00Z'))).reminded).toBe(res.reminded);
  });

  it('automático: un aviso por persona y turno, y vuelve a salir si cambia el vencimiento', async () => {
    const now = new Date('2026-12-14T12:00:00Z');
    const cycle = await createCycle(w.hr, { name: `A ${uid()}`, selfReview: true, managerReview: false, dueDate: addDays('2026-12-14', 3) });
    await launchCycle(w.hr, cycle.id);
    await reviewRemindersTick(now);
    const first = await claims(cycle.id);
    expect(first.length).toBeGreaterThanOrEqual(3);
    expect(first.every((c) => c.slot === '2026-12-17:d3')).toBe(true);
    expect(first.map((c) => c.employee_id)).toEqual(expect.arrayContaining([w.ids.emp, w.ids.boss, w.ids.peer]));
    const bossBefore = await reminders(cycle.id, w.users.boss);

    await reviewRemindersTick(new Date('2026-12-14T13:00:00Z'));
    expect(await claims(cycle.id)).toEqual(first);
    expect(await reminders(cycle.id, w.users.boss)).toBe(bossBefore);

    // Antes de las 9 (UTC para quien no configuró Cal) no sale nada.
    await updateCycle(w.hr, cycle.id, { dueDate: addDays('2026-12-14', 7) });
    await reviewRemindersTick(new Date('2026-12-14T08:00:00Z'));
    expect(await claims(cycle.id)).toEqual(first);
    await reviewRemindersTick(now);
    expect((await claims(cycle.id)).filter((c) => c.slot === '2026-12-21:d7').length).toBe(first.length);
    expect(await reminders(cycle.id, w.users.boss)).toBe(bossBefore + 1);
  });

  it('un ciclo cerrado no recuerda, y borrar el ciclo borra sus turnos', async () => {
    const cycle = await createCycle(w.hr, { name: `C ${uid()}`, selfReview: true, dueDate: '2026-12-14' });
    await launchCycle(w.hr, cycle.id);
    await updateCycle(w.hr, cycle.id, { status: 'closed' });
    await reviewRemindersTick(new Date('2026-12-14T12:00:00Z'));
    expect(await claims(cycle.id)).toEqual([]);
    await expect(remindCycle(w.hr, cycle.id)).rejects.toMatchObject({ code: 'not_active' });

    const open = await createCycle(w.hr, { name: `D ${uid()}`, selfReview: true });
    await launchCycle(w.hr, open.id);
    await remindCycle(w.hr, open.id);
    expect((await claims(open.id)).length).toBe(1);
    await deleteCycle(w.hr, open.id);
    expect(await claims(open.id)).toEqual([]);
  });
});
