import { describe, expect, it } from 'vitest';
import { buildAgentInstructions, createAgent, getAgentRow, toAgentDto, updateAgent } from '@/lib/agents';
import { AGENT_TONES, AGENT_TONE_RULES, agentUpdateSchema } from '@/lib/agents-config';
import type { AgentRow } from '@/lib/db';
import { makeUser } from './helpers';

describe('tono de voz del agente', () => {
  it('cada tono tiene su regla y solo "default" no agrega nada', () => {
    for (const k of AGENT_TONES) expect(Boolean(AGENT_TONE_RULES[k])).toBe(k !== 'default');
  });

  it('rechaza un tono que no existe', () => {
    expect(agentUpdateSchema.safeParse({ settings: { tone: 'sarcastic' } }).success).toBe(false);
    expect(agentUpdateSchema.safeParse({ settings: { tone: 'friendly' } }).success).toBe(true);
  });

  it('se guarda y entra al prompt; sin tono no entra ninguna regla', async () => {
    const owner = await makeUser('tone');
    const created = await createAgent(owner.id, owner.id, { name: 'Tono' });
    const before = (await getAgentRow(owner.id, created.id)) as AgentRow;
    expect(buildAgentInstructions(toAgentDto(before), 'api', [])).not.toContain('Tone:');

    const dto = toAgentDto(before);
    const res = await updateAgent(owner.id, created.id, agentUpdateSchema.parse({ settings: { ...dto.settings, tone: 'direct' } }));
    expect(res.ok).toBe(true);
    const after = toAgentDto((await getAgentRow(owner.id, created.id)) as AgentRow);
    expect(after.settings.tone).toBe('direct');
    expect(buildAgentInstructions(after, 'api', [])).toContain(AGENT_TONE_RULES.direct);
  });
});
