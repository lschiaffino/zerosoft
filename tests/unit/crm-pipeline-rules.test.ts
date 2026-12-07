/**
 * CRM: reglas de pipeline (no saltear etapas, no volver atrás), como las de
 * HubSpot. Lógica pura, quién las cumple (personas sin rol de admin desde la
 * app y la edición en masa) y quién no (owners, admins, workflows, la API), y
 * acceso a la configuración: anónimo, otro workspace, miembro y owner.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createDeal, createPipeline, createStage, getDeal, moveDeal, setPipelineRules } from '@/lib/crm';
import {
  allowedTargets,
  parseStageRule,
  pipelineRuleViolation,
  pipelineRulesOf,
  serializeStageRule,
  type PipelineRules,
  type StageRule,
} from '@/lib/crm-pipeline-rules';
import { getDb } from '@/lib/db';
import type { SessionUser } from '@/lib/session';
import { asMember, asOwner, roles, workspaceWithMember } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({ ...((await orig()) as object), getCurrentUser: async () => session.user }));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

const moveRoute = await import('@/lib/routes/crm/deals/[id]/move/route');
const pipelineRoute = await import('@/lib/routes/crm/pipelines/[id]/route');
const bulkRoute = await import('@/app/api/crm/deals/bulk/route');

beforeEach(() => {
  session.user = null;
});

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const json = (url: string, method: string, body: unknown) =>
  new NextRequest(url, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }) as never;

// ---------- Lógica pura ----------

const S = [
  { id: 'lead', is_won: 0, is_lost: 0 },
  { id: 'contacted', is_won: 0, is_lost: 0 },
  { id: 'demo', is_won: 0, is_lost: 0 },
  { id: 'proposal', is_won: 0, is_lost: 0 },
  { id: 'won', is_won: 1, is_lost: 0 },
  { id: 'lost', is_won: 0, is_lost: 1 },
];
const OFF: StageRule = { mode: 'off', stageIds: [] };
const ALL: StageRule = { mode: 'all', stageIds: [] };
const rules = (r: Partial<PipelineRules>): PipelineRules => ({ skip: OFF, back: OFF, ...r });

describe('pipelineRuleViolation (puro)', () => {
  it('sin reglas todo se puede', () => {
    expect(pipelineRuleViolation(S, 'lead', 'proposal', rules({}))).toBeNull();
    expect(pipelineRuleViolation(S, 'proposal', 'lead', rules({}))).toBeNull();
  });

  it('no saltear (todas): de a una etapa; ganado y perdido siempre se pueden', () => {
    const r = rules({ skip: ALL });
    expect(pipelineRuleViolation(S, 'lead', 'contacted', r)).toBeNull();
    expect(pipelineRuleViolation(S, 'lead', 'demo', r)).toBe('pipeline_rule_skip');
    expect(pipelineRuleViolation(S, 'lead', 'won', r)).toBeNull();
    expect(pipelineRuleViolation(S, 'lead', 'lost', r)).toBeNull();
    // Volver atrás no es saltear.
    expect(pipelineRuleViolation(S, 'proposal', 'lead', r)).toBeNull();
  });

  it('no saltear (elegidas): solo bloquea pasar por encima de esas etapas', () => {
    const r = rules({ skip: { mode: 'some', stageIds: ['demo'] } });
    expect(pipelineRuleViolation(S, 'lead', 'demo', r)).toBeNull(); // saltea contacted, que no está elegida
    expect(pipelineRuleViolation(S, 'lead', 'proposal', r)).toBe('pipeline_rule_skip');
    expect(pipelineRuleViolation(S, 'demo', 'proposal', r)).toBeNull();
  });

  it('no volver atrás (todas): solo hacia adelante; un deal cerrado se reabre donde sea', () => {
    const r = rules({ back: ALL });
    expect(pipelineRuleViolation(S, 'demo', 'contacted', r)).toBe('pipeline_rule_backward');
    expect(pipelineRuleViolation(S, 'demo', 'proposal', r)).toBeNull();
    expect(pipelineRuleViolation(S, 'won', 'lead', r)).toBeNull();
    expect(pipelineRuleViolation(S, 'lost', 'contacted', r)).toBeNull();
  });

  it('no volver atrás (elegidas): una vez alcanzada la etapa, no antes de ella', () => {
    const r = rules({ back: { mode: 'some', stageIds: ['demo'] } });
    expect(pipelineRuleViolation(S, 'contacted', 'lead', r)).toBeNull(); // todavía no llegó a demo
    expect(pipelineRuleViolation(S, 'demo', 'contacted', r)).toBe('pipeline_rule_backward');
    expect(pipelineRuleViolation(S, 'proposal', 'demo', r)).toBeNull(); // vuelve, pero no antes de demo
    expect(pipelineRuleViolation(S, 'proposal', 'lead', r)).toBe('pipeline_rule_backward');
  });

  it('las etapas cerradas del medio no cuentan como salteadas', () => {
    const mixed = [S[0], { id: 'lost', is_won: 0, is_lost: 1 }, S[1]];
    expect(pipelineRuleViolation(mixed, 'lead', 'contacted', rules({ skip: ALL }))).toBeNull();
  });

  it('etapas desconocidas o la misma etapa no se bloquean', () => {
    const r = rules({ skip: ALL, back: ALL });
    expect(pipelineRuleViolation(S, 'gone', 'proposal', r)).toBeNull();
    expect(pipelineRuleViolation(S, null, 'proposal', r)).toBeNull();
    expect(pipelineRuleViolation(S, 'demo', 'demo', r)).toBeNull();
  });

  it('allowedTargets lista a dónde se puede ir', () => {
    const r = rules({ skip: ALL, back: ALL });
    expect([...allowedTargets(S, 'contacted', r)].sort()).toEqual(['contacted', 'demo', 'lost', 'won']);
  });

  it('parse y serialize toleran basura y normalizan', () => {
    expect(parseStageRule('')).toEqual(OFF);
    expect(parseStageRule('all')).toEqual(ALL);
    expect(parseStageRule('["a","a",3,""]')).toEqual({ mode: 'some', stageIds: ['a'] });
    expect(parseStageRule('[]')).toEqual(OFF);
    expect(parseStageRule('{')).toEqual(OFF);
    expect(serializeStageRule({ mode: 'some', stageIds: [] })).toBe('');
    expect(serializeStageRule({ mode: 'some', stageIds: ['x', 'x'] })).toBe('["x"]');
    expect(serializeStageRule(ALL)).toBe('all');
    expect(pipelineRulesOf(null)).toEqual({ skip: OFF, back: OFF });
  });
});

// ---------- Servidor ----------

async function setup(label: string) {
  const w = await workspaceWithMember(label);
  const owner = { ...asOwner(w.owner), workspace: w.team } as SessionUser;
  const member = { ...asMember(w.owner, w.member), workspace: w.team } as SessionUser;
  const admin = { ...asMember(w.owner, w.friend, 'admin'), workspace: w.team } as SessionUser;
  const p = await createPipeline(w.owner.id, 'Sales');
  const lead = (await createStage(w.owner.id, p.id, { name: 'Lead' }))!;
  const contacted = (await createStage(w.owner.id, p.id, { name: 'Contacted' }))!;
  const demo = (await createStage(w.owner.id, p.id, { name: 'Demo' }))!;
  const won = (await createStage(w.owner.id, p.id, { name: 'Won' }))!;
  await getDb().prepare('UPDATE crm_stages SET is_won = 1 WHERE id = ?').run(won.id);
  const newDeal = async (stageId = lead.id) => {
    const r = await createDeal(w.owner.id, { pipelineId: p.id, stageId, name: 'Deal', ownerId: w.member.id });
    if (!r.ok) throw new Error('deal');
    return r.deal;
  };
  return { w, owner, member, admin, p, lead, contacted, demo, won, newDeal };
}

describe('moveDeal y las reglas', () => {
  it('solo las cumple quien pide pipelineRules (workflows, import y API no)', async () => {
    const s = await setup('plr-move');
    await setPipelineRules(s.w.owner.id, s.p.id, { skip: { mode: 'all', stageIds: [] } });
    const d1 = await s.newDeal();
    const blocked = await moveDeal(s.w.owner.id, d1.id, s.demo.id, null, undefined, '', { pipelineRules: true });
    expect(blocked).toEqual({ ok: false, reason: 'pipeline_rule', violation: 'pipeline_rule_skip' });
    expect((await getDeal(s.w.owner.id, d1.id))!.deal.stage_id).toBe(s.lead.id);
    const free = await moveDeal(s.w.owner.id, d1.id, s.demo.id);
    expect(free.ok).toBe(true);
  });

  it('setPipelineRules ignora etapas de otro pipeline', async () => {
    const s = await setup('plr-own');
    const other = await createPipeline(s.w.owner.id, 'Other');
    const foreign = (await createStage(s.w.owner.id, other.id, { name: 'X' }))!;
    const row = await setPipelineRules(s.w.owner.id, s.p.id, { back: { mode: 'some', stageIds: [foreign.id, s.demo.id] } });
    expect(row!.back_rule).toBe(JSON.stringify([s.demo.id]));
    expect(await setPipelineRules(s.w.stranger.id, s.p.id, { back: { mode: 'all', stageIds: [] } })).toBeNull();
  });
});

describe('PATCH /api/crm/pipelines/[id]: reglas', () => {
  it('anónimo 401, otro workspace 404, miembro 403, owner guarda', async () => {
    const s = await setup('plr-acl');
    const body = { skipRule: { mode: 'all', stageIds: [] } };
    const status: Record<string, number> = {};
    for (const r of roles(s.w)) {
      session.user = r.name === 'owner' ? s.owner : r.name === 'teammate' ? s.member : r.user;
      const res = await pipelineRoute.PATCH(json(`http://t/api/crm/pipelines/${s.p.id}`, 'PATCH', body), ctx(s.p.id));
      status[r.name] = res.status;
    }
    expect(status).toEqual({ anonymous: 401, other_workspace: 404, teammate: 403, owner: 200 });
    const row = (await getDb().prepare('SELECT skip_rule, back_rule FROM crm_pipelines WHERE id = ?').get(s.p.id)) as {
      skip_rule: string;
      back_rule: string;
    };
    expect(row).toEqual({ skip_rule: 'all', back_rule: '' });
  });

  it('renombrar: miembro 403, admin 200; un body vacío es inválido', async () => {
    const s = await setup('plr-rename');
    session.user = s.member;
    const no = await pipelineRoute.PATCH(json(`http://t/api/crm/pipelines/${s.p.id}`, 'PATCH', { name: 'Renamed' }), ctx(s.p.id));
    expect(no.status).toBe(403);
    session.user = s.admin;
    const ok = await pipelineRoute.PATCH(json(`http://t/api/crm/pipelines/${s.p.id}`, 'PATCH', { name: 'Renamed' }), ctx(s.p.id));
    expect(ok.status).toBe(200);
    const bad = await pipelineRoute.PATCH(json(`http://t/api/crm/pipelines/${s.p.id}`, 'PATCH', {}), ctx(s.p.id));
    expect(bad.status).toBe(400);
  });
});

describe('POST /api/crm/deals/[id]/move con reglas', () => {
  it('miembro: 409 al saltear o volver; dryRun lo avisa sin mover; owner y admin pasan', async () => {
    const s = await setup('plr-route');
    await setPipelineRules(s.w.owner.id, s.p.id, { skip: { mode: 'all', stageIds: [] }, back: { mode: 'all', stageIds: [] } });
    const deal = await s.newDeal();
    const url = `http://t/api/crm/deals/${deal.id}/move`;

    session.user = s.member;
    const dry = await moveRoute.POST(json(url, 'POST', { stageId: s.demo.id, dryRun: true }), ctx(deal.id));
    expect(dry.status).toBe(200);
    expect(((await dry.json()) as { blocked?: string }).blocked).toBe('pipeline_rule_skip');

    const skip = await moveRoute.POST(json(url, 'POST', { stageId: s.demo.id, fields: { description: 'x' } }), ctx(deal.id));
    expect(skip.status).toBe(409);
    expect(await skip.json()).toEqual({ error: 'pipeline_rule_skip' });
    // Nada se guardó: ni la etapa ni los campos que venían con el movimiento.
    const after = (await getDeal(s.w.owner.id, deal.id))!.deal;
    expect(after.stage_id).toBe(s.lead.id);
    expect(after.description).toBe('');

    const step = await moveRoute.POST(json(url, 'POST', { stageId: s.contacted.id }), ctx(deal.id));
    expect(step.status).toBe(200);
    const back = await moveRoute.POST(json(url, 'POST', { stageId: s.lead.id }), ctx(deal.id));
    expect(back.status).toBe(409);
    expect(await back.json()).toEqual({ error: 'pipeline_rule_backward' });
    // Ganar saltando etapas siempre se puede.
    const win = await moveRoute.POST(json(url, 'POST', { stageId: s.won.id }), ctx(deal.id));
    expect(win.status).toBe(200);

    session.user = s.admin;
    const adminSkip = await moveRoute.POST(json(url, 'POST', { stageId: s.lead.id }), ctx(deal.id));
    expect(adminSkip.status).toBe(200);
    session.user = s.owner;
    const ownerSkip = await moveRoute.POST(json(url, 'POST', { stageId: s.demo.id }), ctx(deal.id));
    expect(ownerSkip.status).toBe(200);
  });

  it('edición en masa de la etapa: el miembro cuenta los bloqueados, el owner mueve todo', async () => {
    const s = await setup('plr-bulk');
    await setPipelineRules(s.w.owner.id, s.p.id, { skip: { mode: 'all', stageIds: [] } });
    const a = await s.newDeal(s.lead.id);
    const b = await s.newDeal(s.contacted.id);
    const req = () =>
      json('http://t/api/crm/deals/bulk', 'POST', { action: 'set_property', ids: [a.id, b.id], field: 'stageId', value: s.demo.id });

    session.user = s.member;
    const res = await bulkRoute.POST(req());
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ count: 1, blocked: 1 });
    expect((await getDeal(s.w.owner.id, a.id))!.deal.stage_id).toBe(s.lead.id);
    expect((await getDeal(s.w.owner.id, b.id))!.deal.stage_id).toBe(s.demo.id);

    session.user = s.owner;
    const res2 = await bulkRoute.POST(req());
    expect(await res2.json()).toMatchObject({ count: 2, blocked: 0 });
    expect((await getDeal(s.w.owner.id, a.id))!.deal.stage_id).toBe(s.demo.id);
  });
});
