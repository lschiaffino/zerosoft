/**
 * CRM: "limitar quién edita deals en estas etapas" (permisos de edición por
 * etapa de HubSpot). Lógica pura, la configuración (anónimo, otro workspace,
 * miembro, admin, owner; etapas y personas ajenas descartadas) y quién la
 * cumple: un miembro fuera de la lista no edita, mueve ni borra deals en esas
 * etapas, ni los lleva a ellas, ni los cambia en masa; uno en la lista sí;
 * owners, admins y la lib (workflows, API, import) no la cumplen.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createDeal, createPipeline, createStage, getDeal, setPipelineRules, updateDeal } from '@/lib/crm';
import { editRuleOf, serializeEditRule, stageLockedFor } from '@/lib/crm-pipeline-rules';
import { getDb } from '@/lib/db';
import type { SessionUser } from '@/lib/session';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({ ...((await orig()) as object), getCurrentUser: async () => session.user }));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

const dealRoute = await import('@/lib/routes/crm/deals/[id]/route');
const moveRoute = await import('@/lib/routes/crm/deals/[id]/move/route');
const pipelineRoute = await import('@/lib/routes/crm/pipelines/[id]/route');
const bulkRoute = await import('@/app/api/crm/deals/bulk/route');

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

describe('regla de edición (puro)', () => {
  it('parse/serialize toleran basura; sin etapas no hay regla', () => {
    expect(editRuleOf(null)).toBeNull();
    expect(editRuleOf({ edit_rule: 'nope' })).toBeNull();
    expect(editRuleOf({ edit_rule: JSON.stringify({ stageIds: [], people: ['p'] }) })).toBeNull();
    expect(editRuleOf({ edit_rule: JSON.stringify({ stageIds: ['s', 's', 3], people: 'x' }) })).toEqual({ stageIds: ['s'], people: [], teams: [], byStage: {} });
    expect(serializeEditRule({ stageIds: [], people: ['p'] })).toBe('');
    expect(serializeEditRule(null)).toBe('');
  });

  it('cerrada solo en las etapas elegidas y para quien no está en la lista', () => {
    const rule = { stageIds: ['contract'], people: ['ana'], teams: [], byStage: {} };
    expect(stageLockedFor(rule, 'contract', 'bob')).toBe(true);
    expect(stageLockedFor(rule, 'contract', 'ana')).toBe(false);
    expect(stageLockedFor(rule, 'demo', 'bob')).toBe(false);
    expect(stageLockedFor(null, 'contract', 'bob')).toBe(false);
    expect(stageLockedFor({ stageIds: ['contract'], people: [], teams: [], byStage: {} }, 'contract', 'ana')).toBe(true);
  });
});

async function setup(label: string) {
  const w = await workspaceWithMember(label);
  const owner = { ...asOwner(w.owner), workspace: w.team } as SessionUser;
  const member = { ...asMember(w.owner, w.member), workspace: w.team } as SessionUser;
  const friend = { ...asMember(w.owner, w.friend), workspace: w.team } as SessionUser;
  const admin = { ...asMember(w.owner, w.friend, 'admin'), workspace: w.team } as SessionUser;
  const p = await createPipeline(w.owner.id, 'Sales');
  await getDb().prepare('DELETE FROM crm_stages WHERE pipeline_id = ?').run(p.id);
  const demo = (await createStage(w.owner.id, p.id, { name: 'Demo' }))!;
  const contract = (await createStage(w.owner.id, p.id, { name: 'Contract' }))!;
  // Contract: solo `friend` (además de owners y admins) edita.
  await setPipelineRules(w.owner.id, p.id, { edit: { stageIds: [contract.id], people: [w.friend.id] } });
  const newDeal = async (stageId: string) => {
    const r = await createDeal(w.owner.id, { pipelineId: p.id, stageId, name: 'Deal', ownerId: w.member.id });
    if (!r.ok) throw new Error('deal');
    return r.deal;
  };
  return { w, owner, member, friend, admin, p, demo, contract, newDeal };
}

const stageOf = async (ws: string, id: string) => (await getDeal(ws, id))!.deal.stage_id;

describe('PATCH /api/crm/pipelines/[id]: editRule', () => {
  it('anónimo 401, otro workspace 404, miembro 403, admin y owner guardan; ajenos descartados', async () => {
    const s = await setup('per-acl');
    const other = await createPipeline(s.w.owner.id, 'Other');
    const foreign = (await createStage(s.w.owner.id, other.id, { name: 'X' }))!;
    const body = { editRule: { stageIds: [s.demo.id, foreign.id], people: [s.w.member.id, s.w.stranger.id] } };
    const status: Record<string, number> = {};
    for (const [name, user] of [
      ['anonymous', null],
      ['other_workspace', asOwner(s.w.stranger)],
      ['member', s.member],
      ['admin', s.admin],
      ['owner', s.owner],
    ] as const) {
      session.user = user;
      status[name] = (await pipelineRoute.PATCH(req(`http://t/api/crm/pipelines/${s.p.id}`, 'PATCH', body), ctx(s.p.id))).status;
    }
    expect(status).toEqual({ anonymous: 401, other_workspace: 404, member: 403, admin: 200, owner: 200 });
    const row = (await getDb().prepare('SELECT edit_rule FROM crm_pipelines WHERE id = ?').get(s.p.id)) as { edit_rule: string };
    expect(JSON.parse(row.edit_rule)).toEqual({ stageIds: [s.demo.id], people: [s.w.member.id] });
  });
});

describe('quién la cumple', () => {
  it('miembro fuera de la lista: no edita, mueve ni borra un deal en la etapa; sí en otra', async () => {
    const s = await setup('per-member');
    const locked = await s.newDeal(s.contract.id);
    const open = await s.newDeal(s.demo.id);
    session.user = s.member;

    const patch = await dealRoute.PATCH(req(`http://t/api/crm/deals/${locked.id}`, 'PATCH', { amount: 999 }), ctx(locked.id));
    expect(patch.status).toBe(403);
    expect(await patch.json()).toEqual({ error: 'stage_locked' });
    expect((await getDeal(s.w.owner.id, locked.id))!.deal.amount).not.toBe(999);

    const out = await moveRoute.POST(req(`http://t/api/crm/deals/${locked.id}/move`, 'POST', { stageId: s.demo.id }), ctx(locked.id));
    expect(out.status).toBe(403);
    expect(await stageOf(s.w.owner.id, locked.id)).toBe(s.contract.id);
    // Tampoco lo lleva a la etapa cerrada; dryRun lo avisa sin mover.
    const dry = await moveRoute.POST(req(`http://t/api/crm/deals/${open.id}/move`, 'POST', { stageId: s.contract.id, dryRun: true }), ctx(open.id));
    expect(((await dry.json()) as { blocked?: string }).blocked).toBe('stage_locked');
    const into = await moveRoute.POST(req(`http://t/api/crm/deals/${open.id}/move`, 'POST', { stageId: s.contract.id }), ctx(open.id));
    expect(into.status).toBe(403);
    expect(await stageOf(s.w.owner.id, open.id)).toBe(s.demo.id);

    expect((await dealRoute.DELETE(req(`http://t/api/crm/deals/${locked.id}`, 'DELETE'), ctx(locked.id))).status).toBe(403);
    expect(await getDeal(s.w.owner.id, locked.id)).toBeTruthy();

    // En otra etapa edita como siempre.
    expect((await dealRoute.PATCH(req(`http://t/api/crm/deals/${open.id}`, 'PATCH', { amount: 5 }), ctx(open.id))).status).toBe(200);
  });

  it('la persona de la lista, admins y owners editan y mueven; la lib no cumple la regla', async () => {
    const s = await setup('per-allowed');
    for (const u of [s.friend, s.admin, s.owner]) {
      const d = await s.newDeal(s.contract.id);
      session.user = u;
      expect((await dealRoute.PATCH(req(`http://t/api/crm/deals/${d.id}`, 'PATCH', { amount: 7 }), ctx(d.id))).status).toBe(200);
      expect((await moveRoute.POST(req(`http://t/api/crm/deals/${d.id}/move`, 'POST', { stageId: s.demo.id }), ctx(d.id))).status).toBe(200);
    }
    const d = await s.newDeal(s.contract.id);
    expect(await updateDeal(s.w.owner.id, d.id, { amount: 3 })).toBeTruthy();
  });

  it('edición en masa: los deals de la etapa cerrada cuentan como bloqueados', async () => {
    const s = await setup('per-bulk');
    const locked = await s.newDeal(s.contract.id);
    const open = await s.newDeal(s.demo.id);
    session.user = s.member;
    const res = await bulkRoute.POST(req('http://t/api/crm/deals/bulk', 'POST', { ids: [locked.id, open.id], action: 'set_property', field: 'nextStep', value: 'Call' }));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ count: 1, blocked: 1 });
    expect((await getDeal(s.w.owner.id, locked.id))!.deal.next_step ?? '').not.toBe('Call');
    expect((await getDeal(s.w.owner.id, open.id))!.deal.next_step).toBe('Call');
    // Mover en masa a la etapa cerrada: bloqueado.
    const move = await bulkRoute.POST(req('http://t/api/crm/deals/bulk', 'POST', { ids: [open.id], action: 'set_property', field: 'stageId', value: s.contract.id }));
    expect(await move.json()).toMatchObject({ count: 0, blocked: 1 });
    expect(await stageOf(s.w.owner.id, open.id)).toBe(s.demo.id);
  });
});
