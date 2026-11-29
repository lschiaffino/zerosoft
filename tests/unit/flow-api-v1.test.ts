import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApiKey } from '@/lib/api-auth';
import { API_ENDPOINTS, endpointScope } from '@/lib/api-docs';
import { API_SCOPES, SCOPE_APP } from '@/lib/api-scopes';
import { getDb } from '@/lib/db';
import { createFlow, updateFlow } from '@/lib/flow';
import { apiRunInput } from '@/lib/flow-api';
import { processFlowQueue } from '@/lib/flow-worker';
import { addMember, createTeam } from '@/lib/teams';
import migration from '@/lib/schema/migration-files/20261129_1341_api_keys_flows_scope';
import { makeUser } from './helpers';

vi.mock('@/lib/workspace-apps', async (orig) => ({ ...(await orig<typeof import('@/lib/workspace-apps')>()), blockedAppsFor: async () => [] }));

const listRoute = await import('@/app/api/v1/flows/route');
const runsRoute = await import('@/app/api/v1/flows/[id]/runs/route');
const runRoute = await import('@/lib/routes/v1/flows/runs/[id]/route');

beforeEach(() => vi.stubEnv('RATE_LIMIT_DISABLED', 'true'));

function req(url: string, key: string, body?: unknown): Request {
  return new Request(`http://localhost${url}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}
const params = (id: string) => ({ params: Promise.resolve({ id }) });

const GRAPH = {
  nodes: [
    { id: 't', type: 'trigger.manual', position: { x: 0, y: 0 }, config: { sample: '{}' } },
    { id: 's', type: 'data.set', position: { x: 0, y: 100 }, config: { fields: [{ key: 'greeting', value: 'hi {{trigger.name}}' }] } },
  ],
  edges: [{ id: 'e', source: 't', target: 's' }],
};

async function flowFor(workspaceId: string, actorId: string, opts: { enabled?: boolean; graph?: unknown } = {}) {
  const f = await createFlow(workspaceId, actorId, { name: 'Greeter', graph: opts.graph ?? GRAPH });
  if (!f.ok) throw new Error('flow');
  if (opts.enabled !== false) await updateFlow(workspaceId, f.flow.id, { enabled: true }, actorId);
  return f.flow.id;
}

describe('API v1 de Flow', () => {
  it('las rutas documentadas piden flows:run, que es de la app Flow', async () => {
    const flows = API_ENDPOINTS.filter((e) => e.sectionId === 'flows');
    expect(flows.map((e) => e.id)).toEqual(['flows-list', 'flows-run', 'flows-runs-list', 'flows-run-get']);
    expect(flows.every((e) => endpointScope(e) === 'flows:run')).toBe(true);
    expect(API_SCOPES).toContain('flows:run');
    expect(SCOPE_APP.flows).toBe('flow');
    const user = await makeUser('fapi-scope');
    const { key } = await createApiKey(user.id, 'crm only', user.id, ['crm:read']);
    const res = await listRoute.GET(req('/api/v1/flows', key));
    expect(res.status).toBe(403);
    expect((await res.json()).error.code).toBe('insufficient_scope');
  });

  it('lista, corre en cola (202), el worker la termina y se consulta con sus pasos', async () => {
    const user = await makeUser('fapi-run');
    const id = await flowFor(user.id, user.id);
    const { key } = await createApiKey(user.id, 'flows', user.id, ['flows:run']);
    const list = await (await listRoute.GET(req('/api/v1/flows', key))).json();
    expect(list.flows).toMatchObject([{ id, name: 'Greeter', enabled: true, triggerType: 'trigger.manual', lastRun: null }]);
    expect(list.flows[0].graph).toBeUndefined();

    const queued = await runsRoute.POST(req(`/api/v1/flows/${id}/runs`, key, { input: { name: 'Ana' } }), params(id));
    expect(queued.status).toBe(202);
    const { run } = await queued.json();
    expect(run).toMatchObject({ flowId: id, status: 'queued', trigger: 'api', input: { name: 'Ana' }, dataHidden: false });
    await processFlowQueue({ limit: 10 });
    const got = await (await runRoute.GET(req(`/api/v1/flows/runs/${run.id}`, key), params(run.id))).json();
    expect(got.run.status).toBe('success');
    expect(got.run.steps.find((s: { nodeId: string }) => s.nodeId === 's').output).toEqual({ greeting: 'hi Ana' });

    const waited = await runsRoute.POST(req(`/api/v1/flows/${id}/runs`, key, { input: { name: 'Bob' }, wait: true }), params(id));
    expect(waited.status).toBe(200);
    const w = (await waited.json()).run;
    expect(w.status).toBe('success');
    expect(w.steps.find((s: { nodeId: string }) => s.nodeId === 's').output).toEqual({ greeting: 'hi Bob' });

    const history = await (await runsRoute.GET(req(`/api/v1/flows/${id}/runs?limit=1`, key), params(id))).json();
    expect(history.runs).toHaveLength(1);
    expect(history.runs[0].id).toBe(w.id);
  });

  it('un flow apagado no corre, el cuerpo se valida y otro workspace no lo ve', async () => {
    const user = await makeUser('fapi-off');
    const id = await flowFor(user.id, user.id, { enabled: false });
    const { key } = await createApiKey(user.id, 'flows', user.id, ['flows:run']);
    const off = await runsRoute.POST(req(`/api/v1/flows/${id}/runs`, key, {}), params(id));
    expect(off.status).toBe(400);
    expect((await off.json()).error.code).toBe('disabled');
    const bad = await runsRoute.POST(req(`/api/v1/flows/${id}/runs`, key, { input: 'nope' }), params(id));
    expect((await bad.json()).error.code).toBe('invalid_input');

    const other = await makeUser('fapi-off-2');
    const { key: otherKey } = await createApiKey(other.id, 'flows', other.id, ['flows:run']);
    expect((await runsRoute.POST(req(`/api/v1/flows/${id}/runs`, otherKey, {}), params(id))).status).toBe(404);
    expect((await runsRoute.GET(req(`/api/v1/flows/${id}/runs`, otherKey), params(id))).status).toBe(404);
    expect((await listRoute.GET(req('/api/v1/flows', otherKey))).status).toBe(200);
  });

  it('la key de un member lista pero no corre; la de otro admin corre con su acceso y el dueño no ve esos datos', async () => {
    const owner = await makeUser('fapi-roles-o');
    const member = await makeUser('fapi-roles-m');
    const admin = await makeUser('fapi-roles-a');
    const team = await createTeam(owner.id, 'T');
    await addMember(team.id, member.id, 'member');
    await addMember(team.id, admin.id, 'admin');
    const id = await flowFor(owner.id, owner.id);

    const { key: memberKey } = await createApiKey(owner.id, 'm', member.id, ['flows:run']);
    expect((await listRoute.GET(req('/api/v1/flows', memberKey))).status).toBe(200);
    const denied = await runsRoute.POST(req(`/api/v1/flows/${id}/runs`, memberKey, {}), params(id));
    expect(denied.status).toBe(403);

    const { key: adminKey } = await createApiKey(owner.id, 'a', admin.id, ['flows:run']);
    const res = await runsRoute.POST(req(`/api/v1/flows/${id}/runs`, adminKey, { input: { name: 'x' }, wait: true }), params(id));
    expect(res.status).toBe(200);
    const run = (await res.json()).run;
    const cap = (await getDb().prepare('SELECT captured_by FROM flow_runs WHERE id = ?').get(run.id)) as { captured_by: string };
    expect(cap.captured_by).toBe(admin.id);

    const { key: ownerKey } = await createApiKey(owner.id, 'o', owner.id, ['flows:run']);
    const seen = (await (await runRoute.GET(req(`/api/v1/flows/runs/${run.id}`, ownerKey), params(run.id))).json()).run;
    expect(seen.dataHidden).toBe(true);
    expect(seen.input).toEqual({});
    expect(seen.steps.every((s: { output: unknown }) => s.output === null)).toBe(true);
  });

  it('con un trigger webhook el input llega como {{trigger.body}}', () => {
    const graph = { nodes: [{ id: 't', type: 'trigger.webhook', position: { x: 0, y: 0 }, config: {} }], edges: [] } as never;
    expect(apiRunInput(graph, { a: 1 })).toMatchObject({ method: 'POST', body: { a: 1 }, query: {}, headers: {} });
    expect(apiRunInput({ nodes: [GRAPH.nodes[0]], edges: [] } as never, { a: 1 })).toEqual({ a: 1 });
  });
});

describe('migración del scope flows:run', () => {
  it('suma flows:run solo a las keys que tenían todos los scopes anteriores, y es idempotente', async () => {
    const user = await makeUser('fapi-mig');
    const before = API_SCOPES.filter((s) => s !== 'flows:run');
    const full = await createApiKey(user.id, 'full mcp', user.id, '*', true);
    await getDb().prepare('UPDATE api_keys SET scopes = ? WHERE id = ?').run(`${before.join(' ')} mcp`, full.id);
    const partial = await createApiKey(user.id, 'crm', user.id, ['crm:read'], true);
    const star = await createApiKey(user.id, 'star', user.id, '*');
    const client = { execute: (q: { sql: string; args: string[] }) => getDb().prepare(q.sql).run(...q.args) };
    await migration.up(client as never);
    await migration.up(client as never);
    const scopes = async (id: string) => ((await getDb().prepare('SELECT scopes FROM api_keys WHERE id = ?').get(id)) as { scopes: string }).scopes;
    const s = await scopes(full.id);
    expect(s.split(' ').filter((x) => x === 'flows:run')).toHaveLength(1);
    expect(s.split(' ')).toContain('mcp');
    expect(await scopes(partial.id)).toBe('crm:read mcp');
    expect(await scopes(star.id)).toBe('*');
  });
});
