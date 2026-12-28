/**
 * CRM: propiedades de cálculo y de rollup (lib/crm-calc-shared.ts,
 * lib/crm-calc.ts). Validación de fórmulas, recálculo al cambiar la fuente
 * (también por asociaciones, etapas y borrados), solo lectura, ruta solo para
 * admins, filtro y orden, y la privacidad: quien no ve todos los registros no
 * ve un rollup, y un cálculo sobre un campo oculto queda oculto. Datos
 * inventados.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import {
  createCompany,
  createContact,
  createCustomField,
  createDeal,
  createPipeline,
  createStage,
  deleteCustomField,
  deleteDeal,
  getCompany,
  getDeal,
  listCompanies,
  listDeals,
  moveDeal,
  updateCompany,
  updateDeal,
} from '@/lib/crm';
import { associate } from '@/lib/crm-assoc';
import { calcValueSql, parseCalcSpec, validateCalcSpec, type CalcSpec } from '@/lib/crm-calc-shared';
import { ensureCalcFresh, refreshDirtyWorkspaces } from '@/lib/crm-calc';
import { fieldAccessFor, guardCustomWrite, MEMBER_SUBJECT, setFieldPermissions, visibleFieldDefinitions } from '@/lib/crm-field-perms';
import { setMemberVisibility } from '@/lib/crm-visibility';
import { customPropFields } from '@/components/crm/customPropFields';
import { getDb } from '@/lib/db';
import type { SessionUser } from '@/lib/session';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';
import { makeUser } from './helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({
  ...((await orig()) as object),
  getCurrentUser: async () => session.user,
}));
vi.mock('next/server', async (orig) => ({ ...((await orig()) as object), after: () => undefined }));

const fieldsRoute = await import('@/app/api/crm/custom-fields/route');
const fieldRoute = await import('@/lib/routes/crm/custom-fields/[id]/route');

beforeEach(() => {
  session.user = null;
});

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const json = (url: string, method: string, body: unknown) =>
  new NextRequest(url, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

async function pipeline(ws: string) {
  const p = await createPipeline(ws, 'Ventas');
  const open = await createStage(ws, p.id, { name: 'Abierto' });
  const won = await createStage(ws, p.id, { name: 'Ganado' });
  await getDb().prepare('UPDATE crm_stages SET is_won = 1 WHERE id = ?').run(won!.id);
  return { pipelineId: p.id, openId: open!.id, wonId: won!.id };
}

async function deal(ws: string, data: Parameters<typeof createDeal>[1]) {
  const r = await createDeal(ws, data);
  if (!r.ok) throw new Error('deal');
  return r.deal;
}

function custom(row: { custom: string }): Record<string, unknown> {
  return JSON.parse(row.custom) as Record<string, unknown>;
}

async function calcField(ws: string, entity: string, name: string, spec: CalcSpec, type: 'number' | 'currency' | 'date' = 'number', options: string[] = []) {
  return createCustomField(ws, { entity, name, label: name, type, options, calc: JSON.stringify(spec) });
}

describe('fórmulas (puro)', () => {
  const dealDefs = [
    { name: 'discount', type: 'number' },
    { name: 'signed', type: 'date' },
    { name: 'plan', type: 'select' },
    { name: 'net', type: 'number', calc: JSON.stringify({ kind: 'calc', op: 'sub', a: { prop: 'amount' }, b: { prop: 'custom:discount' } }) },
    { name: 'roll', type: 'number', calc: JSON.stringify({ kind: 'rollup', target: 'contacts', agg: 'count' }) },
  ];

  it('parseCalcSpec: acepta lo válido y descarta lo roto', () => {
    expect(parseCalcSpec('')).toBeNull();
    expect(parseCalcSpec('{nope')).toBeNull();
    expect(parseCalcSpec({ kind: 'calc', op: 'pow', a: { value: 1 }, b: { value: 2 } })).toBeNull();
    expect(parseCalcSpec({ kind: 'calc', op: 'add', a: { value: Infinity }, b: { prop: 'amount' } })).toBeNull();
    expect(parseCalcSpec({ kind: 'rollup', target: 'deals', agg: 'count', prop: 'amount', deals: 'all' })).toEqual({ kind: 'rollup', target: 'deals', agg: 'count' });
    expect(parseCalcSpec({ kind: 'rollup', target: 'contacts', agg: 'sum', prop: 'custom:x', deals: 'won' })).toEqual({
      kind: 'rollup',
      target: 'contacts',
      agg: 'sum',
      prop: 'custom:x',
    });
  });

  it('validateCalcSpec: tipos de operandos, sin cálculos encadenados', () => {
    const ok = (s: CalcSpec, target: Array<{ name: string; type: string; calc?: string }> = []) => validateCalcSpec('deals', s, dealDefs, target);
    expect(ok({ kind: 'calc', op: 'mul', a: { prop: 'amount' }, b: { value: 0.2 } })).toEqual({ ok: true, kind: 'number' });
    expect(ok({ kind: 'calc', op: 'days', a: { prop: 'createdAt' }, b: { prop: 'custom:signed' } })).toEqual({ ok: true, kind: 'number' });
    expect(ok({ kind: 'calc', op: 'days', a: { prop: 'amount' }, b: { prop: 'custom:signed' } })).toMatchObject({ ok: false });
    expect(ok({ kind: 'calc', op: 'add', a: { value: 1 }, b: { value: 2 } })).toMatchObject({ ok: false, error: 'calc_operand' });
    expect(ok({ kind: 'calc', op: 'add', a: { prop: 'custom:plan' }, b: { value: 2 } })).toMatchObject({ ok: false });
    // Un operando nunca es otra propiedad calculada.
    expect(ok({ kind: 'calc', op: 'add', a: { prop: 'custom:net' }, b: { value: 2 } })).toMatchObject({ ok: false });
    // Rollups: objeto asociado válido; suma de números; mínimo y máximo también de fechas.
    expect(ok({ kind: 'rollup', target: 'deals', agg: 'count' })).toMatchObject({ ok: false, error: 'calc_target' });
    expect(ok({ kind: 'rollup', target: 'companies', agg: 'count' })).toEqual({ ok: true, kind: 'number' });
    expect(validateCalcSpec('companies', { kind: 'rollup', target: 'deals', agg: 'max', prop: 'closeDate' }, [], dealDefs)).toEqual({ ok: true, kind: 'date' });
    expect(validateCalcSpec('companies', { kind: 'rollup', target: 'deals', agg: 'sum', prop: 'closeDate' }, [], dealDefs)).toMatchObject({ ok: false });
    // Un rollup puede leer un cálculo, no otro rollup.
    expect(validateCalcSpec('companies', { kind: 'rollup', target: 'deals', agg: 'sum', prop: 'custom:net' }, [], dealDefs)).toEqual({ ok: true, kind: 'number' });
    expect(validateCalcSpec('companies', { kind: 'rollup', target: 'deals', agg: 'sum', prop: 'custom:roll' }, [], dealDefs)).toMatchObject({ ok: false });
    expect(validateCalcSpec('leads', { kind: 'rollup', target: 'deals', agg: 'count' }, [])).toMatchObject({ ok: false, error: 'calc_entity' });
  });

  it('calcValueSql: división por cero vacía; nombres entre comillas', () => {
    const sql = calcValueSql('deals', { kind: 'calc', op: 'div', a: { prop: 'amount' }, b: { prop: 'custom:discount' } }, 'crm_deals', 'number')!;
    expect(sql).toContain('= 0 THEN NULL');
    expect(sql).toContain(`'$."discount"'`);
  });
});

describe('recálculo', () => {
  it('cálculo: se llena al crearla y sigue a la fuente (edición, vacío, borrar la propiedad)', async () => {
    const ws = (await makeUser('calc-basic')).id;
    const { pipelineId, openId } = await pipeline(ws);
    await createCustomField(ws, { entity: 'deals', name: 'discount', label: 'Discount', type: 'number' });
    const d = await deal(ws, { name: 'Alfa', pipelineId, stageId: openId, amount: 1000, custom: { discount: 150 } });
    await calcField(ws, 'deals', 'net', { kind: 'calc', op: 'sub', a: { prop: 'amount' }, b: { prop: 'custom:discount' } });
    await calcField(ws, 'deals', 'ratio', { kind: 'calc', op: 'div', a: { prop: 'custom:discount' }, b: { value: 0 } });
    expect(custom((await getDeal(ws, d.id))!.deal)).toMatchObject({ discount: 150, net: 850 });
    expect(custom((await getDeal(ws, d.id))!.deal)).not.toHaveProperty('ratio');

    await updateDeal(ws, d.id, { amount: 2000 });
    expect(custom((await getDeal(ws, d.id))!.deal).net).toBe(1850);
    await updateDeal(ws, d.id, { custom: { discount: null } });
    expect(custom((await getDeal(ws, d.id))!.deal)).not.toHaveProperty('net');
    await updateDeal(ws, d.id, { custom: { discount: 10 } });
    expect(custom((await getDeal(ws, d.id))!.deal).net).toBe(1990);

    // Lo que se escribe a mano en la propiedad calculada no dura.
    await getDb().prepare(`UPDATE crm_deals SET custom = json_set(custom, '$.net', 5) WHERE id = ?`).run(d.id);
    expect(custom((await getDeal(ws, d.id))!.deal).net).toBe(1990);

    // Borrar la propiedad calculada se lleva sus valores.
    const net = (await getDb().prepare("SELECT id FROM crm_custom_fields WHERE user_id = ? AND name = 'net'").get(ws)) as { id: string };
    expect(await deleteCustomField(ws, net.id)).toBe(true);
    expect(custom((await getDeal(ws, d.id))!.deal)).not.toHaveProperty('net');
  });

  it('días entre fechas', async () => {
    const ws = (await makeUser('calc-days')).id;
    await createCustomField(ws, { entity: 'companies', name: 'signed', label: 'Signed', type: 'date' });
    await createCustomField(ws, { entity: 'companies', name: 'renewal', label: 'Renewal', type: 'date' });
    await calcField(ws, 'companies', 'term', { kind: 'calc', op: 'days', a: { prop: 'custom:signed' }, b: { prop: 'custom:renewal' } });
    const co = await createCompany(ws, { name: 'Beta', custom: { signed: '2026-01-01', renewal: '2026-03-02' } });
    expect(custom((await getCompany(ws, co.id))!.company).term).toBe(60);
  });

  it('rollups de empresa: suma de deals ganados, cantidad de contactos, último cierre; siguen a deals, etapas y asociaciones', async () => {
    const ws = (await makeUser('calc-rollup')).id;
    const { pipelineId, openId, wonId } = await pipeline(ws);
    await calcField(ws, 'companies', 'won_total', { kind: 'rollup', target: 'deals', agg: 'sum', prop: 'amount', deals: 'won' }, 'currency', ['USD']);
    await calcField(ws, 'companies', 'contacts_n', { kind: 'rollup', target: 'contacts', agg: 'count' });
    await calcField(ws, 'companies', 'last_close', { kind: 'rollup', target: 'deals', agg: 'max', prop: 'closeDate', deals: 'won' }, 'date');
    const co = await createCompany(ws, { name: 'Gamma' });
    const read = async () => custom((await getCompany(ws, co.id))!.company);
    expect(await read()).toMatchObject({ won_total: 0, contacts_n: 0 });

    const a = await deal(ws, { name: 'A', pipelineId, stageId: wonId, amount: 300, closeDate: '2026-05-01', companyId: co.id });
    const b = await deal(ws, { name: 'B', pipelineId, stageId: openId, amount: 500, closeDate: '2026-09-01', companyId: co.id });
    const c1 = await createContact(ws, { firstName: 'Uno', companyId: co.id });
    expect(await read()).toMatchObject({ won_total: 300, contacts_n: 1, last_close: '2026-05-01' });

    // Ganar el segundo deal.
    // Al ganarlo, la fecha de cierre pasa a ser la de hoy (como en HubSpot): el último cierre la sigue.
    await moveDeal(ws, b.id, wonId);
    const bClose = ((await getDeal(ws, b.id))!.deal as { close_date?: string | null }).close_date;
    expect(bClose).toMatch(/^\d{4}-\d{2}-\d{2}/);
    expect(await read()).toMatchObject({ won_total: 800, last_close: String(bClose).slice(0, 10) });
    // Una etapa que deja de ser ganada.
    await getDb().prepare('UPDATE crm_stages SET is_won = 0 WHERE id = ?').run(wonId);
    expect(await read()).toMatchObject({ won_total: 0 });
    expect(await read()).not.toHaveProperty('last_close');
    await getDb().prepare('UPDATE crm_stages SET is_won = 1 WHERE id = ?').run(wonId);
    // Borrar un deal (a la papelera) y una asociación nueva.
    expect(await deleteDeal(ws, a.id)).toBe(true);
    const c2 = await createContact(ws, { firstName: 'Dos' });
    await associate(ws, { fromType: 'contact', fromId: c2.id, toType: 'company', toId: co.id });
    expect(await read()).toMatchObject({ won_total: 500, contacts_n: 2 });
    expect(c1.id).toBeTruthy();

    // Filtrar y ordenar por un rollup como por cualquier número.
    const other = await createCompany(ws, { name: 'Delta' });
    const sorted = await listCompanies(ws, { sort: 'cf:won_total:desc', customTypes: { won_total: 'number' } });
    expect(sorted.rows.map((r) => r.id).slice(0, 2)).toEqual([co.id, other.id]);
    const filtered = await listCompanies(ws, {
      customTypes: { won_total: 'number' },
      filters: [{ f: 'custom:won_total', o: 'gt', v: '100' }],
    });
    expect(filtered.rows.map((r) => r.id)).toEqual([co.id]);
  });

  it('el monto de deals en otra moneda entra convertido a la base', async () => {
    const ws = (await makeUser('calc-fx')).id;
    const { pipelineId, openId } = await pipeline(ws);
    await getDb().prepare("INSERT INTO crm_exchange_rates (user_id, currency, rate) VALUES (?, 'EUR', 2)").run(ws);
    await calcField(ws, 'companies', 'pipeline_total', { kind: 'rollup', target: 'deals', agg: 'sum', prop: 'amount' });
    const co = await createCompany(ws, { name: 'Epsilon' });
    await deal(ws, { name: 'E', pipelineId, stageId: openId, amount: 100, currency: 'EUR', companyId: co.id });
    await deal(ws, { name: 'U', pipelineId, stageId: openId, amount: 50, currency: 'USD', companyId: co.id });
    expect(custom((await getCompany(ws, co.id))!.company).pipeline_total).toBe(250);
    await getDb().prepare("UPDATE crm_exchange_rates SET rate = 3 WHERE user_id = ? AND currency = 'EUR'").run(ws);
    expect(custom((await getCompany(ws, co.id))!.company).pipeline_total).toBe(350);
  });

  it('un rollup puede sumar un cálculo del objeto asociado; el cron recalcula sin lecturas', async () => {
    const ws = (await makeUser('calc-chain')).id;
    const { pipelineId, openId } = await pipeline(ws);
    await calcField(ws, 'deals', 'weighted', { kind: 'calc', op: 'mul', a: { prop: 'amount' }, b: { value: 0.5 } });
    await calcField(ws, 'companies', 'weighted_total', { kind: 'rollup', target: 'deals', agg: 'sum', prop: 'custom:weighted' });
    const co = await createCompany(ws, { name: 'Zeta' });
    const d = await deal(ws, { name: 'Z', pipelineId, stageId: openId, amount: 400, companyId: co.id });
    await refreshDirtyWorkspaces({ limit: 1000 });
    const raw = (await getDb().prepare('SELECT custom FROM crm_companies WHERE id = ?').get(co.id)) as { custom: string };
    expect(custom(raw).weighted_total).toBe(200);
    await updateDeal(ws, d.id, { amount: 1000 });
    await ensureCalcFresh(ws);
    expect(custom((await getCompany(ws, co.id))!.company).weighted_total).toBe(500);
    const state = (await getDb().prepare('SELECT version, done FROM crm_calc_state WHERE user_id = ?').get(ws)) as { version: number; done: number };
    expect(state.done).toBe(state.version);
  });

  it('un workspace sin propiedades calculadas no tiene estado', async () => {
    const ws = (await makeUser('calc-none')).id;
    await createCompany(ws, { name: 'Eta' });
    expect(await getDb().prepare('SELECT 1 FROM crm_calc_state WHERE user_id = ?').get(ws)).toBeUndefined();
  });
});

describe('solo lectura y ruta', () => {
  it('solo admins crean y cambian fórmulas; el tipo lo pone el server', async () => {
    const w = await workspaceWithMember('calc-route');
    const body = { entity: 'companies', name: 'n_deals', label: 'Deals', type: 'text', calc: { kind: 'rollup', target: 'deals', agg: 'count' } };
    session.user = asMember(w.owner, w.member);
    expect((await fieldsRoute.POST(json('http://x/api/crm/custom-fields', 'POST', body))).status).toBe(403);
    session.user = asOwner(w.owner);
    const res = await fieldsRoute.POST(json('http://x/api/crm/custom-fields', 'POST', body));
    expect(res.status).toBe(201);
    const field = (await res.json()) as { id: string; type: string; calc: string };
    expect(field.type).toBe('number');
    expect(JSON.parse(field.calc)).toEqual({ kind: 'rollup', target: 'deals', agg: 'count' });

    // Fórmula inválida, o una común que se quiere pasar a calculada: 400.
    const bad = await fieldsRoute.POST(json('http://x/api/crm/custom-fields', 'POST', { ...body, name: 'bad', calc: { kind: 'rollup', target: 'companies', agg: 'count' } }));
    expect(bad.status).toBe(400);
    expect(await bad.json()).toMatchObject({ error: 'calc_target' });
    const plain = await createCustomField(w.owner.id, { entity: 'companies', name: 'plain', label: 'Plain', type: 'number' });
    expect((await fieldRoute.PATCH(json('http://x', 'PATCH', { calc: body.calc }), ctx(plain.id))).status).toBe(400);
    // El mismo nombre interno que una calculada: no.
    const dup = await fieldsRoute.POST(json('http://x/api/crm/custom-fields', 'POST', { entity: 'companies', name: 'n_deals', label: 'Dup', type: 'number' }));
    expect(await dup.json()).toMatchObject({ error: 'name_taken' });

    // Cambiar a suma de montos como moneda.
    const patched = await fieldRoute.PATCH(
      json('http://x', 'PATCH', { calc: { kind: 'rollup', target: 'deals', agg: 'sum', prop: 'amount' }, format: 'currency', currency: 'eur' }),
      ctx(field.id),
    );
    expect(patched.status).toBe(200);
    expect(await patched.json()).toMatchObject({ type: 'currency', options: '["EUR"]' });
    session.user = asMember(w.owner, w.member);
    expect((await fieldRoute.PATCH(json('http://x', 'PATCH', { label: 'Otro' }), ctx(field.id))).status).toBe(403);
  });

  it('nadie la edita: acceso de lectura, el guardado conserva su valor, la ficha la muestra con formato', async () => {
    const w = await workspaceWithMember('calc-ro');
    const ws = w.owner.id;
    await calcField(ws, 'companies', 'emp2', { kind: 'calc', op: 'mul', a: { prop: 'employees' }, b: { value: 2 } });
    const co = await createCompany(ws, { name: 'Theta', employees: 1200 });
    const owner = { workspaceId: ws, personId: ws, role: 'owner' as const };
    const member = { workspaceId: ws, personId: w.member.id, role: 'member' as const };
    for (const viewer of [owner, member]) {
      const access = await fieldAccessFor(viewer, 'companies');
      expect(access.all.find((f) => f.name === 'emp2')?.access).toBe('read');
      expect(access.restricted.get('emp2')).toBe('hidden');
    }
    const company = (await getCompany(ws, co.id))!.company;
    expect(custom(company).emp2).toBe(2400);
    // Un guardado con un valor viejo no falla ni lo cambia.
    const merged = await guardCustomWrite(member, 'companies', company.custom, { emp2: 1 });
    expect(merged).toEqual({ ok: true, custom: { emp2: 2400 } });
    const defs = (await fieldAccessFor(owner, 'companies')).visible;
    const fields = customPropFields(defs, custom(company), { yes: 'Yes', no: 'No', locale: 'en', calculated: 'Calculated property' });
    expect(fields.find((f) => f.key === 'custom.emp2')).toMatchObject({ readOnly: true, readOnlyNote: 'Calculated property', display: '2,400' });
    await updateCompany(ws, co.id, { employees: 10 });
    expect(custom((await getCompany(ws, co.id))!.company).emp2).toBe(20);
  });
});

describe('privacidad', () => {
  it('quien ve solo sus registros no ve los rollups; con visibilidad total sí', async () => {
    const w = await workspaceWithMember('calc-priv');
    const ws = w.owner.id;
    const { pipelineId, openId } = await pipeline(ws);
    await calcField(ws, 'companies', 'all_deals', { kind: 'rollup', target: 'deals', agg: 'sum', prop: 'amount' });
    const co = await createCompany(ws, { name: 'Iota', ownerId: w.member.id });
    await deal(ws, { name: 'Ajeno', pipelineId, stageId: openId, amount: 900, ownerId: w.friend.id, companyId: co.id });
    const member = { workspaceId: ws, personId: w.member.id, role: 'member' as const };

    await setMemberVisibility(ws, 'all');
    expect((await fieldAccessFor(member, 'companies')).hidden.has('all_deals')).toBe(false);
    await setMemberVisibility(ws, 'mine');
    const access = await fieldAccessFor(member, 'companies');
    expect(access.hidden.has('all_deals')).toBe(true);
    expect(access.visible.some((f) => f.name === 'all_deals')).toBe(false);
    // El owner lo sigue viendo.
    expect((await fieldAccessFor({ workspaceId: ws, personId: ws, role: 'owner' }, 'companies')).hidden.size).toBe(0);
    await setMemberVisibility(ws, 'all');
  });

  it('un cálculo que lee un campo oculto queda oculto, también en la lista de definiciones', async () => {
    const w = await workspaceWithMember('calc-hidden');
    const ws = w.owner.id;
    const secret = await createCustomField(ws, { entity: 'deals', name: 'cost', label: 'Cost', type: 'number' });
    await calcField(ws, 'deals', 'margin', { kind: 'calc', op: 'sub', a: { prop: 'amount' }, b: { prop: 'custom:cost' } });
    await calcField(ws, 'companies', 'margin_total', { kind: 'rollup', target: 'deals', agg: 'sum', prop: 'custom:margin' });
    await setFieldPermissions(ws, secret.id, [{ subject: MEMBER_SUBJECT, access: 'hidden' }]);
    const member = { workspaceId: ws, personId: w.member.id, role: 'member' as const };
    expect((await fieldAccessFor(member, 'deals')).hidden.has('margin')).toBe(true);
    expect((await fieldAccessFor(member, 'companies')).hidden.has('margin_total')).toBe(true);
    const names = (await visibleFieldDefinitions(member)).map((d) => d.name);
    expect(names).not.toContain('margin');
    expect(names).not.toContain('margin_total');
    // Sin la regla, vuelven.
    await setFieldPermissions(ws, secret.id, []);
    expect((await fieldAccessFor(member, 'deals')).hidden.has('margin')).toBe(false);
  });

  it('el listado de deals de quien tiene el campo oculto no trae el cálculo', async () => {
    const w = await workspaceWithMember('calc-list');
    const ws = w.owner.id;
    const { pipelineId, openId } = await pipeline(ws);
    const secret = await createCustomField(ws, { entity: 'deals', name: 'cost', label: 'Cost', type: 'number' });
    await calcField(ws, 'deals', 'margin', { kind: 'calc', op: 'sub', a: { prop: 'amount' }, b: { prop: 'custom:cost' } });
    await deal(ws, { name: 'Kappa', pipelineId, stageId: openId, amount: 100, custom: { cost: 40 } });
    await setFieldPermissions(ws, secret.id, [{ subject: MEMBER_SUBJECT, access: 'hidden' }]);
    const { redactRowsFor } = await import('@/lib/crm-field-perms');
    const rows = (await listDeals(ws, { pipelineId })).rows;
    const shown = await redactRowsFor({ workspaceId: ws, personId: w.member.id, role: 'member' }, 'deals', rows);
    expect(custom(shown[0])).toEqual({});
    expect(custom(rows[0])).toMatchObject({ cost: 40, margin: 60 });
  });
});
