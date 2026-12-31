/**
 * CRM, workflows: criterios de actividad (como los de HubSpot: "tuvo una
 * llamada en los últimos 7 días", "no tuvo actividad en 30 días"). Reglas
 * puras, el motor (inscribe al registrar la actividad, las tareas cuando se
 * completan, los asociados extra, un deal que mira la actividad de su
 * contacto, la reinscripción) y la pasada de cada hora para los criterios que
 * se cumplen con el tiempo (claim por workflow, cursor, nunca dos veces).
 */
import { describe, expect, it } from 'vitest';
import { createActivity, createContact, createDeal, createPipeline, createStage, updateActivity, updateContact } from '@/lib/crm';
import {
  ACTIVITY_SCAN_EVERY_MINUTES,
  createWorkflow,
  hadRecentActivity,
  listWorkflowRuns,
  recheckActivityCriteria,
  toggleWorkflow,
} from '@/lib/crm-workflows';
import {
  ACTIVITY_FIELD,
  criteriaChanged,
  filtersWatchActivity,
  isActivityCondition,
  parseActivityValue,
  parseCondition,
  parseWorkflowSettings,
} from '@/lib/crm-workflow-rules';
import { triggerStepProblems, workflowProblems } from '@/lib/crm-workflow-catalog';
import { workflowCreateSchema } from '@/lib/crm-workflows-schema';
import { getDb } from '@/lib/db';
import { makeUser } from './helpers';

const criteria = (entity: 'contact' | 'company' | 'deal' = 'contact') => [{ type: 'criteria_met' as const, config: { entity } }];
const task = [{ type: 'create_task' as const, config: { subject: 'Follow up' } }];
const had = (value: string, entity: 'contact' | 'company' | 'deal' = 'contact') => ({ entity, field: ACTIVITY_FIELD, op: 'equals' as const, value });
const hadNo = (value: string, entity: 'contact' | 'company' | 'deal' = 'contact') => ({ entity, field: ACTIVITY_FIELD, op: 'not_equals' as const, value });
const ids = async (ws: string, wf: string) => (await listWorkflowRuns(ws, wf, 500)).map((r) => r.trigger_entity_id);

/** Corre la actividad hacia atrás `days` días (alta y, si es tarea, completada). */
async function ageActivity(id: string, days: number) {
  const at = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString().slice(0, 19).replace('T', ' ');
  await getDb().prepare('UPDATE crm_activities SET created_at = ?, done_at = CASE WHEN done_at IS NULL THEN NULL ELSE ? END WHERE id = ?').run(at, at, id);
}

describe('criterios de actividad: reglas puras', () => {
  it('parseCondition: tuvo / no tuvo, siempre con tipo y de 1 a 365 días, y conserva el grupo', () => {
    expect(parseCondition({ entity: 'contact', field: ACTIVITY_FIELD, op: 'contains', value: 'call:7' })).toEqual(had('call:7'));
    expect(parseCondition({ entity: 'deal', field: ACTIVITY_FIELD, op: 'not_equals', value: 'any:30', group: 1 })).toEqual({ ...hadNo('any:30', 'deal'), group: 1 });
    for (const value of ['call:0', 'call:366', 'call:', 'sms:7', 'call:x', '', 'call:7:1']) {
      expect(parseCondition({ entity: 'contact', field: ACTIVITY_FIELD, op: 'equals', value }), value).toBeNull();
    }
    expect(parseWorkflowSettings({ filters: [{ entity: 'contact', field: ACTIVITY_FIELD, op: 'equals', value: 'note:0' }] }).filters).toEqual([]);
    expect(parseActivityValue('meeting:365')).toEqual({ type: 'meeting', days: 365 });
    expect(isActivityCondition({ field: ACTIVITY_FIELD })).toBe(true);
    expect(isActivityCondition({ field: 'city' })).toBe(false);
  });

  it('reinscribe solo cuando se registró una actividad del registro que mira el filtro', () => {
    const f = [had('call:7')];
    expect(criteriaChanged(f, 'contact', ['@activity'])).toBe(true);
    expect(criteriaChanged(f, 'contact', ['city'])).toBe(false);
    expect(criteriaChanged(f, 'company', ['@activity'])).toBe(false);
    expect(filtersWatchActivity(f, 'contact')).toBe(true);
    expect(filtersWatchActivity(f, 'deal')).toBe(false);
  });

  it('un filtro de actividad sin días válidos frena el paso Disparador y el guardado; la API lo acepta bien armado', () => {
    const bad = { filters: [{ entity: 'contact' as const, field: ACTIVITY_FIELD, op: 'equals' as const, value: 'call:' }] };
    expect(triggerStepProblems(criteria(), bad)).toEqual(['filterActivity']);
    expect(workflowProblems({ name: 'x', triggers: criteria(), actions: task, settings: bad })).toContain('filterActivity');
    expect(triggerStepProblems(criteria(), { filters: [had('call:7')] })).toEqual([]);
    expect(workflowCreateSchema.safeParse({ name: 'x', triggers: criteria(), actions: task, settings: { filters: [hadNo('any:30')] } }).success).toBe(true);
  });
});

describe('criterios de actividad: el motor', () => {
  it('hadRecentActivity: tipo, ventana, tareas por su fecha de completada, asociados extra y solo del workspace', async () => {
    const a = await makeUser('wa-had');
    const b = await makeUser('wa-had-other');
    const ana = await createContact(a.id, { email: 'ana@wa.test' });
    const bo = await createContact(a.id, { email: 'bo@wa.test' });
    expect(await hadRecentActivity(a.id, 'contact', ana.id, 'any', 30)).toBe(false);
    const call = await createActivity(a.id, { type: 'call', subject: 'c', contactId: ana.id, extraContactIds: [bo.id] });
    expect(await hadRecentActivity(a.id, 'contact', ana.id, 'call', 1)).toBe(true);
    expect(await hadRecentActivity(a.id, 'contact', ana.id, 'meeting', 30)).toBe(false);
    // Bo es un asociado extra de la llamada: también cuenta.
    expect(await hadRecentActivity(a.id, 'contact', bo.id, 'any', 1)).toBe(true);
    await ageActivity(call.id, 10);
    expect(await hadRecentActivity(a.id, 'contact', ana.id, 'call', 7)).toBe(false);
    expect(await hadRecentActivity(a.id, 'contact', ana.id, 'call', 11)).toBe(true);
    // Una tarea abierta no cuenta; completada, sí.
    const t = await createActivity(a.id, { type: 'task', subject: 't', contactId: bo.id });
    expect(await hadRecentActivity(a.id, 'contact', bo.id, 'task', 30)).toBe(false);
    await updateActivity(a.id, t.id, { done: true });
    expect(await hadRecentActivity(a.id, 'contact', bo.id, 'task', 30)).toBe(true);
    // Otro workspace no ve nada.
    expect(await hadRecentActivity(b.id, 'contact', ana.id, 'any', 30)).toBe(false);
  });

  it('"tuvo una llamada en 7 días": entra al registrar la llamada, no por una nota; sin reinscripción una sola vez', async () => {
    const a = await makeUser('wa-call');
    const wf = await createWorkflow(a.id, { name: 'Called', settings: { reenroll: false, filters: [had('call:7')] }, triggers: criteria(), actions: task });
    const c = await createContact(a.id, { email: 'call@wa.test' });
    expect(await ids(a.id, wf.id)).toEqual([]);
    await createActivity(a.id, { type: 'note', subject: 'n', contactId: c.id });
    expect(await ids(a.id, wf.id)).toEqual([]);
    await createActivity(a.id, { type: 'call', subject: 'c', contactId: c.id });
    expect(await ids(a.id, wf.id)).toEqual([c.id]);
    await createActivity(a.id, { type: 'call', subject: 'c2', contactId: c.id });
    expect(await ids(a.id, wf.id)).toEqual([c.id]);
  });

  it('con reinscripción vuelve a entrar con cada actividad nueva, no al editar otra propiedad', async () => {
    const a = await makeUser('wa-again');
    const wf = await createWorkflow(a.id, { name: 'Met', settings: { reenroll: true, filters: [had('meeting:30')] }, triggers: criteria(), actions: task });
    const c = await createContact(a.id, { email: 'again@wa.test' });
    await createActivity(a.id, { type: 'meeting', subject: 'm', contactId: c.id });
    expect(await ids(a.id, wf.id)).toHaveLength(1);
    await updateContact(a.id, c.id, { city: 'Rosario' });
    expect(await ids(a.id, wf.id)).toHaveLength(1);
    await createActivity(a.id, { type: 'meeting', subject: 'm2', contactId: c.id });
    expect(await ids(a.id, wf.id)).toHaveLength(2);
  });

  it('una tarea completada cuenta recién al completarse', async () => {
    const a = await makeUser('wa-task');
    const wf = await createWorkflow(a.id, { name: 'Done', settings: { filters: [had('task:7')] }, triggers: criteria(), actions: task });
    const c = await createContact(a.id, { email: 'task@wa.test' });
    const t = await createActivity(a.id, { type: 'task', subject: 't', contactId: c.id });
    expect(await ids(a.id, wf.id)).toEqual([]);
    await updateActivity(a.id, t.id, { done: true });
    expect(await ids(a.id, wf.id)).toEqual([c.id]);
  });

  it('un deal que mira la actividad de su contacto se revisa cuando se llama al contacto', async () => {
    const a = await makeUser('wa-deal');
    const ana = await createContact(a.id, { email: 'deal-ana@wa.test' });
    const p = await createPipeline(a.id, 'Sales');
    const s = (await createStage(a.id, p.id, { name: 'New' })) as { id: string };
    const res = await createDeal(a.id, { name: 'D', pipelineId: p.id, stageId: s.id, contactIds: [ana.id] });
    if (!res.ok) throw new Error('deal');
    const wf = await createWorkflow(a.id, { name: 'Deal call', settings: { filters: [had('call:7', 'contact')] }, triggers: criteria('deal'), actions: task });
    expect(await ids(a.id, wf.id)).toEqual([]);
    await createActivity(a.id, { type: 'call', subject: 'c', contactId: ana.id });
    expect(await ids(a.id, wf.id)).toEqual([res.deal.id]);
  });

  it('la pasada de cada hora inscribe a los que se quedaron sin actividad, una vez, con claim por workflow', async () => {
    const a = await makeUser('wa-scan');
    const quiet = await createContact(a.id, { email: 'quiet@wa.test' });
    const stale = await createContact(a.id, { email: 'stale@wa.test' });
    const busy = await createContact(a.id, { email: 'busy@wa.test' });
    const old = await createActivity(a.id, { type: 'call', subject: 'old', contactId: stale.id });
    await ageActivity(old.id, 40);
    await createActivity(a.id, { type: 'call', subject: 'new', contactId: busy.id });
    const wf = await createWorkflow(a.id, { name: 'Quiet', settings: { filters: [hadNo('call:30')] }, triggers: criteria(), actions: task });
    // Un workflow apagado no se revisa.
    const off = await createWorkflow(a.id, { name: 'Off', settings: { filters: [hadNo('call:30')] }, triggers: criteria(), actions: task });
    await toggleWorkflow(a.id, off.id, false);

    const at = new Date();
    await recheckActivityCriteria({ at, limit: 500 });
    const enrolled = await ids(a.id, wf.id);
    expect(enrolled.sort()).toEqual([quiet.id, stale.id].sort());
    expect(await ids(a.id, off.id)).toEqual([]);
    // Ya hizo su pasada: otra enseguida no lo toma (claim).
    await recheckActivityCriteria({ at, limit: 500 });
    const row = (await getDb().prepare('SELECT activity_scan_at, activity_scan_cursor FROM crm_workflows WHERE id = ?').get(wf.id)) as {
      activity_scan_at: string;
      activity_scan_cursor: string;
    };
    expect(row.activity_scan_at).toBeTruthy();
    expect(row.activity_scan_cursor).toBe('');
    expect(row.activity_scan_at).toBe(at.toISOString().slice(0, 19).replace('T', ' '));
    expect((await ids(a.id, wf.id)).sort()).toEqual([quiet.id, stale.id].sort());
    // Una hora después vuelve a pasar, sin inscribir dos veces al mismo registro.
    await recheckActivityCriteria({ at: new Date(at.getTime() + (ACTIVITY_SCAN_EVERY_MINUTES + 1) * 60_000), limit: 500 });
    expect((await ids(a.id, wf.id)).sort()).toEqual([quiet.id, stale.id].sort());
  });
});
