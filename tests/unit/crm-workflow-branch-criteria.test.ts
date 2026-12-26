/**
 * CRM workflows: rama con varios caminos donde cada camino mira su propia
 * propiedad (la rama "filtro Y/O" de HubSpot). Mismas reglas que la rama por
 * valor de una propiedad: en orden, gana el primero, si no "ninguno".
 */
import { describe, expect, it } from 'vitest';
import { createCompany, createContact } from '@/lib/crm';
import { createWorkflow, listWorkflowRuns } from '@/lib/crm-workflows';
import {
  branchMode,
  branchPaths,
  branchPathsMissing,
  conditionsReachOtherEntity,
  isPathsBranch,
  pickCriteriaPath,
  pruneBranchWhens,
} from '@/lib/crm-workflow-rules';
import { actionMissing } from '@/lib/crm-workflow-catalog';
import { getDb } from '@/lib/db';
import { makeUser } from './helpers';

const paths = [
  { id: 'a', entity: 'contact', field: 'city', op: 'equals', value: 'Rosario' },
  { id: 'b', entity: 'company', field: 'industry', op: 'equals', value: 'Software' },
  { id: 'c', entity: 'contact', field: 'job_title', op: 'is_set' },
];
const criteria = (extra: Record<string, unknown> = {}) => ({
  type: 'branch' as const,
  config: { mode: 'criteria', paths, ...extra },
});

async function taskSubjects(ws: string, contactId: string): Promise<string[]> {
  const rows = (await getDb()
    .prepare("SELECT subject FROM crm_activities WHERE user_id = ? AND contact_id = ? AND type = 'task' ORDER BY subject")
    .all(ws, contactId)) as Array<{ subject: string }>;
  return rows.map((r) => r.subject);
}

describe('rama con una propiedad por camino: reglas puras', () => {
  it('lee el modo y la entidad y propiedad de cada camino', () => {
    expect(branchMode({ mode: 'criteria' })).toBe('criteria');
    expect(branchMode({ mode: 'raro' })).toBe('if');
    expect(isPathsBranch({ mode: 'criteria' })).toBe(true);
    expect(isPathsBranch({ mode: 'paths' })).toBe(true);
    expect(isPathsBranch({})).toBe(false);
    const p = branchPaths({ mode: 'criteria', paths: [...paths, { id: 'd', entity: 'planeta', field: ' email ', op: 'equals', value: 'x' }] });
    expect(p.map((x) => [x.entity, x.field])).toEqual([
      ['contact', 'city'],
      ['company', 'industry'],
      ['contact', 'job_title'],
      ['contact', 'email'],
    ]);
    // En el modo de una sola propiedad los caminos no traen entidad ni propiedad.
    expect(branchPaths({ mode: 'paths', paths })[0]).toEqual({ id: 'a', op: 'equals', value: 'Rosario' });
  });

  it('gana el primer camino que se cumple con su propio valor; sin registro ese camino no se cumple', () => {
    const p = branchPaths({ mode: 'criteria', paths });
    const values = (v: Record<string, unknown>) => (x: { entity?: string; field?: string }) => v[`${x.entity}.${x.field}`];
    expect(pickCriteriaPath(p, values({ 'contact.city': 'rosario', 'company.industry': 'Software' }))).toBe('path:a');
    expect(pickCriteriaPath(p, values({ 'contact.city': 'Córdoba', 'company.industry': 'software' }))).toBe('path:b');
    expect(pickCriteriaPath(p, values({ 'contact.city': '', 'contact.job_title': 'CEO' }))).toBe('path:c');
    expect(pickCriteriaPath(p, values({ 'contact.city': 'Córdoba', 'contact.job_title': null }))).toBe('none');
    // Un camino sobre la empresa sin empresa (undefined) no se cumple ni con "está vacía".
    const empty = branchPaths({ mode: 'criteria', paths: [{ id: 'e', entity: 'company', field: 'industry', op: 'is_not_set' }] });
    expect(pickCriteriaPath(empty, () => undefined)).toBe('none');
    expect(pickCriteriaPath(empty, () => null)).toBe('path:e');
  });

  it('pide una propiedad en cada camino y no la de la rama', () => {
    expect(actionMissing('branch', { mode: 'criteria', paths })).toEqual([]);
    expect(actionMissing('branch', { mode: 'criteria', paths: [{ id: 'a', entity: 'contact', field: '', op: 'equals', value: 'x' }] })).toEqual(['paths']);
    expect(actionMissing('branch', { mode: 'criteria', paths: [{ id: 'a', entity: 'contact', field: 'city', op: 'equals', value: '' }] })).toEqual(['paths']);
    expect(branchPathsMissing({ mode: 'criteria', paths: [] })).toEqual(['paths']);
    // El modo por valor de una propiedad sigue pidiendo la propiedad de la rama.
    expect(actionMissing('branch', { mode: 'paths', paths })).toEqual(['field']);
  });

  it('las acciones de abajo conservan su camino al pasar de una propiedad a una por camino', () => {
    type A = { type: string; config: Record<string, unknown> };
    const actions: A[] = [
      criteria(),
      { type: 'create_task', config: { when: 'path:b' } },
      { type: 'create_task', config: { when: 'none' } },
      { type: 'create_task', config: { when: 'yes' } },
    ];
    expect(pruneBranchWhens(actions).map((a) => a.config.when)).toEqual([undefined, 'path:b', 'none', '']);
  });

  it('un camino sobre la empresa mira otro registro (privacidad de inscripciones)', () => {
    expect(conditionsReachOtherEntity({ actions: [criteria()] }, 'contact')).toBe(true);
    const onlyContact = criteria({ paths: [paths[0], paths[2]] });
    expect(conditionsReachOtherEntity({ actions: [onlyContact] }, 'contact')).toBe(false);
    // La entidad de la rama no cuenta en este modo: miran los caminos.
    expect(conditionsReachOtherEntity({ actions: [{ ...onlyContact, config: { ...onlyContact.config, entity: 'deal' } }] }, 'contact')).toBe(false);
  });
});

describe('rama con una propiedad por camino: corre en el workflow', () => {
  it('cada contacto corre las acciones del camino cuya propiedad cumple, o las de "ninguno"', async () => {
    const ws = (await makeUser('wf-criteria')).id;
    const wf = await createWorkflow(ws, {
      name: 'Por ciudad o rubro',
      triggers: [{ type: 'contact_created' }],
      actions: [
        criteria(),
        { type: 'create_task', config: { subject: 'A', when: 'path:a' } },
        { type: 'create_task', config: { subject: 'B', when: 'path:b' } },
        { type: 'create_task', config: { subject: 'C', when: 'path:c' } },
        { type: 'create_task', config: { subject: 'None', when: 'none' } },
        { type: 'create_task', config: { subject: 'Always' } },
      ],
    });
    const software = await createCompany(ws, { name: 'Acme', industry: 'Software' });
    const retail = await createCompany(ws, { name: 'Shop', industry: 'Retail' });
    const rosario = await createContact(ws, { email: 'r@criteria.test', city: 'Rosario', companyId: software.id });
    const bySoftware = await createContact(ws, { email: 's@criteria.test', city: 'Córdoba', companyId: software.id });
    const byTitle = await createContact(ws, { email: 't@criteria.test', jobTitle: 'CEO', companyId: retail.id });
    const nowhere = await createContact(ws, { email: 'n@criteria.test', companyId: retail.id });
    const noCompany = await createContact(ws, { email: 'x@criteria.test' });
    expect(await taskSubjects(ws, rosario.id)).toEqual(['A', 'Always']);
    expect(await taskSubjects(ws, bySoftware.id)).toEqual(['Always', 'B']);
    expect(await taskSubjects(ws, byTitle.id)).toEqual(['Always', 'C']);
    expect(await taskSubjects(ws, nowhere.id)).toEqual(['Always', 'None']);
    expect(await taskSubjects(ws, noCompany.id)).toEqual(['Always', 'None']);
    const runs = await listWorkflowRuns(ws, wf.id, 10);
    expect(runs).toHaveLength(5);
    expect(runs.every((r) => r.status === 'done')).toBe(true);
  });
});
