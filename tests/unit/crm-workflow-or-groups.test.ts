/**
 * CRM workflows: grupos de filtros unidos por O (como los grupos de los
 * criterios de inscripción de HubSpot). Dentro de un grupo se cumplen todos;
 * alcanza con un grupo. Sin grupo, todo es un solo grupo (los de antes).
 */
import { describe, expect, it } from 'vitest';
import { createCompany, createContact, updateContact } from '@/lib/crm';
import { createWorkflow, enrollExistingRecords, getWorkflow, listWorkflowRuns } from '@/lib/crm-workflows';
import {
  MAX_FILTER_GROUPS,
  filterGroups,
  matchesFilterGroups,
  matchesFilterGroupsSync,
  normalizeFilterGroups,
  parseWorkflowSettings,
  type EnrollCondition,
} from '@/lib/crm-workflow-rules';
import { workflowCreateSchema } from '@/lib/crm-workflows-schema';
import { makeUser } from './helpers';

const city = (value: string, group?: number): EnrollCondition => ({ entity: 'contact', field: 'city', op: 'equals', value, ...(group ? { group } : {}) });
const title = (value: string, group?: number): EnrollCondition => ({ entity: 'contact', field: 'job_title', op: 'contains', value, ...(group ? { group } : {}) });
const criteria = [{ type: 'criteria_met' as const, config: { entity: 'contact' } }];
const runs = (ws: string, wf: string) => listWorkflowRuns(ws, wf, 500);

describe('grupos O: reglas puras', () => {
  it('parte por grupo en orden de aparición; sin grupo es el 0', () => {
    const groups = filterGroups([city('A'), title('x', 2), city('B'), title('y', 2)]);
    expect(groups.map((g) => g.map((c) => c.value))).toEqual([['A', 'B'], ['x', 'y']]);
    expect(filterGroups([])).toEqual([]);
  });

  it('alcanza con un grupo; dentro del grupo, todos; sin filtros, sí', async () => {
    const filters = [city('Rosario'), title('gold'), city('Córdoba', 1)];
    const rec = (c: string, t: string) => (f: EnrollCondition) => (f.field === 'city' ? c === f.value : t.includes(f.value ?? ''));
    expect(matchesFilterGroupsSync(filters, rec('Rosario', 'gold plan'))).toBe(true);
    expect(matchesFilterGroupsSync(filters, rec('Rosario', 'silver'))).toBe(false);
    expect(matchesFilterGroupsSync(filters, rec('Córdoba', 'silver'))).toBe(true);
    expect(matchesFilterGroupsSync([], () => false)).toBe(true);
    expect(await matchesFilterGroups(filters, async (f) => rec('Córdoba', '')(f))).toBe(true);
    expect(await matchesFilterGroups(filters, async (f) => rec('Salta', 'gold')(f))).toBe(false);
  });

  it('el grupo se guarda acotado y se renumera sin huecos', () => {
    const s = parseWorkflowSettings({ filters: [city('A', 3), city('B', 99), { ...city('C'), group: -1 }, { ...city('D'), group: 1.5 }] });
    expect(s.filters.map((f) => f.group)).toEqual([3, undefined, undefined, undefined]);
    expect(normalizeFilterGroups([city('A', 3), city('B', 3), city('C', 1)]).map((f) => f.group)).toEqual([undefined, undefined, 1]);
    expect(normalizeFilterGroups([city('A'), city('B', 4)]).map((f) => f.group)).toEqual([undefined, 1]);
    expect('group' in normalizeFilterGroups([city('A', 2)])[0]).toBe(false);
  });

  it('la API acepta grupos de 0 a MAX_FILTER_GROUPS - 1', () => {
    const body = (group: number) => ({ name: 'G', triggers: criteria, actions: [{ type: 'create_task', config: { subject: 's' } }], settings: { filters: [city('A', group)] } });
    expect(workflowCreateSchema.safeParse(body(MAX_FILTER_GROUPS - 1)).success).toBe(true);
    expect(workflowCreateSchema.safeParse(body(MAX_FILTER_GROUPS)).success).toBe(false);
  });
});

describe('grupos O: inscripción', () => {
  it('por criterios: entra quien cumple cualquiera de los grupos', async () => {
    const a = await makeUser('wf-or');
    const wf = await createWorkflow(a.id, {
      name: 'Rosario gold or Córdoba',
      settings: { reenroll: false, filters: [city('Rosario'), title('gold'), city('Córdoba', 1)] },
      triggers: criteria,
      actions: [{ type: 'create_task', config: { subject: 'Call' } }],
    });
    expect((await getWorkflow(a.id, wf.id))?.settings.filters.map((f) => f.group)).toEqual([undefined, undefined, 1]);
    const silverRosario = await createContact(a.id, { email: 'sr@or.test', city: 'Rosario', jobTitle: 'silver' });
    expect(await runs(a.id, wf.id)).toHaveLength(0);
    const cordoba = await createContact(a.id, { email: 'co@or.test', city: 'Córdoba' });
    expect((await runs(a.id, wf.id)).map((r) => r.trigger_entity_id)).toEqual([cordoba.id]);
    await updateContact(a.id, silverRosario.id, { jobTitle: 'gold plan' });
    expect(new Set((await runs(a.id, wf.id)).map((r) => r.trigger_entity_id))).toEqual(new Set([cordoba.id, silverRosario.id]));
  });

  it('inscribir los que ya cumplen respeta los grupos, también con un criterio de la empresa', async () => {
    const a = await makeUser('wf-or-backfill');
    const acme = await createCompany(a.id, { name: 'Acme', domain: 'acme.test' });
    const inAcme = await createContact(a.id, { email: 'acme@or.test', city: 'Salta', companyId: acme.id });
    const inMendoza = await createContact(a.id, { email: 'mza@or.test', city: 'Mendoza' });
    await createContact(a.id, { email: 'none@or.test', city: 'Salta' });
    const wf = await createWorkflow(a.id, {
      name: 'Acme or Mendoza',
      settings: { filters: [{ entity: 'company', field: 'domain', op: 'equals', value: 'acme.test' }, city('Mendoza', 1)] },
      triggers: criteria,
      actions: [{ type: 'create_task', config: { subject: 'Backfilled' } }],
    });
    // Los contactos se crearon antes que el workflow: nadie entró todavía.
    expect(await runs(a.id, wf.id)).toHaveLength(0);
    const out = await enrollExistingRecords(a.id, wf.id);
    expect(out).toMatchObject({ checked: 3, enrolled: 2 });
    expect(new Set((await runs(a.id, wf.id)).map((r) => r.trigger_entity_id))).toEqual(new Set([inAcme.id, inMendoza.id]));
  });
});
