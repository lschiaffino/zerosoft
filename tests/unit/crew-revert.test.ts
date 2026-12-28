import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionUser } from '@/lib/session';
import { getDb } from '@/lib/db';
import { createConnection } from '@/lib/fleet/core';
import { createTask, followUpTask, getDiff, getTask, openTaskPr, settleTask, startTask } from '@/lib/crew/core';
import { crewActorOf } from '@/lib/crew/http';
import { asOwner, workspaceWithMember } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({ ...((await orig()) as object), getCurrentUser: async () => session.user }));

/** Corredor de prueba (sin VM ni modelo) y GitHub falso de Fleet: nada sale a internet. */
beforeEach(() => {
  vi.stubEnv('FLEET_FAKE', '1');
  vi.stubEnv('CREW_RUNNER_FAKE', '1');
});
afterEach(() => vi.unstubAllEnvs());

async function finish(id: string) {
  for (let i = 0; i < 40; i += 1) {
    if (await settleTask(id)) return;
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error('no terminó');
}

async function savedFiles(id: string): Promise<unknown[]> {
  const row = (await getDb().prepare('SELECT files FROM crew_task_results WHERE task_id = ?').get(id)) as { files: string } | undefined;
  return JSON.parse(row?.files ?? '[]') as unknown[];
}

/**
 * Un seguimiento que deshace todo termina sin cambios. Antes, lo guardado de la ronda anterior quedaba: el diff seguía
 * mostrando lo deshecho, el seguimiento siguiente lo volvía a poner en el árbol y abrir el PR lo subía.
 */
describe('Crew: un seguimiento que deshace todos los cambios', () => {
  it('deja la tarea sin cambios guardados, sin diff y sin nada que subir', async () => {
    const w = await workspaceWithMember('crew-revert');
    const actor = crewActorOf(asOwner(w.owner));
    await createConnection(actor, { kind: 'github', token: 'fake-crew-rv1', repos: ['acme/web'] });
    const task = await createTask(actor, { repo: 'acme/web', prompt: 'Add a getting started section' });
    await startTask(task.id);
    await finish(task.id);
    expect(await savedFiles(task.id)).toHaveLength(1);

    await followUpTask(actor, task.id, { prompt: 'Undo all of that [revert]' });
    await startTask(task.id);
    await finish(task.id);
    expect(await getTask(actor, task.id)).toMatchObject({ status: 'done', round: 1, filesChanged: 0, additions: 0 });
    expect(await getDiff(actor, task.id)).toMatchObject({ patch: '', files: [] });
    // El seguimiento siguiente no restaura lo deshecho, y no hay PR que abrir.
    expect(await savedFiles(task.id)).toEqual([]);
    await expect(openTaskPr(actor, task.id)).rejects.toThrow('no_changes');
  });

  it('una ronda que no llegó a juntar los cambios no borra los de las rondas anteriores', async () => {
    const w = await workspaceWithMember('crew-revert-keep');
    const actor = crewActorOf(asOwner(w.owner));
    await createConnection(actor, { kind: 'github', token: 'fake-crew-rv2', repos: ['acme/web'] });
    const task = await createTask(actor, { repo: 'acme/web', prompt: 'Add a getting started section' });
    await startTask(task.id);
    await finish(task.id);
    const before = await getTask(actor, task.id);

    // El corredor de prueba no deja result.json cuando la ronda falla (como una instalación del agente que falló).
    await followUpTask(actor, task.id, { prompt: 'Break it [fail]' });
    await startTask(task.id);
    await finish(task.id);
    expect(await getTask(actor, task.id)).toMatchObject({ status: 'failed', round: 1, filesChanged: before!.filesChanged, additions: before!.additions });
    expect(await savedFiles(task.id)).toHaveLength(1);
    expect((await getDiff(actor, task.id)).patch).toContain('Getting started');
  });
});
