/**
 * CRM, workflows: filtros de inscripción por pertenencia a una lista (como
 * "List membership" de HubSpot). "Es miembro" y "no es miembro" de listas
 * estáticas y dinámicas, de contactos, empresas o deals; entrar o salir de
 * una lista estática revisa los criterios; la pasada de "inscribir los que ya
 * cumplen" los respeta; una lista de otro workspace nunca cuenta.
 */
import { describe, expect, it } from 'vitest';
import { addListMembers, createCompany, createContact, createList, recordInList, removeListMember, updateContact } from '@/lib/crm';
import { createWorkflow, enrollExistingRecords, listWorkflowRuns } from '@/lib/crm-workflows';
import {
  LIST_FIELD,
  criteriaChanged,
  filtersWatchList,
  isListCondition,
  listEntityFor,
  memberListIds,
  parseCondition,
  parseWorkflowSettings,
} from '@/lib/crm-workflow-rules';
import { triggerStepProblems, workflowProblems } from '@/lib/crm-workflow-catalog';
import { workflowCreateSchema } from '@/lib/crm-workflows-schema';
import { makeUser } from './helpers';

const criteria = (entity: 'contact' | 'company' | 'deal' = 'contact') => [{ type: 'criteria_met' as const, config: { entity } }];
const inList = (listId: string, entity: 'contact' | 'company' | 'deal' = 'contact') => ({ entity, field: LIST_FIELD, op: 'equals' as const, value: listId });
const notInList = (listId: string) => ({ entity: 'contact' as const, field: LIST_FIELD, op: 'not_equals' as const, value: listId });

async function runsFor(ws: string, wf: string) {
  return listWorkflowRuns(ws, wf, 500);
}

describe('pertenencia a lista: reglas puras', () => {
  it('parseCondition: solo es/no es miembro, siempre con lista, y conserva el grupo', () => {
    expect(parseCondition({ entity: 'contact', field: LIST_FIELD, op: 'contains', value: 'l1' })).toEqual({ entity: 'contact', field: LIST_FIELD, op: 'equals', value: 'l1' });
    expect(parseCondition({ entity: 'deal', field: LIST_FIELD, op: 'not_equals', value: 'l2', group: 2 })).toEqual({
      entity: 'deal',
      field: LIST_FIELD,
      op: 'not_equals',
      value: 'l2',
      group: 2,
    });
    expect(parseCondition({ entity: 'contact', field: LIST_FIELD, op: 'equals', value: ' ' })).toBeNull();
    expect(parseWorkflowSettings({ filters: [{ entity: 'contact', field: LIST_FIELD, op: 'equals' }] }).filters).toEqual([]);
    expect(isListCondition({ field: LIST_FIELD })).toBe(true);
    expect(isListCondition({ field: 'city' })).toBe(false);
    expect(listEntityFor('company')).toBe('companies');
    expect(listEntityFor('deal')).toBe('deals');
    expect(listEntityFor('contact')).toBe('contacts');
  });

  it('reinscribe solo cuando cambió la pertenencia, y solo mira la lista y la entidad de sus filtros', () => {
    const f = [inList('L')];
    expect(criteriaChanged(f, 'contact', ['@list'])).toBe(true);
    expect(criteriaChanged(f, 'contact', ['city'])).toBe(false);
    expect(criteriaChanged(f, 'company', ['@list'])).toBe(false);
    expect(filtersWatchList(f, 'contact', 'L')).toBe(true);
    expect(filtersWatchList(f, 'contact', 'M')).toBe(false);
    expect(filtersWatchList(f, 'company', 'L')).toBe(false);
  });

  it('un filtro de lista sin lista frena el paso Disparador y el guardado; la API lo acepta con lista', () => {
    const empty = { filters: [{ entity: 'contact' as const, field: LIST_FIELD, op: 'equals' as const, value: '' }] };
    expect(triggerStepProblems(criteria(), empty)).toEqual(['filterList']);
    expect(triggerStepProblems([{ type: 'contact_created' }], empty)).toEqual(['filterList']);
    expect(workflowProblems({ name: 'x', triggers: criteria(), actions: [{ type: 'create_task', config: { subject: 's' } }], settings: empty })).toContain(
      'filterList',
    );
    expect(triggerStepProblems(criteria(), { filters: [inList('L')] })).toEqual([]);
    expect(
      workflowCreateSchema.safeParse({ name: 'x', triggers: criteria(), actions: [{ type: 'create_task', config: {} }], settings: { filters: [inList('L')] } })
        .success,
    ).toBe(true);
  });
});

describe('pertenencia a lista: el motor', () => {
  it('recordInList: estáticas y dinámicas, del objeto y del workspace correctos', async () => {
    const a = await makeUser('wl-in');
    const b = await makeUser('wl-in-other');
    const c = await createContact(a.id, { email: 'in@wl.test', lifecycleStage: 'customer' });
    const other = await createContact(a.id, { email: 'out@wl.test', lifecycleStage: 'lead' });
    const st = await createList(a.id, { name: 'S', kind: 'static' });
    const dyn = await createList(a.id, { name: 'D', kind: 'dynamic', filter: { lifecycle: 'customer' } });
    const companies = await createList(a.id, { name: 'C', entity: 'companies', kind: 'static' });
    expect(await recordInList(a.id, st.id, 'contacts', c.id)).toBe(false);
    await addListMembers(a.id, st.id, [c.id]);
    expect(await recordInList(a.id, st.id, 'contacts', c.id)).toBe(true);
    expect(await recordInList(a.id, dyn.id, 'contacts', c.id)).toBe(true);
    expect(await recordInList(a.id, dyn.id, 'contacts', other.id)).toBe(false);
    // Objeto distinto o workspace ajeno: nunca.
    expect(await recordInList(a.id, companies.id, 'contacts', c.id)).toBe(false);
    expect(await recordInList(a.id, st.id, 'companies', c.id)).toBe(false);
    expect(await recordInList(b.id, st.id, 'contacts', c.id)).toBe(false);
  });

  it('criterios "es miembro": entra al sumarse a la lista estática, sin reinscripción una sola vez', async () => {
    const a = await makeUser('wl-static');
    const list = await createList(a.id, { name: 'VIP', kind: 'static' });
    const otherList = await createList(a.id, { name: 'Other', kind: 'static' });
    const wf = await createWorkflow(a.id, {
      name: 'VIP',
      settings: { reenroll: false, filters: [inList(list.id)] },
      triggers: criteria(),
      actions: [{ type: 'create_task', config: { subject: 'VIP' } }],
    });
    const c = await createContact(a.id, { email: 'vip@wl.test' });
    expect(await runsFor(a.id, wf.id)).toHaveLength(0);
    await addListMembers(a.id, otherList.id, [c.id]);
    expect(await runsFor(a.id, wf.id)).toHaveLength(0);
    await addListMembers(a.id, list.id, [c.id]);
    const runs = await runsFor(a.id, wf.id);
    expect(runs).toHaveLength(1);
    expect(runs[0].trigger_entity_id).toBe(c.id);
    // Salir y volver a entrar sin reinscripción: no vuelve.
    await removeListMember(a.id, list.id, c.id);
    await addListMembers(a.id, list.id, [c.id]);
    expect(await runsFor(a.id, wf.id)).toHaveLength(1);
  });

  it('con reinscripción vuelve a entrar al volver a la lista, no al editar otra propiedad', async () => {
    const a = await makeUser('wl-reenroll');
    const list = await createList(a.id, { name: 'Again', kind: 'static' });
    const wf = await createWorkflow(a.id, {
      name: 'Again',
      settings: { reenroll: true, filters: [inList(list.id)] },
      triggers: criteria(),
      actions: [{ type: 'create_activity', config: { type: 'note', subject: 'n' } }],
    });
    const c = await createContact(a.id, { email: 'again@wl.test' });
    await addListMembers(a.id, list.id, [c.id]);
    expect(await runsFor(a.id, wf.id)).toHaveLength(1);
    await updateContact(a.id, c.id, { city: 'Rosario' });
    expect(await runsFor(a.id, wf.id)).toHaveLength(1);
    await removeListMember(a.id, list.id, c.id);
    await addListMembers(a.id, list.id, [c.id]);
    expect(await runsFor(a.id, wf.id)).toHaveLength(2);
  });

  it('"no es miembro" con otra condición, y listas dinámicas al cambiar la propiedad', async () => {
    const a = await makeUser('wl-not');
    const optOut = await createList(a.id, { name: 'Opt out', kind: 'static' });
    const customers = await createList(a.id, { name: 'Customers', kind: 'dynamic', filter: { lifecycle: 'customer' } });
    const notOut = await createWorkflow(a.id, {
      name: 'Not opted out',
      settings: { filters: [{ entity: 'contact', field: 'city', op: 'equals', value: 'Rosario' }, notInList(optOut.id)] },
      triggers: criteria(),
      actions: [{ type: 'create_task', config: { subject: 'x' } }],
    });
    const isCustomer = await createWorkflow(a.id, {
      name: 'Customer',
      settings: { filters: [inList(customers.id)] },
      triggers: criteria(),
      actions: [{ type: 'create_task', config: { subject: 'y' } }],
    });
    const out = await createContact(a.id, { email: 'out@wl.test' });
    await addListMembers(a.id, optOut.id, [out.id]);
    await updateContact(a.id, out.id, { city: 'Rosario' });
    expect(await runsFor(a.id, notOut.id)).toHaveLength(0);
    const ok = await createContact(a.id, { email: 'ok@wl.test', city: 'Rosario' });
    expect((await runsFor(a.id, notOut.id)).map((r) => r.trigger_entity_id)).toEqual([ok.id]);
    // Dinámica: entra cuando la propiedad lo pone en la lista.
    expect(await runsFor(a.id, isCustomer.id)).toHaveLength(0);
    await updateContact(a.id, ok.id, { lifecycleStage: 'customer' });
    expect((await runsFor(a.id, isCustomer.id)).map((r) => r.trigger_entity_id)).toEqual([ok.id]);
  });

  it('con reinscripción vuelve a entrar al volver a una lista activa, no al cambiar algo adentro de la lista', async () => {
    const a = await makeUser('wl-active-again');
    const customers = await createList(a.id, { name: 'Customers', kind: 'dynamic', filter: { lifecycle: 'customer' } });
    const wf = await createWorkflow(a.id, {
      name: 'Customers again',
      settings: { reenroll: true, filters: [inList(customers.id)] },
      triggers: criteria(),
      actions: [{ type: 'create_activity', config: { type: 'note', subject: 'n' } }],
    });
    const once = await createWorkflow(a.id, {
      name: 'Customers once',
      settings: { reenroll: false, filters: [inList(customers.id)] },
      triggers: criteria(),
      actions: [{ type: 'create_activity', config: { type: 'note', subject: 'o' } }],
    });
    const c = await createContact(a.id, { email: 'active-again@wl.test', lifecycleStage: 'lead' });
    expect(await runsFor(a.id, wf.id)).toHaveLength(0);
    await updateContact(a.id, c.id, { lifecycleStage: 'customer' });
    expect(await runsFor(a.id, wf.id)).toHaveLength(1);
    // Otra propiedad mientras sigue en la lista: no vuelve a entrar.
    await updateContact(a.id, c.id, { city: 'Rosario' });
    expect(await runsFor(a.id, wf.id)).toHaveLength(1);
    // Sale de la lista y vuelve: entra otra vez; sin reinscripción, no.
    await updateContact(a.id, c.id, { lifecycleStage: 'lead' });
    expect(await runsFor(a.id, wf.id)).toHaveLength(1);
    await updateContact(a.id, c.id, { lifecycleStage: 'customer' });
    expect(await runsFor(a.id, wf.id)).toHaveLength(2);
    expect(await runsFor(a.id, once.id)).toHaveLength(1);
    // Otro contacto que ya estaba en la lista antes del workflow: un cambio adentro no lo hace entrar dos veces.
    const d = await createContact(a.id, { email: 'already-in@wl.test', lifecycleStage: 'customer' });
    await updateContact(a.id, d.id, { city: 'Mendoza' });
    expect((await runsFor(a.id, wf.id)).filter((r) => r.trigger_entity_id === d.id)).toHaveLength(1);
  });

  it('memberListIds: solo "es miembro" desde la misma entidad', () => {
    const f = [inList('A'), notInList('B'), inList('C', 'company'), inList('A')];
    expect(memberListIds(f, 'contact')).toEqual(['A']);
    expect(memberListIds(f, 'company')).toEqual(['C']);
  });

  it('empresas: una lista de empresas desde un workflow de empresas', async () => {
    const a = await makeUser('wl-company');
    const list = await createList(a.id, { name: 'Key accounts', entity: 'companies', kind: 'static' });
    const wf = await createWorkflow(a.id, {
      name: 'Key',
      settings: { filters: [inList(list.id, 'company')] },
      triggers: criteria('company'),
      actions: [{ type: 'create_activity', config: { type: 'note', subject: 'k' } }],
    });
    const co = await createCompany(a.id, { name: 'Acme', domain: 'acme-wl.test' });
    expect(await runsFor(a.id, wf.id)).toHaveLength(0);
    await addListMembers(a.id, list.id, [co.id]);
    expect((await runsFor(a.id, wf.id)).map((r) => r.trigger_entity_id)).toEqual([co.id]);
  });

  it('inscribir los que ya cumplen respeta la pertenencia', async () => {
    const a = await makeUser('wl-backfill');
    const list = await createList(a.id, { name: 'B', kind: 'static' });
    const yes = await createContact(a.id, { email: 'yes@wl.test' });
    await createContact(a.id, { email: 'no@wl.test' });
    await addListMembers(a.id, list.id, [yes.id]);
    const wf = await createWorkflow(a.id, {
      name: 'Backfill',
      settings: { filters: [inList(list.id)] },
      triggers: criteria(),
      actions: [{ type: 'create_task', config: { subject: 'b' } }],
    });
    const out = await enrollExistingRecords(a.id, wf.id);
    expect(out).toMatchObject({ checked: 2, enrolled: 1 });
    expect((await runsFor(a.id, wf.id)).map((r) => r.trigger_entity_id)).toEqual([yes.id]);
  });

  it('una lista de otro workspace nunca hace entrar a nadie', async () => {
    const a = await makeUser('wl-foreign');
    const b = await makeUser('wl-foreign-b');
    const foreign = await createList(b.id, { name: 'Theirs', kind: 'static' });
    const wf = await createWorkflow(a.id, {
      name: 'Foreign',
      settings: { filters: [inList(foreign.id)] },
      triggers: criteria(),
      actions: [{ type: 'create_task', config: { subject: 'f' } }],
    });
    const c = await createContact(a.id, { email: 'f@wl.test' });
    // Agregar desde el workspace a la lista ajena no hace nada.
    expect(await addListMembers(a.id, foreign.id, [c.id])).toBe(0);
    await updateContact(a.id, c.id, { city: 'x' });
    expect(await runsFor(a.id, wf.id)).toHaveLength(0);
  });
});
