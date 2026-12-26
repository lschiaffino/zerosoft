import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SessionUser } from '@/lib/session';
import { getDb } from '@/lib/db';
import { createConnection } from '@/lib/fleet/core';
import { CREW_MODEL_CHOICES, modelFor, parseTurns } from '@/lib/crew/types';
import { runScript } from '@/lib/crew/runner-scripts';
import { createTask, followUpTask, getTask, settleTask, startTask } from '@/lib/crew/core';
import { crewActorOf } from '@/lib/crew/http';
import { asOwner, workspaceWithMember } from './access-helpers';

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

describe('Crew modelo por tarea: reglas puras', () => {
  it('solo vale un modelo de la lista de ese agente', () => {
    expect(modelFor('claude-code', 'opus')).toBe('opus');
    expect(modelFor('claude-code', 'high')).toBe('');
    expect(modelFor('codex', 'high')).toBe('high');
    expect(modelFor('codex', 'sonnet')).toBe('');
    expect(modelFor('claude-code', 'opus; rm -rf /')).toBe('');
    expect(modelFor('claude-code', undefined)).toBe('');
  });

  it('run.sh pasa el modelo a Claude Code y el razonamiento a Codex, y nada que no esté en la lista', () => {
    const claude = runScript('claude-code', null, 'haiku');
    expect(claude).toContain('--verbose --model haiku');
    expect(claude).toContain('echo "▸ Model: haiku"');
    const codex = runScript('codex', null, 'low');
    expect(codex).toContain('codex exec --full-auto --skip-git-repo-check -c model_reasoning_effort=low "$(cat');
    expect(codex).toContain('echo "▸ Reasoning effort: low"');
    for (const bad of ['', 'gpt-$(id)', 'high']) {
      const s = runScript('claude-code', 1.5, bad);
      expect(s).not.toContain('--model');
      expect(s).toContain('--max-budget-usd 1.50');
    }
    expect(runScript('codex', null, 'opus')).not.toContain('model_reasoning_effort');
    const dir = mkdtempSync(join(tmpdir(), 'crew-model-'));
    for (const agent of ['claude-code', 'codex', 'gemini'] as const) {
      for (const m of CREW_MODEL_CHOICES[agent]) {
        const file = join(dir, `run-${agent}-${m}.sh`);
        writeFileSync(file, runScript(agent, 2, m));
        execFileSync('bash', ['-n', file]);
      }
    }
  });

  it('las rondas guardadas conservan su modelo y descartan uno que no existe', () => {
    const turns = parseTurns(JSON.stringify([{ prompt: 'a', status: 'done', model: 'opus' }, { prompt: 'b', status: 'done', model: 'gpt-x' }, { prompt: 'c', status: 'done' }]));
    expect(turns.map((x) => x.model)).toEqual(['opus', undefined, undefined]);
  });
});

describe('Crew modelo por tarea: tareas', () => {
  it('se elige al crear, corre con él, se cambia en un seguimiento y cada ronda recuerda el suyo', async () => {
    const w = await workspaceWithMember('crew-model');
    const actor = crewActorOf(asOwner(w.owner));
    await createConnection(actor, { kind: 'github', token: 'fake-crew-m1', repos: ['acme/web'] });
    await expect(createTask(actor, { repo: 'acme/web', prompt: 'x', model: 'high' })).rejects.toThrow('model_not_available');
    await expect(createTask(actor, { repo: 'acme/web', prompt: 'x', agent: 'codex', model: 'opus' })).rejects.toThrow('model_not_available');

    const task = await createTask(actor, { repo: 'acme/web', prompt: 'Add a getting started section', model: 'haiku' });
    expect(task.model).toBe('haiku');
    await startTask(task.id);
    await finish(task.id);
    const done = await getTask(actor, task.id);
    expect(done?.log).toContain('▸ Model: haiku');

    // Sin modelo, el seguimiento sigue con el de antes.
    const same = await followUpTask(actor, task.id, { prompt: 'More' });
    expect(same.model).toBe('haiku');
    expect(same.turns[0].model).toBe('haiku');
    await startTask(task.id);
    await finish(task.id);

    // Cambiarlo vale desde esa ronda; uno de otro agente no se acepta y no cambia nada.
    await expect(followUpTask(actor, task.id, { prompt: 'Again', model: 'medium' })).rejects.toThrow('model_not_available');
    const opus = await followUpTask(actor, task.id, { prompt: 'Again', model: 'opus' });
    expect(opus).toMatchObject({ model: 'opus', round: 2 });
    expect(opus.turns.map((x) => x.model)).toEqual(['haiku', 'haiku']);
    await startTask(task.id);
    await finish(task.id);
    expect((await getTask(actor, task.id))?.log).toContain('▸ Model: opus');

    // '' vuelve al del agente.
    const plain = await followUpTask(actor, task.id, { prompt: 'Last', model: '' });
    expect(plain.model).toBe('');
    const row = (await getDb().prepare('SELECT model FROM crew_tasks WHERE id = ?').get(task.id)) as { model: string };
    expect(row.model).toBe('');
    // Tres rondas del corredor de prueba (~2,5 s cada una).
  }, 60_000);

  it('Codex guarda el nivel de razonamiento', async () => {
    const w = await workspaceWithMember('crew-model-codex');
    const actor = crewActorOf(asOwner(w.owner));
    await createConnection(actor, { kind: 'github', token: 'fake-crew-m2', repos: ['acme/web'] });
    const task = await createTask(actor, { repo: 'acme/web', prompt: 'Fix it', agent: 'codex', model: 'high' });
    expect(task).toMatchObject({ agent: 'codex', model: 'high' });
    await startTask(task.id);
    await finish(task.id);
    expect((await getTask(actor, task.id))?.log).toContain('▸ Reasoning effort: high');
  }, 30_000);
});
