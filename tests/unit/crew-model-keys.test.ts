import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import { createConnection } from '@/lib/fleet/core';
import { cleanModelKey, keyHint } from '@/lib/crew/types';
import { keySourceFor, knownSecrets, runnerState } from '@/lib/crew/runner';
import { deleteModelKey, listModelKeys, saveModelKey, workspaceModelKeys } from '@/lib/crew/keys';
import { createTask, getTask, settleTask, startTask } from '@/lib/crew/core';
import { crewActorOf } from '@/lib/crew/http';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';

const ANT = 'sk-ant-api03-workspace-key-abcd1234';
const OAI = 'sk-proj-workspace-openai-key-wxyz9876';

beforeEach(() => {
  vi.stubEnv('FLEET_FAKE', '1');
  vi.stubEnv('CREW_RUNNER_FAKE', '1');
});
afterEach(() => vi.unstubAllEnvs());

describe('Crew: forma de la clave del modelo', () => {
  it('acepta las de cada proveedor y nada más', () => {
    expect(cleanModelKey('anthropic', `  ${ANT}\n`)).toBe(ANT);
    expect(cleanModelKey('anthropic', OAI)).toBeNull();
    expect(cleanModelKey('openai', OAI)).toBe(OAI);
    expect(cleanModelKey('openai', ANT)).toBeNull();
    expect(cleanModelKey('openai', 'sk-short')).toBeNull();
    expect(cleanModelKey('openai', 'sk-has space inside the key 123')).toBeNull();
    expect(cleanModelKey('openai', `sk-${'a'.repeat(400)}`)).toBeNull();
    expect(cleanModelKey('anthropic', 42)).toBeNull();
    expect(keyHint(ANT)).toBe('1234');
  });
});

describe('Crew: corredor con la clave del workspace', () => {
  it('la del workspace gana a la del servidor y alcanza sin la del servidor; nunca sale en el estado', () => {
    vi.stubEnv('CREW_RUNNER_FAKE', '');
    vi.stubEnv('VERCEL', '1');
    vi.stubEnv('CREW_ANTHROPIC_API_KEY', '');
    vi.stubEnv('CREW_OPENAI_API_KEY', '');
    vi.stubEnv('CREW_GEMINI_API_KEY', '');
    expect(runnerState().missing).toEqual(['agent_key']);
    const own = runnerState({ openai: OAI });
    expect(own).toEqual({ ready: true, fake: false, missing: [], agents: ['codex'], workspaceKeys: ['openai'] });
    expect(JSON.stringify(own)).not.toContain(OAI);
    expect(keySourceFor('codex', { openai: OAI })).toBe('workspace');
    expect(keySourceFor('claude-code', { openai: OAI })).toBe('');
    vi.stubEnv('CREW_ANTHROPIC_API_KEY', 'sk-ant-server-key-0000000000');
    expect(keySourceFor('claude-code', { openai: OAI })).toBe('server');
    expect(keySourceFor('claude-code', { anthropic: ANT })).toBe('workspace');
    expect(knownSecrets([], { anthropic: ANT, openai: OAI })).toEqual(expect.arrayContaining([ANT, OAI, 'sk-ant-server-key-0000000000']));
  });
});

describe('Crew: claves del workspace', () => {
  it('solo dueñas y admins la guardan; se guarda cifrada; el resto ve si hay y sus últimos 4; otro workspace no', async () => {
    const w = await workspaceWithMember('crew-keys');
    const owner = crewActorOf(asOwner(w.owner));
    const member = crewActorOf(asMember(w.owner, w.member));

    await expect(saveModelKey(member, 'anthropic', ANT)).rejects.toThrow('forbidden');
    await expect(deleteModelKey(member, 'anthropic')).rejects.toThrow('forbidden');
    await expect(saveModelKey(owner, 'anthropic', OAI)).rejects.toThrow('invalid_key');

    const saved = await saveModelKey(owner, 'anthropic', ANT);
    expect(saved).toMatchObject({ provider: 'anthropic', set: true, hint: '1234' });
    expect(JSON.stringify(saved)).not.toContain(ANT);
    const row = (await getDb().prepare('SELECT secret FROM crew_model_keys WHERE workspace_id = ?').get(w.owner.id)) as { secret: string };
    expect(row.secret).not.toContain(ANT);
    expect(await workspaceModelKeys(w.owner.id)).toEqual({ anthropic: ANT });

    const seen = await listModelKeys(member);
    expect(seen.canEdit).toBe(false);
    expect(seen.keys).toEqual([
      expect.objectContaining({ provider: 'anthropic', set: true, hint: '1234' }),
      expect.objectContaining({ provider: 'openai', set: false, hint: '' }),
      expect.objectContaining({ provider: 'google', set: false, hint: '' }),
    ]);
    expect(JSON.stringify(seen)).not.toContain(ANT);

    const other = await workspaceWithMember('crew-keys-other');
    expect(await workspaceModelKeys(other.owner.id)).toEqual({});

    // Reemplazar y borrar.
    await saveModelKey(owner, 'anthropic', 'sk-ant-api03-another-key-5678zzzz');
    expect((await listModelKeys(owner)).keys[0].hint).toBe('zzzz');
    expect(await deleteModelKey(owner, 'anthropic')).toMatchObject({ set: false });
    expect(await workspaceModelKeys(w.owner.id)).toEqual({});
  });

  it('una tarea que arranca con la clave del workspace lo guarda y lo dice; sin clave, la del servidor', async () => {
    const w = await workspaceWithMember('crew-keys-run');
    const owner = crewActorOf(asOwner(w.owner));
    await createConnection(owner, { kind: 'github', token: 'fake-crew-keys1', repos: ['acme/web'] });
    await saveModelKey(owner, 'anthropic', ANT);

    const task = await createTask(owner, { repo: 'acme/web', prompt: 'Add docs' });
    await startTask(task.id);
    expect((await getTask(owner, task.id))?.keySource).toBe('workspace');
    for (let i = 0; i < 40 && !(await settleTask(task.id)); i += 1) await new Promise((r) => setTimeout(r, 150));
    const done = await getTask(owner, task.id);
    expect(done?.status).toBe('done');
    expect(done?.log).toContain("workspace's model key");
    expect(done?.log).not.toContain(ANT);

    await deleteModelKey(owner, 'anthropic');
    const second = await createTask(owner, { repo: 'acme/web', prompt: 'Add more docs' });
    await startTask(second.id);
    expect((await getTask(owner, second.id))?.keySource).not.toBe('workspace');
  });
});
