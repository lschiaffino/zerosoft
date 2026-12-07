/**
 * CRM: "limitar un pipeline a algunas personas o equipos" (el acceso a
 * pipelines de HubSpot). Lógica pura, la configuración (solo owners y admins,
 * personas y equipos ajenos descartados) y quién la cumple: una persona sin
 * acceso no ve el pipeline ni sus deals en el selector, el board, la tabla,
 * la ficha, la búsqueda, los reportes, las asociaciones, la papelera ni la API
 * v1, y no crea, convierte ni mueve deals ahí; una persona elegida o de un
 * equipo elegido sí; owners y admins siempre. Los deals que ya estaban quedan
 * intactos.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import {
  createActivity,
  createContact,
  createDeal,
  createPipeline,
  createStage,
  deleteDeal,
  getContact,
  getCrmReports,
  getDeal,
  listDeals,
  listPipelinesWithStages,
  searchAll,
  setPipelineAccess,
} from '@/lib/crm';
import { accessRuleOf, canAccessPipeline, serializeAccessRule } from '@/lib/crm-pipeline-rules';
import {
  canSeeActivity,
  createSalesTeam,
  makeScope,
  ownerScopeFor,
  ownerScopeSql,
  scopeContactDetail,
  setMemberVisibility,
  visibleIds,
  type OwnerScope,
} from '@/lib/crm-visibility';
import { reportForecast, reportFunnel, reportKpis, reportRange } from '@/lib/crm-reports';
import { quotaProgress, upsertQuota } from '@/lib/crm-quotas';
import { listTrash } from '@/lib/crm-trash';
import { createLead } from '@/lib/crm-leads';
import { createApiKey } from '@/lib/api-auth';
import { getDb } from '@/lib/db';
import type { SessionUser } from '@/lib/session';
import { addMember } from '@/lib/teams';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';
import { makeUser } from './helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({ ...((await orig()) as object), getCurrentUser: async () => session.user }));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

const pipelinesRoute = await import('@/app/api/crm/pipelines/route');
const pipelineRoute = await import('@/lib/routes/crm/pipelines/[id]/route');
const dealsRoute = await import('@/app/api/crm/deals/route');
const dealRoute = await import('@/lib/routes/crm/deals/[id]/route');
const moveRoute = await import('@/lib/routes/crm/deals/[id]/move/route');
const convertRoute = await import('@/lib/routes/crm/leads/[id]/convert/route');
const v1Pipelines = await import('@/app/api/v1/crm/pipelines/route');
const v1Deals = await import('@/app/api/v1/crm/deals/route');

beforeEach(() => {
  session.user = null;
});

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const req = (url: string, method = 'GET', body?: unknown, key?: string) =>
  new NextRequest(url, {
    method,
    headers: { 'content-type': 'application/json', ...(key ? { authorization: `Bearer ${key}` } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }) as never;

describe('regla de acceso (puro)', () => {
  it('parse/serialize toleran basura; null = todos', () => {
    expect(accessRuleOf(null)).toBeNull();
    expect(accessRuleOf({ access_rule: '' })).toBeNull();
    expect(accessRuleOf({ access_rule: 'nope' })).toBeNull();
    expect(accessRuleOf({ access_rule: '[1,2]' })).toBeNull();
    expect(accessRuleOf({ access_rule: JSON.stringify({ people: ['a', 'a', 3], teams: 'x' }) })).toEqual({ people: ['a'], teams: [] });
    expect(serializeAccessRule(null)).toBe('');
    // Sin nadie elegido sigue siendo una regla: solo owners y admins.
    expect(accessRuleOf({ access_rule: serializeAccessRule({ people: [], teams: [] }) })).toEqual({ people: [], teams: [] });
  });

  it('ve quien está elegido o en un equipo elegido', () => {
    const rule = { people: ['ana'], teams: ['east'] };
    expect(canAccessPipeline(null, 'bob', [])).toBe(true);
    expect(canAccessPipeline(rule, 'ana', [])).toBe(true);
    expect(canAccessPipeline(rule, 'bob', ['east'])).toBe(true);
    expect(canAccessPipeline(rule, 'bob', ['west'])).toBe(false);
    expect(canAccessPipeline({ people: [], teams: [] }, 'ana', ['east'])).toBe(false);
  });

  it('el alcance oculta deals por id para cualquier tabla y mantiene el owner', () => {
    expect(ownerScopeSql('d', null)).toEqual({ sql: '', args: [] });
    const all = makeScope('all', ['p1']);
    expect(ownerScopeSql('d', all).sql).toContain('NOT IN (SELECT hpd.id FROM crm_deals hpd WHERE hpd.pipeline_id IN (?))');
    expect(ownerScopeSql('d', all).sql).not.toContain('owner_id');
    const mine = makeScope(['me'], ['p1']);
    expect(ownerScopeSql('c', mine).args).toEqual(['me', 'p1']);
    // Sin pipelines ocultos, igual que antes (y 'all' sin ocultos = null).
    expect(ownerScopeSql('c', makeScope(['me']))).toEqual({ sql: 'COALESCE(c.owner_id, c.user_id) IN (?)', args: ['me'] });
    expect(makeScope('all')).toBeNull();
  });
});

async function setup(label: string) {
  const w = await workspaceWithMember(label);
  // member: sin acceso; friend: elegido por nombre; teamer: por su equipo de venta; admin.
  const teamer = await makeUser(`${label}-teamer`);
  const adminPerson = await makeUser(`${label}-admin`);
  await addMember(w.team.id, teamer.id, 'member');
  await addMember(w.team.id, adminPerson.id, 'admin');
  const as = (p: typeof w.member, role: SessionUser['role'] = 'member') => ({ ...asMember(w.owner, p, role), workspace: w.team }) as SessionUser;
  const owner = { ...asOwner(w.owner), workspace: w.team } as SessionUser;
  const member = as(w.member);
  const friend = as(w.friend);
  const teamUser = as(teamer);
  const admin = as(adminPerson, 'admin');

  const open = await createPipeline(w.owner.id, 'Open');
  const openStage = (await createStage(w.owner.id, open.id, { name: 'New' }))!;
  const secret = await createPipeline(w.owner.id, 'Secret');
  await getDb().prepare('DELETE FROM crm_stages WHERE pipeline_id = ?').run(secret.id);
  const secretStage = (await createStage(w.owner.id, secret.id, { name: 'Hidden stage' }))!;
  const contact = await createContact(w.owner.id, { firstName: 'Pat', lastName: 'Buyer', ownerId: w.member.id });
  const deal = async (pipelineId: string, stageId: string, name: string, amount: number) => {
    const r = await createDeal(w.owner.id, { pipelineId, stageId, name, amount, ownerId: w.member.id, contactIds: [contact.id] });
    if (!r.ok) throw new Error('deal');
    return r.deal;
  };
  const dOpen = await deal(open.id, openStage.id, 'Visible deal', 100);
  const dSecret = await deal(secret.id, secretStage.id, 'Secret deal', 900);
  const note = await createActivity(w.owner.id, { type: 'note', subject: 'note on secret', dealId: dSecret.id });
  const team = await createSalesTeam(w.owner.id, { name: 'East', members: [teamer.id] });
  return { w, owner, member, friend, teamUser, admin, teamer, adminPerson, open, openStage, secret, secretStage, contact, dOpen, dSecret, note, team };
}

type Setup = Awaited<ReturnType<typeof setup>>;

/** Limita Secret a `friend` y al equipo East, como lo haría un admin. */
async function restrict(s: Setup) {
  session.user = s.admin;
  const res = await pipelineRoute.PATCH(
    req(`http://x/api/crm/pipelines/${s.secret.id}`, 'PATCH', { accessRule: { people: [s.w.friend.id], teams: [s.team.id] } }),
    ctx(s.secret.id),
  );
  expect(res.status).toBe(200);
  session.user = null;
}

const scopeOf = (s: Setup, personId: string, role: SessionUser['role'] = 'member') =>
  ownerScopeFor({ workspaceId: s.w.owner.id, personId, role });

describe('PATCH /api/crm/pipelines/[id]: accessRule', () => {
  it('solo owners y admins la cambian; personas y equipos ajenos se descartan; null vuelve a todos', async () => {
    const s = await setup('pa-cfg');
    const body = { accessRule: { people: [s.w.friend.id, s.w.stranger.id], teams: [s.team.id, 'not-a-team'] } };
    session.user = null;
    expect((await pipelineRoute.PATCH(req('http://x', 'PATCH', body), ctx(s.secret.id))).status).toBe(401);
    session.user = s.member;
    expect((await pipelineRoute.PATCH(req('http://x', 'PATCH', body), ctx(s.secret.id))).status).toBe(403);
    session.user = { ...asOwner(s.w.stranger) } as SessionUser;
    expect((await pipelineRoute.PATCH(req('http://x', 'PATCH', body), ctx(s.secret.id))).status).toBe(404);
    session.user = s.admin;
    const res = await pipelineRoute.PATCH(req('http://x', 'PATCH', body), ctx(s.secret.id));
    expect(res.status).toBe(200);
    expect(accessRuleOf((await res.json()) as { access_rule: string })).toEqual({ people: [s.w.friend.id], teams: [s.team.id] });
    session.user = s.owner;
    const off = await pipelineRoute.PATCH(req('http://x', 'PATCH', { accessRule: null }), ctx(s.secret.id));
    expect(((await off.json()) as { access_rule: string }).access_rule).toBe('');
    // Un body con otra cosa no la toca.
    expect((await pipelineRoute.PATCH(req('http://x', 'PATCH', { accessRule: 'x' }), ctx(s.secret.id))).status).toBe(400);
  });
});

describe('quien no tiene acceso', () => {
  it('no ve el pipeline: selector, API v1, board, tabla, ficha', async () => {
    const s = await setup('pa-hide');
    await restrict(s);
    session.user = s.member;
    const list = (await (await pipelinesRoute.GET()).json()) as { rows: Array<{ id: string }> };
    expect(list.rows.map((p) => p.id)).toEqual([s.open.id]);

    const board = (await (await dealsRoute.GET(req(`http://x/api/crm/deals?board=1&pipelineId=${s.secret.id}`))).json()) as { rows: unknown[] };
    // Ni las columnas: los nombres de sus etapas tampoco salen.
    expect(board.rows).toEqual([]);
    const table = (await (await dealsRoute.GET(req(`http://x/api/crm/deals?pipelineId=${s.secret.id}`))).json()) as { total: number };
    expect(table.total).toBe(0);
    expect((await dealRoute.GET(req('http://x'), ctx(s.dSecret.id))).status).toBe(404);
    expect((await dealRoute.GET(req('http://x'), ctx(s.dOpen.id))).status).toBe(200);

    const key = (await createApiKey(s.w.owner.id, 'member', s.w.member.id)).key;
    const v1 = (await (await v1Pipelines.GET(req('http://x/api/v1/crm/pipelines', 'GET', undefined, key))).json()) as { pipelines: Array<{ id: string }> };
    expect(v1.pipelines.map((p) => p.id)).toEqual([s.open.id]);
    const v1List = (await (await v1Deals.GET(req(`http://x/api/v1/crm/deals?pipelineId=${s.secret.id}`, 'GET', undefined, key))).json()) as { total: number };
    expect(v1List.total).toBe(0);
  });

  it('no crea, convierte ni mueve deals ahí (ni por la API v1), con el mismo error que un pipeline que no existe', async () => {
    const s = await setup('pa-write');
    await restrict(s);
    session.user = s.member;
    const create = await dealsRoute.POST(req('http://x', 'POST', { name: 'Sneak', pipelineId: s.secret.id, stageId: s.secretStage.id }));
    expect(create.status).toBe(400);
    expect(((await create.json()) as { error: string }).error).toBe('invalid_pipeline');
    // La etapa del pipeline oculto con otro pipeline tampoco.
    const mixed = await dealsRoute.POST(req('http://x', 'POST', { name: 'Sneak', pipelineId: s.open.id, stageId: s.secretStage.id }));
    expect(mixed.status).toBe(400);
    expect((await moveRoute.POST(req('http://x', 'POST', { stageId: s.secretStage.id }), ctx(s.dSecret.id))).status).toBe(404);
    expect((await dealRoute.PATCH(req('http://x', 'PATCH', { name: 'Renamed' }), ctx(s.dSecret.id))).status).toBe(404);
    expect((await dealRoute.DELETE(req('http://x', 'DELETE'), ctx(s.dSecret.id))).status).toBe(404);

    const lead = await createLead(s.w.owner.id, { name: 'Lead', ownerId: s.w.member.id });
    const conv = await convertRoute.POST(req('http://x', 'POST', { pipelineId: s.secret.id }), ctx(lead.id));
    expect(conv.status).toBe(400);
    expect(((await conv.json()) as { error: string }).error).toBe('invalid_pipeline');
    const key = (await createApiKey(s.w.owner.id, 'member', s.w.member.id)).key;
    const v1 = await v1Deals.POST(req('http://x', 'POST', { name: 'Sneak', pipelineId: s.secret.id, stageId: s.secretStage.id }, key));
    expect(v1.status).toBe(400);
    expect(((await v1.json()) as { error: { code?: string } | string }).error).toBeTruthy();
    // Nada se creó en el pipeline oculto.
    const inSecret = (await getDb().prepare('SELECT COUNT(*) AS c FROM crm_deals WHERE pipeline_id = ?').get(s.secret.id)) as { c: number };
    expect(inSecret.c).toBe(1);
    // Sin pipeline elegido, la conversión va al primero que ve.
    const ok = await convertRoute.POST(req('http://x', 'POST', {}), ctx(lead.id));
    expect(ok.status).toBe(201);
    const created = await getDeal(s.w.owner.id, ((await ok.json()) as { dealId: string }).dealId);
    expect(created?.deal.pipeline_id).toBe(s.open.id);
  });

  it('no aparece en búsqueda, asociaciones, actividades, reportes, cuotas ni papelera', async () => {
    const s = await setup('pa-leak');
    await restrict(s);
    const scope = await scopeOf(s, s.w.member.id);
    expect(scope).not.toBeNull();

    expect((await searchAll(s.w.owner.id, 'deal', scope)).deals.map((d) => d.id)).toEqual([s.dOpen.id]);
    expect(await visibleIds(s.w.owner.id, 'crm_deals', [s.dOpen.id, s.dSecret.id], scope)).toEqual([s.dOpen.id]);
    const contact = scopeContactDetail((await getContact(s.w.owner.id, s.contact.id))!, scope);
    expect(contact.deals.map((d) => d.id)).toEqual([s.dOpen.id]);
    expect(await canSeeActivity(s.w.owner.id, s.note.id, scope)).toBe(false);

    // Reportes: los totales no cuentan los deals del pipeline oculto.
    const range = reportRange('30d');
    const kpis = await reportKpis(s.w.owner.id, range, { ownerIds: scope ?? undefined });
    expect(kpis.newDeals).toBe(1);
    expect(await reportFunnel(s.w.owner.id, s.secret.id, scope ?? undefined)).toEqual([]);
    expect(await reportForecast(s.w.owner.id, s.secret.id, scope ?? undefined)).toEqual([]);
    const forecastOpen = await reportForecast(s.w.owner.id, s.open.id, scope ?? undefined);
    expect(forecastOpen.reduce((n, r) => n + r.count, 0)).toBe(1);
    const overview = await getCrmReports(s.w.owner.id, scope);
    expect(JSON.stringify(overview)).not.toContain('Hidden stage');

    // Cuotas: el ganado del pipeline oculto no suma para quien no lo ve.
    const won = (await createStage(s.w.owner.id, s.secret.id, { name: 'Won' }))!;
    await getDb().prepare('UPDATE crm_stages SET is_won = 1 WHERE id = ?').run(won.id);
    await getDb().prepare("UPDATE crm_deals SET stage_id = ?, closed_at = datetime('now') WHERE id = ?").run(won.id, s.dSecret.id);
    await upsertQuota(s.w.owner.id, { personId: s.w.member.id, metric: 'won_value', period: 'month', target: 1000 });
    expect((await quotaProgress(s.w.owner.id, { ownerIds: scope }))[0].actual).toBe(0);
    expect((await quotaProgress(s.w.owner.id, { ownerIds: null }))[0].actual).toBe(900);

    // Papelera: un deal borrado del pipeline oculto tampoco sale.
    await deleteDeal(s.w.owner.id, s.dSecret.id);
    const trash = await listTrash(s.w.owner.id, { ownerScope: scope });
    expect(trash.map((t) => t.record_id)).not.toContain(s.dSecret.id);
    expect((await listTrash(s.w.owner.id, {})).map((t) => t.record_id)).toContain(s.dSecret.id);
  });

  it('con visibilidad "solo lo mío" suma las dos reglas', async () => {
    const s = await setup('pa-mine');
    await restrict(s);
    await setMemberVisibility(s.w.owner.id, 'mine');
    const scope = await scopeOf(s, s.w.member.id);
    const rows = (await listDeals(s.w.owner.id, { pipelineId: s.secret.id, ownerScope: scope })).rows;
    expect(rows).toEqual([]);
    expect((await listDeals(s.w.owner.id, { pipelineId: s.open.id, ownerScope: scope })).rows.map((d) => d.id)).toEqual([s.dOpen.id]);
  });
});

describe('quien tiene acceso', () => {
  it('la persona elegida, el miembro del equipo, admins y el owner ven y usan el pipeline', async () => {
    const s = await setup('pa-allow');
    await restrict(s);
    for (const user of [s.friend, s.teamUser, s.admin, s.owner]) {
      session.user = user;
      const list = (await (await pipelinesRoute.GET()).json()) as { rows: Array<{ id: string }> };
      expect(list.rows.map((p) => p.id)).toEqual([s.open.id, s.secret.id]);
      expect((await dealRoute.GET(req('http://x'), ctx(s.dSecret.id))).status).toBe(200);
      const created = await dealsRoute.POST(req('http://x', 'POST', { name: 'Allowed', pipelineId: s.secret.id, stageId: s.secretStage.id }));
      expect(created.status).toBe(201);
    }
    // Sacar a alguien del equipo le quita el acceso.
    await createSalesTeam(s.w.owner.id, { name: 'Other', members: [] });
    await getDb().prepare('DELETE FROM crm_sales_team_members WHERE team_id = ?').run(s.team.id);
    expect(await scopeOf(s, s.teamer.id)).not.toBeNull();
    // Las de rol admin nunca tienen alcance.
    expect(await scopeOf(s, s.adminPerson.id, 'admin')).toBeNull();
  });

  it('los deals que ya estaban quedan intactos y abrir el pipeline a todos los devuelve', async () => {
    const s = await setup('pa-keep');
    const before = (await getDeal(s.w.owner.id, s.dSecret.id))!.deal;
    await restrict(s);
    const after = (await getDeal(s.w.owner.id, s.dSecret.id))!.deal;
    expect(after).toEqual(before);
    await setPipelineAccess(s.w.owner.id, s.secret.id, null);
    const scope: OwnerScope = await scopeOf(s, s.w.member.id);
    expect(scope).toBeNull();
    expect((await listPipelinesWithStages(s.w.owner.id, scope)).map((p) => p.id)).toEqual([s.open.id, s.secret.id]);
  });
});
