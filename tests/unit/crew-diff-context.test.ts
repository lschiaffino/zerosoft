import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionUser } from '@/lib/session';
import { createConnection } from '@/lib/fleet/core';
import { createTask, settleTask, startTask, taskBaseFile, updateTask } from '@/lib/crew/core';
import { crewActorOf } from '@/lib/crew/http';
import { parsePatch } from '@/lib/crew/types';
import { diffGaps, expandGap, hiddenCount, openLines, sourceLines, type ContextSource } from '@/lib/crew/diff-context';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({ ...((await orig()) as object), getCurrentUser: async () => session.user }));

// Un archivo de 60 líneas ("l1".."l60"); el diff cambia la 10 y la 50, y agrega una línea después de la 50.
const OLD = Array.from({ length: 60 }, (_, i) => `l${i + 1}`);
const PATCH = [
  'diff --git a/a.ts b/a.ts',
  'index 1..2 100644',
  '--- a/a.ts',
  '+++ b/a.ts',
  '@@ -7,7 +7,7 @@',
  ' l7',
  ' l8',
  ' l9',
  '-l10',
  '+L10',
  ' l11',
  ' l12',
  ' l13',
  '@@ -47,7 +47,8 @@',
  ' l47',
  ' l48',
  ' l49',
  '-l50',
  '+L50',
  '+extra',
  ' l51',
  ' l52',
  ' l53',
  '',
].join('\n');
const NEW = [...OLD.slice(0, 9), 'L10', ...OLD.slice(10, 49), 'L50', 'extra', ...OLD.slice(50)];
const file = parsePatch(PATCH)[0];
const oldSrc: ContextSource = { side: 'old', lines: OLD };
const newSrc: ContextSource = { side: 'new', lines: NEW };

describe('Crew diff: líneas ocultas entre bloques', () => {
  it('encuentra los huecos antes, entre y después de los bloques, con su corrimiento', () => {
    expect(diffGaps(file)).toEqual([
      { index: 0, oldFrom: 1, oldTo: 6, shift: 0 },
      { index: 1, oldFrom: 14, oldTo: 46, shift: 0 },
      { index: 2, oldFrom: 54, oldTo: null, shift: 1 },
    ]);
  });

  it('sin huecos en archivos nuevos, borrados o binarios, ni entre bloques pegados', () => {
    expect(diffGaps({ ...file, status: 'added' })).toEqual([]);
    expect(diffGaps({ ...file, status: 'deleted' })).toEqual([]);
    expect(diffGaps({ ...file, binary: true })).toEqual([]);
    const touching = parsePatch(['diff --git a/b b/b', '--- a/b', '+++ b/b', '@@ -1,2 +1,2 @@', '-a', '+A', ' b', '@@ -3,1 +3,1 @@', '-c', '+C', ''].join('\n'))[0];
    expect(diffGaps(touching).map((g) => g.index)).toEqual([2]);
  });

  it('abre de a 20 desde cada lado y cuenta lo que queda', () => {
    const mid = diffGaps(file)[1];
    expect(hiddenCount(mid, { top: 0, bottom: 0 }, null)).toBe(33);
    const down = expandGap(mid, { top: 0, bottom: 0 }, 'down', oldSrc);
    expect(down).toEqual({ top: 20, bottom: 0 });
    const up = expandGap(mid, down, 'up', oldSrc);
    expect(up).toEqual({ top: 20, bottom: 13 });
    expect(hiddenCount(mid, up, oldSrc)).toBe(0);
    const { top, bottom } = openLines(mid, { top: 2, bottom: 1 }, oldSrc);
    expect(top).toEqual([
      { kind: 'ctx', text: 'l14', oldNo: 14, newNo: 14 },
      { kind: 'ctx', text: 'l15', oldNo: 15, newNo: 15 },
    ]);
    expect(bottom).toEqual([{ kind: 'ctx', text: 'l46', oldNo: 46, newNo: 46 }]);
    // "Todo" abre lo que falta y nunca más de lo que hay.
    expect(expandGap(diffGaps(file)[0], { top: 0, bottom: 0 }, 'all', oldSrc)).toEqual({ top: 6, bottom: 0 });
    expect(openLines(diffGaps(file)[0], { top: 50, bottom: 50 }, oldSrc).top).toHaveLength(6);
  });

  it('el del final se mide al leer el archivo, viejo o nuevo, con la numeración nueva corrida', () => {
    const end = diffGaps(file)[2];
    expect(hiddenCount(end, { top: 0, bottom: 0 }, null)).toBeNull();
    expect(hiddenCount(end, { top: 0, bottom: 0 }, oldSrc)).toBe(7);
    expect(hiddenCount(end, { top: 0, bottom: 0 }, newSrc)).toBe(7);
    const fromOld = openLines(end, { top: 7, bottom: 0 }, oldSrc).top;
    const fromNew = openLines(end, { top: 7, bottom: 0 }, newSrc).top;
    expect(fromOld).toEqual(fromNew);
    expect(fromOld[0]).toEqual({ kind: 'ctx', text: 'l54', oldNo: 54, newNo: 55 });
    expect(fromOld[6]).toEqual({ kind: 'ctx', text: 'l60', oldNo: 60, newNo: 61 });
  });

  it('parte el texto en líneas sin la vacía del final ni los \\r', () => {
    expect(sourceLines('a\r\nb\n')).toEqual(['a', 'b']);
    expect(sourceLines('a\n\n')).toEqual(['a', '']);
  });
});

describe('Crew diff: el archivo del commit base', () => {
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

  it('lo lee quien creó la tarea, solo archivos del diff; compartida u otro workspace, nada', async () => {
    const w = await workspaceWithMember('crew-diff-context');
    const owner = crewActorOf(asOwner(w.owner));
    const member = crewActorOf(asMember(w.owner, w.member));
    const stranger = crewActorOf(asOwner(w.stranger));
    await createConnection(owner, { kind: 'github', token: 'fake-crew-dc1', repos: ['acme/web'] });
    await createConnection(member, { kind: 'github', token: 'fake-crew-dc2', repos: ['acme/web'] });
    const task = await createTask(owner, { repo: 'acme/web', prompt: 'Add a getting started section [docs]' });
    await startTask(task.id);
    await finish(task.id);

    const got = await taskBaseFile(owner, task.id, 'README.md');
    expect(sourceLines(got.text).slice(0, 3)).toEqual(['# Project', '', 'A small example project.']);
    // Un archivo nuevo no tiene versión base; uno fuera del diff o una ruta rara, tampoco.
    await expect(taskBaseFile(owner, task.id, 'docs/setup.md')).rejects.toThrow('not_found');
    await expect(taskBaseFile(owner, task.id, 'package.json')).rejects.toThrow('not_found');
    await expect(taskBaseFile(owner, task.id, '../README.md')).rejects.toThrow('not_found');

    await expect(taskBaseFile(member, task.id, 'README.md')).rejects.toThrow('not_found');
    await updateTask(owner, task.id, { shared: true });
    // Compartida: ve el diff, pero no lee archivos con la cuenta de GitHub de otra persona.
    await expect(taskBaseFile(member, task.id, 'README.md')).rejects.toThrow('not_found');
    await expect(taskBaseFile(stranger, task.id, 'README.md')).rejects.toThrow('not_found');
  });
});
