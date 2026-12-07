/**
 * CRM: reglas de etapas para el pipeline de leads y el lifecycle (como las de
 * los pipelines de deals). Lógica pura; la configuración (anónimo, miembro,
 * admin, owner, otro workspace; etapas y personas ajenas descartadas); y
 * quién las cumple: un miembro no saltea ni vuelve atrás, crea leads solo en
 * las etapas elegidas y no edita leads en etapas cerradas para él; admins,
 * owners y la lib (workflows, API, imports) no las cumplen. El lifecycle vale
 * en la ficha, la edición en masa, los playbooks y las propuestas de la IA.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createActivity, createCompany, createContact, createPipeline, createStage } from '@/lib/crm';
import { createLead, ensureLeadStages, getLead, updateLead } from '@/lib/crm-leads';
import { createPlaybook } from '@/lib/crm-playbooks';
import { getObjectRules, setObjectRules } from '@/lib/crm-object-rules';
import { leadRuleViolation, lifecycleRuleViolation, OFF_RULE } from '@/lib/crm-pipeline-rules';
import { getDb } from '@/lib/db';
import type { SessionUser } from '@/lib/session';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({ ...((await orig()) as object), getCurrentUser: async () => session.user }));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));

const rulesRoute = await import('@/app/api/crm/stage-rules/route');
const leadsRoute = await import('@/app/api/crm/leads/route');
const leadRoute = await import('@/lib/routes/crm/leads/[id]/route');
const convertRoute = await import('@/lib/routes/crm/leads/[id]/convert/route');
const contactRoute = await import('@/lib/routes/crm/contacts/[id]/route');
const companyRoute = await import('@/lib/routes/crm/companies/[id]/route');
const contactsBulk = await import('@/app/api/crm/contacts/bulk/route');
const companiesBulk = await import('@/app/api/crm/companies/bulk/route');
const runsRoute = await import('@/lib/routes/crm/playbooks/[id]/runs/route');
const followupRoute = await import('@/lib/routes/crm/ai/followups/[id]/route');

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

const some = (...stageIds: string[]) => ({ mode: 'some' as const, stageIds });

describe('reglas de leads y lifecycle (puro)', () => {
  const stages = [
    { id: 'new', kind: 'open' },
    { id: 'att', kind: 'open' },
    { id: 'con', kind: 'open' },
    { id: 'q', kind: 'qualified' },
    { id: 'dq', kind: 'disqualified' },
  ];
  it('leads: saltear y volver atrás; calificado y descalificado siempre se pueden y reabren donde sea', () => {
    const rules = { skip: { mode: 'all' as const, stageIds: [] }, back: { mode: 'all' as const, stageIds: [] } };
    expect(leadRuleViolation(stages, 'new', 'con', rules)).toBe('lead_rule_skip');
    expect(leadRuleViolation(stages, 'new', 'att', rules)).toBeNull();
    expect(leadRuleViolation(stages, 'con', 'att', rules)).toBe('lead_rule_backward');
    expect(leadRuleViolation(stages, 'new', 'dq', rules)).toBeNull();
    expect(leadRuleViolation(stages, 'new', 'q', rules)).toBeNull();
    expect(leadRuleViolation(stages, 'dq', 'new', rules)).toBeNull();
    expect(leadRuleViolation(stages, 'new', 'con', { skip: OFF_RULE, back: OFF_RULE })).toBeNull();
  });

  it('lifecycle: vaciar es volver al principio, desde vacío no saltea, las archivadas no cuentan', () => {
    const options = [{ value: 'subscriber' }, { value: 'lead' }, { value: 'old', archived: true }, { value: 'mql' }, { value: 'customer' }];
    const all = { mode: 'all' as const, stageIds: [] };
    expect(lifecycleRuleViolation(options, 'subscriber', 'mql', { skip: all, back: OFF_RULE })).toBe('lifecycle_rule_skip');
    // 'old' está archivada: pasar de lead a mql no la saltea.
    expect(lifecycleRuleViolation(options, 'lead', 'mql', { skip: all, back: OFF_RULE })).toBeNull();
    expect(lifecycleRuleViolation(options, '', 'customer', { skip: all, back: all })).toBeNull();
    expect(lifecycleRuleViolation(options, 'mql', 'lead', { skip: OFF_RULE, back: some('mql') })).toBe('lifecycle_rule_backward');
    expect(lifecycleRuleViolation(options, 'mql', '', { skip: OFF_RULE, back: some('mql') })).toBe('lifecycle_rule_backward');
    expect(lifecycleRuleViolation(options, 'lead', 'subscriber', { skip: OFF_RULE, back: some('mql') })).toBeNull();
  });
});

async function setup(label: string) {
  const w = await workspaceWithMember(label);
  const owner = { ...asOwner(w.owner), workspace: w.team } as SessionUser;
  const member = { ...asMember(w.owner, w.member), workspace: w.team } as SessionUser;
  const friend = { ...asMember(w.owner, w.friend), workspace: w.team } as SessionUser;
  const admin = { ...asMember(w.owner, w.friend, 'admin'), workspace: w.team } as SessionUser;
  const ws = w.owner.id;
  const stages = await ensureLeadStages(ws);
  const [nw, att, con, q, dq] = stages.map((s) => s.id);
  return { w, ws, owner, member, friend, admin, st: { nw, att, con, q, dq } };
}

type Setup = Awaited<ReturnType<typeof setup>>;

describe('PATCH /api/crm/stage-rules', () => {
  it('anónimo 401, miembro 403, admin y owner guardan; ajenos descartados; el lifecycle no guarda crear ni editar', async () => {
    const s = await setup('olr-acl');
    const other = await setup('olr-acl-other');
    const body = { object: 'lead', skipRule: some(s.st.att, other.st.att), editRule: { stageIds: [s.st.con], people: [s.w.member.id, s.w.stranger.id] } };
    const status: Record<string, number> = {};
    for (const [name, user] of [
      ['anonymous', null],
      ['member', s.member],
      ['admin', s.admin],
      ['owner', s.owner],
    ] as const) {
      session.user = user;
      status[name] = (await rulesRoute.PATCH(req('http://t/api/crm/stage-rules', 'PATCH', body))).status;
    }
    expect(status).toEqual({ anonymous: 401, member: 403, admin: 200, owner: 200 });
    const row = await getObjectRules(s.ws, 'lead');
    expect(JSON.parse(row.skip_rule)).toEqual([s.st.att]);
    expect(JSON.parse(row.edit_rule)).toEqual({ stageIds: [s.st.con], people: [s.w.member.id] });
    // Otro workspace no ve ni toca estas reglas: las suyas siguen vacías.
    expect((await getObjectRules(other.ws, 'lead')).skip_rule).toBe('');

    session.user = s.owner;
    const lc = await rulesRoute.PATCH(
      req('http://t/api/crm/stage-rules', 'PATCH', { object: 'lifecycle', backRule: some('mql', 'nope'), createRule: some('lead'), editRule: { stageIds: ['lead'], people: [] } }),
    );
    expect(lc.status).toBe(200);
    expect(await getObjectRules(s.ws, 'lifecycle')).toMatchObject({ back_rule: JSON.stringify(['mql']), create_rule: '', edit_rule: '' });
    // GET para cualquiera del workspace.
    session.user = s.member;
    expect(((await (await rulesRoute.GET()).json()) as { lead: { skip_rule: string } }).lead.skip_rule).toBe(row.skip_rule);
    expect((await rulesRoute.PATCH(req('http://t/api/crm/stage-rules', 'PATCH', { object: 'deal', skipRule: some() }))).status).toBe(403);
    session.user = s.owner;
    expect((await rulesRoute.PATCH(req('http://t/api/crm/stage-rules', 'PATCH', { object: 'deal', skipRule: some() }))).status).toBe(400);
  });
});

describe('pipeline de leads: quién lo cumple', () => {
  async function leadIn(s: Setup, stageId: string) {
    return createLead(s.ws, { name: 'Lead', stageId, ownerId: s.w.member.id });
  }
  const patch = (id: string, body: unknown) => leadRoute.PATCH(req(`http://t/api/crm/leads/${id}`, 'PATCH', body), ctx(id));

  it('miembro: no saltea ni vuelve atrás; descalificar siempre; admins y owners no la cumplen', async () => {
    const s = await setup('olr-move');
    await setObjectRules(s.ws, 'lead', { skip: { mode: 'all', stageIds: [] }, back: { mode: 'all', stageIds: [] } });
    const l = await leadIn(s, s.st.nw);
    session.user = s.member;
    const skip = await patch(l.id, { stageId: s.st.con });
    expect(skip.status).toBe(409);
    expect(await skip.json()).toEqual({ error: 'lead_rule_skip' });
    expect((await patch(l.id, { stageId: s.st.att })).status).toBe(200);
    expect((await patch(l.id, { stageId: s.st.nw })).status).toBe(409);
    expect((await getLead(s.ws, l.id))!.stage_id).toBe(s.st.att);
    expect((await patch(l.id, { stageId: s.st.dq, disqualifyReason: 'x' })).status).toBe(200);
    expect((await patch(l.id, { stageId: s.st.nw, disqualifyReason: '' })).status).toBe(200);
    // Otros cambios (sin etapa) siguen andando.
    expect((await patch(l.id, { name: 'Renamed' })).status).toBe(200);
    for (const u of [s.admin, s.owner]) {
      const x = await leadIn(s, s.st.nw);
      session.user = u;
      expect((await patch(x.id, { stageId: s.st.con })).status).toBe(200);
    }
    // La lib (workflows, API, import) no la cumple.
    const y = await leadIn(s, s.st.nw);
    expect((await updateLead(s.ws, y.id, { stageId: s.st.con }))!.stage_id).toBe(s.st.con);
  });

  it('crear solo en ciertas etapas: el miembro recibe 409 en otra y, sin etapa, entra en la permitida', async () => {
    const s = await setup('olr-create');
    await setObjectRules(s.ws, 'lead', { create: some(s.st.att) });
    session.user = s.member;
    const bad = await leadsRoute.POST(req('http://t/api/crm/leads', 'POST', { name: 'A', stageId: s.st.nw }));
    expect(bad.status).toBe(409);
    expect(await bad.json()).toEqual({ error: 'lead_rule_create' });
    const ok = await leadsRoute.POST(req('http://t/api/crm/leads', 'POST', { name: 'B' }));
    expect(ok.status).toBe(201);
    expect(((await ok.json()) as { stage_id: string }).stage_id).toBe(s.st.att);
    session.user = s.admin;
    expect((await leadsRoute.POST(req('http://t/api/crm/leads', 'POST', { name: 'C', stageId: s.st.nw }))).status).toBe(201);
  });

  it('quién edita en ciertas etapas: el miembro fuera de la lista no edita, mueve, convierte ni borra; la lista sí', async () => {
    const s = await setup('olr-lock');
    await setObjectRules(s.ws, 'lead', { edit: { stageIds: [s.st.con], people: [s.w.friend.id] } });
    const locked = await leadIn(s, s.st.con);
    const open = await leadIn(s, s.st.att);
    session.user = s.member;
    const r = await patch(locked.id, { name: 'X' });
    expect(r.status).toBe(403);
    expect(await r.json()).toEqual({ error: 'lead_stage_locked' });
    expect((await patch(open.id, { stageId: s.st.con })).status).toBe(403);
    expect((await getLead(s.ws, open.id))!.stage_id).toBe(s.st.att);
    expect((await convertRoute.POST(req(`http://t/api/crm/leads/${locked.id}/convert`, 'POST', {}), ctx(locked.id))).status).toBe(403);
    expect((await leadRoute.DELETE(req(`http://t/api/crm/leads/${locked.id}`, 'DELETE'), ctx(locked.id))).status).toBe(403);
    expect(await getLead(s.ws, locked.id)).toBeTruthy();
    expect((await patch(open.id, { name: 'Fine' })).status).toBe(200);

    for (const u of [s.friend, s.owner]) {
      session.user = u;
      const x = await leadIn(s, s.st.con);
      expect((await patch(x.id, { name: 'Y' })).status).toBe(200);
      expect((await leadRoute.DELETE(req(`http://t/api/crm/leads/${x.id}`, 'DELETE'), ctx(x.id))).status).toBe(204);
    }
  });
});

describe('lifecycle: quién lo cumple', () => {
  async function seed(label: string) {
    const s = await setup(label);
    // No volver atrás desde MQL; no saltear Lead.
    await setObjectRules(s.ws, 'lifecycle', { back: some('mql'), skip: some('lead') });
    return s;
  }

  it('ficha de contacto y empresa: el miembro no saltea ni vuelve atrás; admin y owner sí', async () => {
    const s = await seed('olr-lc');
    const c = await createContact(s.ws, { firstName: 'A', email: `a-${crypto.randomUUID()}@x.test`, lifecycleStage: 'subscriber', ownerId: s.w.member.id });
    const co = await createCompany(s.ws, { name: 'Acme', lifecycleStage: 'mql', ownerId: s.w.member.id });
    session.user = s.member;
    const skip = await contactRoute.PATCH(req(`http://t/api/crm/contacts/${c.id}`, 'PATCH', { lifecycleStage: 'mql' }), ctx(c.id));
    expect(skip.status).toBe(409);
    expect(await skip.json()).toEqual({ error: 'lifecycle_rule_skip' });
    expect((await contactRoute.PATCH(req(`http://t/api/crm/contacts/${c.id}`, 'PATCH', { lifecycleStage: 'lead' }), ctx(c.id))).status).toBe(200);
    const back = await companyRoute.PATCH(req(`http://t/api/crm/companies/${co.id}`, 'PATCH', { lifecycleStage: 'lead' }), ctx(co.id));
    expect(back.status).toBe(409);
    expect(await back.json()).toEqual({ error: 'lifecycle_rule_backward' });
    // Otros campos siguen andando.
    expect((await companyRoute.PATCH(req(`http://t/api/crm/companies/${co.id}`, 'PATCH', { city: 'Rosario' }), ctx(co.id))).status).toBe(200);
    for (const u of [s.admin, s.owner]) {
      session.user = u;
      expect((await companyRoute.PATCH(req(`http://t/api/crm/companies/${co.id}`, 'PATCH', { lifecycleStage: 'subscriber' }), ctx(co.id))).status).toBe(200);
      expect((await companyRoute.PATCH(req(`http://t/api/crm/companies/${co.id}`, 'PATCH', { lifecycleStage: 'mql' }), ctx(co.id))).status).toBe(200);
    }
  });

  it('edición en masa: los que no pueden cambiar cuentan como bloqueados', async () => {
    const s = await seed('olr-lc-bulk');
    const mk = async (lifecycleStage: string) =>
      (await createContact(s.ws, { firstName: 'B', email: `b-${crypto.randomUUID()}@x.test`, lifecycleStage, ownerId: s.w.member.id })).id;
    const fromMql = await mk('mql');
    const fromLead = await mk('lead');
    session.user = s.member;
    const res = await contactsBulk.POST(req('http://t/api/crm/contacts/bulk', 'POST', { ids: [fromMql, fromLead], action: 'set_property', field: 'lifecycleStage', value: 'subscriber' }));
    expect(await res.json()).toMatchObject({ count: 1, blocked: 1 });
    const lc = async (id: string) => ((await getDb().prepare('SELECT lifecycle_stage FROM crm_contacts WHERE id = ?').get(id)) as { lifecycle_stage: string }).lifecycle_stage;
    expect(await lc(fromMql)).toBe('mql');
    expect(await lc(fromLead)).toBe('subscriber');
    const again = await contactsBulk.POST(req('http://t/api/crm/contacts/bulk', 'POST', { ids: [fromMql], action: 'set_lifecycle', value: 'lead' }));
    expect(await again.json()).toMatchObject({ count: 0, blocked: 1 });
    const co = await createCompany(s.ws, { name: 'Bulk Co', lifecycleStage: 'mql', ownerId: s.w.member.id });
    const cres = await companiesBulk.POST(req('http://t/api/crm/companies/bulk', 'POST', { ids: [co.id], action: 'set_property', field: 'lifecycleStage', value: 'lead' }));
    expect(await cres.json()).toMatchObject({ count: 0, blocked: 1 });
    session.user = s.owner;
    const owned = await contactsBulk.POST(req('http://t/api/crm/contacts/bulk', 'POST', { ids: [fromMql], action: 'set_lifecycle', value: 'lead' }));
    expect(await owned.json()).toMatchObject({ count: 1, blocked: 0 });
  });

  it('playbooks y propuestas de la IA: una respuesta que rompe la regla no se guarda', async () => {
    const s = await seed('olr-lc-pb');
    const c = await createContact(s.ws, { firstName: 'C', email: `c-${crypto.randomUUID()}@x.test`, lifecycleStage: 'mql', ownerId: s.w.member.id });
    const pb = await createPlaybook(
      s.ws,
      { name: 'Qualify', body: '', questions: [{ id: 'q1', label: 'Stage?', type: 'select', options: [], property: 'contact:lifecycleStage' }], entities: ['contact'] },
      s.ws,
    );
    session.user = s.member;
    const run = await runsRoute.POST(req(`http://t/api/crm/playbooks/${pb.id}/runs`, 'POST', { entity: 'contact', entityId: c.id, answers: { q1: 'lead' } }), ctx(pb.id));
    expect(run.status).toBe(409);
    expect(await run.json()).toEqual({ error: 'lifecycle_rule_backward' });

    const call = await createActivity(s.ws, { type: 'call', subject: 'Call', body: 'x', contactId: c.id });
    const fu = crypto.randomUUID();
    await getDb()
      .prepare(
        `INSERT INTO crm_ai_followups (id, user_id, activity_id, person_id, kind, position, payload, reason, status)
         VALUES (?, ?, ?, ?, 'field', 0, ?, '', 'pending')`,
      )
      .run(fu, s.ws, call.id, s.w.member.id, JSON.stringify({ entity: 'contact', recordId: c.id, recordName: 'C', key: 'lifecycleStage', value: 'lead' }));
    const applied = await followupRoute.PATCH(req(`http://t/api/crm/ai/followups/${fu}`, 'PATCH', { action: 'apply' }), ctx(fu));
    expect(applied.status).toBe(409);
    expect(((await getDb().prepare('SELECT lifecycle_stage FROM crm_contacts WHERE id = ?').get(c.id)) as { lifecycle_stage: string }).lifecycle_stage).toBe('mql');
  });
});

// Pipelines de deals: sin cambios (las reglas de leads y lifecycle no los tocan).
describe('aislamiento', () => {
  it('las reglas de leads no tocan los pipelines de deals', async () => {
    const s = await setup('olr-iso');
    await setObjectRules(s.ws, 'lead', { skip: { mode: 'all', stageIds: [] } });
    const p = await createPipeline(s.ws, 'Sales');
    await createStage(s.ws, p.id, { name: 'X' });
    const row = (await getDb().prepare('SELECT skip_rule FROM crm_pipelines WHERE id = ?').get(p.id)) as { skip_rule: string };
    expect(row.skip_rule).toBe('');
  });
});
