import { afterEach, describe, expect, it } from 'vitest';
import { MockLanguageModelV4 } from 'ai/test';
import { getDb } from '@/lib/db';
import type { AgentRow } from '@/lib/db';
import { setAiModelOverride } from '@/lib/ai';
import { createAgent, getAgentRow, sendAgentMessage, updateAgent } from '@/lib/agents';
import type { AgentUpdatePayload } from '@/lib/agents-config';
import { fakeAgentStep } from '@/lib/agents-ai';
import { makeUser } from './helpers';
import { failingModel } from './ai-mock';

afterEach(() => setAiModelOverride(null));

function creditsModel() {
  return new MockLanguageModelV4({
    modelId: 'no-credits',
    doGenerate: async () => {
      throw Object.assign(new Error('Insufficient credits'), { name: 'GatewayInsufficientCreditsError', statusCode: 402 });
    },
  });
}

const tools = (enabled: NonNullable<AgentUpdatePayload['tools']>['enabled']): AgentUpdatePayload['tools'] => ({
  enabled,
  calEventTypeId: null,
  calDays: 7,
  trackProjectId: null,
  flowIds: [],
  robotIds: [],
  docsPageIds: [],
  docsActorId: null,
  httpAllowedDomains: [],
  requireApproval: [],
  codeFunctions: [],
});

// Sin derivación (los agentes nuevos la traen activa).
async function setupAgent(label: string, patch: AgentUpdatePayload = { tools: tools([]) }) {
  const owner = await makeUser(label);
  const created = await createAgent(owner.id, owner.id, { name: `${label} agent` });
  const res = await updateAgent(owner.id, created.id, { publicHandle: `${label}-${crypto.randomUUID().slice(0, 8)}`, ...patch });
  if (!res.ok) throw new Error(res.error);
  return { owner, agent: (await getAgentRow(owner.id, created.id)) as AgentRow };
}

async function failureNotices(userId: string) {
  return (await getDb()
    .prepare("SELECT title, body, href, read_at FROM notifications WHERE user_id = ? AND source_type = 'agent_public_failure'")
    .all(userId)) as Array<{ title: string; body: string; href: string; read_at: string | null }>;
}

describe('Agents: el modelo falla en la página pública y el agente no deriva', () => {
  it('avisa al dueño una vez con la causa, y otra vez solo después de que lo leyó', async () => {
    const { owner, agent } = await setupAgent('pubfail');
    setAiModelOverride(creditsModel());
    await expect(sendAgentMessage({ agent, channel: 'public', visitorKey: 'a'.repeat(20), text: 'hi' })).rejects.toThrow();
    await expect(sendAgentMessage({ agent, channel: 'public', visitorKey: 'b'.repeat(20), text: 'hello?' })).rejects.toThrow();

    const notices = await failureNotices(owner.id);
    expect(notices).toHaveLength(1);
    expect(notices[0].title).toContain(agent.name);
    expect(notices[0].body).toMatch(/credits/i);
    expect(notices[0].href).toContain(`/app/agents/${agent.id}?tab=conversations&c=`);

    await getDb().prepare("UPDATE notifications SET read_at = ? WHERE user_id = ? AND source_type = 'agent_public_failure'").run(new Date().toISOString(), owner.id);
    setAiModelOverride(failingModel());
    await expect(sendAgentMessage({ agent, channel: 'public', visitorKey: 'c'.repeat(20), text: 'anyone?' })).rejects.toThrow();
    const after = await failureNotices(owner.id);
    expect(after).toHaveLength(2);
    expect(after.find((n) => !n.read_at)?.body).toMatch(/Hand off to a human/);
  });

  it('con derivación activa no manda este aviso (el de derivación ya avisa)', async () => {
    const { owner, agent } = await setupAgent('pubfail-ho', { tools: tools(['handoff_to_human']) });
    setAiModelOverride(creditsModel());
    const res = await sendAgentMessage({ agent, channel: 'public', visitorKey: 'd'.repeat(20), text: 'hi' });
    expect(res.result.handoff).toBe(true);
    expect(await failureNotices(owner.id)).toHaveLength(0);
  });

  it('el playground y la API devuelven el error sin avisar (quien prueba ya lo ve)', async () => {
    const { owner, agent } = await setupAgent('pubfail-pg');
    setAiModelOverride(creditsModel());
    await expect(sendAgentMessage({ agent, channel: 'playground', text: 'hi' })).rejects.toThrow();
    await expect(sendAgentMessage({ agent, channel: 'api', text: 'hi' })).rejects.toThrow();
    expect(await failureNotices(owner.id)).toHaveLength(0);
  });
});

describe('modelo falso de e2e: /fail', () => {
  const info = (text: string) => ({ userTexts: [text], toolResults: [], system: '' }) as unknown as Parameters<typeof fakeAgentStep>[0];
  it('imita al Gateway sin créditos y con key inválida', () => {
    expect(() => fakeAgentStep(info('/fail credits'))).toThrow(expect.objectContaining({ statusCode: 402 }));
    expect(() => fakeAgentStep(info('/fail auth'))).toThrow(expect.objectContaining({ statusCode: 401 }));
    expect(fakeAgentStep(info('hello'))).not.toBeUndefined();
  });
});
