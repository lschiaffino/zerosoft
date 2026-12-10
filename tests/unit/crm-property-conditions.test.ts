/**
 * CRM: lógica condicional de propiedades (HubSpot "conditional property
 * logic"). Evaluación pura de las reglas, validación al guardar, la ruta (solo
 * admins escriben; quien no ve la controladora no recibe la regla), el alta
 * que no exige una dependiente oculta y la limpieza al borrar una propiedad.
 * Datos inventados.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createCustomField, deleteCustomField } from '@/lib/crm';
import { MEMBER_SUBJECT, setFieldPermissions } from '@/lib/crm-field-perms';
import { setCreateForm, resolveCreateForm } from '@/lib/crm-create-form';
import { missingRequired } from '@/lib/crm-create-form-shared';
import {
  checkCondition,
  conditionState,
  hiddenDependents,
  offeredOptions,
  rulesForVisible,
  valueTokens,
  type ClientCondition,
} from '@/lib/crm-property-conditions-shared';
import { conditionsForViewer, listConditions } from '@/lib/crm-property-conditions';
import { sectionsWithVisibleFields } from '@/components/crm/customPropFields';
import type { SessionUser } from '@/lib/session';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';

const session = vi.hoisted(() => ({ user: null as SessionUser | null }));
vi.mock('@/lib/session', async (orig) => ({
  ...((await orig()) as object),
  getCurrentUser: async () => session.user,
}));
vi.mock('next/cache', () => ({ revalidatePath: () => undefined }));
vi.mock('next/server', async (orig) => ({ ...((await orig()) as object), after: () => undefined }));

const route = await import('@/app/api/crm/property-conditions/route');
const contactsRoute = await import('@/app/api/crm/contacts/route');
const formRoute = await import('@/app/api/crm/create-form/route');

beforeEach(() => {
  session.user = null;
});

const json = (url: string, method: string, body: unknown) =>
  new NextRequest(url, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

const rule = (controller: string, values: string[], dependent: string, options: string[] | null = null): ClientCondition => ({
  controller,
  values,
  dependent,
  options,
});

describe('evaluación de reglas', () => {
  it('valueTokens: texto, lista, sí/no y vacío', () => {
    expect(valueTokens('Pro')).toEqual(['Pro']);
    expect(valueTokens(['A', '', 'B'])).toEqual(['A', 'B']);
    expect(valueTokens(true)).toEqual(['true']);
    expect(valueTokens(false)).toEqual(['false']);
    expect(valueTokens(null)).toEqual([]);
    expect(valueTokens('')).toEqual([]);
  });

  it('la dependiente se ve solo con uno de los valores; sin reglas, siempre', () => {
    const rules = [rule('plan', ['Pro', 'Enterprise'], 'seats')];
    expect(conditionState(rules, { plan: 'Pro' }).get('seats')).toEqual({ visible: true, options: null });
    expect(conditionState(rules, { plan: 'Free' }).get('seats')).toEqual({ visible: false, options: null });
    expect(conditionState(rules, {}).get('seats')?.visible).toBe(false);
    expect(conditionState(rules, { plan: 'Pro' }).has('notes')).toBe(false);
  });

  it('casillas múltiples y sí/no como controladora', () => {
    expect(conditionState([rule('channels', ['Email'], 'mailbox')], { channels: ['Phone', 'Email'] }).get('mailbox')?.visible).toBe(true);
    expect(conditionState([rule('vip', ['true'], 'perks')], { vip: true }).get('perks')?.visible).toBe(true);
    expect(conditionState([rule('vip', ['true'], 'perks')], { vip: false }).get('perks')?.visible).toBe(false);
    expect(conditionState([rule('vip', ['false'], 'why')], { vip: false }).get('why')?.visible).toBe(true);
  });

  it('opciones: unión de las reglas que se cumplen; una sin límite abre todas', () => {
    const rules = [rule('country', ['US'], 'region', ['East', 'West']), rule('country', ['CA'], 'region', ['Ontario'])];
    expect(conditionState(rules, { country: 'US' }).get('region')).toEqual({ visible: true, options: ['East', 'West'] });
    expect(conditionState(rules, { country: 'CA' }).get('region')).toEqual({ visible: true, options: ['Ontario'] });
    const open = [...rules, rule('country', ['US'], 'region')];
    expect(conditionState(open, { country: 'US' }).get('region')).toEqual({ visible: true, options: null });
  });

  it('encadenadas: si la controladora está oculta, la dependiente también', () => {
    const rules = [rule('plan', ['Pro'], 'seats_band', null), rule('seats_band', ['Large'], 'account_manager')];
    expect(hiddenDependents(rules, { plan: 'Free', seats_band: 'Large' })).toEqual(new Set(['seats_band', 'account_manager']));
    expect(hiddenDependents(rules, { plan: 'Pro', seats_band: 'Large' })).toEqual(new Set());
  });

  it('un ciclo guardado a mano no cuelga: quedan ocultas', () => {
    const rules = [rule('a', ['x'], 'b'), rule('b', ['y'], 'a')];
    expect(hiddenDependents(rules, { a: 'x', b: 'y' })).toEqual(new Set(['a', 'b']));
  });

  it('offeredOptions conserva lo ya elegido', () => {
    const all = [{ value: 'East' }, { value: 'West' }, { value: 'Ontario' }];
    expect(offeredOptions(all, ['East']).map((o) => o.value)).toEqual(['East']);
    expect(offeredOptions(all, ['East'], ['Ontario']).map((o) => o.value)).toEqual(['East', 'Ontario']);
    expect(offeredOptions(all, null)).toHaveLength(3);
  });

  it('rulesForVisible saca las reglas sobre propiedades que la persona no ve', () => {
    const rules = [rule('salary', ['High'], 'bonus'), rule('plan', ['Pro'], 'seats')];
    expect(rulesForVisible(rules, new Set(['bonus', 'plan', 'seats']))).toEqual([rules[1]]);
  });

  it('tarjetas de la ficha: sin las que quedan con todo oculto', () => {
    const sections = [
      { id: 'about', keys: ['firstName'] },
      { id: 'custom.billing', keys: ['custom.seats'] },
      { id: 'custom', keys: ['custom.plan', 'custom.notes'] },
    ];
    const rules = [rule('plan', ['Pro'], 'seats')];
    expect(sectionsWithVisibleFields(sections, rules, { plan: 'Free' }).map((s) => s.id)).toEqual(['about', 'custom']);
    expect(sectionsWithVisibleFields(sections, rules, { plan: 'Pro' }).map((s) => s.id)).toEqual(['about', 'custom.billing', 'custom']);
  });

  it('missingRequired no pide una dependiente oculta', () => {
    const form = [
      { key: 'custom.plan', required: true, custom: { name: 'plan', label: 'Plan', type: 'select', options: ['Free', 'Pro'] } },
      {
        key: 'custom.seats',
        required: true,
        custom: { name: 'seats', label: 'Seats', type: 'number', options: [], show: [{ controller: 'plan', values: ['Pro'], options: null }] },
      },
    ];
    expect(missingRequired('contacts', form, { custom: { plan: 'Free' } })).toEqual([]);
    expect(missingRequired('contacts', form, { custom: { plan: 'Pro' } })).toEqual(['custom.seats']);
  });
});

describe('validación al guardar', () => {
  const defs = [
    { name: 'plan', type: 'select', options: ['Free', 'Pro', 'Enterprise'] },
    { name: 'vip', type: 'boolean', options: [] },
    { name: 'tier', type: 'multiselect', options: ['A', 'B'] },
    { name: 'notes', type: 'text', options: [] },
    { name: 'region', type: 'select', options: ['East', 'West'] },
  ];

  it('limpia valores y opciones, y no limitar es lo mismo que elegir todas', () => {
    const out = checkCondition({ controller: 'plan', values: ['Pro', 'Ghost'], dependent: 'region', options: ['East', 'West'] }, defs, []);
    expect(out).toEqual({ ok: true, value: { controller: 'plan', values: ['Pro'], dependent: 'region', options: null } });
    expect(checkCondition({ controller: 'vip', values: ['true'], dependent: 'notes' }, defs, [])).toMatchObject({ ok: true });
  });

  it('rechaza lo que no tiene sentido', () => {
    expect(checkCondition({ controller: 'notes', values: ['x'], dependent: 'plan' }, defs, [])).toEqual({ ok: false, error: 'condition_controller_type' });
    expect(checkCondition({ controller: 'plan', values: ['Pro'], dependent: 'plan' }, defs, [])).toEqual({ ok: false, error: 'condition_same_field' });
    expect(checkCondition({ controller: 'plan', values: ['Ghost'], dependent: 'notes' }, defs, [])).toEqual({ ok: false, error: 'invalid_input' });
    expect(checkCondition({ controller: 'plan', values: ['Pro'], dependent: 'notes', options: ['x'] }, defs, [])).toEqual({ ok: false, error: 'invalid_input' });
    expect(checkCondition({ controller: 'plan', values: ['Pro'], dependent: 'missing' }, defs, [])).toEqual({ ok: false, error: 'invalid_input' });
  });

  it('una controladora por dependiente y sin ciclos', () => {
    const others = [{ controller: 'plan', dependent: 'region' }];
    expect(checkCondition({ controller: 'vip', values: ['true'], dependent: 'region' }, defs, others)).toEqual({ ok: false, error: 'condition_other_controller' });
    expect(checkCondition({ controller: 'plan', values: ['Free'], dependent: 'region' }, defs, others)).toMatchObject({ ok: true });
    // tier → plan → region; region no puede controlar a tier... ni plan a tier si tier controla a plan.
    const chain = [{ controller: 'tier', dependent: 'plan' }, ...others];
    expect(checkCondition({ controller: 'region', values: ['East'], dependent: 'tier' }, defs, chain)).toEqual({ ok: false, error: 'condition_cycle' });
  });
});

describe('ruta y privacidad', () => {
  it('solo owner/admin escriben; un member no recibe reglas sobre una controladora oculta', async () => {
    const w = await workspaceWithMember('pcond');
    await createCustomField(w.owner.id, { entity: 'contacts', name: 'plan', label: 'Plan', type: 'select', options: ['Free', 'Pro'] });
    const seats = await createCustomField(w.owner.id, { entity: 'contacts', name: 'seats', label: 'Seats', type: 'number' });
    const salary = await createCustomField(w.owner.id, { entity: 'contacts', name: 'salary', label: 'Salary band', type: 'select', options: ['Low', 'High'] });
    await createCustomField(w.owner.id, { entity: 'contacts', name: 'bonus', label: 'Bonus', type: 'text' });
    await setFieldPermissions(w.owner.id, salary.id, [{ subject: MEMBER_SUBJECT, access: 'hidden' }]);

    // Anónimo y member no crean.
    const body = { entity: 'contacts', controller: 'plan', values: ['Pro'], dependent: 'seats' };
    expect((await route.POST(json('http://x/api/crm/property-conditions', 'POST', body))).status).toBe(401);
    session.user = asMember(w.owner, w.member);
    expect((await route.POST(json('http://x/api/crm/property-conditions', 'POST', body))).status).toBe(403);

    session.user = asOwner(w.owner);
    const created = await route.POST(json('http://x/api/crm/property-conditions', 'POST', body));
    expect(created.status).toBe(201);
    const row = (await created.json()) as { id: string };
    expect(
      (await route.POST(json('http://x/api/crm/property-conditions', 'POST', { entity: 'contacts', controller: 'salary', values: ['High'], dependent: 'bonus' }))).status,
    ).toBe(201);
    // Otra controladora para la misma dependiente: error con código.
    const clash = await route.POST(json('http://x/api/crm/property-conditions', 'POST', { entity: 'contacts', controller: 'salary', values: ['Low'], dependent: 'seats' }));
    expect(clash.status).toBe(400);
    expect(await clash.json()).toEqual({ error: 'condition_other_controller' });

    // El member: solo la regla sobre lo que ve, sin rastro de la oculta.
    session.user = asMember(w.owner, w.member);
    const text = await (await route.GET(new NextRequest('http://x/api/crm/property-conditions?entity=contacts'))).text();
    expect(JSON.parse(text)).toEqual({ rows: [{ controller: 'plan', values: ['Pro'], dependent: 'seats', options: null }] });
    for (const leak of ['salary', 'High']) expect(text).not.toContain(leak);
    expect((await route.GET(new NextRequest('http://x/api/crm/property-conditions'))).status).toBe(403);

    // Otro workspace no edita ni borra la regla.
    session.user = asOwner(w.stranger);
    expect(
      (await route.PATCH(json('http://x/api/crm/property-conditions', 'PATCH', { ...body, id: row.id, values: ['Free'] }))).status,
    ).toBe(404);
    expect((await route.DELETE(new NextRequest(`http://x/api/crm/property-conditions?id=${row.id}`, { method: 'DELETE' }))).status).toBe(404);

    // El owner edita.
    session.user = asOwner(w.owner);
    const patched = await route.PATCH(json('http://x/api/crm/property-conditions', 'PATCH', { ...body, id: row.id, values: ['Free', 'Pro'] }));
    expect(patched.status).toBe(200);
    expect(((await patched.json()) as { values: string[] }).values).toEqual(['Free', 'Pro']);

    // Borrar la propiedad se lleva sus reglas.
    await deleteCustomField(w.owner.id, seats.id);
    expect((await listConditions(w.owner.id, 'contacts')).map((r) => r.dependent)).toEqual(['bonus']);
    expect((await route.DELETE(new NextRequest(`http://x/api/crm/property-conditions?id=${row.id}`, { method: 'DELETE' }))).status).toBe(404);
  });

  it('el alta no exige una dependiente oculta y el formulario trae sus reglas', async () => {
    const w = await workspaceWithMember('pcond-form');
    await createCustomField(w.owner.id, { entity: 'contacts', name: 'plan', label: 'Plan', type: 'select', options: ['Free', 'Pro'] });
    await createCustomField(w.owner.id, { entity: 'contacts', name: 'seats', label: 'Seats', type: 'number' });
    await setCreateForm(w.owner.id, 'contacts', [{ key: 'custom.plan' }, { key: 'custom.seats', required: true }]);
    session.user = asOwner(w.owner);
    expect(
      (await route.POST(json('http://x/api/crm/property-conditions', 'POST', { entity: 'contacts', controller: 'plan', values: ['Pro'], dependent: 'seats' }))).status,
    ).toBe(201);

    const owner = { workspaceId: w.owner.id, personId: w.owner.id, role: 'owner' as const };
    const form = await resolveCreateForm(owner, 'contacts');
    expect(form.find((f) => f.key === 'custom.seats')?.custom?.show).toEqual([{ controller: 'plan', values: ['Pro'], options: null }]);
    expect(await conditionsForViewer(owner, 'contacts')).toHaveLength(1);
    const formRes = await formRoute.GET(new NextRequest('http://x/api/crm/create-form?entity=contacts'));
    expect(formRes.status).toBe(200);
    const formData = (await formRes.json()) as { fields: Array<{ key: string; custom?: { show?: unknown } }> };
    expect(formData.fields.find((f) => f.key === 'custom.seats')?.custom?.show).toEqual([{ controller: 'plan', values: ['Pro'], options: null }]);

    const free = await contactsRoute.POST(json('http://x/api/crm/contacts', 'POST', { createForm: true, firstName: 'Ana', custom: { plan: 'Free' } }));
    expect(free.status).toBe(201);
    const pro = await contactsRoute.POST(json('http://x/api/crm/contacts', 'POST', { createForm: true, firstName: 'Ana', custom: { plan: 'Pro' } }));
    expect(pro.status).toBe(400);
    expect(((await pro.json()) as { fields: string[] }).fields).toEqual(['custom.seats']);
  });
});
