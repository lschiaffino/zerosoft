import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createConnection } from '@/lib/fleet/core';
import { createTask, searchTasks, updateTask } from '@/lib/crew/core';
import { crewActorOf } from '@/lib/crew/http';
import { taskMatches, type SearchableTask } from '@/lib/crew/task-search';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';

beforeEach(() => {
  vi.stubEnv('FLEET_FAKE', '1');
  vi.stubEnv('CREW_RUNNER_FAKE', '1');
});
afterEach(() => vi.unstubAllEnvs());

const task = (over: Partial<SearchableTask> = {}): SearchableTask => ({
  title: 'Migración de la tabla de pagos',
  repo: 'acme/web',
  branch: 'crew/migracion-de-la-tabla-ab12cd',
  prompt: 'Move the payments table to the new schema and keep Safari login working',
  currentPrompt: 'Move the payments table to the new schema and keep Safari login working',
  prNumber: 123,
  ghIssue: 45,
  ...over,
});

describe('Crew: buscar tareas', () => {
  it('ignora acentos y mayúsculas, en los dos sentidos', () => {
    expect(taskMatches(task(), 'migracion')).toBe(true);
    expect(taskMatches(task(), 'MIGRACIÓN')).toBe(true);
    expect(taskMatches(task({ title: 'Fix the ano field' }), 'año')).toBe(true);
  });

  it('cada palabra en cualquier orden y en cualquier parte, incluido el pedido', () => {
    expect(taskMatches(task(), 'login safari')).toBe(true);
    expect(taskMatches(task(), 'pagos acme')).toBe(true);
    expect(taskMatches(task(), 'pagos stripe')).toBe(false);
    // El último seguimiento también.
    expect(taskMatches(task({ currentPrompt: 'Now add a retry to the webhook' }), 'webhook retry')).toBe(true);
    // Una frase entre comillas va junta.
    expect(taskMatches(task(), '"login safari"')).toBe(false);
    expect(taskMatches(task(), '"safari login"')).toBe(true);
  });

  it('#N es el número del PR o del issue, exacto', () => {
    expect(taskMatches(task(), '#123')).toBe(true);
    expect(taskMatches(task(), '#45')).toBe(true);
    expect(taskMatches(task(), '#12')).toBe(false);
    expect(taskMatches(task(), '#1234')).toBe(false);
    expect(taskMatches(task({ prNumber: null, ghIssue: null }), '#123')).toBe(false);
    expect(taskMatches(task(), '#123 pagos')).toBe(true);
  });

  it('vacío: todas', () => {
    expect(taskMatches(task(), '   ')).toBe(true);
  });

  it('⌘K encuentra por el pedido sin acentos, el título primero, y nunca una tarea ajena sin compartir', async () => {
    const w = await workspaceWithMember('crew-search');
    const owner = crewActorOf(asOwner(w.owner));
    const member = crewActorOf(asMember(w.owner, w.member));
    const stranger = crewActorOf(asOwner(w.stranger));
    await createConnection(owner, { kind: 'github', token: 'fake-crew-search-1', repos: ['acme/web'] });
    await createConnection(member, { kind: 'github', token: 'fake-crew-search-2', repos: ['acme/web'] });
    await createConnection(stranger, { kind: 'github', token: 'fake-crew-search-3', repos: ['acme/web'] });

    const byPrompt = await createTask(owner, { repo: 'acme/web', title: 'Cleanup', prompt: 'Arreglá la migración de pagos' });
    const byTitle = await createTask(owner, { repo: 'acme/web', title: 'Migración de pagos', prompt: 'x' });
    const theirs = await createTask(member, { repo: 'acme/web', title: 'Migración privada', prompt: 'pagos' });

    const found = (await searchTasks(owner, 'migracion pagos')).map((x) => x.id);
    expect(found).toEqual([byTitle.id, byPrompt.id]);

    // No access gets nothing: la tarea del otro no aparece hasta que la comparte.
    expect((await searchTasks(owner, 'privada')).map((x) => x.id)).toEqual([]);
    await updateTask(member, theirs.id, { shared: true });
    expect((await searchTasks(owner, 'privada')).map((x) => x.id)).toEqual([theirs.id]);
    expect((await searchTasks(member, 'cleanup')).map((x) => x.id)).toEqual([]);
    // Otro workspace, nunca.
    expect((await searchTasks(stranger, 'privada')).map((x) => x.id)).toEqual([]);
  });
});
