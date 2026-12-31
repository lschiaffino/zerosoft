import { describe, expect, it } from 'vitest';
import { getDb } from '@/lib/db';
import { createDeal, createPipeline, createStage, moveDeal } from '@/lib/crm';
import { listStageHistory } from '@/lib/crm-stage-history';
import { dealMoveSchema } from '@/lib/crm-schema';
import { makeUser } from './helpers';

/**
 * "Deshacer" de un movimiento en el board de deals: el deal vuelve a la etapa
 * de antes y el paso equivocado no queda en el historial de etapas (recorrido
 * y tiempo en etapa), como pedían en la comunidad de HubSpot.
 */
async function setup(tag: string) {
  const u = await makeUser(tag);
  const p = await createPipeline(u.id, 'Sales');
  const lead = (await createStage(u.id, p.id, { name: 'Lead', probability: 10 }))!;
  const demo = (await createStage(u.id, p.id, { name: 'Demo', probability: 50 }))!;
  const nego = (await createStage(u.id, p.id, { name: 'Negotiation', probability: 80 }))!;
  const r = await createDeal(u.id, { pipelineId: p.id, stageId: lead.id, name: 'Undo me' });
  if (!r.ok) throw new Error('create');
  return { u, p, lead, demo, nego, deal: r.deal };
}

const ago = (s: number) => new Date(Date.now() - s * 1000).toISOString().slice(0, 19).replace('T', ' ');

describe('deshacer un movimiento del board', () => {
  it('vuelve a la etapa de antes y borra el paso equivocado del historial', async () => {
    const { u, lead, demo, deal } = await setup('undo-ok');
    await moveDeal(u.id, deal.id, demo.id);
    const r = await moveDeal(u.id, deal.id, lead.id, null, undefined, '', { undo: true });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.deal.stage_id).toBe(lead.id);
    const h = await listStageHistory(u.id, deal.id);
    expect(h.map((e) => e.stage_id)).toEqual([lead.id]);
    expect(h[0].exited_at).toBeNull();
  });

  it('sin undo, volver atrás queda en el historial como siempre', async () => {
    const { u, lead, demo, deal } = await setup('undo-plain');
    await moveDeal(u.id, deal.id, demo.id);
    await moveDeal(u.id, deal.id, lead.id);
    const h = await listStageHistory(u.id, deal.id);
    expect(h.map((e) => e.stage_id)).toEqual([lead.id, demo.id, lead.id]);
  });

  it('pasada la ventana, el undo registra la vuelta como un movimiento más', async () => {
    const { u, lead, demo, deal } = await setup('undo-late');
    await moveDeal(u.id, deal.id, demo.id);
    const t = ago(120);
    await getDb().prepare('UPDATE crm_deal_stage_history SET entered_at = ?, exited_at = ? WHERE deal_id = ? AND stage_id = ?').run(ago(300), t, deal.id, lead.id);
    await getDb().prepare('UPDATE crm_deal_stage_history SET entered_at = ? WHERE deal_id = ? AND stage_id = ?').run(t, deal.id, demo.id);
    await moveDeal(u.id, deal.id, lead.id, null, undefined, '', { undo: true });
    const h = await listStageHistory(u.id, deal.id);
    expect(h.map((e) => e.stage_id)).toEqual([lead.id, demo.id, lead.id]);
  });

  it('solo deshace hacia la etapa anterior: a otra etapa es un movimiento normal', async () => {
    const { u, lead, demo, nego, deal } = await setup('undo-other');
    await moveDeal(u.id, deal.id, demo.id);
    await moveDeal(u.id, deal.id, nego.id, null, undefined, '', { undo: true });
    const h = await listStageHistory(u.id, deal.id);
    expect(h.map((e) => e.stage_id)).toEqual([lead.id, demo.id, nego.id]);
  });

  it('otro workspace no mueve el deal ni toca su historial', async () => {
    const { u, lead, demo, deal } = await setup('undo-owner');
    const other = await makeUser('undo-intruder');
    await moveDeal(u.id, deal.id, demo.id);
    const r = await moveDeal(other.id, deal.id, lead.id, null, undefined, '', { undo: true });
    expect(r).toEqual({ ok: false, reason: 'not_found' });
    const h = await listStageHistory(u.id, deal.id);
    expect(h.map((e) => e.stage_id)).toEqual([lead.id, demo.id]);
    expect(h[1].exited_at).toBeNull();
  });

  it('la API acepta undo como booleano', () => {
    expect(dealMoveSchema.safeParse({ stageId: 'x', undo: true }).success).toBe(true);
    expect(dealMoveSchema.safeParse({ stageId: 'x', undo: 'yes' }).success).toBe(false);
  });
});
