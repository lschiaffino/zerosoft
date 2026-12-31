import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import { createConnection } from '@/lib/fleet/core';
import { cancelTask, createTask, followUpTask, getTask, removePersonTasks, settleTask, startTask, updateTask } from '@/lib/crew/core';
import { crewActorOf } from '@/lib/crew/http';
import { notifyPref, saveNotifyPref, shouldNotify } from '@/lib/crew/notify';
import { saveSpendLimit } from '@/lib/crew/spend';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';

beforeEach(() => {
  vi.stubEnv('FLEET_FAKE', '1');
  vi.stubEnv('CREW_RUNNER_FAKE', '1');
});
afterEach(() => vi.unstubAllEnvs());

async function runToEnd(id: string) {
  await startTask(id);
  for (let i = 0; i < 40 && !(await settleTask(id)); i += 1) await new Promise((r) => setTimeout(r, 150));
}

type Row = { user_id: string; title: string; body: string | null; href: string | null; meta: string };
const noticesFor = (taskId: string) =>
  getDb().prepare("SELECT user_id, title, body, href, meta FROM notifications WHERE type = 'crew_task' AND source_type = 'crew_task' AND source_id = ? ORDER BY created_at").all(taskId) as Promise<Row[]>;

describe('Crew: cuándo avisar', () => {
  it('lista o falló por defecto, solo fallas, o nunca', () => {
    expect(shouldNotify('all', 'done')).toBe(true);
    expect(shouldNotify('all', 'failed')).toBe(true);
    expect(shouldNotify('failed', 'done')).toBe(false);
    expect(shouldNotify('failed', 'failed')).toBe(true);
    expect(shouldNotify('off', 'done')).toBe(false);
    expect(shouldNotify('off', 'failed')).toBe(false);
  });

  it('la preferencia es de cada persona en cada workspace y rechaza valores que no existen', async () => {
    const w = await workspaceWithMember('crew-notify-pref');
    const owner = crewActorOf(asOwner(w.owner));
    const member = crewActorOf(asMember(w.owner, w.member));
    expect(await notifyPref(owner.ws, owner.person)).toBe('all');
    await expect(saveNotifyPref(owner, 'sometimes')).rejects.toThrow('invalid_input');
    expect(await saveNotifyPref(owner, 'failed')).toBe('failed');
    expect(await notifyPref(owner.ws, owner.person)).toBe('failed');
    expect(await notifyPref(member.ws, member.person)).toBe('all');
    // Cambiarla otra vez pisa la misma fila.
    await saveNotifyPref(owner, 'off');
    const rows = (await getDb().prepare('SELECT notify FROM crew_prefs WHERE workspace_id = ? AND person_id = ?').all(owner.ws, owner.person)) as Array<{ notify: string }>;
    expect(rows).toEqual([{ notify: 'off' }]);
    // Si la persona sale del workspace, su preferencia se va con sus tareas.
    await removePersonTasks(owner.ws, owner.person);
    expect(await notifyPref(owner.ws, owner.person)).toBe('all');
  });
});

describe('Crew: aviso cuando una tarea termina', () => {
  it('avisa una vez por ronda, solo a la dueña, con el link a la tarea y sin la salida del agente', async () => {
    const w = await workspaceWithMember('crew-notify-done');
    const owner = crewActorOf(asOwner(w.owner));
    const member = crewActorOf(asMember(w.owner, w.member));
    await createConnection(owner, { kind: 'github', token: 'fake-crew-notify1', repos: ['acme/web'] });
    await createConnection(member, { kind: 'github', token: 'fake-crew-notify2', repos: ['acme/web'] });

    const task = await createTask(owner, { repo: 'acme/web', prompt: 'Add docs' });
    // Compartida: la compañera la ve, pero el aviso es solo de la dueña.
    await updateTask(owner, task.id, { shared: true });
    await runToEnd(task.id);
    expect((await getTask(owner, task.id))?.status).toBe('done');
    // Volver a mirar una tarea cerrada no vuelve a avisar.
    expect(await settleTask(task.id)).toBe(false);

    let notices = await noticesFor(task.id);
    expect(notices).toHaveLength(1);
    expect(notices[0]).toMatchObject({ user_id: owner.person, href: `/app/crew/t/${task.id}`, body: 'acme/web' });
    expect(notices[0].title).toContain(task.title);
    expect(JSON.parse(notices[0].meta)).toMatchObject({ status: 'done', round: 0 });
    expect(notices.some((n) => n.user_id === member.person)).toBe(false);
    expect(notices[0].title).not.toContain('fake-crew-notify1');

    // Un seguimiento avisa de nuevo cuando termina, y uno que falla lo dice.
    await followUpTask(owner, task.id, { prompt: 'Now break it [fail]' });
    await runToEnd(task.id);
    expect((await getTask(owner, task.id))?.status).toBe('failed');
    notices = await noticesFor(task.id);
    expect(notices).toHaveLength(2);
    expect(JSON.parse(notices[1].meta)).toMatchObject({ status: 'failed', round: 1 });
    expect(notices[1].title).not.toBe(notices[0].title);
  });

  it('respeta la preferencia: solo fallas, o nunca', async () => {
    const w = await workspaceWithMember('crew-notify-pref-run');
    const owner = crewActorOf(asOwner(w.owner));
    await createConnection(owner, { kind: 'github', token: 'fake-crew-notify3', repos: ['acme/web'] });

    await saveNotifyPref(owner, 'failed');
    const ok = await createTask(owner, { repo: 'acme/web', prompt: 'Add docs' });
    const bad = await createTask(owner, { repo: 'acme/web', prompt: 'Break it [fail]' });
    await runToEnd(ok.id);
    await runToEnd(bad.id);
    expect(await noticesFor(ok.id)).toHaveLength(0);
    expect(await noticesFor(bad.id)).toHaveLength(1);

    await saveNotifyPref(owner, 'off');
    const quiet = await createTask(owner, { repo: 'acme/web', prompt: 'Break it again [fail]' });
    await runToEnd(quiet.id);
    expect(await noticesFor(quiet.id)).toHaveLength(0);
  });

  it('cancelar no avisa; una tarea que no llega a arrancar avisa que falló', async () => {
    const w = await workspaceWithMember('crew-notify-cancel');
    const owner = crewActorOf(asOwner(w.owner));
    await createConnection(owner, { kind: 'github', token: 'fake-crew-notify4', repos: ['acme/web'] });

    const canceled = await createTask(owner, { repo: 'acme/web', prompt: 'Add docs' });
    await startTask(canceled.id);
    await cancelTask(owner, canceled.id);
    await settleTask(canceled.id);
    expect(await noticesFor(canceled.id)).toHaveLength(0);

    // En cola cuando se llega al tope: falla al arrancar y la dueña se entera.
    const queued = await createTask(owner, { repo: 'acme/web', prompt: 'Queued' });
    await saveSpendLimit(owner, '0.01');
    await getDb().prepare('INSERT INTO crew_usage (task_id, round, workspace_id, person_id, agent, cost_micros, created_at) VALUES (?, 0, ?, ?, ?, ?, ?)').run(
      'other-task',
      owner.ws,
      owner.person,
      'claude-code',
      1_000_000,
      new Date().toISOString(),
    );
    await startTask(queued.id);
    expect(await getTask(owner, queued.id)).toMatchObject({ status: 'failed', error: 'spend_limit_reached' });
    const notices = await noticesFor(queued.id);
    expect(notices).toHaveLength(1);
    expect(JSON.parse(notices[0].meta)).toMatchObject({ status: 'failed' });
  });
});
