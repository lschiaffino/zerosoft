import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getDb } from '@/lib/db';
import { createFlow } from '@/lib/flow';
import { runFlowNow } from '@/lib/flow-http';
import type { FlowGraph } from '@/lib/flow-schema';
import { pageText } from '@/lib/docs-platform';
import { docsActorFor } from '@/lib/docs-platform-access';
import { createInitiative } from '@/lib/track-initiatives';
import { createPlan } from '@/lib/track-plans';
import { createProject } from '@/lib/track-data';
import { setGuest } from '@/lib/track-access';
import { addMember, createTeam } from '@/lib/teams';
import { makeUser } from './helpers';

vi.mock('@/lib/session', () => ({ getCurrentUser: async () => null }));

beforeEach(() => {
  vi.stubEnv('RATE_LIMIT_DISABLED', 'true');
});

const step = (config: Record<string, unknown>): FlowGraph => ({
  nodes: [
    { id: 't', type: 'trigger.manual', position: { x: 0, y: 0 }, config: { sample: '{}' } },
    { id: 'doc', type: 'app.track_document', position: { x: 0, y: 160 }, config } as FlowGraph['nodes'][number],
  ],
  edges: [{ id: 'e', source: 't', target: 'doc', sourceHandle: null }],
});

async function flow(ws: string, creator: string, config: Record<string, unknown>): Promise<string> {
  const res = await createFlow(ws, creator, { name: 'Doc', graph: step(config) });
  if (!res.ok) throw new Error(res.error);
  return res.flow.id;
}

async function linked(type: 'plan' | 'initiative', id: string) {
  return (await getDb()
    .prepare(
      `SELECT d.id, d.title FROM track_documents td JOIN docs_pages d ON d.id = td.page_id
       WHERE td.entity_type = ? AND td.entity_id = ? ORDER BY td.created_at`,
    )
    .all(type, id)) as Array<{ id: string; title: string }>;
}

async function text(ws: string, pageId: string): Promise<string> {
  const actor = await docsActorFor(ws, ws);
  return (await pageText(actor!, pageId))?.text ?? '';
}

describe('Flow: paso "Track: escribir en un documento"', () => {
  it('crea el documento del project la primera vez, después agrega al final y reemplaza', async () => {
    const ws = (await makeUser('tfd')).id;
    const plan = await createPlan({ teamId: null, ownerId: ws }, ws, { name: 'Launch' } as never);
    if (!plan.ok) throw new Error(plan.error);
    const append = await flow(ws, ws, { entityType: 'track_project', entityId: '{{trigger.project.id}}', title: 'Status log', content: 'Now {{trigger.status}}', mode: 'doc_append' });

    const first = await runFlowNow(ws, append, { project: { id: plan.plan.id }, status: 'planned' });
    if (!first.ok) throw new Error(first.error);
    expect(first.run!.status).toBe('success');
    const out = first.run!.steps.find((s) => s.nodeId === 'doc')!.output as { created: boolean; document: { id: string; title: string }; project: { id: string } };
    expect(out).toMatchObject({ created: true, document: { title: 'Status log' }, project: { id: plan.plan.id, name: 'Launch' } });
    let docs = await linked('plan', plan.plan.id);
    expect(docs).toEqual([{ id: out.document.id, title: 'Status log' }]);

    // Mismo título (sin importar mayúsculas): agrega al mismo documento.
    const again = await flow(ws, ws, { entityType: 'track_project', entityId: plan.plan.id, title: 'status LOG', content: 'Now started', mode: 'doc_append' });
    const second = await runFlowNow(ws, again, {});
    if (!second.ok) throw new Error(second.error);
    expect((second.run!.steps.find((s) => s.nodeId === 'doc')!.output as { created: boolean }).created).toBe(false);
    docs = await linked('plan', plan.plan.id);
    expect(docs).toHaveLength(1);
    const body = await text(ws, out.document.id);
    expect(body).toContain('Now planned');
    expect(body).toContain('Now started');

    const replace = await flow(ws, ws, { entityType: 'track_project', entityId: plan.plan.id, title: 'Status log', content: 'Only this', mode: 'doc_replace' });
    expect((await runFlowNow(ws, replace, {})).ok).toBe(true);
    const replaced = await text(ws, out.document.id);
    expect(replaced).toContain('Only this');
    expect(replaced).not.toContain('Now planned');
  });

  it('también en una iniciativa', async () => {
    const ws = (await makeUser('tfdi')).id;
    const ini = await createInitiative({ teamId: null, ownerId: ws }, ws, { name: 'Grow' } as never);
    const id = await flow(ws, ws, { entityType: 'track_initiative', entityId: ini.id, title: 'Notes', content: 'Hello' });
    const res = await runFlowNow(ws, id, {});
    if (!res.ok) throw new Error(res.error);
    expect(res.run!.status).toBe('success');
    expect((await linked('initiative', ini.id)).map((d) => d.title)).toEqual(['Notes']);
  });

  it('sin project, de otro workspace o con un invitado: falla sin escribir nada', async () => {
    const ws = (await makeUser('tfdx')).id;
    const other = (await makeUser('tfdo')).id;
    const foreign = await createPlan({ teamId: null, ownerId: other }, other, { name: 'Ajeno' } as never);
    if (!foreign.ok) throw new Error(foreign.error);
    const missing = await flow(ws, ws, { entityType: 'track_project', entityId: '', title: 'X', content: 'Y' });
    const r1 = await runFlowNow(ws, missing, {});
    expect(r1.ok && r1.run!.steps.find((s) => s.nodeId === 'doc')?.error).toBe('missing_track_entity');
    const stranger = await flow(ws, ws, { entityType: 'track_project', entityId: foreign.plan.id, title: 'X', content: 'Y' });
    const r2 = await runFlowNow(ws, stranger, {});
    expect(r2.ok && r2.run!.steps.find((s) => s.nodeId === 'doc')?.error).toBe('track_entity_not_found');
    expect(await linked('plan', foreign.plan.id)).toEqual([]);

    // Un flow creado por un invitado de Track no escribe en projects.
    const owner = await makeUser('tfdt');
    const guest = await makeUser('tfdg');
    const team = await createTeam(owner.id, `Docs ${crypto.randomUUID().slice(0, 6)}`);
    await addMember(team.id, guest.id);
    const teamProject = await createProject(owner.id, team.id, { name: 'Eng' });
    await setGuest(team.id, guest.email, [teamProject.id], owner.id);
    const plan = await createPlan({ teamId: team.id, ownerId: owner.id }, owner.id, { name: 'Team plan' } as never);
    if (!plan.ok) throw new Error(plan.error);
    const byGuest = await flow(owner.id, guest.id, { entityType: 'track_project', entityId: plan.plan.id, title: 'X', content: 'Y' });
    const r3 = await runFlowNow(owner.id, byGuest, {});
    expect(r3.ok && r3.run!.steps.find((s) => s.nodeId === 'doc')?.error).toBe('track_entity_not_found');
    expect(await linked('plan', plan.plan.id)).toEqual([]);
  });
});
