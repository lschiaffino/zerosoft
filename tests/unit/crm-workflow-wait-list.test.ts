/**
 * CRM, workflows: esperar hasta que el registro entre en una lista (la espera
 * por evento "List membership" de HubSpot). Estáticas y dinámicas, de
 * contactos, empresas o deals; el registro inscripto o su relacionado de ese
 * objeto. Si ya está, sigue enseguida por Sí; al vencer el tope se mira una
 * vez más; una lista de otro workspace nunca la cumple.
 */
import { describe, expect, it } from 'vitest';
import { addListMembers, createCompany, createContact, createDeal, createList, createPipeline, createStage, removeListMember, updateContact } from '@/lib/crm';
import { createWorkflow, listWorkflowRunViews, listWorkflowRuns, resumeWaitingWorkflowRuns } from '@/lib/crm-workflows';
import { LIST_WAIT_EVENT, conditionsReachOtherEntity, delayEventEntity, delayMissing, isDelayEvent, planWait } from '@/lib/crm-workflow-rules';
import { actionMissing } from '@/lib/crm-workflow-catalog';
import { getDb } from '@/lib/db';
import { makeUser } from './helpers';

const waitList = (listId: string, eventEntity: 'contact' | 'company' | 'deal' = 'contact') => ({
  type: 'delay' as const,
  config: { mode: 'event', event: LIST_WAIT_EVENT, listId, eventEntity, timeoutAmount: 3, timeoutUnit: 'days' },
});
const task = (subject: string, when?: 'yes' | 'no') => ({ type: 'create_task' as const, config: { subject, ...(when ? { when } : {}) } });

async function subjects(ws: string) {
  const rows = (await getDb().prepare("SELECT subject FROM crm_activities WHERE user_id = ? AND type = 'task' ORDER BY subject").all(ws)) as Array<{
    subject: string;
  }>;
  return rows.map((r) => r.subject);
}
async function expireAll(ws: string) {
  await getDb().prepare("UPDATE crm_workflow_runs SET resume_at = '2000-01-01 00:00:00' WHERE user_id = ? AND status = 'waiting'").run(ws);
}
async function statuses(ws: string, wf: string) {
  return (await listWorkflowRuns(ws, wf, 50)).map((r) => r.status);
}

describe('esperar hasta entrar en una lista: reglas puras', () => {
  const now = new Date('2026-12-22T12:00:00Z');

  it('plan con la lista y su objeto; sin lista no se puede guardar', () => {
    expect(isDelayEvent(LIST_WAIT_EVENT)).toBe(true);
    expect(isDelayEvent('form_submitted')).toBe(true);
    expect(isDelayEvent('toString')).toBe(false);
    const plan = planWait(waitList('L1', 'company').config, now);
    expect(plan).toMatchObject({ kind: 'event', event: LIST_WAIT_EVENT, field: '', list: { id: 'L1', entity: 'company' } });
    if (plan.kind === 'event') expect(plan.at.toISOString()).toBe('2026-12-25T12:00:00.000Z');
    expect(planWait({ ...waitList('').config }, now)).toEqual({ kind: 'invalid', error: 'invalid_delay' });
    expect(delayMissing(waitList('').config)).toEqual(['listId']);
    expect(delayMissing(waitList('L1').config)).toEqual([]);
    expect(actionMissing('delay', waitList('').config)).toContain('listId');
    // Un objeto que no es de listas queda en contacto.
    expect(planWait({ ...waitList('L1').config, eventEntity: 'ticket' }, now)).toMatchObject({ list: { entity: 'contact' } });
  });

  it('la entidad de la espera es la de la lista: mirar la empresa desde un contacto es mirar otro registro', () => {
    expect(delayEventEntity(waitList('L', 'deal').config)).toBe('deal');
    expect(delayEventEntity({ mode: 'event', event: 'form_submitted' })).toBe('contact');
    const wf = (entity: 'contact' | 'company') => ({ settings: { filters: [] }, actions: [waitList('L', entity)] });
    expect(conditionsReachOtherEntity(wf('contact'), 'contact')).toBe(false);
    expect(conditionsReachOtherEntity(wf('company'), 'contact')).toBe(true);
  });
});

describe('esperar hasta entrar en una lista: el motor', () => {
  it('estática: Sí cuando entra (y no otra lista), No si se vence el tope', async () => {
    const a = await makeUser('wlw-static');
    const list = await createList(a.id, { name: 'Demo', kind: 'static' });
    const other = await createList(a.id, { name: 'Other', kind: 'static' });
    const wf = await createWorkflow(a.id, {
      name: 'Wait list',
      triggers: [{ type: 'contact_created' }],
      actions: [waitList(list.id), task('Joined', 'yes'), task('Timed out', 'no')],
    });
    const c1 = await createContact(a.id, { email: 'one@wlw.test' });
    const c2 = await createContact(a.id, { email: 'two@wlw.test' });
    expect(await statuses(a.id, wf.id)).toEqual(['waiting', 'waiting']);
    await addListMembers(a.id, other.id, [c1.id, c2.id]);
    await resumeWaitingWorkflowRuns();
    expect(await subjects(a.id)).toEqual([]);
    await addListMembers(a.id, list.id, [c1.id]);
    await resumeWaitingWorkflowRuns();
    expect(await subjects(a.id)).toEqual(['Joined']);
    await expireAll(a.id);
    await resumeWaitingWorkflowRuns();
    expect(await subjects(a.id)).toEqual(['Joined', 'Timed out']);
    const views = await listWorkflowRunViews(a.id, wf.id, undefined, 20, { log: true });
    const byRecord = new Map(views.map((v) => [v.record?.id, v.log?.[0]]));
    expect(byRecord.get(c1.id)).toMatchObject({ wait: 'event', met: true });
    expect(byRecord.get(c2.id)).toMatchObject({ wait: 'event', met: false });
  });

  it('si ya está en la lista sigue enseguida por Sí, sin esperar', async () => {
    const a = await makeUser('wlw-already');
    const list = await createList(a.id, { name: 'Customers', kind: 'dynamic', filter: { lifecycle: 'customer' } });
    const wf = await createWorkflow(a.id, {
      name: 'Already',
      triggers: [{ type: 'contact_created' }],
      actions: [waitList(list.id), task('Joined', 'yes'), task('Timed out', 'no'), task('Always')],
    });
    await createContact(a.id, { email: 'c@wlw.test', lifecycleStage: 'customer' });
    expect(await statuses(a.id, wf.id)).toEqual(['done']);
    expect(await subjects(a.id)).toEqual(['Always', 'Joined']);
  });

  it('dinámica: un cambio de propiedad que lo suma a la lista lo despierta; uno que no, no', async () => {
    const a = await makeUser('wlw-dynamic');
    const list = await createList(a.id, { name: 'Customers', kind: 'dynamic', filter: { lifecycle: 'customer' } });
    const wf = await createWorkflow(a.id, {
      name: 'Dynamic',
      triggers: [{ type: 'contact_created' }],
      actions: [waitList(list.id), task('Became customer', 'yes')],
    });
    const c = await createContact(a.id, { email: 'd@wlw.test', lifecycleStage: 'lead' });
    await updateContact(a.id, c.id, { city: 'Rosario' });
    await resumeWaitingWorkflowRuns();
    expect(await statuses(a.id, wf.id)).toEqual(['waiting']);
    await updateContact(a.id, c.id, { lifecycleStage: 'customer' });
    await resumeWaitingWorkflowRuns();
    expect(await subjects(a.id)).toEqual(['Became customer']);
  });

  it('al vencer el tope se mira una vez más: si ya está (sin evento que lo despierte), Sí', async () => {
    const a = await makeUser('wlw-timeout-check');
    const list = await createList(a.id, { name: 'Customers', kind: 'dynamic', filter: { lifecycle: 'customer' } });
    const wf = await createWorkflow(a.id, {
      name: 'Late',
      triggers: [{ type: 'contact_created' }],
      actions: [waitList(list.id), task('Joined', 'yes'), task('Timed out', 'no')],
    });
    const c = await createContact(a.id, { email: 'late@wlw.test' });
    // Cambio directo en la base (como un proceso sin evento).
    await getDb().prepare("UPDATE crm_contacts SET lifecycle_stage = 'customer' WHERE id = ?").run(c.id);
    await expireAll(a.id);
    await resumeWaitingWorkflowRuns();
    expect(await subjects(a.id)).toEqual(['Joined']);
    expect(await statuses(a.id, wf.id)).toEqual(['done']);
  });

  it('una lista de empresas desde un workflow de contactos mira la empresa del contacto', async () => {
    const a = await makeUser('wlw-company');
    const list = await createList(a.id, { name: 'Key accounts', entity: 'companies', kind: 'static' });
    const co = await createCompany(a.id, { name: 'Acme', domain: 'acme-wlw.test' });
    const wf = await createWorkflow(a.id, {
      name: 'Company list',
      triggers: [{ type: 'contact_created' }],
      actions: [waitList(list.id, 'company'), task('Key account', 'yes')],
    });
    await createContact(a.id, { email: 'p@acme-wlw.test', companyId: co.id });
    expect(await statuses(a.id, wf.id)).toEqual(['waiting']);
    await addListMembers(a.id, list.id, [co.id]);
    await resumeWaitingWorkflowRuns();
    expect(await subjects(a.id)).toEqual(['Key account']);
  });

  it('deals: espera que el deal entre en una lista de deals', async () => {
    const a = await makeUser('wlw-deal');
    const pipe = await createPipeline(a.id, 'Sales');
    const stage = (await createStage(a.id, pipe.id, { name: 'New' })) as { id: string };
    const list = await createList(a.id, { name: 'Big deals', entity: 'deals', kind: 'static' });
    const wf = await createWorkflow(a.id, {
      name: 'Deal list',
      triggers: [{ type: 'deal_created' }],
      actions: [waitList(list.id, 'deal'), task('Big', 'yes')],
    });
    const created = await createDeal(a.id, { name: 'D1', pipelineId: pipe.id, stageId: stage.id });
    if (!created.ok) throw new Error(created.reason);
    expect(await statuses(a.id, wf.id)).toEqual(['waiting']);
    await addListMembers(a.id, list.id, [created.deal.id]);
    await resumeWaitingWorkflowRuns();
    expect(await subjects(a.id)).toEqual(['Big']);
  });

  it('salir de la lista no despierta, y una lista de otro workspace nunca cumple', async () => {
    const a = await makeUser('wlw-foreign');
    const b = await makeUser('wlw-foreign-b');
    const mine = await createList(a.id, { name: 'Mine', kind: 'static' });
    const theirs = await createList(b.id, { name: 'Theirs', kind: 'static' });
    const wfMine = await createWorkflow(a.id, { name: 'M', triggers: [{ type: 'contact_created' }], actions: [waitList(mine.id), task('Mine', 'yes')] });
    const c0 = await createContact(a.id, { email: 'pre@wlw.test' });
    // Entra, se despierta y termina; el segundo contacto sale de la lista sin haber entrado: nada.
    await addListMembers(a.id, mine.id, [c0.id]);
    await resumeWaitingWorkflowRuns();
    expect(await statuses(a.id, wfMine.id)).toEqual(['done']);
    const wfTheirs = await createWorkflow(a.id, { name: 'T', triggers: [{ type: 'contact_created' }], actions: [waitList(theirs.id), task('Theirs', 'yes')] });
    const c = await createContact(a.id, { email: 'x@wlw.test' });
    await removeListMember(a.id, mine.id, c.id);
    await addListMembers(b.id, theirs.id, [c.id]).catch(() => 0);
    await resumeWaitingWorkflowRuns();
    expect(await statuses(a.id, wfTheirs.id)).toEqual(['waiting']);
    await expireAll(a.id);
    await resumeWaitingWorkflowRuns();
    expect((await subjects(a.id)).filter((s) => s === 'Theirs')).toEqual([]);
  });
});
