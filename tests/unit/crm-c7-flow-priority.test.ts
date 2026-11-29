/**
 * CRM C7: un paso "Actualizar registro" de Flow con la prioridad vacía (una
 * variable sin valor) no la borra: el deal sigue con la que tenía. Lo mismo
 * para cualquier escritura de un deal con prioridad '' (automatizaciones,
 * syncs). Con un valor, se guarda como siempre. Datos inventados.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDeal, createPipeline, createStage, getDeal, updateDeal } from '@/lib/crm';
import { createFlow, getRunWithSteps } from '@/lib/flow';
import { runFlowNow } from '@/lib/flow-http';
import type { FlowGraph } from '@/lib/flow-schema';
import { addOption } from '@/lib/crm-property-options';
import { makeUser } from './helpers';

vi.mock('@/lib/session', () => ({ getCurrentUser: async () => null }));

beforeEach(() => {
  vi.stubEnv('RATE_LIMIT_DISABLED', 'true');
  vi.stubEnv('FLOW_WORKER_KICK', 'false');
});

afterEach(() => {
  vi.unstubAllEnvs();
});

type RunDetail = NonNullable<Awaited<ReturnType<typeof getRunWithSteps>>>;

const node = (id: string, type: string, config: Record<string, unknown> = {}) => ({ id, type, position: { x: 0, y: 0 }, config }) as FlowGraph['nodes'][number];

async function dealWith(ws: string, priority: string) {
  const p = await createPipeline(ws, 'Sales');
  const stage = (await createStage(ws, p.id, { name: 'Intro' }))!;
  const res = await createDeal(ws, { pipelineId: p.id, stageId: stage.id, name: 'Acme', amount: 10, priority });
  if (!res.ok) throw new Error(res.reason);
  return res.deal;
}

async function runUpdate(ws: string, dealId: string, fields: Array<{ key: string; value: string }>) {
  const res = await createFlow(ws, ws, {
    name: `prio ${Math.random().toString(36).slice(2, 7)}`,
    graph: {
      nodes: [node('t', 'trigger.manual', { sample: JSON.stringify({ deal: dealId }) }), node('d', 'app.crm_update', { entity: 'deal', recordId: '{{trigger.deal}}', fields })],
      edges: [{ id: 't-d', source: 't', target: 'd', sourceHandle: null }],
    },
  });
  if (!res.ok) throw new Error(res.error);
  const run = await runFlowNow(ws, res.flow.id, undefined);
  const detail = (run.ok ? run.run : null) as RunDetail | null;
  return { status: detail?.status, output: detail?.steps.find((s) => s.nodeId === 'd')?.output as Record<string, unknown> | undefined };
}

describe('Flow: actualizar un deal con la prioridad vacía', () => {
  it('una prioridad vacía (una variable sin valor) deja la que tenía; el resto de los campos se guarda', async () => {
    const owner = await makeUser('c7-flow-prio');
    const ws = owner.id;
    const deal = await dealWith(ws, 'high');

    const only = await runUpdate(ws, deal.id, [{ key: 'priority', value: '{{trigger.missing}}' }]);
    expect(only.status).toBe('success');
    expect(only.output).toMatchObject({ changed: [], unchanged: ['priority'], record: { priority: 'high' } });

    const mixed = await runUpdate(ws, deal.id, [
      { key: 'priority', value: '  ' },
      { key: 'name', value: 'Acme renewal' },
    ]);
    expect(mixed.status).toBe('success');
    expect(mixed.output).toMatchObject({ changed: ['name'], record: { priority: 'high', name: 'Acme renewal' } });
  });

  it('con un valor se guarda por clave o nombre, también una propia', async () => {
    const owner = await makeUser('c7-flow-prio-set');
    const ws = owner.id;
    const urgent = await addOption(ws, 'priority', 'Urgent');
    const deal = await dealWith(ws, 'low');
    expect((await runUpdate(ws, deal.id, [{ key: 'priority', value: 'Urgent' }])).output).toMatchObject({ changed: ['priority'], record: { priority: urgent.value } });
    expect((await runUpdate(ws, deal.id, [{ key: 'priority', value: 'medium' }])).output).toMatchObject({ record: { priority: 'medium' } });
    // Una que no existe sigue fallando con un código claro.
    expect((await runUpdate(ws, deal.id, [{ key: 'priority', value: 'whenever' }])).status).toBe('failed');
    expect((await getDeal(ws, deal.id))?.deal.priority).toBe('medium');
  });

  it('cualquier escritura de un deal con prioridad vacía la deja como estaba', async () => {
    const owner = await makeUser('c7-deal-prio');
    const ws = owner.id;
    const deal = await dealWith(ws, 'high');
    const updated = await updateDeal(ws, deal.id, { priority: '', name: 'Kept' });
    expect(updated).toMatchObject({ priority: 'high', name: 'Kept' });
  });
});
