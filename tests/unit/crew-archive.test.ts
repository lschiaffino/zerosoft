import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionUser } from '@/lib/session';
import { createConnection } from '@/lib/fleet/core';
import { archiveTask, createTask, followUpTask, getTask, listTasks, settleTask, startTask, updateTask } from '@/lib/crew/core';
import { crewActorOf } from '@/lib/crew/http';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';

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

describe('Crew: archivar una tarea', () => {
  it('una terminada se archiva y se desarchiva; sigue en la lista con la fecha, y un seguimiento la desarchiva', async () => {
    const w = await workspaceWithMember('crew-archive');
    const actor = crewActorOf(asOwner(w.owner));
    await createConnection(actor, { kind: 'github', token: 'fake-crew-ar1', repos: ['acme/web'] });
    const task = await createTask(actor, { repo: 'acme/web', prompt: 'Add a getting started section' });
    expect(task.archivedAt).toBeNull();

    // Mientras está en cola o corre, no.
    await expect(archiveTask(actor, task.id, true)).rejects.toThrow('still_running');
    await startTask(task.id);
    await finish(task.id);

    const archived = await archiveTask(actor, task.id, true);
    expect(archived.archivedAt).toEqual(expect.any(String));
    expect((await listTasks(actor)).find((x) => x.id === task.id)?.archivedAt).toBe(archived.archivedAt);
    expect((await getTask(actor, task.id))?.archivedAt).toBe(archived.archivedAt);
    // Archivar dos veces no cambia la fecha (no escribe).
    expect((await archiveTask(actor, task.id, true)).archivedAt).toBe(archived.archivedAt);

    expect((await archiveTask(actor, task.id, false)).archivedAt).toBeNull();

    // Volver a trabajar en una archivada la trae de vuelta a la lista.
    await archiveTask(actor, task.id, true);
    const next = await followUpTask(actor, task.id, { prompt: 'One more thing' });
    expect(next.archivedAt).toBeNull();
  });

  it('sin acceso no archiva nada: ni un compañero que la ve compartida ni otro workspace', async () => {
    const w = await workspaceWithMember('crew-archive-acc');
    const owner = crewActorOf(asOwner(w.owner));
    const teammate = crewActorOf(asMember(w.owner, w.member));
    const stranger = crewActorOf(asOwner(w.stranger));
    await createConnection(owner, { kind: 'github', token: 'fake-crew-ar2', repos: ['acme/web'] });
    await createConnection(teammate, { kind: 'github', token: 'fake-crew-ar3', repos: ['acme/web'] });
    await createConnection(stranger, { kind: 'github', token: 'fake-crew-ar4', repos: ['acme/web'] });
    const task = await createTask(owner, { repo: 'acme/web', prompt: 'Shared one' });
    await startTask(task.id);
    await finish(task.id);
    await updateTask(owner, task.id, { shared: true });

    for (const a of [teammate, stranger]) {
      await expect(archiveTask(a, task.id, true)).rejects.toThrow('not_found');
    }
    expect((await getTask(owner, task.id))?.archivedAt).toBeNull();

    // Archivada por su dueña, quien la ve compartida la ve archivada, y la puede desarchivar solo ella.
    await archiveTask(owner, task.id, true);
    expect((await listTasks(teammate)).find((x) => x.id === task.id)?.archivedAt).toEqual(expect.any(String));
    await expect(archiveTask(teammate, task.id, false)).rejects.toThrow('not_found');
    expect(await getTask(stranger, task.id)).toBeNull();
  });
});
