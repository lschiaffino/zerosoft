import { beforeAll, describe, expect, it } from 'vitest';
import { getDb, upsertUser } from '@/lib/db';
import { addMember } from '@/lib/teams';
import { ensureWorkspace } from '@/lib/workspace';
import { listEmployees, peopleContext, updateEmployee, type PeopleCtx } from '@/lib/people';
import { createCycle, launchCycle, listReviews, submitReview, updateCycle, type ReviewDto } from '@/lib/people-perf';

const uid = () => Math.random().toString(36).slice(2, 10);

interface World {
  owner: string;
  hr: PeopleCtx;
  users: Record<string, string>;
  ids: Record<string, string>;
}

async function world(): Promise<World> {
  const owner = await upsertUser({ email: `rn-owner-${uid()}@example.com`, name: 'Olga', image: null });
  const team = await ensureWorkspace(owner.id);
  const users: Record<string, string> = {};
  for (const name of ['boss', 'emp']) {
    const u = await upsertUser({ email: `rn-${name}-${uid()}@example.com`, name, image: null });
    await addMember(team.id, u.id, 'member');
    users[name] = u.id;
  }
  const hr = await peopleContext(owner.id, owner.id, 'owner');
  const all = await listEmployees(hr);
  const ids = Object.fromEntries(Object.entries(users).map(([k, v]) => [k, all.find((e) => e.userId === v)!.id]));
  await updateEmployee(hr, ids.emp, { name: 'Emma Self', managerId: ids.boss });
  return { owner: owner.id, hr, users, ids };
}

const titles = async (userId: string, cycleId: string) =>
  ((await getDb().prepare("SELECT title FROM notifications WHERE user_id = ? AND source_id = ? AND type = 'people' ORDER BY created_at, rowid").all(userId, cycleId)) as Array<{ title: string }>).map(
    (r) => r.title,
  );

const answer = (r: ReviewDto) => Object.fromEntries(r.questions.map((q) => [q.id, q.kind === 'rating' ? 4 : 'ok']));

describe('People: avisos al completar evaluaciones', () => {
  let w: World;
  beforeAll(async () => {
    w = await world();
  }, 60_000);

  it('autoevaluación → manager, última del ciclo → HR, cierre → la persona evaluada', async () => {
    const cycle = await createCycle(w.hr, { name: `N ${uid()}`, selfReview: true, managerReview: true });
    await launchCycle(w.hr, cycle.id, [w.ids.emp]);
    const emp = await peopleContext(w.owner, w.users.emp, 'member');
    const boss = await peopleContext(w.owner, w.users.boss, 'member');
    const start = { boss: (await titles(w.users.boss, cycle.id)).length, emp: (await titles(w.users.emp, cycle.id)).length, hr: (await titles(w.owner, cycle.id)).length };

    // Guardar un borrador no avisa a nadie.
    const own = (await listReviews(emp, { cycleId: cycle.id, mineToWrite: true }))[0];
    await submitReview(emp, own.id, { answers: answer(own) });
    expect((await titles(w.users.boss, cycle.id)).length).toBe(start.boss);

    await submitReview(emp, own.id, { answers: answer(own), submit: true });
    const bossTitles = await titles(w.users.boss, cycle.id);
    expect(bossTitles.length).toBe(start.boss + 1);
    expect(bossTitles.at(-1)).toContain('Emma Self');
    expect((await titles(w.owner, cycle.id)).length).toBe(start.hr);
    // Enviar dos veces no vuelve a avisar.
    await expect(submitReview(emp, own.id, { answers: answer(own), submit: true })).rejects.toMatchObject({ code: 'not_editable' });
    expect((await titles(w.users.boss, cycle.id)).length).toBe(start.boss + 1);

    const mgr = (await listReviews(boss, { cycleId: cycle.id, mineToWrite: true }))[0];
    expect(mgr.kind).toBe('manager');
    await submitReview(boss, mgr.id, { answers: answer(mgr), submit: true });
    expect((await titles(w.owner, cycle.id)).length).toBe(start.hr + 1);
    // La persona evaluada no se entera hasta el cierre (antes no puede leerla).
    expect((await titles(w.users.emp, cycle.id)).length).toBe(start.emp);

    await updateCycle(w.hr, cycle.id, { status: 'closed' });
    expect((await titles(w.users.emp, cycle.id)).length).toBe(start.emp + 1);
    await updateCycle(w.hr, cycle.id, { status: 'closed' });
    expect((await titles(w.users.emp, cycle.id)).length).toBe(start.emp + 1);
  });

  it('al cerrar, sin evaluación del manager enviada no hay aviso', async () => {
    const cycle = await createCycle(w.hr, { name: `M ${uid()}`, selfReview: true, managerReview: true });
    await launchCycle(w.hr, cycle.id, [w.ids.emp]);
    const before = (await titles(w.users.emp, cycle.id)).length;
    await updateCycle(w.hr, cycle.id, { status: 'closed' });
    expect((await titles(w.users.emp, cycle.id)).length).toBe(before);
  });
});
