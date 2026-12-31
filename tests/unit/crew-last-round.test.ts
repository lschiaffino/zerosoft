import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionUser } from '@/lib/session';
import { getDb } from '@/lib/db';
import { createConnection } from '@/lib/fleet/core';
import { createTask, followUpTask, getDiff, settleTask, startTask, updateTask } from '@/lib/crew/core';
import { crewActorOf } from '@/lib/crew/http';
import { FAKE_DOCS_PATCH, fakePatch } from '@/lib/crew/runner';
import { lastRound, type StoredResult } from '@/lib/crew/last-round';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({ ...((await orig()) as object), getCurrentUser: async () => session.user }));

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

const file = (path: string, body: string[], header: string[] = ['index 1..2 100644', `--- a/${path}`, `+++ b/${path}`]) =>
  [`diff --git a/${path} b/${path}`, ...header, `@@ -1,1 +1,${body.length + 1} @@`, ' # x', ...body.map((l) => `+${l}`), ''].join('\n');

const stored = (over: Partial<StoredResult>): StoredResult => ({ patch: '', patch_truncated: 0, prev_patch: '', prev_truncated: 0, patch_round: 1, ...over });

describe('Crew última ronda: comparación', () => {
  const a1 = file('a.ts', ['one']);
  const a2 = file('a.ts', ['one', 'two']);
  const b = file('b.ts', ['bee']);
  const c = file('c.ts', ['sea']);

  it('lista lo agregado y lo cambiado, no lo que quedó igual, en el orden del diff', () => {
    expect(lastRound(stored({ prev_patch: a1 + b, patch: a2 + b + c }), 1)).toEqual({ round: 1, changed: ['a.ts', 'c.ts'], reverted: [] });
    expect(lastRound(stored({ prev_patch: a1 + b, patch: a1 + b }), 1)).toEqual({ round: 1, changed: [], reverted: [] });
  });

  it('cuenta lo que volvió a como estaba en la rama base', () => {
    expect(lastRound(stored({ prev_patch: a1 + b, patch: a1 }), 1)).toEqual({ round: 1, changed: [], reverted: ['b.ts'] });
  });

  it('un archivo renombrado en la ronda no cuenta su ruta vieja como devuelta', () => {
    const renamed = ['diff --git a/a.ts b/z.ts', 'similarity index 90%', 'rename from a.ts', 'rename to z.ts', '--- a/a.ts', '+++ b/z.ts', '@@ -1,1 +1,2 @@', ' # x', '+one', ''].join('\n');
    expect(lastRound(stored({ prev_patch: a1, patch: renamed }), 1)).toEqual({ round: 1, changed: ['z.ts'], reverted: [] });
  });

  it('no aplica sin seguimientos, con filas viejas, con un resultado de otra ronda o con un patch cortado', () => {
    expect(lastRound(null, 1)).toBeNull();
    expect(lastRound(stored({ patch: a1, patch_round: 0 }), 0)).toBeNull();
    expect(lastRound(stored({ patch: a1, patch_round: null, prev_patch: null }), 2)).toBeNull();
    expect(lastRound(stored({ patch: a1, prev_patch: null }), 1)).toBeNull();
    // La ronda 2 no dejó resultado: lo guardado es de la 1.
    expect(lastRound(stored({ patch: a2, prev_patch: a1, patch_round: 1 }), 2)).toBeNull();
    expect(lastRound(stored({ patch: a2, prev_patch: a1, patch_truncated: 1 }), 1)).toBeNull();
    expect(lastRound(stored({ patch: a2, prev_patch: a1, prev_truncated: 1 }), 1)).toBeNull();
  });
});

describe('Crew última ronda: lo guarda el cierre de cada ronda', () => {
  it('un seguimiento que cambia uno de dos archivos muestra solo ese, y otra ronda que saca uno lo cuenta como devuelto', async () => {
    const w = await workspaceWithMember('crew-last-round');
    const actor = crewActorOf(asOwner(w.owner));
    await createConnection(actor, { kind: 'github', token: 'fake-crew-lr1', repos: ['acme/web'] });
    const task = await createTask(actor, { repo: 'acme/web', prompt: 'Add a getting started section [docs]' });
    await startTask(task.id);
    await finish(task.id);
    const first = await getDiff(actor, task.id);
    expect(first.files.map((f) => f.path)).toEqual(['README.md', 'docs/setup.md']);
    expect(first.lastRound).toBeNull();

    await followUpTask(actor, task.id, { prompt: 'Mention the tests too [docs]' });
    // Mientras corre la ronda nueva no hay "última ronda" (lo guardado es de la anterior).
    expect((await getDiff(actor, task.id)).lastRound).toBeNull();
    await startTask(task.id);
    await finish(task.id);
    const second = await getDiff(actor, task.id);
    expect(second.patch).toBe(`${fakePatch(1)}${FAKE_DOCS_PATCH}`);
    expect(second.lastRound).toEqual({ round: 1, changed: ['README.md'], reverted: [] });

    // Cerrar dos veces la misma ronda no pisa lo de antes.
    await getDb().prepare("UPDATE crew_tasks SET status = 'running' WHERE id = ?").run(task.id);
    await finish(task.id);
    expect((await getDiff(actor, task.id)).lastRound).toEqual({ round: 1, changed: ['README.md'], reverted: [] });

    await followUpTask(actor, task.id, { prompt: 'Drop the setup page' });
    await startTask(task.id);
    await finish(task.id);
    expect((await getDiff(actor, task.id)).lastRound).toEqual({ round: 2, changed: ['README.md'], reverted: ['docs/setup.md'] });
  });

  it('quien la ve compartida ve lo mismo; sin acceso, nada', async () => {
    const w = await workspaceWithMember('crew-last-round-share');
    const owner = crewActorOf(asOwner(w.owner));
    const member = crewActorOf(asMember(w.owner, w.member));
    const stranger = crewActorOf(asOwner(w.stranger));
    await createConnection(owner, { kind: 'github', token: 'fake-crew-lr2', repos: ['acme/web'] });
    await createConnection(member, { kind: 'github', token: 'fake-crew-lr3', repos: ['acme/web'] });
    const task = await createTask(owner, { repo: 'acme/web', prompt: 'Add a getting started section [docs]' });
    await startTask(task.id);
    await finish(task.id);
    await followUpTask(owner, task.id, { prompt: 'Mention the tests too [docs]' });
    await startTask(task.id);
    await finish(task.id);

    // Privada: la otra persona del workspace no la ve.
    await expect(getDiff(member, task.id)).rejects.toThrow('not_found');
    await updateTask(owner, task.id, { shared: true });
    expect((await getDiff(member, task.id)).lastRound).toEqual({ round: 1, changed: ['README.md'], reverted: [] });
    // Otro workspace: nada.
    await expect(getDiff(stranger, task.id)).rejects.toThrow('not_found');
  });
});
