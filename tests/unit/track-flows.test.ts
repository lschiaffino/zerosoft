import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { getDb, type FlowRunRow } from '@/lib/db';
import { createFlow, updateFlow } from '@/lib/flow';
import type { FlowGraph } from '@/lib/flow-schema';
import { processFlowQueue } from '@/lib/flow-worker';
import { createIssue, createProject } from '@/lib/track-data';
import { issueFlowInput, listRunnableFlows, MAX_FLOW_ISSUES, runnableTrigger } from '@/lib/track-flows';
import { addMember, createTeam } from '@/lib/teams';
import { setGuest } from '@/lib/track-access';
import { matchFlows, runNotice } from '@/components/track/trackFlows';
import { makeUser } from './helpers';

const session = vi.hoisted(() => ({ user: null as null | Record<string, unknown> }));
vi.mock('@/lib/session', () => ({
  getCurrentUser: async () => session.user,
  realUserId: (u: { id: string; actingUser?: { id: string } }) => u.actingUser?.id ?? u.id,
  isWorkspaceAdmin: (u: { role?: string }) => u.role === 'owner' || u.role === 'admin',
}));
vi.mock('next/server', async (orig) => ({
  ...(await orig<typeof import('next/server')>()),
  after: (task: () => Promise<void>) => {
    void task().catch(() => {});
  },
}));
vi.mock('@/lib/events', async (orig) => ({ ...(await orig<typeof import('@/lib/events')>()), emitEvent: async () => {} }));

const route = await import('@/app/api/track/flows/route');

const req = (method: string, body?: unknown) =>
  new NextRequest('http://x/api/track/flows', {
    method,
    headers: { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  }) as never;

beforeEach(() => {
  vi.stubEnv('RATE_LIMIT_DISABLED', 'true');
});

afterEach(() => {
  vi.unstubAllEnvs();
  session.user = null;
});

const trigger = (type: string, config: Record<string, unknown>): FlowGraph => ({
  nodes: [{ id: 't', type, position: { x: 0, y: 0 }, config } as FlowGraph['nodes'][number]],
  edges: [],
});

async function flow(ws: string, name: string, graph: FlowGraph, enabled = true): Promise<string> {
  const res = await createFlow(ws, ws, { name, graph });
  if (!res.ok) throw new Error(res.error);
  if (enabled) {
    const up = await updateFlow(ws, res.flow.id, { enabled: true });
    if (!up.ok) throw new Error(up.error);
  }
  return res.flow.id;
}

async function setup() {
  const owner = await makeUser('tfown');
  const admin = await makeUser('tfadm');
  const member = await makeUser('tfmem');
  const team = await createTeam(owner.id, `Flows ${crypto.randomUUID().slice(0, 6)}`);
  await addMember(team.id, admin.id);
  await addMember(team.id, member.id);
  const project = await createProject(owner.id, team.id, { name: `TF ${crypto.randomUUID().slice(0, 6)}` });
  const a = await createIssue(project.id, owner.id, { title: 'Uno', priority: 'high' } as never);
  const b = await createIssue(project.id, owner.id, { title: 'Dos' } as never);
  // Otro workspace: su issue nunca entra.
  const stranger = await makeUser('tfext');
  const otherTeam = await createTeam(stranger.id, `Other ${crypto.randomUUID().slice(0, 6)}`);
  const otherProject = await createProject(stranger.id, otherTeam.id, { name: `TX ${crypto.randomUUID().slice(0, 6)}` });
  const foreign = await createIssue(otherProject.id, stranger.id, { title: 'Ajeno' } as never);
  const base = { ...owner, team: { id: team.id }, workspace: { id: team.id } };
  return {
    owner,
    admin,
    member,
    team,
    project,
    a,
    b,
    foreign,
    asOwner: { ...base, role: 'owner' },
    asAdmin: { ...base, actingUser: admin, role: 'admin' },
    asMember: { ...base, actingUser: member, role: 'member' },
  };
}

async function runsOf(flowId: string): Promise<FlowRunRow[]> {
  return (await getDb().prepare('SELECT * FROM flow_runs WHERE flow_id = ? ORDER BY created_at').all(flowId)) as FlowRunRow[];
}

describe('Track: qué flows corren sobre issues', () => {
  it('manual o issue creado/cambiado, y solo habilitados', () => {
    expect(runnableTrigger({ enabled: 1, trigger_type: 'trigger.manual', trigger_event: null })).toBe('manual');
    expect(runnableTrigger({ enabled: 1, trigger_type: 'trigger.event', trigger_event: 'issue.updated' })).toBe('issue.updated');
    expect(runnableTrigger({ enabled: 1, trigger_type: 'trigger.event', trigger_event: 'issue.created' })).toBe('issue.created');
    expect(runnableTrigger({ enabled: 1, trigger_type: 'trigger.event', trigger_event: 'issue.status_changed' })).toBeNull();
    expect(runnableTrigger({ enabled: 1, trigger_type: 'trigger.event', trigger_event: 'deal.won' })).toBeNull();
    expect(runnableTrigger({ enabled: 1, trigger_type: 'trigger.schedule', trigger_event: null })).toBeNull();
    expect(runnableTrigger({ enabled: 0, trigger_type: 'trigger.manual', trigger_event: null })).toBeNull();
  });

  it('el input tiene la forma del evento de issue', async () => {
    const s = await setup();
    const input = issueFlowInput(s.a, s.project, 'issue.updated', { id: 'p1', name: 'Ada' }, '2026-12-10T00:00:00.000Z');
    expect(input).toMatchObject({
      issue: { id: s.a.id, identifier: s.a.identifier, title: 'Uno', priority: 'high' },
      project: { id: s.project.id, name: s.project.name },
      changes: [],
      source: 'track',
      ranBy: { id: 'p1', name: 'Ada' },
      event: { type: 'issue.updated', at: '2026-12-10T00:00:00.000Z', manual: true },
    });
    expect((input.data as { identifier: string }).identifier).toBe(s.a.identifier);
    expect((issueFlowInput(s.a, s.project, 'manual', { id: 'p1', name: null }).event as { type: string }).type).toBe('issue.selected');
  });

  it('lista por nombre los habilitados con trigger que sirve', async () => {
    const s = await setup();
    const ws = s.owner.id;
    const manual = await flow(ws, 'b manual', trigger('trigger.manual', { sample: '{}' }));
    const updated = await flow(ws, 'A on update', trigger('trigger.event', { event: 'issue.updated' }));
    await flow(ws, 'c status', trigger('trigger.event', { event: 'issue.status_changed' }));
    await flow(ws, 'd off', trigger('trigger.manual', { sample: '{}' }), false);
    const rows = await listRunnableFlows(ws);
    expect(rows.map((r) => r.id)).toEqual([updated, manual]);
    expect(rows[0]).toEqual({ id: updated, name: 'A on update', trigger: 'issue.updated' });
  });
});

describe('Track: /api/track/flows', () => {
  it('sin sesión 401; un miembro no ve flows que no son para miembros ni puede correrlos', async () => {
    expect((await route.GET()).status).toBe(401);
    const s = await setup();
    const id = await flow(s.owner.id, 'Solo admins', trigger('trigger.manual', { sample: '{}' }));
    session.user = s.asMember;
    expect(await (await route.GET()).json()).toEqual({ canRun: false, flows: [] });
    expect((await route.POST(req('POST', { flowId: id, issueIds: [s.a.id] }))).status).toBe(404);
    expect(await runsOf(id)).toHaveLength(0);
  });

  it('un flow marcado para miembros: el miembro lo ve y lo corre con su acceso', async () => {
    const s = await setup();
    const open = await flow(s.owner.id, 'Para todos', trigger('trigger.manual', { sample: '{}' }));
    const closed = await flow(s.owner.id, 'Solo admins', trigger('trigger.manual', { sample: '{}' }));
    const up = await updateFlow(s.owner.id, open, { memberRunnable: true });
    expect(up.ok && up.flow.memberRunnable).toBe(true);
    session.user = s.asMember;
    expect(await (await route.GET()).json()).toEqual({ canRun: true, flows: [{ id: open, name: 'Para todos', trigger: 'manual' }] });
    const res = await route.POST(req('POST', { flowId: open, issueIds: [s.a.id] }));
    expect(res.status).toBe(200);
    const [run] = await runsOf(open);
    expect(run.captured_by).toBe(s.member.id);
    expect((JSON.parse(run.context) as { actor?: string }).actor).toBe(s.member.id);
    expect((await route.POST(req('POST', { flowId: closed, issueIds: [s.a.id] }))).status).toBe(404);
    // Los admins siguen viendo todos.
    session.user = s.asOwner;
    expect(((await (await route.GET()).json()) as { flows: unknown[] }).flows).toHaveLength(2);
  });

  it('un invitado de Track no corre flows, aunque estén marcados para miembros', async () => {
    const s = await setup();
    const open = await flow(s.owner.id, 'Para todos', trigger('trigger.manual', { sample: '{}' }));
    await updateFlow(s.owner.id, open, { memberRunnable: true });
    await setGuest(s.team.id, s.member.email, [s.project.id], s.owner.id);
    session.user = s.asMember;
    expect(await (await route.GET()).json()).toEqual({ canRun: false, flows: [] });
    expect((await route.POST(req('POST', { flowId: open, issueIds: [s.a.id] }))).status).toBe(403);
    expect(await runsOf(open)).toHaveLength(0);
  });

  it('el owner corre un flow sobre issues: una corrida por issue, los ajenos afuera', async () => {
    const s = await setup();
    const id = await flow(s.owner.id, 'Resumen', trigger('trigger.event', { event: 'issue.updated', filterPath: 'issue.priority', filterOp: 'equals', filterValue: 'urgent' }));
    session.user = s.asOwner;
    const list = (await (await route.GET()).json()) as { canRun: boolean; flows: Array<{ id: string }> };
    expect(list.canRun).toBe(true);
    expect(list.flows.map((f) => f.id)).toContain(id);

    const res = await route.POST(req('POST', { flowId: id, issueIds: [s.a.id, s.b.id, s.a.id, s.foreign.id] }));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { started: number; skipped: number; rateLimited: boolean };
    expect(body).toMatchObject({ started: 2, skipped: 1, rateLimited: false });

    const runs = await runsOf(id);
    expect(runs).toHaveLength(2);
    // El dueño del flow lo corre con el acceso del flow (sin actor).
    expect(runs.every((r) => r.captured_by === s.owner.id && r.trigger_type === 'manual')).toBe(true);
    await processFlowQueue();
    const done = await runsOf(id);
    expect(done.map((r) => r.status)).toEqual(['success', 'success']);
    const identifiers = done.map((r) => (JSON.parse(r.input) as { issue: { identifier: string } }).issue.identifier).sort();
    expect(identifiers).toEqual([s.a.identifier, s.b.identifier].sort());
    expect(identifiers).not.toContain(s.foreign.identifier);
  });

  it('otro admin lo corre con su propio acceso', async () => {
    const s = await setup();
    const id = await flow(s.owner.id, 'Otro', trigger('trigger.manual', { sample: '{}' }));
    session.user = s.asAdmin;
    const res = await route.POST(req('POST', { flowId: id, issueIds: [s.a.id] }));
    expect(res.status).toBe(200);
    const [run] = await runsOf(id);
    expect(run.captured_by).toBe(s.admin.id);
    expect((JSON.parse(run.context) as { actor?: string }).actor).toBe(s.admin.id);
    await processFlowQueue();
    expect((await runsOf(id))[0].status).toBe('success');
  });

  it('flows que no sirven, de otro workspace o pedidos inválidos', async () => {
    const s = await setup();
    const off = await flow(s.owner.id, 'Off', trigger('trigger.manual', { sample: '{}' }), false);
    const sched = await flow(s.owner.id, 'Sched', trigger('trigger.schedule', { mode: 'daily', time: '09:00', days: 'everyday', timezone: 'UTC' }));
    const stranger = await makeUser('tfoth');
    const foreignFlow = await flow(stranger.id, 'Ajeno', trigger('trigger.manual', { sample: '{}' }));
    session.user = s.asOwner;
    for (const flowId of [off, sched, foreignFlow, 'nope']) {
      expect((await route.POST(req('POST', { flowId, issueIds: [s.a.id] }))).status).toBe(404);
    }
    expect((await route.POST(req('POST', { flowId: off, issueIds: [] }))).status).toBe(400);
    const tooMany = Array.from({ length: MAX_FLOW_ISSUES + 1 }, (_, i) => `i${i}`);
    expect((await route.POST(req('POST', { flowId: off, issueIds: tooMany }))).status).toBe(400);
  });
});

describe('Track: Run flow en la paleta', () => {
  const t = (key: string, values?: Record<string, string | number>) => `${key}${values ? JSON.stringify(values) : ''}`;

  it('filtra por nombre sin acentos ni mayúsculas', () => {
    const flows = [
      { id: '1', name: 'Resumen diario', trigger: 'manual' as const },
      { id: '2', name: 'Triage con IA', trigger: 'issue.created' as const },
    ];
    expect(matchFlows(flows, '').map((f) => f.id)).toEqual(['1', '2']);
    expect(matchFlows(flows, 'resúmen').map((f) => f.id)).toEqual(['1']);
    expect(matchFlows(flows, ' TRIAGE ').map((f) => f.id)).toEqual(['2']);
  });

  it('el aviso dice cuántos arrancaron y qué quedó afuera', () => {
    expect(runNotice(t, 'F', null)).toBe('runFlowError');
    expect(runNotice(t, 'F', { started: 0, skipped: 0, rateLimited: true })).toBe('runFlowLimited');
    expect(runNotice(t, 'F', { started: 2, skipped: 0, rateLimited: false })).toBe('runFlowStarted{"name":"F","count":2}');
    expect(runNotice(t, 'F', { started: 1, skipped: 1, rateLimited: false })).toBe('runFlowStarted{"name":"F","count":1} runFlowSkipped{"count":1}');
    expect(runNotice(t, 'F', { started: 1, skipped: 0, rateLimited: true })).toBe('runFlowStarted{"name":"F","count":1} runFlowLimitedSome');
  });
});
