/**
 * CRM workflows: rama con varios caminos (como la rama "según el valor de una
 * propiedad" de HubSpot). Cada camino tiene su condición, se revisan en orden,
 * gana el primero que se cumple y, si ninguno, sigue por "Ninguno se cumplió".
 * Las acciones de abajo eligen el camino con when = 'path:<id>' o 'none'.
 */
import { describe, expect, it } from 'vitest';
import { createContact } from '@/lib/crm';
import { createWorkflow, listWorkflowRuns, resumeWaitingWorkflowRuns } from '@/lib/crm-workflows';
import {
  MAX_BRANCH_PATHS,
  actionLog,
  branchPaths,
  branchPathsMissing,
  conditionsReachOtherEntity,
  parseBranchTaken,
  pickBranchPath,
  pruneBranchWhens,
  whenAllows,
} from '@/lib/crm-workflow-rules';
import { actionMissing } from '@/lib/crm-workflow-catalog';
import { getDb } from '@/lib/db';
import { makeUser } from './helpers';

const paths = [
  { id: 'a', op: 'equals', value: 'Rosario' },
  { id: 'b', op: 'contains', value: 'buenos' },
  { id: 'c', op: 'is_set' },
];
const branch = (extra: Record<string, unknown> = {}) => ({
  type: 'branch' as const,
  config: { mode: 'paths', entity: 'contact', field: 'city', paths, ...extra },
});

async function taskSubjects(ws: string, contactId: string): Promise<string[]> {
  const rows = (await getDb()
    .prepare("SELECT subject FROM crm_activities WHERE user_id = ? AND contact_id = ? AND type = 'task' ORDER BY subject")
    .all(ws, contactId)) as Array<{ subject: string }>;
  return rows.map((r) => r.subject);
}

describe('rama con varios caminos: reglas puras', () => {
  it('gana el primer camino que se cumple; si ninguno, "none"', () => {
    const p = branchPaths({ paths });
    expect(pickBranchPath(p, 'Rosario')).toBe('path:a');
    expect(pickBranchPath(p, 'Buenos Aires')).toBe('path:b');
    expect(pickBranchPath(p, 'Córdoba')).toBe('path:c');
    expect(pickBranchPath(p, '')).toBe('none');
    expect(pickBranchPath([], 'x')).toBe('none');
  });

  it('descarta caminos sin id válido o repetidos y corta en el tope', () => {
    expect(branchPaths({ paths: [{ id: 'A B' }, { id: 'x', op: 'raro', value: 'v' }, { id: 'x' }] })).toEqual([{ id: 'x', op: 'equals', value: 'v' }]);
    const many = Array.from({ length: MAX_BRANCH_PATHS + 5 }, (_, i) => ({ id: `p${i}`, op: 'equals', value: String(i) }));
    expect(branchPaths({ paths: many })).toHaveLength(MAX_BRANCH_PATHS);
    expect(branchPaths({})).toEqual([]);
  });

  it('when: sin rama corre siempre; Sí/No solo con si/si no; un camino solo si fue ese', () => {
    expect(whenAllows('', 'path:a')).toBe(true);
    expect(whenAllows('path:a', null)).toBe(true);
    expect(whenAllows('path:a', 'path:a')).toBe(true);
    expect(whenAllows('path:a', 'path:b')).toBe(false);
    expect(whenAllows('none', 'none')).toBe(true);
    expect(whenAllows('none', 'path:a')).toBe(false);
    expect(whenAllows('yes', true)).toBe(true);
    expect(whenAllows('yes', 'path:a')).toBe(false);
    expect(whenAllows('path:a', true)).toBe(false);
  });

  it('la rama guardada en una espera solo vuelve si es un valor conocido', () => {
    expect(parseBranchTaken(true)).toBe(true);
    expect(parseBranchTaken('path:abc1')).toBe('path:abc1');
    expect(parseBranchTaken('none')).toBe('none');
    expect(parseBranchTaken('path:<script>')).toBeNull();
    expect(parseBranchTaken(3)).toBeNull();
  });

  it('pide al menos un camino y un valor en los que comparan', () => {
    expect(actionMissing('branch', { mode: 'paths', field: 'city', paths })).toEqual([]);
    expect(actionMissing('branch', { mode: 'paths', field: 'city', paths: [] })).toEqual(['paths']);
    expect(actionMissing('branch', { mode: 'paths', field: '', paths: [{ id: 'a', op: 'equals', value: '' }] })).toEqual(['field', 'paths']);
    expect(actionMissing('branch', { mode: 'paths', field: 'city', paths: [{ id: 'a', op: 'is_not_set' }] })).toEqual([]);
    // El si/si no de siempre no cambia.
    expect(actionMissing('branch', { field: 'city' })).toEqual([]);
    expect(branchPathsMissing({ field: 'city' })).toEqual([]);
  });

  it('limpia el "when" que apunta a un camino que ya no está o a otro tipo de rama', () => {
    type A = { type: string; config: Record<string, unknown> };
    const actions: A[] = [
      branch({ paths: [{ id: 'a', op: 'equals', value: 'x' }] }),
      { type: 'create_task', config: { when: 'path:a' } },
      { type: 'create_task', config: { when: 'path:gone' } },
      { type: 'create_task', config: { when: 'none' } },
      { type: 'create_task', config: { when: 'yes' } },
    ];
    expect(pruneBranchWhens(actions).map((a) => a.config.when)).toEqual([undefined, 'path:a', '', 'none', '']);
    const ifElse: A[] = [{ type: 'branch', config: { field: 'city' } }, { type: 'create_task', config: { when: 'path:a' } }, { type: 'create_task', config: { when: 'no' } }];
    expect(pruneBranchWhens(ifElse).map((a) => a.config.when)).toEqual([undefined, '', 'no']);
  });

  it('el registro por acción dice qué camino tomó, por número y sin valores', () => {
    const log = actionLog([
      { ok: true, type: 'branch', result: { branch: 'path', path: 2 } },
      { ok: true, type: 'branch', result: { branch: 'none' } },
      { ok: true, type: 'branch', result: { branch: 'path', path: 999 } },
    ]);
    expect(log.map((l) => [l.branch ?? null, l.path ?? null])).toEqual([
      ['path', 2],
      ['none', null],
      [null, null],
    ]);
  });

  it('una rama de varios caminos sobre el deal mira otro registro (privacidad de inscripciones)', () => {
    expect(conditionsReachOtherEntity({ actions: [branch({ entity: 'deal' })] }, 'contact')).toBe(true);
    expect(conditionsReachOtherEntity({ actions: [branch()] }, 'contact')).toBe(false);
  });
});

describe('rama con varios caminos: corre en el workflow', () => {
  it('corre solo las acciones del camino que tomó (o las de "ninguno") y las de siempre', async () => {
    const ws = (await makeUser('wf-paths')).id;
    const wf = await createWorkflow(ws, {
      name: 'Por ciudad',
      triggers: [{ type: 'contact_created' }],
      actions: [
        branch(),
        { type: 'create_task', config: { subject: 'A', when: 'path:a' } },
        { type: 'create_task', config: { subject: 'B', when: 'path:b' } },
        { type: 'create_task', config: { subject: 'C', when: 'path:c' } },
        { type: 'create_task', config: { subject: 'None', when: 'none' } },
        { type: 'create_task', config: { subject: 'Always' } },
      ],
    });
    const rosario = await createContact(ws, { email: 'r@paths.test', city: 'Rosario' });
    const baires = await createContact(ws, { email: 'b@paths.test', city: 'Buenos Aires' });
    const nowhere = await createContact(ws, { email: 'n@paths.test' });
    expect(await taskSubjects(ws, rosario.id)).toEqual(['A', 'Always']);
    expect(await taskSubjects(ws, baires.id)).toEqual(['Always', 'B']);
    expect(await taskSubjects(ws, nowhere.id)).toEqual(['Always', 'None']);
    const runs = await listWorkflowRuns(ws, wf.id, 10);
    expect(runs.every((r) => r.status === 'done')).toBe(true);
  });

  it('el camino tomado se conserva después de una espera', async () => {
    const ws = (await makeUser('wf-paths-wait')).id;
    const wf = await createWorkflow(ws, {
      name: 'Con espera',
      triggers: [{ type: 'contact_created' }],
      actions: [
        branch(),
        { type: 'delay', config: { mode: 'duration', amount: 1, unit: 'hours' } },
        { type: 'create_task', config: { subject: 'A', when: 'path:a' } },
        { type: 'create_task', config: { subject: 'None', when: 'none' } },
      ],
    });
    const c = await createContact(ws, { email: 'w@paths.test', city: 'Rosario' });
    expect(await taskSubjects(ws, c.id)).toEqual([]);
    await getDb()
      .prepare("UPDATE crm_workflow_runs SET resume_at = '2000-01-01 00:00:00' WHERE workflow_id = ? AND status = 'waiting'")
      .run(wf.id);
    await resumeWaitingWorkflowRuns({ limit: 500 });
    expect(await taskSubjects(ws, c.id)).toEqual(['A']);
  });
});
