import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { getDb, type FlowRunRow } from '@/lib/db';
import { createFlow, getRunWithSteps, lastOutputs } from '@/lib/flow';
import { rerunFromStep } from '@/lib/flow-engine';
import { runFlowNow } from '@/lib/flow-http';
import { runsInDryRun, type FlowGraph } from '@/lib/flow-schema';
import { createProject } from '@/lib/track-data';
import { makeUser } from './helpers';

const session = vi.hoisted(() => ({ user: null as null | Record<string, unknown> }));
vi.mock('@/lib/session', () => ({
  getCurrentUser: async () => session.user,
  realUserId: (u: { id: string; actingUser?: { id: string } }) => u.actingUser?.id ?? u.id,
  isWorkspaceAdmin: (u: { role?: string }) => u.role === 'owner' || u.role === 'admin',
}));

beforeEach(() => {
  vi.stubEnv('RATE_LIMIT_DISABLED', 'true');
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  session.user = null;
});

const node = (id: string, type: string, config: Record<string, unknown> = {}) =>
  ({ id, type, position: { x: 0, y: 0 }, config }) as FlowGraph['nodes'][number];
const edge = (source: string, target: string, sourceHandle?: string) => ({
  id: `${source}-${sourceHandle ?? 'out'}-${target}`,
  source,
  target,
  sourceHandle: sourceHandle ?? null,
});

/**
 * Manual → set (corre) → if (corre) → issue en Track (en seco) → aprobación
 * (en seco: sigue por "aprobado") → HTTP POST (en seco) → set final (corre).
 */
async function setup() {
  const ws = (await makeUser('dry')).id;
  const project = await createProject(ws, null, { name: `Dry ${crypto.randomUUID().slice(0, 6)}` });
  const graph: FlowGraph = {
    nodes: [
      node('t', 'trigger.manual', { sample: '{}' }),
      node('who', 'data.set', { fields: [{ key: 'name', value: 'Ada {{trigger.last}}' }] }),
      node('check', 'logic.if', { combine: 'all', conditions: [{ left: '{{trigger.amount}}', op: 'gt', right: '10' }] }),
      node('issue', 'app.track_issue', { projectId: project.id, title: 'Refund for {{nodes.who.output.name}}', priority: 'high' }),
      node('ok', 'logic.approval', { to: 'ops@example.com', subject: 'Approve?' }),
      node('post', 'action.http', { method: 'POST', url: 'https://example.com/hook', body: '{"n":"{{nodes.who.output.name}}"}' }),
      node('end', 'data.set', { fields: [{ key: 'done', value: 'yes' }] }),
    ],
    edges: [
      edge('t', 'who'),
      edge('who', 'check'),
      edge('check', 'issue', 'true'),
      edge('issue', 'ok'),
      edge('ok', 'post', 'approved'),
      edge('post', 'end'),
    ],
  };
  const res = await createFlow(ws, ws, { name: 'Dry', graph });
  if (!res.ok) throw new Error(res.error);
  return { ws, project, flowId: res.flow.id };
}

const issuesIn = async (projectId: string) =>
  Number(((await getDb().prepare('SELECT COUNT(*) AS n FROM track_issues WHERE project_id = ?').get(projectId)) as { n: number }).n);

describe('Flow: corrida en seco', () => {
  it('qué nodos corren en seco', () => {
    expect(runsInDryRun({ type: 'trigger.manual' })).toBe(true);
    expect(runsInDryRun({ type: 'logic.if' })).toBe(true);
    expect(runsInDryRun({ type: 'ai.text' })).toBe(true);
    expect(runsInDryRun({ type: 'data.table', config: { operation: 'find' } })).toBe(true);
    expect(runsInDryRun({ type: 'data.table', config: { operation: 'insert' } })).toBe(false);
    expect(runsInDryRun({ type: 'action.http', config: { method: 'GET' } })).toBe(true);
    expect(runsInDryRun({ type: 'action.http', config: { method: 'POST' } })).toBe(false);
    for (const t of ['action.email', 'app.track_issue', 'app.track_update', 'app.slack', 'app.docs_page', 'logic.run_flow', 'ai.agent', 'logic.delay', 'logic.approval']) {
      expect(runsInDryRun({ type: t }), t).toBe(false);
    }
  });

  it('las acciones muestran qué harían con los datos completos y no cambian nada', async () => {
    const s = await setup();
    const fetchSpy = vi.fn(async () => new Response('{}'));
    vi.stubGlobal('fetch', fetchSpy);
    const res = await runFlowNow(s.ws, s.flowId, { last: 'Lovelace', amount: 50 }, undefined, { dryRun: true });
    if (!res.ok) throw new Error(res.error);
    const run = res.run!;
    expect(run.status).toBe('success');
    expect(run.dryRun).toBe(true);
    expect(run.steps.map((x) => `${x.nodeId}:${x.status}`)).toEqual(['t:success', 'who:success', 'check:success', 'issue:success', 'ok:success', 'post:success', 'end:success']);
    const out = (id: string) => run.steps.find((x) => x.nodeId === id)?.output as Record<string, unknown>;
    expect(out('who')).toEqual({ name: 'Ada Lovelace' });
    expect(out('issue')).toMatchObject({ dryRun: true, skipped: true, would: { title: 'Refund for Ada Lovelace', priority: 'high' } });
    expect(out('ok')).toMatchObject({ dryRun: true, would: { to: 'ops@example.com' } });
    expect(out('post')).toMatchObject({ dryRun: true, would: { method: 'POST', body: '{"n":"Ada Lovelace"}' } });
    expect(out('end')).toEqual({ done: 'yes' });
    // Nada cambió: ni issue, ni pedido HTTP, ni aprobación pendiente.
    expect(await issuesIn(s.project.id)).toBe(0);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(Number(((await getDb().prepare('SELECT COUNT(*) AS n FROM flow_jobs WHERE run_id = ?').get(run.id)) as { n: number }).n)).toBe(0);
    // Sus salidas no son datos de ejemplo del editor.
    expect(await lastOutputs(s.ws, s.flowId)).toEqual({});
  });

  it('sin dryRun la acción corre de verdad, y una re-ejecución de una corrida en seco sigue en seco', async () => {
    const s = await setup();
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}')));
    const dry = await runFlowNow(s.ws, s.flowId, { last: 'L', amount: 50 }, undefined, { dryRun: true });
    if (!dry.ok) throw new Error(dry.error);
    const again = await rerunFromStep(s.ws, dry.run!.id, 'issue');
    if (!again.ok) throw new Error(again.error);
    const rerun = (await getDb().prepare('SELECT * FROM flow_runs WHERE id = ?').get(again.runId)) as FlowRunRow;
    expect(rerun.dry_run).toBe(1);
    expect(await issuesIn(s.project.id)).toBe(0);

    const real = await runFlowNow(s.ws, s.flowId, { last: 'L', amount: 50 });
    if (!real.ok) throw new Error(real.error);
    expect(real.run!.dryRun).toBe(false);
    expect(await issuesIn(s.project.id)).toBe(1);
    // La aprobación de verdad espera.
    expect(real.run!.status).toBe('waiting');
  });

  it('la ruta de "Test run" acepta dryRun', async () => {
    const s = await setup();
    session.user = { id: s.ws, role: 'owner', email: 'x@example.com' };
    const route = await import('@/app/api/flow/flows/[id]/run/route');
    const req = new NextRequest(`http://x/api/flow/flows/${s.flowId}/run`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ input: { last: 'R', amount: 1 }, dryRun: true }),
    });
    const res = await route.POST(req as never, { params: Promise.resolve({ id: s.flowId }) });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { run: { id: string; dryRun: boolean; status: string } };
    expect(body.run.dryRun).toBe(true);
    expect((await getRunWithSteps(s.ws, body.run.id))?.dryRun).toBe(true);
  });
});
