/**
 * CRM workflows de leads (como los "Lead-based workflows" de HubSpot):
 * disparadores lead creado, propiedad cambiada (con valor), etapa cambiada,
 * calificado (también al convertirlo en deal) y descalificado; filtros y
 * ramas sobre propiedades del lead y sus listas; acciones que cambian una
 * propiedad del lead, rotan su owner, lo agregan a una lista de leads y
 * cuelgan tareas del lead y de su contacto. El historial muestra el lead.
 */
import { describe, expect, it } from 'vitest';
import { addListMembers, createContact, createList, createPipeline, createStage } from '@/lib/crm';
import { convertLead, createLead, ensureLeadStages, updateLead } from '@/lib/crm-leads';
import { createWorkflow, listRecordEnrollments, listWorkflowRunViews, listWorkflowRuns } from '@/lib/crm-workflows';
import { eventChangedFields, isLeadTrigger, listEntityFor, parseCondition, webhookBody } from '@/lib/crm-workflow-rules';
import { TRIGGER_GROUPS } from '@/lib/crm-workflow-catalog';
import { getDb } from '@/lib/db';
import { makeUser } from './helpers';

async function lead(id: string) {
  return (await getDb().prepare('SELECT source, owner_id, stage_id, custom FROM crm_leads WHERE id = ?').get(id)) as {
    source: string;
    owner_id: string | null;
    stage_id: string;
    custom: string;
  };
}

async function tasksOf(ws: string, leadId: string) {
  return (await getDb()
    .prepare("SELECT subject, contact_id, lead_id FROM crm_activities WHERE user_id = ? AND lead_id = ? AND type = 'task'")
    .all(ws, leadId)) as Array<{ subject: string; contact_id: string | null; lead_id: string }>;
}

async function runsOf(ws: string, workflowId: string) {
  return listWorkflowRuns(ws, workflowId, 50);
}

function results(run: { output?: string | null }) {
  return (JSON.parse(String(run.output ?? '{}')) as { results?: Array<{ ok: boolean; type: string; error?: string; result?: unknown }> }).results ?? [];
}

async function stages(ws: string) {
  const all = await ensureLeadStages(ws);
  return {
    open: all.filter((s) => s.kind === 'open'),
    qualified: all.find((s) => s.kind === 'qualified')!,
    disqualified: all.find((s) => s.kind === 'disqualified')!,
  };
}

describe('workflows de leads: reglas', () => {
  it('los disparadores de leads van en su grupo del editor', () => {
    expect(TRIGGER_GROUPS.find((g) => g.key === 'leads')?.types).toEqual(['lead_created', 'lead_updated', 'lead_stage_changed', 'lead_qualified', 'lead_disqualified']);
    expect(isLeadTrigger('lead_qualified')).toBe(true);
    expect(isLeadTrigger('ticket_closed')).toBe(false);
  });

  it('un lead tiene sus propiedades y la pertenencia a sus listas', () => {
    expect(parseCondition({ entity: 'lead', field: '@list', op: 'equals', value: 'l1' })).toEqual({ entity: 'lead', field: '@list', op: 'equals', value: 'l1' });
    expect(parseCondition({ entity: 'lead', field: 'source', op: 'equals', value: 'ads' })).toEqual({ entity: 'lead', field: 'source', op: 'equals', value: 'ads' });
    expect(listEntityFor('lead')).toBe('leads');
    expect(eventChangedFields('lead_stage_changed', undefined)).toEqual(['stage_id']);
  });

  it('el webhook lleva el lead sin sus campos ocultos, y solo cuando lo hay', () => {
    const withLead = JSON.parse(
      webhookBody({
        workflowId: 'w',
        runId: 'r',
        event: { type: 'lead_created', entity: 'lead', entityId: 'l1' },
        records: { lead: { id: 'l1', name: 'Acme', source: 'ads', custom: JSON.stringify({ tier: 'a', secret: 'x' }) } },
        hidden: { lead: new Set(['secret']) },
      }),
    ) as Record<string, unknown>;
    expect(withLead.lead).toEqual({ id: 'l1', name: 'Acme', source: 'ads', custom: { tier: 'a' } });
    const without = JSON.parse(webhookBody({ workflowId: 'w', runId: 'r', event: { type: 'contact_created', entity: 'contact', entityId: 'c' }, records: {}, hidden: {} })) as Record<string, unknown>;
    expect('lead' in without).toBe(false);
  });
});

describe('workflows de leads: corren', () => {
  it('lead creado: cambia su origen, le cuelga una tarea con su contacto y el historial y la ficha lo nombran', async () => {
    const ws = (await makeUser('wf-ld-created')).id;
    const wf = await createWorkflow(ws, {
      name: 'Nuevo lead',
      triggers: [{ type: 'lead_created' }],
      actions: [
        { type: 'update_field', config: { entity: 'lead', field: 'source', value: 'referral' } },
        { type: 'create_task', config: { subject: 'Llamar a {{lead.name}}', dueInDays: 1 } },
      ],
    });
    const c = await createContact(ws, { email: 'ld@created.test' });
    const l = await createLead(ws, { name: 'Acme', contactId: c.id });
    expect((await lead(l.id)).source).toBe('referral');
    expect(await tasksOf(ws, l.id)).toEqual([{ subject: 'Llamar a Acme', contact_id: c.id, lead_id: l.id }]);
    const [view] = await listWorkflowRunViews(ws, wf.id, undefined);
    expect(view.record).toEqual({ entity: 'lead', id: l.id, label: 'Acme' });
    expect((await listRecordEnrollments(ws, 'lead', l.id)).map((e) => e.workflow_id)).toEqual([wf.id]);
  });

  it('propiedad cambiada con valor: solo cuando el origen pasa a ads; mover en el tablero no cuenta', async () => {
    const ws = (await makeUser('wf-ld-updated')).id;
    const wf = await createWorkflow(ws, {
      name: 'Ads',
      triggers: [{ type: 'lead_updated', config: { field: 'source', value: 'ads' } }],
      actions: [{ type: 'update_field', config: { entity: 'lead', field: 'custom.campaign', value: 'yes' } }],
    });
    const l = await createLead(ws, { name: 'Beta' });
    await updateLead(ws, l.id, { position: 5 });
    await updateLead(ws, l.id, { name: 'Beta SA' });
    await updateLead(ws, l.id, { source: 'email' });
    expect(await runsOf(ws, wf.id)).toHaveLength(0);
    await updateLead(ws, l.id, { source: 'ads' });
    expect(JSON.parse((await lead(l.id)).custom)).toEqual({ campaign: 'yes' });
    expect(await runsOf(ws, wf.id)).toHaveLength(1);
  });

  it('etapa cambiada hacia una etapa elegida; calificado y descalificado una vez al entrar', async () => {
    const ws = (await makeUser('wf-ld-stage')).id;
    const s = await stages(ws);
    const toSecond = await createWorkflow(ws, {
      name: 'A la segunda',
      triggers: [{ type: 'lead_stage_changed', config: { toStageId: s.open[1].id } }],
      actions: [{ type: 'create_task', config: { subject: 'Segunda etapa' } }],
    });
    const onQualified = await createWorkflow(ws, {
      name: 'Calificado',
      settings: { reenroll: true },
      triggers: [{ type: 'lead_qualified' }],
      actions: [{ type: 'create_task', config: { subject: 'Calificado' } }],
    });
    const onDisqualified = await createWorkflow(ws, {
      name: 'Descalificado',
      settings: { reenroll: true },
      triggers: [{ type: 'lead_disqualified' }],
      actions: [{ type: 'create_task', config: { subject: 'Descalificado' } }],
    });
    const l = await createLead(ws, { name: 'Gamma' });
    await updateLead(ws, l.id, { stageId: s.open[1].id });
    await updateLead(ws, l.id, { stageId: s.qualified.id });
    // Cambiar otra cosa de un lead calificado no lo "califica" de nuevo.
    await updateLead(ws, l.id, { name: 'Gamma SA' });
    const other = await createLead(ws, { name: 'Delta' });
    await updateLead(ws, other.id, { stageId: s.disqualified.id, disqualifyReason: 'no budget' });
    expect(await runsOf(ws, toSecond.id)).toHaveLength(1);
    expect(await runsOf(ws, onQualified.id)).toHaveLength(1);
    expect(await runsOf(ws, onDisqualified.id)).toHaveLength(1);
    expect((await tasksOf(ws, l.id)).map((x) => x.subject).sort()).toEqual(['Calificado', 'Segunda etapa']);
    expect((await tasksOf(ws, other.id)).map((x) => x.subject)).toEqual(['Descalificado']);
  });

  it('convertir el lead en deal lo califica: corre el workflow de calificado', async () => {
    const ws = (await makeUser('wf-ld-convert')).id;
    await stages(ws);
    const p = await createPipeline(ws, 'Ventas');
    const dealStage = (await createStage(ws, p.id, { name: 'Intro', probability: 10 }))!;
    const wf = await createWorkflow(ws, {
      name: 'Convertido',
      triggers: [{ type: 'lead_qualified' }],
      actions: [{ type: 'create_task', config: { subject: 'Kickoff {{lead.name}}' } }],
    });
    const l = await createLead(ws, { name: 'Epsilon' });
    const res = await convertLead(ws, l.id, { pipelineId: p.id, stageId: dealStage.id });
    expect(res.ok).toBe(true);
    expect(await runsOf(ws, wf.id)).toHaveLength(1);
    expect((await tasksOf(ws, l.id)).map((x) => x.subject)).toEqual(['Kickoff Epsilon']);
  });

  it('filtro de inscripción por propiedad y por lista de leads, rama sobre el lead y agregar a una lista de leads', async () => {
    const ws = (await makeUser('wf-ld-filter')).id;
    const vip = await createList(ws, { name: 'VIP', entity: 'leads', kind: 'static' });
    const done = await createList(ws, { name: 'Procesados', entity: 'leads', kind: 'static' });
    const wf = await createWorkflow(ws, {
      name: 'Por ads',
      settings: { reenroll: false, filters: [{ entity: 'lead', field: 'source', op: 'equals', value: 'ads' }] },
      triggers: [{ type: 'lead_created' }],
      actions: [
        { type: 'branch', config: { entity: 'lead', field: 'name', op: 'contains', value: 'Big' } },
        { type: 'update_field', config: { entity: 'lead', field: 'custom.lane', value: 'fast', when: 'yes' } },
        { type: 'update_field', config: { entity: 'lead', field: 'custom.lane', value: 'normal', when: 'no' } },
        { type: 'add_to_list', config: { listId: done.id } },
      ],
    });
    const organic = await createLead(ws, { name: 'Orgánico', source: 'organic' });
    const big = await createLead(ws, { name: 'Big Co', source: 'ads' });
    const small = await createLead(ws, { name: 'Small Co', source: 'ads' });
    expect(JSON.parse((await lead(organic.id)).custom)).toEqual({});
    expect(JSON.parse((await lead(big.id)).custom)).toEqual({ lane: 'fast' });
    expect(JSON.parse((await lead(small.id)).custom)).toEqual({ lane: 'normal' });
    expect(await runsOf(ws, wf.id)).toHaveLength(2);
    const members = (await getDb().prepare('SELECT record_id FROM crm_list_records WHERE list_id = ? ORDER BY record_id').all(done.id)) as Array<{ record_id: string }>;
    expect(members.map((m) => m.record_id).sort()).toEqual([big.id, small.id].sort());

    // Un filtro "es miembro de la lista" de leads: solo entra el que está en VIP.
    const inVip = await createWorkflow(ws, {
      name: 'Solo VIP',
      settings: { reenroll: true, filters: [{ entity: 'lead', field: '@list', op: 'equals', value: vip.id }] },
      triggers: [{ type: 'lead_updated' }],
      actions: [{ type: 'create_task', config: { subject: 'VIP' } }],
    });
    await addListMembers(ws, vip.id, [big.id]);
    await updateLead(ws, big.id, { name: 'Big Co SA' });
    await updateLead(ws, small.id, { name: 'Small Co SA' });
    const vipRuns = await runsOf(ws, inVip.id);
    expect(vipRuns).toHaveLength(1);
    expect((await tasksOf(ws, big.id)).map((x) => x.subject)).toEqual(['VIP']);
  });

  it('rotar owner en un workflow de leads rota el owner del lead', async () => {
    const ws = (await makeUser('wf-ld-rotate')).id;
    await createWorkflow(ws, {
      name: 'Asignar',
      triggers: [{ type: 'lead_created' }],
      actions: [{ type: 'rotate_owner', config: { ownerIds: [ws] } }],
    });
    const l = await createLead(ws, { name: 'Sin dueño' });
    expect((await lead(l.id)).owner_id).toBe(ws);
  });

  it('un origen que no existe o una propiedad desconocida fallan con un código corto y no tocan el lead', async () => {
    const ws = (await makeUser('wf-ld-bad')).id;
    const wf = await createWorkflow(ws, {
      name: 'Roto',
      triggers: [{ type: 'lead_created' }],
      actions: [
        { type: 'update_field', config: { entity: 'lead', field: 'source', value: 'telepatía' } },
        { type: 'update_field', config: { entity: 'lead', field: 'amount', value: '3' } },
      ],
    });
    const l = await createLead(ws, { name: 'X', source: 'email' });
    expect((await lead(l.id)).source).toBe('email');
    const [run] = await runsOf(ws, wf.id);
    expect(results(run as { output?: string | null }).map((r) => r.error)).toEqual(['invalid_source', 'unknown_field']);
  });

  it('una acción sobre el lead en un workflow de contactos no encuentra lead', async () => {
    const ws = (await makeUser('wf-ld-wrong')).id;
    const wf = await createWorkflow(ws, {
      name: 'Mal armado',
      triggers: [{ type: 'contact_created' }],
      actions: [{ type: 'update_field', config: { entity: 'lead', field: 'source', value: 'ads' } }],
    });
    await createContact(ws, { email: 'wrong@lead.test' });
    const [run] = await runsOf(ws, wf.id);
    expect(results(run as { output?: string | null })[0]).toMatchObject({ ok: false, error: 'missing_target' });
  });
});
