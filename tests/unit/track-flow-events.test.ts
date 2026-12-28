import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb, type FlowRunRow } from '@/lib/db';
import { createFlow, updateFlow } from '@/lib/flow';
import { EVENT_SAMPLES, FLOW_EVENT_TYPES, type FlowGraph } from '@/lib/flow-schema';
import { completeCycle, createCycle, createProject, updateCycle } from '@/lib/track-data';
import { createInitiative, updateInitiative } from '@/lib/track-initiatives';
import { createPlan, updatePlan, type WorkspaceScope } from '@/lib/track-plans';
import { setGuest } from '@/lib/track-access';
import { createTeam } from '@/lib/teams';
import { makeUser } from './helpers';

// Lo que se emite después de responder (after) se junta para esperarlo.
const pending = vi.hoisted(() => [] as Array<Promise<unknown>>);
vi.mock('next/server', async (orig) => ({
  ...(await orig<typeof import('next/server')>()),
  after: (task: () => Promise<void>) => {
    pending.push(task().catch(() => {}));
  },
}));

async function settle() {
  while (pending.length) await Promise.all(pending.splice(0));
}

beforeEach(() => {
  vi.stubEnv('RATE_LIMIT_DISABLED', 'true');
});

const TRACK_EVENTS = [
  'track.project.created',
  'track.project.updated',
  'track.project.status_changed',
  'track.cycle.created',
  'track.cycle.updated',
  'track.cycle.completed',
  'track.initiative.created',
  'track.initiative.updated',
  'track.initiative.status_changed',
] as const;

const eventGraph = (event: string): FlowGraph => ({
  nodes: [{ id: 't', type: 'trigger.event', position: { x: 0, y: 0 }, config: { event } } as FlowGraph['nodes'][number]],
  edges: [],
});

async function setup() {
  const owner = await makeUser('tfe');
  const team = await createTeam(owner.id, `FE ${crypto.randomUUID().slice(0, 6)}`);
  const project = await createProject(owner.id, team.id, { name: `FE ${crypto.randomUUID().slice(0, 6)}` });
  const flows: Record<string, string> = {};
  for (const ev of TRACK_EVENTS) {
    const res = await createFlow(owner.id, owner.id, { name: ev, graph: eventGraph(ev) });
    if (!res.ok) throw new Error(res.error);
    const up = await updateFlow(owner.id, res.flow.id, { enabled: true });
    if (!up.ok) throw new Error(up.error);
    flows[ev] = res.flow.id;
  }
  const scope: WorkspaceScope = { teamId: team.id, ownerId: owner.id };
  return { owner, team, project, flows, scope };
}

async function inputs(flowId: string): Promise<Array<Record<string, unknown>>> {
  await settle();
  const rows = (await getDb().prepare('SELECT * FROM flow_runs WHERE flow_id = ? ORDER BY created_at').all(flowId)) as FlowRunRow[];
  return rows.map((r) => JSON.parse(r.input as string) as Record<string, unknown>);
}

describe('Track: eventos de Flow de projects, cycles e initiatives', () => {
  it('están en el catálogo con ejemplo', () => {
    for (const ev of TRACK_EVENTS) {
      expect(FLOW_EVENT_TYPES).toContain(ev);
      expect(EVENT_SAMPLES[ev], ev).toBeTruthy();
    }
  });

  it('project: creado, cambiado y cambio de estado (con from/to); sin cambios no dispara', async () => {
    const s = await setup();
    const res = await createPlan(s.scope, s.owner.id, { name: 'Launch', teamIds: [s.project.id] } as never);
    if (!res.ok) throw new Error(res.error);
    const created = await inputs(s.flows['track.project.created']);
    expect(created).toHaveLength(1);
    expect(created[0].project).toMatchObject({ id: res.plan.id, name: 'Launch', url: `/app/track/projects/${res.plan.id}` });
    expect(created[0].teams).toEqual([{ id: s.project.id, name: s.project.name }]);
    expect((created[0].event as { type: string }).type).toBe('track.project.created');

    await updatePlan(res.plan, s.scope, s.owner.id, { targetDate: '2027-01-31' } as never);
    let updated = await inputs(s.flows['track.project.updated']);
    expect(updated).toHaveLength(1);
    expect(updated[0].changes).toEqual(['targetDate']);
    expect(await inputs(s.flows['track.project.status_changed'])).toHaveLength(0);

    const again = (await getDb().prepare('SELECT * FROM track_plans WHERE id = ?').get(res.plan.id)) as never;
    await updatePlan(again, s.scope, s.owner.id, { status: 'in_progress' } as never);
    const status = await inputs(s.flows['track.project.status_changed']);
    expect(status).toHaveLength(1);
    expect(status[0].from).toMatchObject({ status: 'planned' });
    expect(status[0].to).toMatchObject({ status: 'in_progress' });
    expect((status[0].project as { status: string }).status).toBe('in_progress');

    // Mismo valor: no es un cambio.
    const same = (await getDb().prepare('SELECT * FROM track_plans WHERE id = ?').get(res.plan.id)) as never;
    await updatePlan(same, s.scope, s.owner.id, { targetDate: '2027-01-31' } as never);
    updated = await inputs(s.flows['track.project.updated']);
    expect(updated).toHaveLength(2);
  });

  it('cycle: creado, cambiado y completado (con issues movidos y a qué cycle)', async () => {
    const s = await setup();
    const c1 = await createCycle(s.project.id, { name: 'C1', startAt: '2026-01-01', endAt: '2026-01-14' });
    const c2 = await createCycle(s.project.id, { name: 'C2', startAt: '2026-01-15', endAt: '2026-01-28' });
    const created = await inputs(s.flows['track.cycle.created']);
    expect(created.map((i) => (i.cycle as { name: string }).name).sort()).toEqual(['C1', 'C2']);
    expect(created[0].team).toEqual({ id: s.project.id, name: s.project.name });

    await updateCycle(c1.id, { name: 'C1' });
    expect(await inputs(s.flows['track.cycle.updated'])).toHaveLength(0);
    await updateCycle(c1.id, { name: 'Sprint 1', endAt: '2026-01-13' });
    const updated = await inputs(s.flows['track.cycle.updated']);
    expect(updated).toHaveLength(1);
    expect(updated[0].changes).toEqual(['name', 'endAt']);

    const done = await completeCycle(c1.id);
    expect(done.ok).toBe(true);
    const completed = await inputs(s.flows['track.cycle.completed']);
    expect(completed).toHaveLength(1);
    expect(completed[0]).toMatchObject({ moved: 0, targetCycleId: c2.id });
    expect((completed[0].cycle as { completedAt: string | null }).completedAt).toBeTruthy();
  });

  it('initiative: creada, cambiada y cambio de estado', async () => {
    const s = await setup();
    const row = await createInitiative(s.scope, s.owner.id, { name: 'Grow' } as never);
    const created = await inputs(s.flows['track.initiative.created']);
    expect(created).toHaveLength(1);
    expect(created[0].initiative).toMatchObject({ id: row.id, name: 'Grow', url: `/app/track/initiatives/${row.id}` });

    const next = await updateInitiative(row, s.scope, { status: 'active' } as never);
    const status = await inputs(s.flows['track.initiative.status_changed']);
    expect(status).toHaveLength(1);
    expect(status[0]).toMatchObject({ from: row.status, to: 'active', changes: ['status'] });
    expect(await inputs(s.flows['track.initiative.updated'])).toHaveLength(1);

    await updateInitiative(next, s.scope, { name: 'Grow' } as never);
    expect(await inputs(s.flows['track.initiative.updated'])).toHaveLength(1);
  });

  it('los imports no disparan nada', async () => {
    const s = await setup();
    await createPlan(s.scope, s.owner.id, { name: 'Imported' } as never, { events: false });
    await createInitiative(s.scope, s.owner.id, { name: 'Imported' } as never, { events: false });
    await createCycle(s.project.id, { name: 'Imported', startAt: '2026-02-01', endAt: '2026-02-14' }, { events: false });
    for (const ev of ['track.project.created', 'track.initiative.created', 'track.cycle.created']) {
      expect(await inputs(s.flows[ev]), ev).toHaveLength(0);
    }
  });

  it('un flow creado por un invitado de Track no recibe projects ni initiatives', async () => {
    const s = await setup();
    const guest = await makeUser('tfeg');
    await setGuest(s.team.id, guest.email, [s.project.id], s.owner.id);
    await getDb().prepare('UPDATE flow_flows SET created_by = ? WHERE id = ?').run(guest.id, s.flows['track.project.created']);
    await createPlan(s.scope, s.owner.id, { name: 'Hidden' } as never);
    expect(await inputs(s.flows['track.project.created'])).toHaveLength(0);
  });
});
