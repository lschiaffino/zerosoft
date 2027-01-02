import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getDb } from '@/lib/db';
import type { AgentRow } from '@/lib/db';
import { createAgent, getAgentRow, updateAgent } from '@/lib/agents';
import { parseTools } from '@/lib/agents-config';
import { publishAgent } from '@/lib/agents-versions';
import { abResults, startAbTest, stopAbTest } from '@/lib/agents-ab';
import { makeUser } from './helpers';

let saved: string | undefined;
beforeEach(() => {
  saved = process.env.RATE_LIMIT_DISABLED;
  process.env.RATE_LIMIT_DISABLED = 'true';
});
afterEach(() => {
  if (saved === undefined) delete process.env.RATE_LIMIT_DISABLED;
  else process.env.RATE_LIMIT_DISABLED = saved;
});

async function agentWithTest(prefix: string) {
  const owner = await makeUser(prefix);
  const agent = await createAgent(owner.id, owner.id, { name: 'ab promote' });
  expect((await publishAgent(owner.id, agent.id, owner.id)).ok).toBe(true);
  await updateAgent(owner.id, agent.id, { instructions: 'version two rules' }, owner.id);
  expect((await publishAgent(owner.id, agent.id, owner.id)).ok).toBe(true);
  const versions = (await getDb()
    .prepare('SELECT id, number FROM agent_versions WHERE agent_id = ? ORDER BY number')
    .all(agent.id)) as Array<{ id: string; number: number }>;
  const row = (await getAgentRow(owner.id, agent.id)) as AgentRow;
  expect((await startAbTest(row, versions[0].id, 50, owner.id)).ok).toBe(true);
  return { owner, agentId: agent.id, versionB: versions[0] };
}

describe('A/B: promover B que no se puede poner en vivo', () => {
  it('si promover falla, el test sigue corriendo y A sigue en vivo', async () => {
    const { owner, agentId, versionB } = await agentWithTest('abpf');
    // La versión B deja de poder ponerse en vivo (acá, su snapshot ya no se lee).
    await getDb().prepare("UPDATE agent_versions SET snapshot = 'broken' WHERE id = ?").run(versionB.id);
    const row = (await getAgentRow(owner.id, agentId)) as AgentRow;
    expect(await stopAbTest(row, owner.id, true)).toEqual({ ok: false, error: 'not_found' });
    const after = (await getAgentRow(owner.id, agentId)) as AgentRow;
    expect(after.instructions).toBe('version two rules');
    expect(after.ab_test).not.toBeNull();
    expect((await abResults(after)).test?.versionNumber).toBe(versionB.number);
    const stops = (await getDb()
      .prepare("SELECT COUNT(*) AS c FROM agent_changes WHERE agent_id = ? AND kind = 'ab_stopped'")
      .get(agentId)) as { c: number };
    expect(Number(stops.c)).toBe(0);
  });

  it('B apunta a un proyecto de Track que se borró durante el test: promover falla y el test sigue', async () => {
    const owner = await makeUser('abptr');
    const project = crypto.randomUUID();
    await getDb().prepare('INSERT INTO track_projects (id, owner_id, name, slug) VALUES (?, ?, ?, ?)').run(project, owner.id, 'Core', project);
    const agent = await createAgent(owner.id, owner.id, { name: 'ab track' });
    let row = (await getAgentRow(owner.id, agent.id)) as AgentRow;
    const withProject = { ...parseTools(row.tools), trackProjectId: project };
    expect((await updateAgent(owner.id, agent.id, { tools: withProject }, owner.id)).ok).toBe(true);
    expect((await publishAgent(owner.id, agent.id, owner.id)).ok).toBe(true);
    expect((await updateAgent(owner.id, agent.id, { tools: { ...withProject, trackProjectId: null }, instructions: 'a rules' }, owner.id)).ok).toBe(true);
    expect((await publishAgent(owner.id, agent.id, owner.id)).ok).toBe(true);
    const v1 = (await getDb().prepare('SELECT id FROM agent_versions WHERE agent_id = ? AND number = 1').get(agent.id)) as { id: string };
    row = (await getAgentRow(owner.id, agent.id)) as AgentRow;
    expect((await startAbTest(row, v1.id, 30, owner.id)).ok).toBe(true);
    await getDb().prepare('DELETE FROM track_projects WHERE id = ?').run(project);
    row = (await getAgentRow(owner.id, agent.id)) as AgentRow;
    expect(await stopAbTest(row, owner.id, true)).toEqual({ ok: false, error: 'invalid_project' });
    row = (await getAgentRow(owner.id, agent.id)) as AgentRow;
    expect(row.instructions).toBe('a rules');
    expect((await abResults(row)).test?.percent).toBe(30);
    // Parar sin promover sigue andando.
    expect((await stopAbTest(row, owner.id, false)).ok).toBe(true);
    expect(((await getAgentRow(owner.id, agent.id)) as AgentRow).ab_test).toBeNull();
  });

  it('promover bien deja B en vivo y termina el test; parar sin promover deja A', async () => {
    const a = await agentWithTest('abpok');
    let row = (await getAgentRow(a.owner.id, a.agentId)) as AgentRow;
    expect((await stopAbTest(row, a.owner.id, true)).ok).toBe(true);
    row = (await getAgentRow(a.owner.id, a.agentId)) as AgentRow;
    expect(row.ab_test).toBeNull();
    expect(row.instructions).toBe('');

    const b = await agentWithTest('abpno');
    row = (await getAgentRow(b.owner.id, b.agentId)) as AgentRow;
    expect((await stopAbTest(row, b.owner.id, false)).ok).toBe(true);
    row = (await getAgentRow(b.owner.id, b.agentId)) as AgentRow;
    expect(row.ab_test).toBeNull();
    expect(row.instructions).toBe('version two rules');
  });
});
