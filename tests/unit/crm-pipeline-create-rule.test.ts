/**
 * CRM: "crear deals solo en estas etapas" (regla de pipeline de HubSpot).
 * Lógica pura (borde: etapas elegidas que ya no existen), quién la cumple
 * (miembros desde la app, la conversión de leads y el asistente) y quién no
 * (owners, admins, la API pública, workflows e importaciones), y acceso a la
 * configuración: anónimo, otro workspace, miembro, admin y owner.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createDeal, createPipeline, createStage, setPipelineRules } from '@/lib/crm';
import { convertLead, createLead } from '@/lib/crm-leads';
import { canCreateInStage, createRuleOf, createStageIdsFor, creatableStageIds } from '@/lib/crm-pipeline-rules';
import { creatableStages } from '@/components/crm/formPayload';
import { getDb } from '@/lib/db';
import type { SessionUser } from '@/lib/session';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({ ...((await orig()) as object), getCurrentUser: async () => session.user }));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

const dealsRoute = await import('@/app/api/crm/deals/route');
const pipelinesRoute = await import('@/app/api/crm/pipelines/route');
const pipelineRoute = await import('@/lib/routes/crm/pipelines/[id]/route');
const convertRoute = await import('@/lib/routes/crm/leads/[id]/convert/route');

beforeEach(() => {
  session.user = null;
});

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const json = (url: string, method: string, body: unknown) =>
  new NextRequest(url, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }) as never;

// ---------- Lógica pura ----------

describe('regla de creación (puro)', () => {
  const stages = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];

  it('sin regla, o con "todas", se crea en cualquier etapa', () => {
    expect(createRuleOf(null)).toEqual({ mode: 'off', stageIds: [] });
    expect(createRuleOf({ create_rule: 'all' })).toEqual({ mode: 'off', stageIds: [] });
    expect(creatableStageIds(stages, createRuleOf({ create_rule: '' }))).toBeNull();
    expect(canCreateInStage(stages, createRuleOf({ create_rule: '' }), 'c')).toBe(true);
  });

  it('elegidas: solo esas', () => {
    const rule = createRuleOf({ create_rule: JSON.stringify(['a']) });
    expect([...creatableStageIds(stages, rule)!]).toEqual(['a']);
    expect(canCreateInStage(stages, rule, 'a')).toBe(true);
    expect(canCreateInStage(stages, rule, 'b')).toBe(false);
  });

  it('si las elegidas ya no están en el pipeline, la regla no lo deja sin dónde crear', () => {
    const rule = createRuleOf({ create_rule: JSON.stringify(['gone']) });
    expect(creatableStageIds(stages, rule)).toBeNull();
    expect(canCreateInStage(stages, rule, 'b')).toBe(true);
  });

  it('createStageIdsFor: null para admins; en el orden del pipeline para el resto', () => {
    const p = { create_rule: JSON.stringify(['c', 'a']), stages };
    expect(createStageIdsFor(p, true)).toBeNull();
    expect(createStageIdsFor(p, false)).toEqual(['a', 'c']);
  });

  it('creatableStages del formulario: abiertas y permitidas; si no hay abiertas, las permitidas cerradas', () => {
    const s = [
      { id: 'a', is_won: 0, is_lost: 0 },
      { id: 'b', is_won: 0, is_lost: 0 },
      { id: 'w', is_won: 1, is_lost: 0 },
    ];
    expect(creatableStages({ stages: s }).map((x) => x.id)).toEqual(['a', 'b']);
    expect(creatableStages({ stages: s, createStageIds: ['b', 'w'] }).map((x) => x.id)).toEqual(['b']);
    expect(creatableStages({ stages: s, createStageIds: ['w'] }).map((x) => x.id)).toEqual(['w']);
    expect(creatableStages({ stages: s, createStageIds: null }).map((x) => x.id)).toEqual(['a', 'b']);
  });
});

// ---------- Servidor ----------

async function setup(label: string) {
  const w = await workspaceWithMember(label);
  const owner = { ...asOwner(w.owner), workspace: w.team } as SessionUser;
  const member = { ...asMember(w.owner, w.member), workspace: w.team } as SessionUser;
  const admin = { ...asMember(w.owner, w.friend, 'admin'), workspace: w.team } as SessionUser;
  const p = await createPipeline(w.owner.id, 'Sales');
  // createPipeline arma etapas por defecto: se sacan para que el pipeline tenga solo las de la prueba.
  await getDb().prepare('DELETE FROM crm_stages WHERE pipeline_id = ?').run(p.id);
  const lead = (await createStage(w.owner.id, p.id, { name: 'Lead' }))!;
  const qualified = (await createStage(w.owner.id, p.id, { name: 'Qualified' }))!;
  const demo = (await createStage(w.owner.id, p.id, { name: 'Demo' }))!;
  return { w, owner, member, admin, p, lead, qualified, demo };
}

const postDeal = (body: Record<string, unknown>) => dealsRoute.POST(json('http://t/api/crm/deals', 'POST', body));

describe('PATCH /api/crm/pipelines/[id]: createRule', () => {
  it('anónimo 401, otro workspace 404, miembro 403; admin y owner guardan (solo etapas del pipeline)', async () => {
    const s = await setup('pcr-acl');
    const other = await createPipeline(s.w.owner.id, 'Other');
    const foreign = (await createStage(s.w.owner.id, other.id, { name: 'X' }))!;
    const body = { createRule: { mode: 'some', stageIds: [s.lead.id, foreign.id] } };
    const status: Record<string, number> = {};
    for (const [name, user] of [
      ['anonymous', null],
      ['other_workspace', asOwner(s.w.stranger)],
      ['member', s.member],
      ['admin', s.admin],
      ['owner', s.owner],
    ] as const) {
      session.user = user;
      status[name] = (await pipelineRoute.PATCH(json(`http://t/api/crm/pipelines/${s.p.id}`, 'PATCH', body), ctx(s.p.id))).status;
    }
    expect(status).toEqual({ anonymous: 401, other_workspace: 404, member: 403, admin: 200, owner: 200 });
    const row = (await getDb().prepare('SELECT create_rule FROM crm_pipelines WHERE id = ?').get(s.p.id)) as { create_rule: string };
    expect(row.create_rule).toBe(JSON.stringify([s.lead.id]));
    // "Todas" se guarda como sin regla.
    await pipelineRoute.PATCH(json(`http://t/api/crm/pipelines/${s.p.id}`, 'PATCH', { createRule: { mode: 'all', stageIds: [] } }), ctx(s.p.id));
    expect(((await getDb().prepare('SELECT create_rule FROM crm_pipelines WHERE id = ?').get(s.p.id)) as { create_rule: string }).create_rule).toBe('');
  });
});

describe('POST /api/crm/deals con la regla', () => {
  it('miembro: 409 fuera de las etapas elegidas, 201 adentro; admin y owner crean donde sea', async () => {
    const s = await setup('pcr-deals');
    await setPipelineRules(s.w.owner.id, s.p.id, { create: { mode: 'some', stageIds: [s.lead.id, s.qualified.id] } });

    session.user = s.member;
    const blocked = await postDeal({ name: 'Nope', pipelineId: s.p.id, stageId: s.demo.id });
    expect(blocked.status).toBe(409);
    expect(await blocked.json()).toEqual({ error: 'pipeline_rule_create' });
    expect((await postDeal({ name: 'Yes', pipelineId: s.p.id, stageId: s.qualified.id })).status).toBe(201);
    const count = (await getDb().prepare('SELECT COUNT(*) AS n FROM crm_deals WHERE pipeline_id = ? AND name = ?').get(s.p.id, 'Nope')) as { n: number };
    expect(count.n).toBe(0);

    for (const u of [s.admin, s.owner]) {
      session.user = u;
      expect((await postDeal({ name: 'Admin', pipelineId: s.p.id, stageId: s.demo.id })).status).toBe(201);
    }
    // La lib (API pública, workflows, import) no la cumple.
    expect((await createDeal(s.w.owner.id, { name: 'Lib', pipelineId: s.p.id, stageId: s.demo.id })).ok).toBe(true);
  });

  it('un pipeline de otro workspace no revela su regla: el miembro recibe el error de siempre', async () => {
    const s = await setup('pcr-foreign');
    const strangerPipe = await createPipeline(s.w.stranger.id, 'Theirs');
    const strangerStage = (await createStage(s.w.stranger.id, strangerPipe.id, { name: 'S' }))!;
    const other = (await createStage(s.w.stranger.id, strangerPipe.id, { name: 'T' }))!;
    await setPipelineRules(s.w.stranger.id, strangerPipe.id, { create: { mode: 'some', stageIds: [other.id] } });
    session.user = s.member;
    const res = await postDeal({ name: 'X', pipelineId: strangerPipe.id, stageId: strangerStage.id });
    expect(res.status).toBe(400);
  });

  it('GET /api/crm/pipelines: createStageIds para el miembro, null para el owner', async () => {
    const s = await setup('pcr-list');
    await setPipelineRules(s.w.owner.id, s.p.id, { create: { mode: 'some', stageIds: [s.qualified.id] } });
    session.user = s.member;
    const mine = ((await (await pipelinesRoute.GET()).json()) as { rows: Array<{ id: string; createStageIds: string[] | null }> }).rows;
    expect(mine.find((p) => p.id === s.p.id)?.createStageIds).toEqual([s.qualified.id]);
    session.user = s.owner;
    const theirs = ((await (await pipelinesRoute.GET()).json()) as { rows: Array<{ id: string; createStageIds: string[] | null }> }).rows;
    expect(theirs.find((p) => p.id === s.p.id)?.createStageIds).toBeNull();
  });
});

describe('convertir un lead con la regla', () => {
  it('sin etapa elegida va a la primera permitida; el miembro no elige otra; el owner sí', async () => {
    const s = await setup('pcr-lead');
    await setPipelineRules(s.w.owner.id, s.p.id, { create: { mode: 'some', stageIds: [s.qualified.id] } });

    const l1 = await createLead(s.w.owner.id, { name: 'Lead one', ownerId: s.w.member.id });
    session.user = s.member;
    const blocked = await convertRoute.POST(
      json(`http://t/api/crm/leads/${l1.id}/convert`, 'POST', { pipelineId: s.p.id, stageId: s.demo.id }),
      ctx(l1.id),
    );
    expect(blocked.status).toBe(409);
    expect(await blocked.json()).toEqual({ error: 'pipeline_rule_create' });

    const ok = await convertRoute.POST(json(`http://t/api/crm/leads/${l1.id}/convert`, 'POST', { pipelineId: s.p.id }), ctx(l1.id));
    expect(ok.status).toBe(201);
    const { dealId } = (await ok.json()) as { dealId: string };
    const deal = (await getDb().prepare('SELECT stage_id FROM crm_deals WHERE id = ?').get(dealId)) as { stage_id: string };
    expect(deal.stage_id).toBe(s.qualified.id);

    const l2 = await createLead(s.w.owner.id, { name: 'Lead two', ownerId: s.w.member.id });
    session.user = s.owner;
    const free = await convertRoute.POST(
      json(`http://t/api/crm/leads/${l2.id}/convert`, 'POST', { pipelineId: s.p.id, stageId: s.demo.id }),
      ctx(l2.id),
    );
    expect(free.status).toBe(201);

    // Workflows y la lib: sin la opción, no la cumplen.
    const l3 = await createLead(s.w.owner.id, { name: 'Lead three' });
    expect((await convertLead(s.w.owner.id, l3.id, { pipelineId: s.p.id, stageId: s.demo.id })).ok).toBe(true);
  });
});
