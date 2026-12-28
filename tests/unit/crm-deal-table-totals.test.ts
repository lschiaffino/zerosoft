import { describe, expect, it } from 'vitest';
import { createDeal, createPipeline, createStage, dealTotals, updateStage } from '@/lib/crm';
import { makeScope } from '@/lib/crm-visibility';
import { getDb } from '@/lib/db';
import { makeUser } from './helpers';

async function setup(label: string) {
  const u = await makeUser(label);
  const other = await makeUser(`${label}-other`);
  const p = await createPipeline(u.id, 'Sales');
  const open = (await createStage(u.id, p.id, { name: 'Proposal', probability: 40 })) as { id: string };
  const won = (await createStage(u.id, p.id, { name: 'Won', probability: 100 })) as { id: string };
  const lost = (await createStage(u.id, p.id, { name: 'Lost', probability: 0 })) as { id: string };
  await updateStage(u.id, won.id, { isWon: true });
  await updateStage(u.id, lost.id, { isLost: true });
  const db = getDb();
  const mk = async (name: string, stageId: string, amount: number, currency = 'USD', owner = u.id) => {
    const r = await createDeal(u.id, { name, pipelineId: p.id, stageId, amount, currency });
    if (!r.ok) throw new Error(r.reason);
    await db.prepare('UPDATE crm_deals SET owner_id = ? WHERE id = ?').run(owner, r.deal.id);
    return r.deal.id as string;
  };
  await mk('Acme renewal', open.id, 1000);
  await mk('Beta new', won.id, 500);
  await mk('Gamma lost', lost.id, 300);
  // 200 EUR a 1.5 = 300 en la moneda base (USD).
  await db.prepare('INSERT INTO crm_exchange_rates (user_id, currency, rate) VALUES (?, ?, ?)').run(u.id, 'EUR', 1.5);
  await mk('Delta euro', open.id, 200, 'EUR', other.id);
  return { u, other, p, open, won };
}

describe('CRM: totales de la tabla de deals', () => {
  it('suma todo lo filtrado en la moneda base: total, ponderado y ganado', async () => {
    const { u, p } = await setup('dtot');
    const t = await dealTotals(u.id, { pipelineId: p.id });
    expect(t.count).toBe(4);
    expect(t.amount).toBeCloseTo(1000 + 500 + 300 + 300);
    // 40% de 1000 y de 300 (euros convertidos) + 100% del ganado + 0% del perdido.
    expect(t.weighted).toBeCloseTo(400 + 120 + 500);
    expect(t.won).toBeCloseTo(500);
  });

  it('respeta los filtros de la vista y la etapa', async () => {
    const { u, p, open } = await setup('dtot-f');
    const byName = await dealTotals(u.id, { pipelineId: p.id, q: 'acme' });
    expect(byName).toMatchObject({ count: 1, amount: 1000, won: 0 });
    const byStage = await dealTotals(u.id, { pipelineId: p.id, stageId: open.id });
    expect(byStage.count).toBe(2);
    expect(byStage.amount).toBeCloseTo(1300);
  });

  it('solo suma los deals que la persona ve; sin acceso, nada', async () => {
    const { u, other, p } = await setup('dtot-s');
    const mine = await dealTotals(u.id, { pipelineId: p.id, ownerScope: [other.id] });
    expect(mine.count).toBe(1);
    expect(mine.amount).toBeCloseTo(300);
    expect(await dealTotals(u.id, { pipelineId: p.id, ownerScope: ['nobody'] })).toEqual({ count: 0, amount: 0, weighted: 0, won: 0 });
    expect(await dealTotals(u.id, { pipelineId: p.id, ownerScope: makeScope('all', [p.id]) })).toEqual({ count: 0, amount: 0, weighted: 0, won: 0 });
  });

  it('otro workspace no ve nada del pipeline', async () => {
    const { p } = await setup('dtot-w');
    const stranger = await makeUser('dtot-stranger');
    expect(await dealTotals(stranger.id, { pipelineId: p.id })).toEqual({ count: 0, amount: 0, weighted: 0, won: 0 });
  });
});
