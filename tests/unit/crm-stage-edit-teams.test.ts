/**
 * CRM: "quién edita en estas etapas" también por equipos de venta (como
 * "Specific users and teams" del "Control editing access" de HubSpot). Lógica
 * pura (parse, serialize, quién edita, la regla vista por el cliente), la
 * configuración (equipos de otro workspace descartados) y quién la cumple en
 * deals y leads: un miembro de un equipo elegido edita y mueve; uno fuera de
 * los equipos y de la lista, no.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createDeal, createPipeline, createStage, getDeal } from '@/lib/crm';
import { createLead, ensureLeadStages, getLead } from '@/lib/crm-leads';
import { getObjectRules, setObjectRules } from '@/lib/crm-object-rules';
import { editRuleForViewer, editRuleOf, serializeEditRule, stageLockedFor } from '@/lib/crm-pipeline-rules';
import { createSalesTeam } from '@/lib/crm-visibility';
import { getDb } from '@/lib/db';
import type { SessionUser } from '@/lib/session';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({ ...((await orig()) as object), getCurrentUser: async () => session.user }));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

const dealRoute = await import('@/lib/routes/crm/deals/[id]/route');
const moveRoute = await import('@/lib/routes/crm/deals/[id]/move/route');
const pipelineRoute = await import('@/lib/routes/crm/pipelines/[id]/route');
const rulesRoute = await import('@/app/api/crm/stage-rules/route');
const leadRoute = await import('@/lib/routes/crm/leads/[id]/route');

beforeEach(() => {
  session.user = null;
});

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const req = (url: string, method: string, body?: unknown) =>
  new NextRequest(url, {
    method,
    headers: { 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }) as never;

describe('regla de edición con equipos (puro)', () => {
  it('parse y serialize: equipos opcionales; sin equipos se guarda como antes', () => {
    expect(editRuleOf({ edit_rule: JSON.stringify({ stageIds: ['s'], people: ['p'] }) })).toEqual({ stageIds: ['s'], people: ['p'], teams: [], byStage: {} });
    expect(editRuleOf({ edit_rule: JSON.stringify({ stageIds: ['s'], people: [], teams: ['t', 't', 4] }) })).toEqual({ stageIds: ['s'], people: [], teams: ['t'], byStage: {} });
    expect(serializeEditRule({ stageIds: ['s'], people: ['p'] })).toBe(JSON.stringify({ stageIds: ['s'], people: ['p'] }));
    expect(serializeEditRule({ stageIds: ['s'], people: ['p'], teams: [] })).toBe(JSON.stringify({ stageIds: ['s'], people: ['p'] }));
    expect(serializeEditRule({ stageIds: ['s'], people: [], teams: ['t'] })).toBe(JSON.stringify({ stageIds: ['s'], people: [], teams: ['t'] }));
    expect(serializeEditRule({ stageIds: [], people: [], teams: ['t'] })).toBe('');
  });

  it('edita quien está en la lista o en un equipo elegido; los demás no', () => {
    const rule = { stageIds: ['contract'], people: ['ana'], teams: ['east'], byStage: {} };
    expect(stageLockedFor(rule, 'contract', 'bob', ['east'])).toBe(false);
    expect(stageLockedFor(rule, 'contract', 'bob', ['west'])).toBe(true);
    expect(stageLockedFor(rule, 'contract', 'bob')).toBe(true);
    expect(stageLockedFor(rule, 'contract', 'ana')).toBe(false);
    expect(stageLockedFor(rule, 'demo', 'bob', [])).toBe(false);
  });

  it('la regla que ve el cliente: solo las etapas donde no edita, sin listas de personas ni equipos', () => {
    const rule = { stageIds: ['demo', 'contract'], people: ['ana'], teams: ['east'], byStage: { contract: { people: ['carl'], teams: [] } } };
    expect(editRuleForViewer(rule, 'bob', ['east'])).toEqual({ stageIds: ['contract'], people: [], teams: [], byStage: {} });
    expect(editRuleForViewer(rule, 'carl', ['west'])).toEqual({ stageIds: ['demo'], people: [], teams: [], byStage: {} });
    expect(editRuleForViewer(rule, 'ana', [])).toEqual({ stageIds: ['contract'], people: [], teams: [], byStage: {} });
    expect(editRuleForViewer({ ...rule, byStage: {} }, 'ana', [])).toBeNull();
    expect(editRuleForViewer(null, 'bob', ['east'])).toBeNull();
  });

  it('lista propia por etapa: reemplaza a la común en esa etapa; las de etapas no elegidas se descartan', () => {
    const raw = { stageIds: ['demo', 'contract'], people: ['ana'], byStage: { contract: { people: ['bob'], teams: ['east'] }, lost: { people: ['x'] } } };
    const rule = editRuleOf({ edit_rule: JSON.stringify(raw) })!;
    expect(rule.byStage).toEqual({ contract: { people: ['bob'], teams: ['east'] } });
    expect(stageLockedFor(rule, 'demo', 'ana')).toBe(false);
    expect(stageLockedFor(rule, 'contract', 'ana')).toBe(true);
    expect(stageLockedFor(rule, 'contract', 'bob')).toBe(false);
    expect(stageLockedFor(rule, 'contract', 'carl', ['east'])).toBe(false);
    expect(stageLockedFor(rule, 'demo', 'carl', ['east'])).toBe(true);
    expect(JSON.parse(serializeEditRule(raw))).toEqual({ stageIds: ['demo', 'contract'], people: ['ana'], byStage: { contract: { people: ['bob'], teams: ['east'] } } });
    // Una lista propia vacía: en esa etapa solo owners y admins.
    expect(stageLockedFor(editRuleOf({ edit_rule: JSON.stringify({ stageIds: ['demo'], people: ['ana'], byStage: { demo: {} } }) }), 'demo', 'ana')).toBe(true);
  });
});

async function setup(label: string) {
  const w = await workspaceWithMember(label);
  const owner = { ...asOwner(w.owner), workspace: w.team } as SessionUser;
  const member = { ...asMember(w.owner, w.member), workspace: w.team } as SessionUser;
  const friend = { ...asMember(w.owner, w.friend), workspace: w.team } as SessionUser;
  // `friend` está en el equipo East; `member` en ninguno.
  const team = await createSalesTeam(w.owner.id, { name: 'East', members: [w.friend.id] });
  return { w, owner, member, friend, team };
}

describe('deals: equipos en "quién edita en estas etapas"', () => {
  it('el PATCH guarda equipos del workspace y descarta los ajenos', async () => {
    const s = await setup('set-deal-acl');
    const other = await setup('set-deal-other');
    const p = await createPipeline(s.w.owner.id, 'Sales');
    const contract = (await createStage(s.w.owner.id, p.id, { name: 'Contract' }))!;
    session.user = s.owner;
    const res = await pipelineRoute.PATCH(
      req(`http://t/api/crm/pipelines/${p.id}`, 'PATCH', { editRule: { stageIds: [contract.id], people: [], teams: [s.team.id, other.team.id] } }),
      ctx(p.id),
    );
    expect(res.status).toBe(200);
    const row = (await getDb().prepare('SELECT edit_rule FROM crm_pipelines WHERE id = ?').get(p.id)) as { edit_rule: string };
    expect(JSON.parse(row.edit_rule)).toEqual({ stageIds: [contract.id], people: [], teams: [s.team.id] });
    // Un miembro no la cambia.
    session.user = s.member;
    expect((await pipelineRoute.PATCH(req(`http://t/api/crm/pipelines/${p.id}`, 'PATCH', { editRule: { stageIds: [], people: [] } }), ctx(p.id))).status).toBe(403);
  });

  it('miembro del equipo edita y mueve; fuera del equipo, 403', async () => {
    const s = await setup('set-deal-use');
    const p = await createPipeline(s.w.owner.id, 'Sales');
    await getDb().prepare('DELETE FROM crm_stages WHERE pipeline_id = ?').run(p.id);
    const demo = (await createStage(s.w.owner.id, p.id, { name: 'Demo' }))!;
    const contract = (await createStage(s.w.owner.id, p.id, { name: 'Contract' }))!;
    session.user = s.owner;
    expect(
      (await pipelineRoute.PATCH(req(`http://t/api/crm/pipelines/${p.id}`, 'PATCH', { editRule: { stageIds: [contract.id], people: [], teams: [s.team.id] } }), ctx(p.id)))
        .status,
    ).toBe(200);
    const newDeal = async (stageId: string) => {
      const r = await createDeal(s.w.owner.id, { pipelineId: p.id, stageId, name: 'Deal', ownerId: s.w.member.id });
      if (!r.ok) throw new Error('deal');
      return r.deal;
    };

    const a = await newDeal(contract.id);
    session.user = s.member;
    expect((await dealRoute.PATCH(req(`http://t/api/crm/deals/${a.id}`, 'PATCH', { amount: 9 }), ctx(a.id))).status).toBe(403);
    expect((await moveRoute.POST(req(`http://t/api/crm/deals/${a.id}/move`, 'POST', { stageId: demo.id }), ctx(a.id))).status).toBe(403);
    expect((await getDeal(s.w.owner.id, a.id))!.deal.stage_id).toBe(contract.id);

    session.user = s.friend;
    expect((await dealRoute.PATCH(req(`http://t/api/crm/deals/${a.id}`, 'PATCH', { amount: 9 }), ctx(a.id))).status).toBe(200);
    expect((await moveRoute.POST(req(`http://t/api/crm/deals/${a.id}/move`, 'POST', { stageId: demo.id }), ctx(a.id))).status).toBe(200);
    // Y lo vuelve a llevar a la etapa cerrada.
    expect((await moveRoute.POST(req(`http://t/api/crm/deals/${a.id}/move`, 'POST', { stageId: contract.id }), ctx(a.id))).status).toBe(200);
    expect((await getDeal(s.w.owner.id, a.id))!.deal.stage_id).toBe(contract.id);
  });
});

describe('leads: equipos en "quién edita en estas etapas"', () => {
  it('guarda equipos (ajenos descartados); el miembro del equipo edita, el resto recibe 403', async () => {
    const s = await setup('set-lead');
    const other = await setup('set-lead-other');
    const stages = await ensureLeadStages(s.w.owner.id);
    const [, att, con] = stages.map((x) => x.id);
    session.user = s.owner;
    const saved = await rulesRoute.PATCH(
      req('http://t/api/crm/stage-rules', 'PATCH', { object: 'lead', editRule: { stageIds: [con], people: [], teams: [s.team.id, other.team.id] } }),
    );
    expect(saved.status).toBe(200);
    expect(JSON.parse((await getObjectRules(s.w.owner.id, 'lead')).edit_rule)).toEqual({ stageIds: [con], people: [], teams: [s.team.id] });

    const lead = await createLead(s.w.owner.id, { name: 'Lead', stageId: con, ownerId: s.w.member.id });
    const patch = (body: unknown) => leadRoute.PATCH(req(`http://t/api/crm/leads/${lead.id}`, 'PATCH', body), ctx(lead.id));
    session.user = s.member;
    const denied = await patch({ name: 'X' });
    expect(denied.status).toBe(403);
    expect(await denied.json()).toEqual({ error: 'lead_stage_locked' });
    session.user = s.friend;
    expect((await patch({ stageId: att })).status).toBe(200);
    expect((await getLead(s.w.owner.id, lead.id))!.stage_id).toBe(att);

    // Sin equipos en la regla, el mismo miembro del equipo ya no edita.
    await setObjectRules(s.w.owner.id, 'lead', { edit: { stageIds: [att], people: [] } });
    expect((await patch({ name: 'Y' })).status).toBe(403);
  });
});

describe('deals: lista propia por etapa', () => {
  it('el PATCH guarda la lista de cada etapa (ajenos descartados) y cada etapa usa la suya', async () => {
    const s = await setup('set-by-stage');
    const other = await setup('set-by-stage-other');
    const p = await createPipeline(s.w.owner.id, 'Sales');
    await getDb().prepare('DELETE FROM crm_stages WHERE pipeline_id = ?').run(p.id);
    const demo = (await createStage(s.w.owner.id, p.id, { name: 'Demo' }))!;
    const contract = (await createStage(s.w.owner.id, p.id, { name: 'Contract' }))!;
    const foreign = (await createStage(other.w.owner.id, (await createPipeline(other.w.owner.id, 'X')).id, { name: 'X' }))!;
    session.user = s.owner;
    // Demo: `member` (la común). Contract: solo el equipo East (`friend`).
    const body = {
      editRule: {
        stageIds: [demo.id, contract.id],
        people: [s.w.member.id],
        byStage: {
          [contract.id]: { people: [s.w.stranger.id], teams: [s.team.id, other.team.id] },
          [foreign.id]: { people: [s.w.member.id] },
        },
      },
    };
    expect((await pipelineRoute.PATCH(req(`http://t/api/crm/pipelines/${p.id}`, 'PATCH', body), ctx(p.id))).status).toBe(200);
    const row = (await getDb().prepare('SELECT edit_rule FROM crm_pipelines WHERE id = ?').get(p.id)) as { edit_rule: string };
    expect(JSON.parse(row.edit_rule)).toEqual({
      stageIds: [demo.id, contract.id],
      people: [s.w.member.id],
      byStage: { [contract.id]: { people: [], teams: [s.team.id] } },
    });

    const newDeal = async (stageId: string) => {
      const r = await createDeal(s.w.owner.id, { pipelineId: p.id, stageId, name: 'Deal', ownerId: s.w.member.id });
      if (!r.ok) throw new Error('deal');
      return r.deal;
    };
    const inDemo = await newDeal(demo.id);
    const inContract = await newDeal(contract.id);
    const amount = (u: SessionUser, id: string) => {
      session.user = u;
      return dealRoute.PATCH(req(`http://t/api/crm/deals/${id}`, 'PATCH', { amount: 4 }), ctx(id));
    };
    expect((await amount(s.member, inDemo.id)).status).toBe(200);
    expect((await amount(s.member, inContract.id)).status).toBe(403);
    expect((await amount(s.friend, inContract.id)).status).toBe(200);
    expect((await amount(s.friend, inDemo.id)).status).toBe(403);
    // `member` tampoco lleva un deal de Demo a Contract.
    session.user = s.member;
    expect((await moveRoute.POST(req(`http://t/api/crm/deals/${inDemo.id}/move`, 'POST', { stageId: contract.id }), ctx(inDemo.id))).status).toBe(403);
  });
});

describe('leads: lista propia por etapa', () => {
  it('se guarda y se cumple igual que en deals', async () => {
    const s = await setup('set-lead-by-stage');
    const [, att, con] = (await ensureLeadStages(s.w.owner.id)).map((x) => x.id);
    await setObjectRules(s.w.owner.id, 'lead', { edit: { stageIds: [att, con], people: [s.w.member.id], byStage: { [con]: { people: [s.w.friend.id] } } } });
    expect(JSON.parse((await getObjectRules(s.w.owner.id, 'lead')).edit_rule)).toEqual({
      stageIds: [att, con],
      people: [s.w.member.id],
      byStage: { [con]: { people: [s.w.friend.id], teams: [] } },
    });
    const lead = await createLead(s.w.owner.id, { name: 'Lead', stageId: con, ownerId: s.w.member.id });
    const patch = (u: SessionUser) => {
      session.user = u;
      return leadRoute.PATCH(req(`http://t/api/crm/leads/${lead.id}`, 'PATCH', { name: 'Z' }), ctx(lead.id));
    };
    expect((await patch(s.member)).status).toBe(403);
    expect((await patch(s.friend)).status).toBe(200);
  });
});
